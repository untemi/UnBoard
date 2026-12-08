use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct RawConfig {
    #[serde(default)]
    pub server: ServerConfig,
    #[serde(default)]
    pub theme: ThemeConfig,
    #[serde(default)]
    pub pages: Vec<RawPageConfig>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct ServerConfig {
    #[serde(default = "default_host")]
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            host: default_host(),
            port: default_port(),
        }
    }
}

fn default_host() -> String {
    "127.0.0.1".to_string()
}

fn default_port() -> u16 {
    6868
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct ThemePreset {
    #[serde(default = "default_bg_color")]
    pub background_color: String,
    #[serde(default = "default_primary_color")]
    pub primary_color: String,
    #[serde(default = "default_positive_color")]
    pub positive_color: String,
    #[serde(default = "default_negative_color")]
    pub negative_color: String,
    #[serde(default = "default_contrast_multiplier")]
    pub contrast_multiplier: f32,
    #[serde(default = "default_text_sat_multiplier")]
    pub text_saturation_multiplier: f32,
    #[serde(default)]
    pub light: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct ThemeConfig {
    #[serde(default = "default_bg_color")]
    pub background_color: String,
    #[serde(default = "default_primary_color")]
    pub primary_color: String,
    #[serde(default = "default_positive_color")]
    pub positive_color: String,
    #[serde(default = "default_negative_color")]
    pub negative_color: String,
    #[serde(default = "default_contrast_multiplier")]
    pub contrast_multiplier: f32,
    #[serde(default = "default_text_sat_multiplier")]
    pub text_saturation_multiplier: f32,
    #[serde(default)]
    pub light: bool,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub presets: BTreeMap<String, ThemePreset>,
}

impl Default for ThemeConfig {
    fn default() -> Self {
        Self {
            background_color: default_bg_color(),
            primary_color: default_primary_color(),
            positive_color: default_positive_color(),
            negative_color: default_negative_color(),
            contrast_multiplier: default_contrast_multiplier(),
            text_saturation_multiplier: default_text_sat_multiplier(),
            light: false,
            presets: BTreeMap::new(),
        }
    }
}

fn default_bg_color() -> String {
    "235 18 12".to_string()
}

fn default_primary_color() -> String {
    "220 88 72".to_string()
}

fn default_positive_color() -> String {
    "105 72 61".to_string()
}

fn default_negative_color() -> String {
    "348 88 72".to_string()
}

fn default_contrast_multiplier() -> f32 {
    1.1
}

fn default_text_sat_multiplier() -> f32 {
    1.0
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct RawPageConfig {
    pub name: String,
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(default)]
    pub columns: Vec<RawColumnConfig>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct RawColumnConfig {
    #[serde(default = "default_column_size")]
    pub size: ColumnSize,
    #[serde(default)]
    pub widgets: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ColumnSize {
    Small,
    Full,
}

fn default_column_size() -> ColumnSize {
    ColumnSize::Full
}

// --- Typed Widget Specs ---

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct ClockTimezone {
    pub timezone: String,
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct ClockSpec {
    #[serde(default = "default_hour_format")]
    pub hour_format: String,
    #[serde(default)]
    pub timezones: Vec<ClockTimezone>,
}

fn default_hour_format() -> String {
    "24h".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct CalendarSpec {
    #[serde(default = "default_first_day")]
    pub first_day_of_week: String,
}

fn default_first_day() -> String {
    "monday".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct WeatherSpec {
    pub location: String,
    #[serde(default = "default_units")]
    pub units: String,
    #[serde(default = "default_weather_hour_format")]
    pub hour_format: String,
    #[serde(default)]
    pub hide_location: bool,
}

fn default_units() -> String {
    "metric".to_string()
}

fn default_weather_hour_format() -> String {
    "12h".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct SearchBang {
    pub title: String,
    pub shortcut: String,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct SearchSpec {
    #[serde(default = "default_search_engine")]
    pub search_engine: String,
    #[serde(default)]
    pub new_tab: bool,
    #[serde(default)]
    pub autofocus: bool,
    #[serde(default = "default_search_placeholder")]
    pub placeholder: String,
    #[serde(default)]
    pub bangs: Vec<SearchBang>,
}

fn default_search_engine() -> String {
    "https://duckduckgo.com/?q={QUERY}".to_string()
}

fn default_search_placeholder() -> String {
    "Type here to search...".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct BookmarkLink {
    pub title: String,
    pub url: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub same_tab: Option<bool>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct BookmarkGroup {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub same_tab: bool,
    #[serde(default)]
    pub links: Vec<BookmarkLink>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct BookmarksSpec {
    #[serde(default)]
    pub groups: Vec<BookmarkGroup>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct RssFeedConfig {
    pub url: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct RssSpec {
    #[serde(default)]
    pub feeds: Vec<RssFeedConfig>,
    #[serde(default = "default_rss_limit")]
    pub limit: usize,
    #[serde(default = "default_collapse_after")]
    pub collapse_after: usize,
    #[serde(default = "default_rss_style")]
    pub style: String,
    #[serde(default)]
    pub preserve_order: bool,
}

fn default_rss_limit() -> usize {
    15
}

fn default_collapse_after() -> usize {
    5
}

fn default_rss_style() -> String {
    "detailed-list".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct ReleasesSpec {
    #[serde(default)]
    pub repositories: Vec<String>,
    #[serde(default = "default_releases_limit")]
    pub limit: usize,
    #[serde(default = "default_releases_collapse")]
    pub collapse_after: usize,
    #[serde(default)]
    pub token: Option<String>,
    #[serde(default)]
    pub show_source_icon: bool,
}

fn default_releases_limit() -> usize {
    15
}

fn default_releases_collapse() -> usize {
    5
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct VideosSpec {
    #[serde(default)]
    pub channels: Vec<String>,
    #[serde(default = "default_videos_limit")]
    pub limit: usize,
    #[serde(default = "default_videos_collapse_rows")]
    pub collapse_after_rows: usize,
}

fn default_videos_limit() -> usize {
    9
}

fn default_videos_collapse_rows() -> usize {
    2
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum WidgetSpec {
    Clock(ClockSpec),
    Calendar(CalendarSpec),
    Weather(WeatherSpec),
    Search(SearchSpec),
    Bookmarks(BookmarksSpec),
    Rss(RssSpec),
    Releases(ReleasesSpec),
    Videos(VideosSpec),
    Unknown {
        #[serde(rename = "type")]
        widget_type: String,
        raw: serde_json::Value,
    },
}

impl WidgetSpec {
    pub fn widget_type(&self) -> &str {
        match self {
            WidgetSpec::Clock(_) => "clock",
            WidgetSpec::Calendar(_) => "calendar",
            WidgetSpec::Weather(_) => "weather",
            WidgetSpec::Search(_) => "search",
            WidgetSpec::Bookmarks(_) => "bookmarks",
            WidgetSpec::Rss(_) => "rss",
            WidgetSpec::Releases(_) => "releases",
            WidgetSpec::Videos(_) => "videos",
            WidgetSpec::Unknown { widget_type, .. } => widget_type.as_str(),
        }
    }

    pub fn default_title(&self) -> &str {
        match self {
            WidgetSpec::Clock(_) => "Clock",
            WidgetSpec::Calendar(_) => "Calendar",
            WidgetSpec::Weather(_) => "Weather",
            WidgetSpec::Search(_) => "Search",
            WidgetSpec::Bookmarks(_) => "Bookmarks",
            WidgetSpec::Rss(_) => "RSS",
            WidgetSpec::Releases(_) => "Releases",
            WidgetSpec::Videos(_) => "Videos",
            WidgetSpec::Unknown { widget_type, .. } => widget_type.as_str(),
        }
    }

    pub fn needs_server_fetch(&self) -> bool {
        matches!(
            self,
            WidgetSpec::Weather(_)
                | WidgetSpec::Rss(_)
                | WidgetSpec::Releases(_)
                | WidgetSpec::Videos(_)
        )
    }

    pub fn default_cache_secs(&self) -> u64 {
        match self {
            WidgetSpec::Weather(_) => 15 * 60,
            WidgetSpec::Rss(_) => 15 * 60,
            WidgetSpec::Releases(_) => 30 * 60,
            WidgetSpec::Videos(_) => 30 * 60,
            _ => 0,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ResolvedWidget {
    pub id: String,
    #[serde(rename = "type")]
    pub widget_type: String,
    pub title: String,
    pub cache_secs: u64,
    pub needs_fetch: bool,
    pub config: serde_json::Value,
    #[serde(skip_serializing)]
    pub spec: WidgetSpec,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResolvedColumn {
    pub size: ColumnSize,
    pub widgets: Vec<ResolvedWidget>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResolvedPage {
    pub name: String,
    pub slug: String,
    pub columns: Vec<ResolvedColumn>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DashboardConfig {
    #[serde(skip_serializing)]
    pub server: ServerConfig,
    pub theme: ThemeConfig,
    pub pages: Vec<ResolvedPage>,
    #[serde(skip_serializing)]
    pub widgets_by_id: HashMap<String, ResolvedWidget>,
}

pub fn parse_duration_secs(input: &str) -> Option<u64> {
    let s = input.trim().to_ascii_lowercase();
    if s.is_empty() {
        return None;
    }
    if let Ok(secs) = s.parse::<u64>() {
        return Some(secs);
    }
    let (num_str, mult) = if let Some(v) = s.strip_suffix("ms") {
        return v.trim().parse::<u64>().ok().map(|ms| (ms / 1000).max(1));
    } else if let Some(v) = s.strip_suffix('s') {
        (v, 1u64)
    } else if let Some(v) = s.strip_suffix('m') {
        (v, 60u64)
    } else if let Some(v) = s.strip_suffix('h') {
        (v, 3600u64)
    } else if let Some(v) = s.strip_suffix('d') {
        (v, 86400u64)
    } else {
        return None;
    };
    num_str.trim().parse::<u64>().ok().map(|n| n.saturating_mul(mult))
}

pub fn slugify(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut last_dash = false;
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
    }
    let trimmed = out.trim_end_matches('-');
    if trimmed.is_empty() {
        "page".to_string()
    } else {
        trimmed.to_string()
    }
}

fn parse_widget(
    raw: serde_json::Value,
    page_slug: &str,
    col_idx: usize,
    widget_idx: usize,
) -> Result<ResolvedWidget, String> {
    let widget_type = raw
        .get("type")
        .and_then(|v| v.as_str())
        .ok_or_else(|| format!("Widget at {page_slug}[{col_idx}][{widget_idx}] missing `type`"))?
        .to_string();

    let title_override = raw
        .get("title")
        .and_then(|v| v.as_str())
        .map(ToString::to_string);

    let cache_override = raw
        .get("cache")
        .and_then(|v| v.as_str())
        .and_then(parse_duration_secs);

    let spec = match widget_type.as_str() {
        "clock" => WidgetSpec::Clock(
            serde_json::from_value(raw.clone()).map_err(|e| format!("clock config: {e}"))?,
        ),
        "calendar" => WidgetSpec::Calendar(
            serde_json::from_value(raw.clone()).map_err(|e| format!("calendar config: {e}"))?,
        ),
        "weather" => WidgetSpec::Weather(
            serde_json::from_value(raw.clone()).map_err(|e| format!("weather config: {e}"))?,
        ),
        "search" => WidgetSpec::Search(
            serde_json::from_value(raw.clone()).map_err(|e| format!("search config: {e}"))?,
        ),
        "bookmarks" => WidgetSpec::Bookmarks(
            serde_json::from_value(raw.clone()).map_err(|e| format!("bookmarks config: {e}"))?,
        ),
        "rss" => WidgetSpec::Rss(
            serde_json::from_value(raw.clone()).map_err(|e| format!("rss config: {e}"))?,
        ),
        "releases" => WidgetSpec::Releases(
            serde_json::from_value(raw.clone()).map_err(|e| format!("releases config: {e}"))?,
        ),
        "videos" => WidgetSpec::Videos(
            serde_json::from_value(raw.clone()).map_err(|e| format!("videos config: {e}"))?,
        ),
        _ => WidgetSpec::Unknown {
            widget_type: widget_type.clone(),
            raw: raw.clone(),
        },
    };

    let title = title_override.unwrap_or_else(|| spec.default_title().to_string());
    let cache_secs = cache_override.unwrap_or_else(|| spec.default_cache_secs());
    let needs_fetch = spec.needs_server_fetch();

    // Build client-safe config payload (strip secrets like GitHub tokens)
    let client_config = match &spec {
        WidgetSpec::Clock(s) => serde_json::to_value(s).unwrap_or_default(),
        WidgetSpec::Calendar(s) => serde_json::to_value(s).unwrap_or_default(),
        WidgetSpec::Weather(s) => serde_json::to_value(s).unwrap_or_default(),
        WidgetSpec::Search(s) => serde_json::to_value(s).unwrap_or_default(),
        WidgetSpec::Bookmarks(s) => serde_json::to_value(s).unwrap_or_default(),
        WidgetSpec::Rss(s) => serde_json::json!({
            "limit": s.limit,
            "collapse-after": s.collapse_after,
            "style": s.style,
        }),
        WidgetSpec::Releases(s) => serde_json::json!({
            "limit": s.limit,
            "collapse-after": s.collapse_after,
            "show-source-icon": s.show_source_icon,
        }),
        WidgetSpec::Videos(s) => serde_json::json!({
            "limit": s.limit,
            "collapse-after-rows": s.collapse_after_rows,
        }),
        WidgetSpec::Unknown { raw, .. } => raw.clone(),
    };

    let id = format!("{page_slug}-c{col_idx}-w{widget_idx}-{widget_type}");

    Ok(ResolvedWidget {
        id,
        widget_type,
        title,
        cache_secs,
        needs_fetch,
        config: client_config,
        spec,
    })
}

pub fn parse_config_str(contents: &str) -> Result<DashboardConfig, String> {
    let raw: RawConfig =
        toml::from_str(contents).map_err(|e| format!("Failed to parse TOML: {e}"))?;

    let mut pages = Vec::with_capacity(raw.pages.len());
    let mut widgets_by_id = HashMap::new();

    for raw_page in raw.pages {
        let slug = raw_page
            .slug
            .unwrap_or_else(|| slugify(&raw_page.name));
        let mut columns = Vec::with_capacity(raw_page.columns.len());

        for (col_idx, raw_col) in raw_page.columns.into_iter().enumerate() {
            let mut widgets = Vec::with_capacity(raw_col.widgets.len());
            for (widget_idx, raw_widget) in raw_col.widgets.into_iter().enumerate() {
                let resolved = parse_widget(raw_widget, &slug, col_idx, widget_idx)?;
                widgets_by_id.insert(resolved.id.clone(), resolved.clone());
                widgets.push(resolved);
            }
            columns.push(ResolvedColumn {
                size: raw_col.size,
                widgets,
            });
        }

        pages.push(ResolvedPage {
            name: raw_page.name,
            slug,
            columns,
        });
    }

    Ok(DashboardConfig {
        server: raw.server,
        theme: raw.theme,
        pages,
        widgets_by_id,
    })
}

pub fn load_config_from_path(path: &Path) -> Result<DashboardConfig, String> {
    let contents = std::fs::read_to_string(path)
        .map_err(|e| format!("Failed to read config {}: {e}", path.display()))?;
    parse_config_str(&contents)
        .map_err(|e| format!("{} ({})", e, path.display()))
}

pub fn override_path_for(base: &Path) -> PathBuf {
    let stem = base
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("config");
    let ext = base
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("toml");
    base.with_file_name(format!("{stem}.override.{ext}"))
}

pub fn resolve_default_config_path(explicit: Option<PathBuf>) -> Option<PathBuf> {
    if let Some(p) = explicit {
        return Some(p);
    }

    let xdg_path = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|v| !v.is_empty())
        .map(|d| PathBuf::from(d).join("unboard/config.toml"));

    let home_path =
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config/unboard/config.toml"));

    let candidates = [xdg_path, home_path, Some(PathBuf::from("unboard.toml"))];
    candidates.into_iter().flatten().find(|p| p.exists())
}

const MTIME_CHECK_INTERVAL: Duration = Duration::from_secs(1);

struct LiveConfigInner {
    cfg: Arc<DashboardConfig>,
    mtimes: (Option<SystemTime>, Option<SystemTime>),
    last_checked: Instant,
}

pub struct LiveConfig {
    base_path: PathBuf,
    override_path: PathBuf,
    inner: RwLock<LiveConfigInner>,
}

impl LiveConfig {
    pub fn load(base_path: PathBuf) -> Result<Self, String> {
        let override_path = override_path_for(&base_path);
        let active_path = if override_path.exists() {
            &override_path
        } else {
            &base_path
        };
        let mtimes = Self::read_mtimes(&base_path, &override_path);
        let cfg = load_config_from_path(active_path)?;
        Ok(Self {
            base_path,
            override_path,
            inner: RwLock::new(LiveConfigInner {
                cfg: Arc::new(cfg),
                mtimes,
                last_checked: Instant::now(),
            }),
        })
    }

    pub fn base_path(&self) -> &Path {
        &self.base_path
    }

    pub fn has_override(&self) -> bool {
        self.override_path.exists()
    }

    pub fn read_active_raw(&self) -> Result<(RawConfig, bool), String> {
        let (text, has_override) = self.read_active_toml()?;
        let raw: RawConfig =
            toml::from_str(&text).map_err(|e| format!("Failed to parse TOML: {e}"))?;
        Ok((raw, has_override))
    }

    pub async fn save_override_raw(&self, mut raw: RawConfig) -> Result<Arc<DashboardConfig>, String> {
        // Preserve base [server] host/port if not explicitly overridden by UI
        if raw.server.host.trim().is_empty() || raw.server.port == 0 {
            if let Ok((base_raw, _)) = self.read_active_raw() {
                raw.server = base_raw.server;
            }
        }
        let pretty = toml::to_string_pretty(&raw)
            .map_err(|e| format!("Failed to serialize TOML: {e}"))?;
        self.save_override(&pretty).await
    }

    pub fn read_active_toml(&self) -> Result<(String, bool), String> {
        if self.override_path.exists() {
            let text = std::fs::read_to_string(&self.override_path)
                .map_err(|e| format!("Failed to read override config: {e}"))?;
            Ok((text, true))
        } else {
            let text = std::fs::read_to_string(&self.base_path)
                .map_err(|e| format!("Failed to read base config: {e}"))?;
            Ok((text, false))
        }
    }

    pub async fn save_override(&self, toml_text: &str) -> Result<Arc<DashboardConfig>, String> {
        // Validate TOML and widget schema BEFORE writing to disk
        let parsed = parse_config_str(toml_text)?;

        if let Some(parent) = self.override_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create config directory: {e}"))?;
            }
        }
        std::fs::write(&self.override_path, toml_text)
            .map_err(|e| format!("Failed to write override config: {e}"))?;

        let mtimes = Self::read_mtimes(&self.base_path, &self.override_path);
        let arc = Arc::new(parsed);
        let mut guard = self.inner.write().await;
        guard.cfg = Arc::clone(&arc);
        guard.mtimes = mtimes;
        guard.last_checked = Instant::now();
        tracing::info!("Saved override config to {}", self.override_path.display());
        Ok(arc)
    }

    pub async fn reset_override(&self) -> Result<Arc<DashboardConfig>, String> {
        if self.override_path.exists() {
            std::fs::remove_file(&self.override_path)
                .map_err(|e| format!("Failed to remove override config: {e}"))?;
        }
        self.force_reload().await
    }

    fn read_mtimes(base: &Path, over: &Path) -> (Option<SystemTime>, Option<SystemTime>) {
        (
            std::fs::metadata(base).and_then(|m| m.modified()).ok(),
            std::fs::metadata(over).and_then(|m| m.modified()).ok(),
        )
    }

    fn active_path(&self) -> &Path {
        if self.override_path.exists() {
            &self.override_path
        } else {
            &self.base_path
        }
    }

    /// Returns the latest config, automatically reloading if base or override mtime changed.
    /// Throttles filesystem stat() checks to at most once per second under burst traffic.
    pub async fn get(&self) -> Arc<DashboardConfig> {
        let now = Instant::now();
        {
            let guard = self.inner.read().await;
            if now.duration_since(guard.last_checked) < MTIME_CHECK_INTERVAL {
                return Arc::clone(&guard.cfg);
            }
        }

        let disk_mtimes = Self::read_mtimes(&self.base_path, &self.override_path);

        let mut guard = self.inner.write().await;
        guard.last_checked = now;
        if guard.mtimes == disk_mtimes {
            return Arc::clone(&guard.cfg);
        }

        let active = self.active_path();
        match load_config_from_path(active) {
            Ok(new_cfg) => {
                tracing::info!("Reloaded config from {}", active.display());
                let arc = Arc::new(new_cfg);
                guard.cfg = Arc::clone(&arc);
                guard.mtimes = disk_mtimes;
                arc
            }
            Err(err) => {
                tracing::warn!("Config reload failed, keeping previous config: {err}");
                guard.mtimes = disk_mtimes;
                Arc::clone(&guard.cfg)
            }
        }
    }

    pub async fn force_reload(&self) -> Result<Arc<DashboardConfig>, String> {
        let disk_mtimes = Self::read_mtimes(&self.base_path, &self.override_path);
        let new_cfg = load_config_from_path(self.active_path())?;
        let arc = Arc::new(new_cfg);
        let mut guard = self.inner.write().await;
        guard.cfg = Arc::clone(&arc);
        guard.mtimes = disk_mtimes;
        guard.last_checked = Instant::now();
        Ok(arc)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_duration_strings() {
        assert_eq!(parse_duration_secs("5m"), Some(300));
        assert_eq!(parse_duration_secs("1h"), Some(3600));
        assert_eq!(parse_duration_secs("30s"), Some(30));
        assert_eq!(parse_duration_secs("2d"), Some(172800));
        assert_eq!(parse_duration_secs("invalid"), None);
    }

    #[test]
    fn slugifies_page_names() {
        assert_eq!(slugify("Home"), "home");
        assert_eq!(slugify("Dev & Tools"), "dev-tools");
        assert_eq!(slugify("  "), "page");
    }

    #[test]
    fn loads_example_config() {
        let cfg =
            load_config_from_path(Path::new("unboard.example.toml")).expect("valid example config");
        assert_eq!(cfg.pages.len(), 1);
        assert_eq!(cfg.pages[0].slug, "home");
        assert_eq!(cfg.pages[0].columns.len(), 3);
        assert_eq!(cfg.widgets_by_id.len(), 8);
    }

    #[tokio::test]
    async fn override_config_leaves_original_untouched() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("unboard-override-test-{unique}"));
        std::fs::create_dir_all(&dir).unwrap();

        let base = dir.join("config.toml");
        let original_toml = std::fs::read_to_string("unboard.example.toml").unwrap();
        std::fs::write(&base, &original_toml).unwrap();

        let live = LiveConfig::load(base.clone()).unwrap();
        assert!(!live.has_override());

        let modified = original_toml.replace("name = \"Home\"", "name = \"Custom\"");
        let updated = live.save_override(&modified).await.unwrap();
        assert!(live.has_override());
        assert_eq!(updated.pages[0].name, "Custom");

        // Original config on disk MUST be completely untouched
        assert_eq!(std::fs::read_to_string(&base).unwrap(), original_toml);

        // Resetting override removes override file and restores original
        let restored = live.reset_override().await.unwrap();
        assert!(!live.has_override());
        assert_eq!(restored.pages[0].name, "Home");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
