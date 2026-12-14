use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::task::JoinSet;

use crate::auth::SettingsLock;
use crate::cache::{CacheLookup, CachedPayload, RefreshLease, WidgetCache};
use crate::config::{LiveConfig, RawConfig, ResolvedWidget};
use crate::icons::{collect_configured_icon_refs, IconCache};
use crate::read_items::ReadItemsStore;
use crate::widgets::{fetch_widget_data, WidgetContext};

pub struct AppState {
    pub config: LiveConfig,
    pub cache: WidgetCache,
    pub icons: Arc<IconCache>,
    pub widget_ctx: WidgetContext,
    pub lock: SettingsLock,
    pub read_items: ReadItemsStore,
}

#[derive(Debug, Deserialize)]
pub struct WidgetQuery {
    #[serde(default)]
    pub refresh: bool,
}

#[derive(Debug, Deserialize)]
pub struct BatchWidgetQuery {
    #[serde(default)]
    pub ids: Option<String>,
    #[serde(default)]
    pub refresh: bool,
}

#[derive(Debug, Deserialize)]
pub struct IconQuery {
    #[serde(rename = "ref")]
    pub icon_ref: String,
    #[serde(default = "default_icon_tone")]
    pub tone: String,
}

#[derive(Debug, Deserialize)]
pub struct IconsBatchQuery {
    #[serde(default)]
    pub tone: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct IconifySearchQuery {
    pub q: String,
    #[serde(default = "default_iconify_limit")]
    pub limit: usize,
    #[serde(default)]
    pub prefix: Option<String>,
}

fn default_icon_tone() -> String {
    "dark".to_string()
}

fn default_iconify_limit() -> usize {
    36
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

async fn fetch_and_cache_dedup(
    state: &Arc<AppState>,
    widget: &ResolvedWidget,
) -> Result<CachedPayload, String> {
    match state.cache.acquire_refresh(&widget.id) {
        RefreshLease::Leader(guard) => {
            let expected_gen = state.cache.generation();
            let result = match fetch_widget_data(&widget.spec, &state.widget_ctx).await {
                Ok(data) => {
                    let ttl = Duration::from_secs(widget.cache_secs.max(15));
                    let saved = state
                        .cache
                        .set_for_generation(widget.id.clone(), data, ttl, expected_gen)
                        .await;
                    Ok(saved)
                }
                Err(err) => Err(err.to_string()),
            };
            guard.finish(result.clone());
            result
        }
        RefreshLease::Follower(mut rx) => match rx.recv().await {
            Ok(res) => res,
            Err(_) => {
                // Leader dropped or lagged; fall back to a direct fetch
                let expected_gen = state.cache.generation();
                let data = fetch_widget_data(&widget.spec, &state.widget_ctx)
                    .await
                    .map_err(|e| e.to_string())?;
                let ttl = Duration::from_secs(widget.cache_secs.max(15));
                Ok(state
                    .cache
                    .set_for_generation(widget.id.clone(), data, ttl, expected_gen)
                    .await)
            }
        },
    }
}

async fn resolve_widget_payload(
    state: &Arc<AppState>,
    widget: &ResolvedWidget,
    force_refresh: bool,
) -> Result<Value, String> {
    if !widget.needs_fetch {
        return Ok(json!({
            "id": widget.id,
            "type": widget.widget_type,
            "cached": false,
            "stale": false,
            "fetched_at": chrono::Utc::now().timestamp(),
            "data": widget.config,
        }));
    }

    if !force_refresh && widget.cache_secs > 0 {
        match state.cache.lookup(&widget.id).await {
            CacheLookup::Fresh(hit) => {
                return Ok(json!({
                    "id": widget.id,
                    "type": widget.widget_type,
                    "cached": hit.cached,
                    "stale": hit.stale,
                    "fetched_at": hit.fetched_at_unix,
                    "data": hit.value,
                }));
            }
            CacheLookup::Stale(stale) => {
                // Stale-while-revalidate: serve immediately and refresh once in background
                let bg_state = Arc::clone(state);
                let bg_widget = widget.clone();
                tokio::spawn(async move {
                    if let Err(err) = fetch_and_cache_dedup(&bg_state, &bg_widget).await {
                        tracing::warn!(
                            "Background refresh for widget `{}` failed: {err}",
                            bg_widget.id
                        );
                    }
                });
                return Ok(json!({
                    "id": widget.id,
                    "type": widget.widget_type,
                    "cached": stale.cached,
                    "stale": stale.stale,
                    "fetched_at": stale.fetched_at_unix,
                    "data": stale.value,
                }));
            }
            CacheLookup::Miss => {}
        }
    }

    match fetch_and_cache_dedup(state, widget).await {
        Ok(saved) => Ok(json!({
            "id": widget.id,
            "type": widget.widget_type,
            "cached": saved.cached,
            "stale": saved.stale,
            "fetched_at": saved.fetched_at_unix,
            "data": saved.value,
        })),
        Err(err) => {
            tracing::warn!("Widget `{}` fetch error: {err}", widget.id);
            if let Some(stale) = state.cache.get_stale(&widget.id).await {
                return Ok(json!({
                    "id": widget.id,
                    "type": widget.widget_type,
                    "cached": stale.cached,
                    "stale": stale.stale,
                    "error": err,
                    "fetched_at": stale.fetched_at_unix,
                    "data": stale.value,
                }));
            }
            Err(err)
        }
    }
}

pub fn prewarm_widgets(state: Arc<AppState>) {
    tokio::spawn(async move {
        let cfg = state.config.get().await;

        // Pre-warm bookmark icons in parallel alongside server-backed widgets
        let icon_refs = collect_configured_icon_refs(&cfg);
        let icon_tone = if cfg.theme.light { "light" } else { "dark" };
        let mut icon_set = JoinSet::new();
        for raw_ref in icon_refs {
            let icons = Arc::clone(&state.icons);
            let http = state.widget_ctx.http.clone();
            let tone = icon_tone.to_string();
            icon_set.spawn(async move {
                if let Err(err) = icons.get_or_fetch(&raw_ref, &tone, &http).await {
                    tracing::debug!("Icon pre-warm for `{raw_ref}` failed: {err}");
                }
            });
        }

        let targets: Vec<ResolvedWidget> = cfg
            .widgets_by_id
            .values()
            .filter(|w| w.needs_fetch)
            .cloned()
            .collect();

        let mut set = JoinSet::new();
        for widget in targets {
            let st = Arc::clone(&state);
            set.spawn(async move {
                if let Err(err) = fetch_and_cache_dedup(&st, &widget).await {
                    tracing::debug!("Pre-warm for widget `{}` failed: {err}", widget.id);
                }
            });
        }

        while set.join_next().await.is_some() {}
        while icon_set.join_next().await.is_some() {}
    });
}

pub async fn get_icon(
    State(state): State<Arc<AppState>>,
    Query(query): Query<IconQuery>,
) -> Response {
    match state
        .icons
        .get_or_fetch(&query.icon_ref, &query.tone, &state.widget_ctx.http)
        .await
    {
        Ok(icon) => {
            let mut resp = icon.bytes.into_response();
            if let Ok(ct) = axum::http::HeaderValue::from_str(&icon.content_type) {
                resp.headers_mut().insert(header::CONTENT_TYPE, ct);
            }
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                axum::http::HeaderValue::from_static("public, max-age=2592000, immutable"),
            );
            resp.headers_mut().insert(
                header::X_CONTENT_TYPE_OPTIONS,
                axum::http::HeaderValue::from_static("nosniff"),
            );
            resp
        }
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
}

pub async fn get_icons_batch(
    State(state): State<Arc<AppState>>,
    Query(query): Query<IconsBatchQuery>,
) -> impl IntoResponse {
    let cfg = state.config.get().await;
    let tone = query.tone.unwrap_or_else(|| {
        if cfg.theme.light {
            "light".to_string()
        } else {
            "dark".to_string()
        }
    });
    let icons = state
        .icons
        .collect_dashboard_icons_map(&cfg, &tone, &state.widget_ctx.http)
        .await;
    Json(json!({
        "tone": tone,
        "icons": icons,
    }))
}

pub async fn search_iconify(
    State(state): State<Arc<AppState>>,
    Query(query): Query<IconifySearchQuery>,
) -> impl IntoResponse {
    match state
        .icons
        .search_iconify(
            &query.q,
            query.limit,
            query.prefix.as_deref(),
            &state.widget_ctx.http,
        )
        .await
    {
        Ok(payload) => Json(payload).into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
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
    let Some(widget) = cfg.widgets_by_id.get(&id).cloned() else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": format!("Widget `{id}` not found") })),
        )
            .into_response();
    };

    match resolve_widget_payload(&state, &widget, query.refresh).await {
        Ok(payload) => Json(payload).into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({
                "id": widget.id,
                "type": widget.widget_type,
                "error": err,
            })),
        )
            .into_response(),
    }
}

pub async fn widgets_batch(
    State(state): State<Arc<AppState>>,
    Query(query): Query<BatchWidgetQuery>,
) -> impl IntoResponse {
    let cfg = state.config.get().await;
    let targets: Vec<ResolvedWidget> = if let Some(ref raw_ids) = query.ids {
        raw_ids
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .filter_map(|id| cfg.widgets_by_id.get(id).cloned())
            .collect()
    } else {
        cfg.widgets_by_id
            .values()
            .filter(|w| w.needs_fetch)
            .cloned()
            .collect()
    };

    let mut set = JoinSet::new();
    for widget in targets {
        let st = Arc::clone(&state);
        let refresh = query.refresh;
        set.spawn(async move {
            let id = widget.id.clone();
            let widget_type = widget.widget_type.clone();
            let entry = match resolve_widget_payload(&st, &widget, refresh).await {
                Ok(payload) => payload,
                Err(err) => json!({
                    "id": id,
                    "type": widget_type,
                    "stale": true,
                    "error": err,
                }),
            };
            (id, entry)
        });
    }

    let mut results = HashMap::new();
    while let Some(joined) = set.join_next().await {
        if let Ok((id, payload)) = joined {
            results.insert(id, payload);
        }
    }

    Json(json!({ "widgets": results }))
}

pub async fn reload(State(state): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(resp) = require_settings_auth(&state, &headers).await {
        return resp;
    }

    match state.config.force_reload().await {
        Ok(cfg) => {
            state.cache.clear().await;
            prewarm_widgets(Arc::clone(&state));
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
            prewarm_widgets(Arc::clone(&state));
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
            prewarm_widgets(Arc::clone(&state));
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
