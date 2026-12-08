use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::Value;
use tokio::sync::{broadcast, RwLock};

struct CacheEntry {
    value: Value,
    expires_at: Instant,
    fetched_at_unix: i64,
}

type InFlightResult = Result<CachedPayload, String>;

pub struct WidgetCache {
    entries: RwLock<HashMap<String, CacheEntry>>,
    in_flight: Arc<Mutex<HashMap<String, broadcast::Sender<InFlightResult>>>>,
    generation: AtomicU64,
}

impl Default for WidgetCache {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Clone)]
pub struct CachedPayload {
    pub value: Value,
    pub fetched_at_unix: i64,
    pub cached: bool,
    pub stale: bool,
}

#[derive(Debug, Clone)]
pub enum CacheLookup {
    Fresh(CachedPayload),
    Stale(CachedPayload),
    Miss,
}

pub enum RefreshLease {
    Leader(RefreshGuard),
    Follower(broadcast::Receiver<InFlightResult>),
}

/// Ensures an in-flight singleflight slot is always released even if the leader
/// task is dropped or cancelled before calling `finish`.
pub struct RefreshGuard {
    key: String,
    tx: broadcast::Sender<InFlightResult>,
    in_flight: Arc<Mutex<HashMap<String, broadcast::Sender<InFlightResult>>>>,
    finished: bool,
}

impl RefreshGuard {
    pub fn finish(mut self, result: InFlightResult) {
        self.finished = true;
        if let Ok(mut map) = self.in_flight.lock() {
            map.remove(&self.key);
        }
        let _ = self.tx.send(result);
    }
}

impl Drop for RefreshGuard {
    fn drop(&mut self) {
        if !self.finished {
            if let Ok(mut map) = self.in_flight.lock() {
                map.remove(&self.key);
            }
            let _ = self
                .tx
                .send(Err("Upstream refresh was cancelled".to_string()));
        }
    }
}

impl WidgetCache {
    pub fn new() -> Self {
        Self {
            entries: RwLock::new(HashMap::new()),
            in_flight: Arc::new(Mutex::new(HashMap::new())),
            generation: AtomicU64::new(0),
        }
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    pub async fn lookup(&self, key: &str) -> CacheLookup {
        let guard = self.entries.read().await;
        let Some(entry) = guard.get(key) else {
            return CacheLookup::Miss;
        };
        let is_fresh = Instant::now() < entry.expires_at;
        let payload = CachedPayload {
            value: entry.value.clone(),
            fetched_at_unix: entry.fetched_at_unix,
            cached: true,
            stale: !is_fresh,
        };
        if is_fresh {
            CacheLookup::Fresh(payload)
        } else {
            CacheLookup::Stale(payload)
        }
    }

    pub async fn get_stale(&self, key: &str) -> Option<CachedPayload> {
        let guard = self.entries.read().await;
        let entry = guard.get(key)?;
        Some(CachedPayload {
            value: entry.value.clone(),
            fetched_at_unix: entry.fetched_at_unix,
            cached: true,
            stale: true,
        })
    }

    pub fn acquire_refresh(&self, key: &str) -> RefreshLease {
        let mut map = self.in_flight.lock().expect("in_flight lock poisoned");
        if let Some(existing) = map.get(key) {
            return RefreshLease::Follower(existing.subscribe());
        }
        let (tx, _) = broadcast::channel(1);
        map.insert(key.to_string(), tx.clone());
        RefreshLease::Leader(RefreshGuard {
            key: key.to_string(),
            tx,
            in_flight: Arc::clone(&self.in_flight),
            finished: false,
        })
    }

    pub async fn set_for_generation(
        &self,
        key: String,
        value: Value,
        ttl: Duration,
        expected_gen: u64,
    ) -> CachedPayload {
        let fetched_at_unix = chrono::Utc::now().timestamp();
        let expires_at = Instant::now() + ttl;
        if self.generation.load(Ordering::Acquire) == expected_gen {
            let mut guard = self.entries.write().await;
            if self.generation.load(Ordering::Acquire) == expected_gen {
                guard.insert(
                    key,
                    CacheEntry {
                        value: value.clone(),
                        expires_at,
                        fetched_at_unix,
                    },
                );
            }
        }
        CachedPayload {
            value,
            fetched_at_unix,
            cached: false,
            stale: false,
        }
    }

    pub async fn clear(&self) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        let mut guard = self.entries.write().await;
        guard.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::AtomicUsize;

    #[tokio::test]
    async fn lookup_transitions_from_fresh_to_stale_and_preserves_data() {
        let cache = WidgetCache::new();
        let generation = cache.generation();
        cache
            .set_for_generation(
                "w1".into(),
                json!({ "ok": true }),
                Duration::from_millis(25),
                generation,
            )
            .await;

        match cache.lookup("w1").await {
            CacheLookup::Fresh(p) => {
                assert!(p.cached);
                assert!(!p.stale);
                assert_eq!(p.value, json!({ "ok": true }));
            }
            other => panic!("expected Fresh, got {other:?}"),
        }

        tokio::time::sleep(Duration::from_millis(40)).await;

        match cache.lookup("w1").await {
            CacheLookup::Stale(p) => {
                assert!(p.cached);
                assert!(p.stale);
                assert_eq!(p.value, json!({ "ok": true }));
            }
            other => panic!("expected Stale, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn singleflight_deduplicates_concurrent_refreshes() {
        let cache = Arc::new(WidgetCache::new());
        let fetch_count = Arc::new(AtomicUsize::new(0));
        let mut handles = Vec::new();

        for _ in 0..8 {
            let cache = Arc::clone(&cache);
            let fetch_count = Arc::clone(&fetch_count);
            handles.push(tokio::spawn(async move {
                match cache.acquire_refresh("rss-1") {
                    RefreshLease::Leader(guard) => {
                        fetch_count.fetch_add(1, Ordering::SeqCst);
                        tokio::time::sleep(Duration::from_millis(30)).await;
                        let generation = cache.generation();
                        let saved = cache
                            .set_for_generation(
                                "rss-1".into(),
                                json!({ "items": [1, 2, 3] }),
                                Duration::from_secs(60),
                                generation,
                            )
                            .await;
                        guard.finish(Ok(saved.clone()));
                        saved.value
                    }
                    RefreshLease::Follower(mut rx) => rx.recv().await.unwrap().unwrap().value,
                }
            }));
        }

        for h in handles {
            let val = h.await.unwrap();
            assert_eq!(val, json!({ "items": [1, 2, 3] }));
        }
        assert_eq!(fetch_count.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn clear_prevents_old_generation_write() {
        let cache = WidgetCache::new();
        let old_gen = cache.generation();
        cache.clear().await;
        cache
            .set_for_generation("w1".into(), json!({ "v": 1 }), Duration::from_secs(60), old_gen)
            .await;
        assert!(matches!(cache.lookup("w1").await, CacheLookup::Miss));
    }
}
