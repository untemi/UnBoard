pub mod releases;
pub mod rss;
pub mod videos;
pub mod weather;

use serde_json::Value;
use thiserror::Error;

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

#[derive(Clone)]
pub struct WidgetContext {
    pub http: reqwest::Client,
}

impl WidgetContext {
    pub fn new() -> Result<Self, reqwest::Error> {
        let http = reqwest::Client::builder()
            .user_agent("UnBoard/0.1 (+https://github.com/unboard)")
            .timeout(std::time::Duration::from_secs(12))
            .connect_timeout(std::time::Duration::from_secs(5))
            .build()?;
        Ok(Self { http })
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
