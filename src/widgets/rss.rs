use serde::Serialize;
use serde_json::Value;
use tokio::task::JoinSet;

use crate::config::{RssFeedConfig, RssSpec};
use crate::widgets::{WidgetContext, WidgetError};

#[derive(Debug, Clone, Serialize)]
struct RssItem {
    title: String,
    link: String,
    feed_title: String,
    feed_url: String,
    published_at: Option<i64>,
    #[serde(skip_serializing)]
    order_hint: usize,
}

#[derive(Debug, Serialize)]
struct RssPayload {
    items: Vec<RssItem>,
    errors: Vec<String>,
}

fn is_safe_link(href: &str) -> bool {
    let lower = href.trim().to_ascii_lowercase();
    lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("magnet:")
}

async fn fetch_single_feed(
    feed_cfg: RssFeedConfig,
    feed_index: usize,
    http: reqwest::Client,
) -> Result<Vec<RssItem>, String> {
    let resp = http
        .get(&feed_cfg.url)
        .send()
        .await
        .map_err(|e| format!("{}: {e}", feed_cfg.url))?
        .error_for_status()
        .map_err(|e| format!("{}: {e}", feed_cfg.url))?;

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("{}: {e}", feed_cfg.url))?;

    let parsed = feed_rs::parser::parse(&bytes[..])
        .map_err(|e| format!("{}: invalid feed ({e})", feed_cfg.url))?;

    let feed_title = feed_cfg
        .title
        .clone()
        .or_else(|| parsed.title.map(|t| t.content))
        .unwrap_or_else(|| {
            url::Url::parse(&feed_cfg.url)
                .ok()
                .and_then(|u| u.host_str().map(ToString::to_string))
                .unwrap_or_else(|| "Feed".to_string())
        });

    let feed_url = parsed
        .links
        .iter()
        .map(|l| l.href.as_str())
        .find(|href| is_safe_link(href))
        .map(ToString::to_string)
        .unwrap_or_else(|| feed_cfg.url.clone());

    let max_per_feed = feed_cfg.limit.unwrap_or(50);
    let mut items = Vec::new();

    for (entry_idx, entry) in parsed.entries.into_iter().take(max_per_feed).enumerate() {
        let title = entry
            .title
            .map(|t| t.content.trim().to_string())
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| "Untitled".to_string());

        let link = entry
            .links
            .into_iter()
            .map(|l| l.href)
            .find(|href| is_safe_link(href))
            .or_else(|| {
                if is_safe_link(&entry.id) {
                    Some(entry.id)
                } else {
                    None
                }
            })
            .unwrap_or_default();

        let published_at = entry
            .published
            .or(entry.updated)
            .map(|dt| dt.timestamp());

        items.push(RssItem {
            title,
            link,
            feed_title: feed_title.clone(),
            feed_url: feed_url.clone(),
            published_at,
            order_hint: feed_index * 1000 + entry_idx,
        });
    }

    Ok(items)
}

pub async fn fetch(spec: &RssSpec, ctx: &WidgetContext) -> Result<Value, WidgetError> {
    let mut set = JoinSet::new();

    for (idx, feed) in spec.feeds.iter().cloned().enumerate() {
        let http = ctx.http.clone();
        set.spawn(async move { fetch_single_feed(feed, idx, http).await });
    }

    let mut all_items = Vec::new();
    let mut errors = Vec::new();

    while let Some(res) = set.join_next().await {
        match res {
            Ok(Ok(items)) => all_items.extend(items),
            Ok(Err(err)) => errors.push(err),
            Err(join_err) => errors.push(format!("task error: {join_err}")),
        }
    }

    if all_items.is_empty() && !errors.is_empty() {
        return Err(WidgetError::Upstream(errors.join("; ")));
    }

    if spec.preserve_order {
        all_items.sort_by_key(|item| item.order_hint);
    } else {
        all_items.sort_by(|a, b| {
            b.published_at
                .unwrap_or(0)
                .cmp(&a.published_at.unwrap_or(0))
                .then_with(|| a.order_hint.cmp(&b.order_hint))
        });
    }

    all_items.truncate(spec.limit);

    let payload = RssPayload {
        items: all_items,
        errors,
    };

    serde_json::to_value(payload).map_err(|e| WidgetError::Upstream(e.to_string()))
}
