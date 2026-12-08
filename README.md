# UnBoard

Fast, lightweight, modular widget-based dashboard written in Rust with a zero-dependency modern ESM frontend (1:1 Glance look & feel) and a Manifest V3 browser extension.

## Features

- **TOML configuration** (`~/.config/unboard/config.toml` by default, or `./unboard.toml`) with live auto-reload on file edits.
- **Modular widgets**:
  - `clock` — local date/time + multiple IANA timezones with live relative offsets
  - `calendar` — interactive monthly calendar with Monday/Sunday start and jump-to-today
  - `weather` — Open-Meteo geocoding + 24-hour bar chart with sunrise/sunset daylight gradient and rain indicators
  - `search` — custom search engine (`{QUERY}`), `!bang` support, and `S` keyboard shortcut
  - `bookmarks` — container-aware multi-column bookmark groups with favicons and fallback monograms
  - `rss` — parallel RSS/Atom aggregation with per-widget TTL cache, collapsible lists, and native `magnet:` link support
  - `releases` — GitHub releases via REST API with automatic Atom feed fallback
  - `videos` — YouTube channel Atom feeds (no API key required)
- **Two usage modes**:
  1. **Direct Web Server**: single Rust binary with embedded static assets (`http://127.0.0.1:6868`).
  2. **Browser Extension (MV3)**: overrides New Tab, caches layout locally for instant load, connects to any UnBoard API server address, and flags version mismatches between extension and server.

## Quick Start

### 1. Run the Rust Server

```sh
# Copy the example config to the default XDG location:
mkdir -p ~/.config/unboard
cp unboard.example.toml ~/.config/unboard/config.toml

# Run UnBoard (auto-loads ~/.config/unboard/config.toml or ./unboard.toml)
cargo run --release

# Or specify an explicit config / port:
cargo run --release -- --config ~/.config/unboard/config.toml --port 6868
```

CLI / Environment options:
- `--config` / `UNBOARD_CONFIG`: path to TOML config (default lookup: `$XDG_CONFIG_HOME/unboard/config.toml`, `~/.config/unboard/config.toml`, `./unboard.toml`)
- `--host` / `UNBOARD_HOST`: bind host override
- `--port` / `UNBOARD_PORT`: bind port override
- `--web-dir` / `UNBOARD_WEB_DIR`: serve frontend files live from disk (e.g. `--web-dir ./web`) instead of embedded assets

### 2. Load the Browser Extension

1. Run `./scripts/sync-extension.sh` whenever you modify files in `web/`.
2. Open `chrome://extensions` (Chromium / Brave / Edge / Helium), enable **Developer mode**, and click **Load unpacked**.
3. Select the `extension/` folder.
4. Click the UnBoard toolbar icon (or the 3 dots in the top-right of the New Tab page) to set your UnBoard API address (default `http://127.0.0.1:6868`).

## REST API

- `GET /api/health` — server health and version
- `GET /api/dashboard` — resolved theme, pages, columns, and widget metadata
- `GET /api/widgets/{id}` — live/cached widget payload (`?refresh=true` bypasses cache)
- `POST /api/reload` — force config reload and clear widget cache
- `GET /api/settings/status` — lock, auth, and override status
- `GET / PUT /api/settings/config` — read active TOML or save to `<name>.override.toml` (never modifies original config)
- `DELETE /api/settings/override` — remove override and revert to original config
- `POST /api/settings/unlock`, `POST /api/settings/lock`, `POST / DELETE /api/settings/password` — optional Argon2id password lock (`settings.lock`)

## Releases

Tagging a commit with `vX.Y.Z` (matching `Cargo.toml` and `extension/manifest.json`) triggers `.github/workflows/release.yml`, which verifies tests/sync, builds release binaries for Linux (`x86_64`, `aarch64`), macOS (`arm64`), and Windows (`x86_64`), packages `unboard-extension-vX.Y.Z.zip`, and publishes a GitHub Release with `SHA256SUMS.txt`.
