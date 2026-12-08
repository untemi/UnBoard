use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::auth::SettingsLock;
use crate::cache::WidgetCache;
use crate::config::{LiveConfig, RawConfig};
use crate::read_items::ReadItemsStore;
use crate::widgets::{fetch_widget_data, WidgetContext};

pub struct AppState {
    pub config: LiveConfig,
    pub cache: WidgetCache,
    pub widget_ctx: WidgetContext,
    pub lock: SettingsLock,
    pub read_items: ReadItemsStore,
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

#[derive(Debug, Deserialize)]
pub struct UnlockRequest {
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct SaveConfigRequest {
    #[serde(default)]
    pub config: Option<RawConfig>,
    #[serde(default)]
    pub toml: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SetPasswordRequest {
    #[serde(default)]
    pub current_password: Option<String>,
    pub new_password: String,
}

#[derive(Debug, Deserialize)]
pub struct RemovePasswordRequest {
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct MarkReadRequest {
    pub url: String,
}

fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

async fn require_settings_auth(state: &AppState, headers: &HeaderMap) -> Result<(), Response> {
    if state.lock.is_authorized(bearer_token(headers)).await {
        Ok(())
    } else {
        Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Settings are locked. Unlock with your password first." })),
        )
            .into_response())
    }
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
    let read_items = state.read_items.list().await;
    Json(json!({
        "name": "UnBoard",
        "version": env!("CARGO_PKG_VERSION"),
        "theme": cfg.theme,
        "pages": cfg.pages,
        "read_items": read_items,
    }))
}

pub async fn get_read_items(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let items = state.read_items.list().await;
    Json(json!({ "items": items }))
}

pub async fn mark_item_read(
    State(state): State<Arc<AppState>>,
    Json(req): Json<MarkReadRequest>,
) -> impl IntoResponse {
    match state.read_items.mark_read(&req.url).await {
        Ok(added) => Json(json!({ "status": "ok", "added": added })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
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

pub async fn reload(State(state): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(resp) = require_settings_auth(&state, &headers).await {
        return resp;
    }

    match state.config.force_reload().await {
        Ok(cfg) => {
            state.cache.clear().await;
            Json(json!({
                "status": "reloaded",
                "pages": cfg.pages.len(),
                "widgets": cfg.widgets_by_id.len(),
                "has_override": state.config.has_override(),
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

pub async fn settings_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let locked = state.lock.is_enabled();
    let authorized = state.lock.is_authorized(bearer_token(&headers)).await;
    Json(json!({
        "locked": locked,
        "authorized": authorized,
        "has_override": state.config.has_override(),
    }))
}

pub async fn settings_unlock(
    State(state): State<Arc<AppState>>,
    Json(req): Json<UnlockRequest>,
) -> impl IntoResponse {
    match state.lock.unlock(&req.password).await {
        Ok(token) => Json(json!({ "token": token })).into_response(),
        Err(err) => (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
}

pub async fn settings_lock(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    state.lock.revoke_session(bearer_token(&headers)).await;
    Json(json!({ "status": "locked" }))
}

pub async fn settings_get_config(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(resp) = require_settings_auth(&state, &headers).await {
        return resp;
    }

    match state.config.read_active_raw() {
        Ok((config, has_override)) => Json(json!({
            "config": config,
            "has_override": has_override,
        }))
        .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
}

pub async fn settings_save_config(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<SaveConfigRequest>,
) -> impl IntoResponse {
    if let Err(resp) = require_settings_auth(&state, &headers).await {
        return resp;
    }

    let result = if let Some(raw) = req.config {
        state.config.save_override_raw(raw).await
    } else if let Some(toml_text) = req.toml {
        state.config.save_override(&toml_text).await
    } else {
        Err("Missing `config` or `toml` payload".to_string())
    };

    match result {
        Ok(cfg) => {
            state.cache.clear().await;
            Json(json!({
                "status": "saved",
                "has_override": true,
                "pages": cfg.pages.len(),
                "widgets": cfg.widgets_by_id.len(),
            }))
            .into_response()
        }
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
}

pub async fn settings_reset_override(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(resp) = require_settings_auth(&state, &headers).await {
        return resp;
    }

    match state.config.reset_override().await {
        Ok(cfg) => {
            state.cache.clear().await;
            let config_raw = state.config.read_active_raw().ok().map(|(c, _)| c);
            Json(json!({
                "status": "reset",
                "has_override": state.config.has_override(),
                "config": config_raw,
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

pub async fn settings_set_password(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<SetPasswordRequest>,
) -> impl IntoResponse {
    if let Err(resp) = require_settings_auth(&state, &headers).await {
        return resp;
    }

    if state.lock.is_enabled() {
        let current = req.current_password.as_deref().unwrap_or("");
        if !state.lock.verify_password(current) {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "error": "Current password is incorrect." })),
            )
                .into_response();
        }
    }

    match state.lock.set_password(&req.new_password).await {
        Ok(token) => Json(json!({
            "status": "locked",
            "locked": true,
            "token": token,
        }))
        .into_response(),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
}

pub async fn settings_remove_password(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<RemovePasswordRequest>,
) -> impl IntoResponse {
    if let Err(resp) = require_settings_auth(&state, &headers).await {
        return resp;
    }

    if !state.lock.verify_password(&req.password) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Password is incorrect." })),
        )
            .into_response();
    }

    match state.lock.remove_password().await {
        Ok(()) => Json(json!({
            "status": "unlocked",
            "locked": false,
        }))
        .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
}
