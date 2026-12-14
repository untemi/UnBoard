mod api;
mod auth;
mod cache;
mod config;
mod icons;
mod read_items;
mod widgets;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::State;
use axum::http::{header, HeaderValue, Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::Router;
use clap::Parser;
use rust_embed::Embed;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

use crate::api::AppState;
use crate::auth::SettingsLock;
use crate::cache::WidgetCache;
use crate::config::{resolve_default_config_path, LiveConfig};
use crate::icons::IconCache;
use crate::read_items::ReadItemsStore;
use crate::widgets::WidgetContext;

#[derive(Embed)]
#[folder = "extension/"]
#[exclude = "manifest.json"]
#[exclude = "popup.*"]
struct EmbeddedWebAssets;

#[derive(Debug, Parser)]
#[command(name = "unboard", version, about = "Fast modular widget-based dashboard")]
struct Cli {
    /// Path to TOML config file (default: ~/.config/unboard/config.toml or ./unboard.toml)
    #[arg(short, long, env = "UNBOARD_CONFIG")]
    config: Option<PathBuf>,

    /// Bind host override
    #[arg(long, env = "UNBOARD_HOST")]
    host: Option<String>,

    /// Bind port override
    #[arg(short, long, env = "UNBOARD_PORT")]
    port: Option<u16>,

    /// Serve frontend assets from a local directory instead of embedded assets (e.g. ./extension)
    #[arg(long, env = "UNBOARD_WEB_DIR")]
    web_dir: Option<PathBuf>,
}

struct WebState {
    web_dir: Option<PathBuf>,
}

async fn serve_static(State(web): State<Arc<WebState>>, uri: Uri) -> Response {
    let raw_path = uri.path().trim_start_matches('/');
    let requested = if raw_path.is_empty() {
        "index.html"
    } else {
        raw_path
    };

    // Guard against path traversal and never serve SPA HTML for unknown /api/* routes
    if requested.contains("..") {
        return StatusCode::BAD_REQUEST.into_response();
    }
    if requested == "api" || requested.starts_with("api/") {
        return StatusCode::NOT_FOUND.into_response();
    }

    if let Some(ref dir) = web.web_dir {
        let candidate = dir.join(requested);
        if candidate.is_file() {
            if let Ok(bytes) = tokio::fs::read(&candidate).await {
                return asset_response(requested, bytes);
            }
        }
        // SPA fallback for page routes like /home
        if !requested.contains('.') {
            let index = dir.join("index.html");
            if let Ok(bytes) = tokio::fs::read(&index).await {
                return asset_response("index.html", bytes);
            }
        }
        return StatusCode::NOT_FOUND.into_response();
    }

    if let Some(file) = EmbeddedWebAssets::get(requested) {
        return asset_response(requested, file.data.into_owned());
    }

    if !requested.contains('.') {
        if let Some(index) = EmbeddedWebAssets::get("index.html") {
            return asset_response("index.html", index.data.into_owned());
        }
    }

    StatusCode::NOT_FOUND.into_response()
}

fn asset_response(path: &str, bytes: Vec<u8>) -> Response {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let cache_ctrl = if path == "index.html" {
        "no-cache"
    } else if path.starts_with("fonts/") || path.starts_with("icons/") {
        "public, max-age=86400"
    } else {
        "public, max-age=300"
    };

    let mut resp = bytes.into_response();
    if let Ok(ct) = HeaderValue::from_str(mime.as_ref()) {
        resp.headers_mut().insert(header::CONTENT_TYPE, ct);
    }
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(cache_ctrl));
    resp
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("unboard=info,tower_http=warn")),
        )
        .init();

    let cli = Cli::parse();

    let config_path = resolve_default_config_path(cli.config).unwrap_or_else(|| {
        eprintln!(
            "No config file found. Provide --config <path> or create ~/.config/unboard/config.toml (or ./unboard.toml)"
        );
        std::process::exit(1);
    });

    let live_config = LiveConfig::load(config_path.clone()).unwrap_or_else(|err| {
        eprintln!("Configuration error: {err}");
        std::process::exit(1);
    });

    let initial_cfg = live_config.get().await;
    let host = cli.host.unwrap_or_else(|| initial_cfg.server.host.clone());
    let port = cli.port.unwrap_or(initial_cfg.server.port);

    let widget_ctx = WidgetContext::new().expect("failed to build HTTP client");
    let lock = SettingsLock::new(live_config.base_path());
    let read_items = ReadItemsStore::load(live_config.base_path());
    let icons = Arc::new(IconCache::new(live_config.base_path()));

    let app_state = Arc::new(AppState {
        config: live_config,
        cache: WidgetCache::new(),
        icons,
        widget_ctx,
        lock,
        read_items,
    });

    api::prewarm_widgets(Arc::clone(&app_state));

    let web_state = Arc::new(WebState {
        web_dir: cli.web_dir,
    });

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT, header::AUTHORIZATION]);

    let api_router = Router::new()
        .route("/health", get(api::health))
        .route("/dashboard", get(api::dashboard))
        .route("/widgets", get(api::widgets_batch))
        .route("/widgets/{id}", get(api::widget_data))
        .route("/icon", get(api::get_icon))
        .route("/icons", get(api::get_icons_batch))
        .route("/iconify/search", get(api::search_iconify))
        .route(
            "/read-items",
            get(api::get_read_items).post(api::mark_item_read),
        )
        .route("/reload", post(api::reload))
        .route("/settings/status", get(api::settings_status))
        .route("/settings/unlock", post(api::settings_unlock))
        .route("/settings/lock", post(api::settings_lock))
        .route(
            "/settings/config",
            get(api::settings_get_config).put(api::settings_save_config),
        )
        .route("/settings/override", delete(api::settings_reset_override))
        .route(
            "/settings/password",
            post(api::settings_set_password).delete(api::settings_remove_password),
        )
        .with_state(app_state);

    let app = Router::new()
        .nest("/api", api_router)
        .fallback(get(serve_static).with_state(web_state))
        .layer(cors)
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http());

    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .unwrap_or_else(|err| {
            eprintln!("Invalid bind address {host}:{port}: {err}");
            std::process::exit(1);
        });

    tracing::info!(
        "UnBoard v{} listening on http://{} (config: {})",
        env!("CARGO_PKG_VERSION"),
        addr,
        config_path.display()
    );

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .unwrap_or_else(|err| {
            eprintln!("Failed to bind {addr}: {err}");
            std::process::exit(1);
        });

    axum::serve(listener, app)
        .await
        .expect("server runtime error");
}
