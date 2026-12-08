use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde_json::Value;
use tokio::sync::RwLock;

struct CacheEntry {
    value: Value,
    expires_at: Instant,
    fetched_at_unix: i64,
}

#[derive(Default)]
pub struct WidgetCache {
    entries: RwLock<HashMap<String, CacheEntry>>,
}

#[derive(Debug, Clone)]
pub struct CachedPayload {
    pub value: Value,
    pub fetched_at_unix: i64,
    pub cached: bool,
}

impl WidgetCache {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn get(&self, key: &str) -> Option<CachedPayload> {
        let guard = self.entries.read().await;
        let entry = guard.get(key)?;
        if Instant::now() < entry.expires_at {
            Some(CachedPayload {
                value: entry.value.clone(),
                fetched_at_unix: entry.fetched_at_unix,
                cached: true,
            })
        } else {
            None
        }
    }

    pub async fn set(&self, key: String, value: Value, ttl: Duration) -> CachedPayload {
        let fetched_at_unix = chrono::Utc::now().timestamp();
        let expires_at = Instant::now() + ttl;
        let mut guard = self.entries.write().await;
        guard.insert(
            key,
            CacheEntry {
                value: value.clone(),
                expires_at,
                fetched_at_unix,
            },
        );
        CachedPayload {
            value,
            fetched_at_unix,
            cached: false,
        }
    }

    pub async fn clear(&self) {
        let mut guard = self.entries.write().await;
        guard.clear();
    }
}
