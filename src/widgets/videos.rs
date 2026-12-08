use serde::Serialize;
use serde_json::Value;
use tokio::task::JoinSet;

use crate::config::VideosSpec;
use crate::widgets::{WidgetContext, WidgetError};

#[derive(Debug, Clone, Serialize)]
struct VideoItem {
    title: String,
    url: String,
    channel: String,
    thumbnail: String,
    published_at: Option<i64>,
}

#[derive(Debug, Serialize)]
struct VideosPayload {
    videos: Vec<VideoItem>,
    errors: Vec<String>,
}

async fn fetch_channel(channel_id: String, http: reqwest::Client) -> Result<Vec<VideoItem>, String> {
    let url = format!("https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}");
    let bytes = http
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("{channel_id}: {e}"))?
        .error_for_status()
        .map_err(|e| format!("{channel_id}: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("{channel_id}: {e}"))?;

    let feed = feed_rs::parser::parse(&bytes[..])
        .map_err(|e| format!("{channel_id}: invalid feed ({e})"))?;

    let channel_name = feed
        .title
        .map(|t| t.content)
        .unwrap_or_else(|| channel_id.clone());

    let mut videos = Vec::new();
    for entry in feed.entries.into_iter().take(8) {
        let link = entry
            .links
            .into_iter()
            .map(|l| l.href)
            .next()
            .unwrap_or_default();

        let video_id = entry
            .id
            .strip_prefix("yt:video:")
            .map(ToString::to_string)
            .or_else(|| {
                url::Url::parse(&link).ok().and_then(|u| {
                    u.query_pairs()
                        .find(|(k, _)| k == "v")
                        .map(|(_, v)| v.to_string())
                })
            })
            .unwrap_or_default();

        let thumbnail = if !video_id.is_empty() {
            format!("https://i.ytimg.com/vi/{video_id}/mqdefault.jpg")
        } else {
            String::new()
        };

        let title = entry
            .title
            .map(|t| t.content)
            .unwrap_or_else(|| "Untitled Video".to_string());

        let published_at = entry.published.or(entry.updated).map(|d| d.timestamp());

        videos.push(VideoItem {
            title,
            url: link,
            channel: channel_name.clone(),
            thumbnail,
            published_at,
        });
    }

    Ok(videos)
}

pub async fn fetch(spec: &VideosSpec, ctx: &WidgetContext) -> Result<Value, WidgetError> {
    let mut set = JoinSet::new();
    for channel in spec.channels.iter().cloned() {
        let http = ctx.http.clone();
        set.spawn(async move { fetch_channel(channel, http).await });
    }

    let mut videos = Vec::new();
    let mut errors = Vec::new();

    while let Some(res) = set.join_next().await {
        match res {
            Ok(Ok(items)) => videos.extend(items),
            Ok(Err(err)) => errors.push(err),
            Err(join_err) => errors.push(format!("task error: {join_err}")),
        }
    }

    if videos.is_empty() && !errors.is_empty() {
        return Err(WidgetError::Upstream(errors.join("; ")));
    }

    videos.sort_by(|a, b| b.published_at.unwrap_or(0).cmp(&a.published_at.unwrap_or(0)));
    videos.truncate(spec.limit);

    let payload = VideosPayload { videos, errors };
    serde_json::to_value(payload).map_err(|e| WidgetError::Upstream(e.to_string()))
}
