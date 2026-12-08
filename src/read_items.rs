use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};

use tokio::sync::RwLock;

const MAX_READ_ITEMS: usize = 2000;

struct Inner {
    order: VecDeque<String>,
    set: HashSet<String>,
}

pub struct ReadItemsStore {
    file_path: PathBuf,
    inner: RwLock<Inner>,
}

impl ReadItemsStore {
    pub fn load(config_base_path: &Path) -> Self {
        let dir = config_base_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));
        let file_path = dir.join("read-items.json");

        let mut order = VecDeque::new();
        let mut set = HashSet::new();

        if let Ok(raw) = std::fs::read_to_string(&file_path) {
            if let Ok(urls) = serde_json::from_str::<Vec<String>>(&raw) {
                for url in urls {
                    let trimmed = url.trim().to_string();
                    if !trimmed.is_empty() && set.insert(trimmed.clone()) {
                        order.push_back(trimmed);
                    }
                }
                while order.len() > MAX_READ_ITEMS {
                    if let Some(old) = order.pop_front() {
                        set.remove(&old);
                    }
                }
            }
        }

        Self {
            file_path,
            inner: RwLock::new(Inner { order, set }),
        }
    }

    pub async fn list(&self) -> Vec<String> {
        let guard = self.inner.read().await;
        guard.order.iter().cloned().collect()
    }

    pub async fn mark_read(&self, url: &str) -> Result<bool, String> {
        let trimmed = url.trim();
        if trimmed.is_empty() {
            return Ok(false);
        }

        let snapshot: Vec<String> = {
            let mut guard = self.inner.write().await;
            if guard.set.contains(trimmed) {
                return Ok(false);
            }
            let owned = trimmed.to_string();
            guard.set.insert(owned.clone());
            guard.order.push_back(owned);
            while guard.order.len() > MAX_READ_ITEMS {
                if let Some(old) = guard.order.pop_front() {
                    guard.set.remove(&old);
                }
            }
            guard.order.iter().cloned().collect()
        };

        self.persist(&snapshot).await?;
        Ok(true)
    }

    async fn persist(&self, items: &[String]) -> Result<(), String> {
        if let Some(parent) = self.file_path.parent() {
            if !parent.as_os_str().is_empty() {
                tokio::fs::create_dir_all(parent)
                    .await
                    .map_err(|e| format!("Failed to create read-items directory: {e}"))?;
            }
        }
        let json = serde_json::to_string(items)
            .map_err(|e| format!("Failed to serialize read items: {e}"))?;
        tokio::fs::write(&self.file_path, json)
            .await
            .map_err(|e| format!("Failed to write read items: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn persists_and_deduplicates_read_items() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("unboard-read-test-{unique}"));
        std::fs::create_dir_all(&dir).unwrap();
        let cfg_path = dir.join("config.toml");

        let store = ReadItemsStore::load(&cfg_path);
        assert!(store.list().await.is_empty());

        assert!(store.mark_read("https://example.com/1").await.unwrap());
        assert!(!store.mark_read("https://example.com/1").await.unwrap());
        assert!(store.mark_read("magnet:?xt=urn:btih:abc123").await.unwrap());

        let reloaded = ReadItemsStore::load(&cfg_path);
        let items = reloaded.list().await;
        assert_eq!(
            items,
            vec![
                "https://example.com/1".to_string(),
                "magnet:?xt=urn:btih:abc123".to_string()
            ]
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}
