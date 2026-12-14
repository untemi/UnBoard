use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde_json::{json, Value};
use tokio::sync::{broadcast, RwLock};
use tokio::task::JoinSet;

use crate::config::{DashboardConfig, WidgetSpec};

const MAX_ICON_BYTES: usize = 512 * 1024;
const MAX_DATA_URI_BYTES: usize = 64 * 1024;
const DISK_TTL_SECS: u64 = 30 * 24 * 60 * 60; // 30 days
const SEARCH_CACHE_TTL: Duration = Duration::from_secs(300);

const MULTICOLOR_ICONIFY_SETS: &[&str] = &[
    "catppuccin",
    "cif",
    "circle-flags",
    "cryptocurrency-color",
    "devicon",
    "emojione",
    "flag",
    "flagpack",
    "flat-color-icons",
    "fluent-emoji",
    "fluent-emoji-flat",
    "logos",
    "noto",
    "openmoji",
    "skill-icons",
    "streamline-emojis",
    "twemoji",
    "unjs",
    "vscode-icons",
];

#[derive(Debug, Clone)]
pub struct CachedIcon {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub data_uri: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedIconTarget {
    pub cache_key: String,
    pub upstream_url: String,
}

type InFlightIconResult = Result<CachedIcon, String>;

struct IconRefreshGuard {
    key: String,
    tx: broadcast::Sender<InFlightIconResult>,
    in_flight: Arc<Mutex<HashMap<String, broadcast::Sender<InFlightIconResult>>>>,
    finished: bool,
}

impl IconRefreshGuard {
    fn finish(mut self, result: InFlightIconResult) {
        self.finished = true;
        if let Ok(mut map) = self.in_flight.lock() {
            map.remove(&self.key);
        }
        let _ = self.tx.send(result);
    }
}

impl Drop for IconRefreshGuard {
    fn drop(&mut self) {
        if !self.finished {
            if let Ok(mut map) = self.in_flight.lock() {
                map.remove(&self.key);
            }
            let _ = self.tx.send(Err("Icon fetch cancelled".to_string()));
        }
    }
}

enum IconLease {
    Leader(IconRefreshGuard),
    Follower(broadcast::Receiver<InFlightIconResult>),
}

pub struct IconCache {
    cache_dir: PathBuf,
    memory: RwLock<HashMap<String, CachedIcon>>,
    in_flight: Arc<Mutex<HashMap<String, broadcast::Sender<InFlightIconResult>>>>,
    search_cache: RwLock<HashMap<String, (Instant, Value)>>,
}

impl IconCache {
    pub fn new(config_base_path: &Path) -> Self {
        let dir = config_base_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));
        Self {
            cache_dir: dir.join("icon-cache"),
            memory: RwLock::new(HashMap::new()),
            in_flight: Arc::new(Mutex::new(HashMap::new())),
            search_cache: RwLock::new(HashMap::new()),
        }
    }

    fn acquire(&self, key: &str) -> IconLease {
        let mut map = self.in_flight.lock().expect("icon in_flight poisoned");
        if let Some(existing) = map.get(key) {
            return IconLease::Follower(existing.subscribe());
        }
        let (tx, _) = broadcast::channel(1);
        map.insert(key.to_string(), tx.clone());
        IconLease::Leader(IconRefreshGuard {
            key: key.to_string(),
            tx,
            in_flight: Arc::clone(&self.in_flight),
            finished: false,
        })
    }

    pub async fn get_or_fetch(
        &self,
        raw_ref: &str,
        tone: &str,
        http: &reqwest::Client,
    ) -> Result<CachedIcon, String> {
        let target = resolve_icon_target(raw_ref, tone)?;

        // Tier 1: In-memory RAM cache (<0.05ms)
        {
            let guard = self.memory.read().await;
            if let Some(hit) = guard.get(&target.cache_key) {
                return Ok(hit.clone());
            }
        }

        // Tier 2: Persistent local disk cache (<0.5ms, survives restarts)
        if let Some(disk_hit) = self.read_from_disk(&target.cache_key).await {
            self.insert_memory(target.cache_key.clone(), disk_hit.clone())
                .await;
            return Ok(disk_hit);
        }

        // Tier 3: Deduplicated upstream fetch
        match self.acquire(&target.cache_key) {
            IconLease::Leader(guard) => {
                let res = self.fetch_upstream(&target, http).await;
                if let Ok(ref icon) = res {
                    self.insert_memory(target.cache_key.clone(), icon.clone())
                        .await;
                    let dir = self.cache_dir.clone();
                    let key = target.cache_key.clone();
                    let bytes = icon.bytes.clone();
                    let ct = icon.content_type.clone();
                    tokio::spawn(async move {
                        let _ = write_to_disk(&dir, &key, &ct, &bytes).await;
                    });
                }
                guard.finish(res.clone());
                res
            }
            IconLease::Follower(mut rx) => match rx.recv().await {
                Ok(res) => res,
                Err(_) => self.fetch_upstream(&target, http).await,
            },
        }
    }

    async fn insert_memory(&self, key: String, icon: CachedIcon) {
        let mut guard = self.memory.write().await;
        if guard.len() > 512 {
            guard.clear();
        }
        guard.insert(key, icon);
    }

    async fn read_from_disk(&self, cache_key: &str) -> Option<CachedIcon> {
        let hash = hash_key_hex(cache_key);
        let bin_path = self.cache_dir.join(format!("{hash}.bin"));
        let meta_path = self.cache_dir.join(format!("{hash}.meta"));

        let meta = tokio::fs::metadata(&bin_path).await.ok()?;
        if let Ok(modified) = meta.modified() {
            if let Ok(age) = SystemTime::now().duration_since(modified) {
                if age.as_secs() > DISK_TTL_SECS {
                    return None;
                }
            }
        }

        let content_type = tokio::fs::read_to_string(&meta_path)
            .await
            .ok()?
            .trim()
            .to_string();
        if content_type.is_empty() {
            return None;
        }
        let bytes = tokio::fs::read(&bin_path).await.ok()?;
        if bytes.is_empty() || bytes.len() > MAX_ICON_BYTES {
            return None;
        }

        let data_uri = build_data_uri(&content_type, &bytes);
        Some(CachedIcon {
            bytes,
            content_type,
            data_uri,
        })
    }

    async fn fetch_upstream(
        &self,
        target: &ResolvedIconTarget,
        http: &reqwest::Client,
    ) -> Result<CachedIcon, String> {
        let resp = http
            .get(&target.upstream_url)
            .header("Accept", "image/svg+xml,image/webp,image/png,image/*;q=0.9,*/*;q=0.5")
            .send()
            .await
            .map_err(|e| format!("Icon request failed: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("Icon upstream returned HTTP {}", resp.status()));
        }

        let header_ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
            .unwrap_or_default();

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read icon bytes: {e}"))?;

        if bytes.is_empty() {
            return Err("Icon upstream returned empty response".to_string());
        }
        if bytes.len() > MAX_ICON_BYTES {
            return Err("Icon exceeds 512 KB limit".to_string());
        }

        let content_type = detect_image_mime(&header_ct, &bytes, &target.upstream_url)
            .ok_or_else(|| format!("Unsupported icon content type: {header_ct}"))?;

        let raw_vec = bytes.to_vec();
        let data_uri = build_data_uri(&content_type, &raw_vec);

        Ok(CachedIcon {
            bytes: raw_vec,
            content_type,
            data_uri,
        })
    }

    pub async fn search_iconify(
        &self,
        query: &str,
        limit: usize,
        prefix: Option<&str>,
        http: &reqwest::Client,
    ) -> Result<Value, String> {
        let cleaned = query.trim();
        if cleaned.is_empty() {
            return Ok(json!({ "icons": [], "total": 0 }));
        }
        let clean_prefix = prefix
            .map(str::trim)
            .filter(|s| !s.is_empty() && is_valid_iconify_part(s));
        let clamped_limit = limit.clamp(1, 48);
        let cache_key = format!(
            "{}|{}|{}",
            cleaned.to_ascii_lowercase(),
            clean_prefix.unwrap_or(""),
            clamped_limit
        );

        {
            let guard = self.search_cache.read().await;
            if let Some((stored_at, val)) = guard.get(&cache_key) {
                if stored_at.elapsed() < SEARCH_CACHE_TTL {
                    return Ok(val.clone());
                }
            }
        }

        let limit_str = clamped_limit.to_string();
        let mut params: Vec<(&str, &str)> =
            vec![("query", cleaned), ("limit", limit_str.as_str())];
        if let Some(p) = clean_prefix {
            params.push(("prefix", p));
        }
        let url = reqwest::Url::parse_with_params("https://api.iconify.design/search", &params)
            .map_err(|e| format!("Invalid Iconify query: {e}"))?;

        let resp = http
            .get(url)
            .header("Accept", "application/json")
            .send()
            .await
            .map_err(|e| format!("Iconify search failed: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("Iconify search returned HTTP {}", resp.status()));
        }

        let raw: Value = resp
            .json()
            .await
            .map_err(|e| format!("Invalid Iconify response: {e}"))?;

        let icons: Vec<String> = raw
            .get("icons")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.as_str().map(ToString::to_string))
                    .collect()
            })
            .unwrap_or_default();

        let total = raw
            .get("total")
            .and_then(|v| v.as_u64())
            .unwrap_or(icons.len() as u64);

        let payload = json!({
            "icons": icons,
            "total": total,
        });

        {
            let mut guard = self.search_cache.write().await;
            if guard.len() > 128 {
                guard.clear();
            }
            guard.insert(cache_key, (Instant::now(), payload.clone()));
        }

        Ok(payload)
    }

    pub async fn collect_dashboard_icons_map(
        self: &Arc<Self>,
        cfg: &DashboardConfig,
        tone: &str,
        http: &reqwest::Client,
    ) -> HashMap<String, String> {
        let refs = collect_configured_icon_refs(cfg);
        if refs.is_empty() {
            return HashMap::new();
        }

        let mut set = JoinSet::new();
        for raw_ref in refs {
            let cache = Arc::clone(self);
            let client = http.clone();
            let t = tone.to_string();
            set.spawn(async move {
                let res = cache.get_or_fetch(&raw_ref, &t, &client).await;
                (raw_ref, res)
            });
        }

        let mut out = HashMap::new();
        while let Some(joined) = set.join_next().await {
            if let Ok((raw_ref, Ok(icon))) = joined {
                if let Some(uri) = icon.data_uri {
                    out.insert(raw_ref, uri);
                }
            }
        }
        out
    }
}

pub fn collect_configured_icon_refs(cfg: &DashboardConfig) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for widget in cfg.widgets_by_id.values() {
        if let WidgetSpec::Bookmarks(spec) = &widget.spec {
            for group in &spec.groups {
                for link in &group.links {
                    if let Some(ref icon) = link.icon {
                        let trimmed = icon.trim();
                        if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                            out.push(trimmed.to_string());
                        }
                    }
                }
            }
        }
    }
    out
}

fn is_valid_iconify_part(part: &str) -> bool {
    !part.is_empty()
        && part.len() <= 64
        && part
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}

fn parse_iconify_pair(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();
    let stripped = if let Some(rest) = trimmed.strip_prefix("iconify:") {
        rest.trim()
    } else {
        // Don't treat URLs as Iconify shorthand
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("http://")
            || lower.starts_with("https://")
            || lower.starts_with("data:")
            || lower.starts_with("javascript:")
            || lower.starts_with("file:")
        {
            return None;
        }
        trimmed
    };

    let (prefix, name) = stripped
        .split_once(':')
        .or_else(|| stripped.split_once('/'))?;

    let prefix = prefix.trim().to_ascii_lowercase();
    let name = name.trim().to_ascii_lowercase();

    if is_valid_iconify_part(&prefix) && is_valid_iconify_part(&name) {
        Some((prefix, name))
    } else {
        None
    }
}

pub fn resolve_icon_target(raw_ref: &str, tone: &str) -> Result<ResolvedIconTarget, String> {
    let trimmed = raw_ref.trim();
    if trimmed.is_empty() {
        return Err("Icon reference is empty".to_string());
    }

    if let Some((prefix, name)) = parse_iconify_pair(trimmed) {
        let is_multicolor = MULTICOLOR_ICONIFY_SETS.contains(&prefix.as_str());
        if is_multicolor {
            let upstream_url = format!("https://api.iconify.design/{prefix}/{name}.svg");
            return Ok(ResolvedIconTarget {
                cache_key: format!("iconify:{prefix}:{name}"),
                upstream_url,
            });
        }
        let norm_tone = if tone.eq_ignore_ascii_case("light") {
            "light"
        } else {
            "dark"
        };
        let color_param = if norm_tone == "light" {
            "%231f2335"
        } else {
            "%23ffffff"
        };
        let upstream_url =
            format!("https://api.iconify.design/{prefix}/{name}.svg?color={color_param}");
        return Ok(ResolvedIconTarget {
            cache_key: format!("iconify:{prefix}:{name}:{norm_tone}"),
            upstream_url,
        });
    }

    let parsed = url::Url::parse(trimmed).map_err(|_| format!("Invalid icon URL: {trimmed}"))?;
    match parsed.scheme() {
        "http" | "https" if parsed.host_str().is_some() => Ok(ResolvedIconTarget {
            cache_key: format!("url:{parsed}"),
            upstream_url: parsed.to_string(),
        }),
        _ => Err("Only http://, https://, or Iconify paths are supported".to_string()),
    }
}

fn detect_image_mime(header_ct: &str, bytes: &[u8], url: &str) -> Option<String> {
    if header_ct.starts_with("image/") {
        return Some(header_ct.to_string());
    }

    // Check magic bytes for common image formats & SVG
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        return Some("image/png".to_string());
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg".to_string());
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif".to_string());
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp".to_string());
    }
    if bytes.starts_with(&[0x00, 0x00, 0x01, 0x00]) {
        return Some("image/x-icon".to_string());
    }
    let head = std::str::from_utf8(&bytes[..bytes.len().min(256)]).unwrap_or("");
    let head_trimmed = head.trim_start();
    if head_trimmed.starts_with("<svg") || (head_trimmed.starts_with("<?xml") && head.contains("<svg")) {
        return Some("image/svg+xml".to_string());
    }

    if url.to_ascii_lowercase().ends_with(".svg") && head.contains("<svg") {
        return Some("image/svg+xml".to_string());
    }

    None
}

async fn write_to_disk(dir: &Path, cache_key: &str, content_type: &str, bytes: &[u8]) -> Result<(), String> {
    tokio::fs::create_dir_all(dir)
        .await
        .map_err(|e| e.to_string())?;
    let hash = hash_key_hex(cache_key);
    let bin_path = dir.join(format!("{hash}.bin"));
    let meta_path = dir.join(format!("{hash}.meta"));
    tokio::fs::write(&meta_path, content_type)
        .await
        .map_err(|e| e.to_string())?;
    tokio::fs::write(&bin_path, bytes)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Deterministic 128-bit FNV-1a-based hex key for cache filenames (zero extra dependencies).
fn hash_key_hex(input: &str) -> String {
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0x84222325cbf29ce4;
    for &b in input.as_bytes() {
        h1 ^= u64::from(b);
        h1 = h1.wrapping_mul(0x100000001b3);
        h2 ^= u64::from(b).wrapping_add(0x9e);
        h2 = h2.wrapping_mul(0x100000001b3).rotate_left(7);
    }
    format!("{h1:016x}{h2:016x}")
}

fn build_data_uri(content_type: &str, bytes: &[u8]) -> Option<String> {
    if bytes.len() > MAX_DATA_URI_BYTES {
        return None;
    }
    Some(format!("data:{content_type};base64,{}", encode_base64(bytes)))
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    let mut chunks = input.chunks_exact(3);
    for chunk in &mut chunks {
        let n = ((chunk[0] as u32) << 16) | ((chunk[1] as u32) << 8) | (chunk[2] as u32);
        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3f) as usize] as char);
        out.push(TABLE[(n & 0x3f) as usize] as char);
    }
    let rem = chunks.remainder();
    match rem.len() {
        1 => {
            let n = (rem[0] as u32) << 16;
            out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
            out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
            out.push('=');
            out.push('=');
        }
        2 => {
            let n = ((rem[0] as u32) << 16) | ((rem[1] as u32) << 8);
            out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
            out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
            out.push(TABLE[((n >> 6) & 0x3f) as usize] as char);
            out.push('=');
        }
        _ => {}
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_iconify_monochrome_and_multicolor_and_urls() {
        let mono_dark = resolve_icon_target("iconify:simple-icons:github", "dark").unwrap();
        assert_eq!(
            mono_dark.upstream_url,
            "https://api.iconify.design/simple-icons/github.svg?color=%23ffffff"
        );
        assert_eq!(mono_dark.cache_key, "iconify:simple-icons:github:dark");

        let mono_light = resolve_icon_target("mdi:home", "light").unwrap();
        assert_eq!(
            mono_light.upstream_url,
            "https://api.iconify.design/mdi/home.svg?color=%231f2335"
        );

        let multi = resolve_icon_target("logos:rust", "dark").unwrap();
        assert_eq!(
            multi.upstream_url,
            "https://api.iconify.design/logos/rust.svg"
        );
        assert_eq!(multi.cache_key, "iconify:logos:rust");

        let url = resolve_icon_target("https://cdn.simpleicons.org/github/ffffff", "dark").unwrap();
        assert_eq!(url.upstream_url, "https://cdn.simpleicons.org/github/ffffff");

        assert!(resolve_icon_target("javascript:alert(1)", "dark").is_err());
        assert!(resolve_icon_target("iconify:../etc/passwd", "dark").is_err());
    }

    #[test]
    fn base64_matches_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[tokio::test]
    async fn disk_cache_roundtrip_serves_svg() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("unboard-icon-test-{unique}"));
        let cfg_path = dir.join("config.toml");

        let cache = IconCache::new(&cfg_path);
        let target = resolve_icon_target("iconify:simple-icons:github", "dark").unwrap();
        let svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>";
        write_to_disk(&cache.cache_dir, &target.cache_key, "image/svg+xml", svg)
            .await
            .unwrap();

        let hit = cache.read_from_disk(&target.cache_key).await.unwrap();
        assert_eq!(hit.content_type, "image/svg+xml");
        assert_eq!(hit.bytes, svg);
        assert!(hit.data_uri.unwrap().starts_with("data:image/svg+xml;base64,"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
