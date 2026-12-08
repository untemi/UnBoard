pub mod releases;
pub mod rss;
pub mod videos;
pub mod weather;

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use serde_json::Value;
use thiserror::Error;
use tokio::sync::RwLock;

use crate::config::WidgetSpec;

#[derive(Debug, Error)]
pub enum WidgetError {
    #[error("HTTP request failed: {0}")]
    Http(#[from] reqwest::Error),
    #[error("Upstream error: {0}")]
    Upstream(String),
    #[error("Widget `{0}` does not have a server-side data source")]
    NotServerBacked(String),
}

#[derive(Debug, Clone)]
pub struct CachedGeoLocation {
    pub name: String,
    pub country: Option<String>,
    pub latitude: f64,
    pub longitude: f64,
}

#[derive(Clone)]
pub struct WidgetContext {
    pub http: reqwest::Client,
    geocode_cache: Arc<RwLock<HashMap<String, CachedGeoLocation>>>,
}

impl WidgetContext {
    pub fn new() -> Result<Self, reqwest::Error> {
        let http = reqwest::Client::builder()
            .user_agent(concat!(
                "UnBoard/",
                env!("CARGO_PKG_VERSION"),
                " (+https://github.com/untemi/UnBoard)"
            ))
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(5))
            .tcp_nodelay(true)
            .pool_max_idle_per_host(8)
            .pool_idle_timeout(Duration::from_secs(90))
            .build()?;
        Ok(Self {
            http,
            geocode_cache: Arc::new(RwLock::new(HashMap::new())),
        })
    }

    pub async fn get_cached_geocode(&self, location_key: &str) -> Option<CachedGeoLocation> {
        let guard = self.geocode_cache.read().await;
        guard.get(location_key).cloned()
    }

    pub async fn set_cached_geocode(&self, location_key: String, geo: CachedGeoLocation) {
        let mut guard = self.geocode_cache.write().await;
        if guard.len() > 256 {
            guard.clear();
        }
        guard.insert(location_key, geo);
    }
}

pub async fn fetch_widget_data(
    spec: &WidgetSpec,
    ctx: &WidgetContext,
) -> Result<Value, WidgetError> {
    match spec {
        WidgetSpec::Weather(cfg) => weather::fetch(cfg, ctx).await,
        WidgetSpec::Rss(cfg) => rss::fetch(cfg, ctx).await,
        WidgetSpec::Releases(cfg) => releases::fetch(cfg, ctx).await,
        WidgetSpec::Videos(cfg) => videos::fetch(cfg, ctx).await,
        other => Err(WidgetError::NotServerBacked(
            other.widget_type().to_string(),
        )),
    }
}
