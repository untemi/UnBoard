use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::cache::WidgetCache;
use crate::config::LiveConfig;
use crate::widgets::{fetch_widget_data, WidgetContext};

pub struct AppState {
    pub config: LiveConfig,
    pub cache: WidgetCache,
    pub widget_ctx: WidgetContext,
}

#[derive(Debug, Deserialize)]
pub struct WidgetQuery {
    #[serde(default)]
    pub refresh: bool,
}

#[derive(Debug, Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub name: &'static str,
    pub version: &'static str,
}

pub async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        name: "UnBoard",
        version: env!("CARGO_PKG_VERSION"),
    })
}

pub async fn dashboard(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let cfg = state.config.get().await;
    Json(json!({
        "name": "UnBoard",
        "version": env!("CARGO_PKG_VERSION"),
        "theme": cfg.theme,
        "pages": cfg.pages,
    }))
}

pub async fn widget_data(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(query): Query<WidgetQuery>,
) -> impl IntoResponse {
    let cfg = state.config.get().await;
    let Some(widget) = cfg.widgets_by_id.get(&id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": format!("Widget `{id}` not found") })),
        )
            .into_response();
    };

    if !widget.needs_fetch {
        return Json(json!({
            "id": widget.id,
            "type": widget.widget_type,
            "cached": false,
            "fetched_at": chrono::Utc::now().timestamp(),
            "data": widget.config,
        }))
        .into_response();
    }

    if !query.refresh && widget.cache_secs > 0 {
        if let Some(hit) = state.cache.get(&id).await {
            return Json(json!({
                "id": widget.id,
                "type": widget.widget_type,
                "cached": hit.cached,
                "fetched_at": hit.fetched_at_unix,
                "data": hit.value,
            }))
            .into_response();
        }
    }

    match fetch_widget_data(&widget.spec, &state.widget_ctx).await {
        Ok(data) => {
            let ttl = Duration::from_secs(widget.cache_secs.max(15));
            let saved = state.cache.set(id.clone(), data, ttl).await;
            Json(json!({
                "id": widget.id,
                "type": widget.widget_type,
                "cached": saved.cached,
                "fetched_at": saved.fetched_at_unix,
                "data": saved.value,
            }))
            .into_response()
        }
        Err(err) => {
            tracing::warn!("Widget `{id}` fetch error: {err}");
            (
                StatusCode::BAD_GATEWAY,
                Json(json!({
                    "id": widget.id,
                    "type": widget.widget_type,
                    "error": err.to_string(),
                })),
            )
                .into_response()
        }
    }
}

pub async fn reload(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    match state.config.force_reload().await {
        Ok(cfg) => {
            state.cache.clear().await;
            Json(json!({
                "status": "reloaded",
                "pages": cfg.pages.len(),
                "widgets": cfg.widgets_by_id.len(),
            }))
            .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
}
