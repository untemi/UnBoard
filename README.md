# UnBoard

UnBoard is a widget dashboard with a Rust server, a vanilla JavaScript frontend styled after Glance, and a Manifest V3 browser extension. You can open the dashboard from the server or replace the browser new tab page with the extension.

## Widgets

- `clock` displays the local date and time along with configured IANA timezones and hour offsets.
- `calendar` renders a monthly grid with a Monday or Sunday week start and a button to jump back to the current month.
- `weather` fetches geocoding and 24-hour forecast data from Open-Meteo and renders a 12-column bar chart with daylight and rain indicators.
- `search` submits queries to a configured URL template, supports bang shortcuts, and focuses when you press `S`.
- `bookmarks` renders grouped links with favicons and letter fallbacks in responsive columns.
- `rss` fetches RSS and Atom feeds in parallel, caches responses per widget, collapses long lists, and preserves `magnet:` links.
- `releases` fetches the latest GitHub releases from the REST API and falls back to each repository's Atom feed when rate-limited.
- `videos` fetches recent uploads from YouTube channel Atom feeds without an API key.

## Configuration and settings

UnBoard reads TOML configuration files. On startup, the server checks these locations in order:

1. The path passed to `--config` or `UNBOARD_CONFIG`
2. `$XDG_CONFIG_HOME/unboard/config.toml`
3. `$HOME/.config/unboard/config.toml`
4. `./unboard.toml`

The server reloads the active file when its modification time changes.

Click the gear button in the top right of the dashboard to open the settings menu. The menu edits theme color profiles, custom palettes, pages, columns, widgets, and the API address. Saving writes a sibling `*.override.toml` file and leaves the original configuration file untouched. You can set an optional Argon2id password lock in the security section. The server writes the hash to `settings.lock` with `0600` permissions, and the dashboard stays readable without a password.

## Quick start

### Run the server

Copy the sample configuration and start the server:

```sh
mkdir -p ~/.config/unboard
cp unboard.example.toml ~/.config/unboard/config.toml
cargo run --release
```

The server listens on `http://127.0.0.1:6868` by default. You can override runtime options with flags or environment variables:

- `--config` or `UNBOARD_CONFIG` sets the TOML configuration file path.
- `--host` or `UNBOARD_HOST` sets the bind address.
- `--port` or `UNBOARD_PORT` sets the bind port.
- `--web-dir` or `UNBOARD_WEB_DIR` serves frontend files from disk instead of embedded assets.

### Load the browser extension

1. Run `./scripts/sync-extension.sh` after changing any file in `web/`.
2. Open `chrome://extensions` in a Chromium browser, enable Developer mode, and select Load unpacked.
3. Choose the `extension/` directory.
4. Open the UnBoard toolbar popup or the top-right settings menu to set the server API address. The default address is `http://127.0.0.1:6868`.

The extension caches the dashboard layout in `chrome.storage.local` for immediate first paint. It also flags when the extension version differs from the server version.

## HTTP API

- `GET /api/health` returns the server status and version.
- `GET /api/dashboard` returns the resolved theme, pages, columns, and widget metadata.
- `GET /api/widgets/{id}` returns live or cached widget data. Append `?refresh=true` to bypass the cache.
- `POST /api/reload` reloads configuration from disk and clears the widget cache.
- `GET /api/settings/status` returns the lock, authorization, and override state.
- `GET /api/settings/config` returns the active structured configuration.
- `PUT /api/settings/config` validates and writes the override configuration file.
- `DELETE /api/settings/override` deletes the override file and restores the original configuration.
- `POST /api/settings/unlock` exchanges the settings password for a bearer session token.
- `POST /api/settings/lock` revokes the current session token.
- `POST /api/settings/password` enables or updates the Argon2id password lock.
- `DELETE /api/settings/password` verifies the current password and disables the lock.

## Releases

Pushing a tag formatted as `vX.Y.Z` that matches `Cargo.toml` and `extension/manifest.json` runs `.github/workflows/release.yml`. The workflow runs the test suite and checks that `extension/app` matches `web/`. It then builds release binaries for Linux x86_64, Linux aarch64, macOS arm64, and Windows x86_64, packages `unboard-extension-vX.Y.Z.zip`, writes `SHA256SUMS.txt`, and publishes a GitHub Release.
