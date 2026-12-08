# AGENTS.md — UnBoard

Guidance for AI agents and contributors working on **UnBoard**.

## Overview

UnBoard is a fast, lightweight, modular widget-based dashboard built to run in two ways:
1. **Direct Web Server**: a single Rust (`axum`) binary serving both the REST API and an embedded static frontend (`rust-embed`).
2. **Browser Extension (Manifest V3)**: overrides the New Tab page with the exact same frontend, caches layout locally for instant first paint, and connects to any UnBoard API server address.

The default visual design targets **1:1 parity with [Glance](https://github.com/glanceapp/glance)** (typography, HSL theme derivation, spacing, card elevation, and widget micro-interactions).

## Repository Layout

```text
├── src/
│   ├── main.rs            # CLI (clap), Axum router, CORS, embedded/disk static serving
│   ├── api.rs             # /api/health, /api/dashboard, /api/widgets/{id}, /api/reload, /api/settings/*
│   ├── auth.rs            # Optional Argon2id settings password lock (settings.lock) & session tokens
│   ├── config.rs          # TOML config schema, base + *.override.toml support, XDG lookup, mtime hot-reload
│   ├── cache.rs           # In-memory concurrent per-widget TTL cache
│   └── widgets/           # Server-backed widgets (weather, rss, releases, videos)
├── web/
│   ├── index.html         # Web server shell
│   ├── fonts/             # Bundled JetBrainsMono-Regular.woff2
│   ├── styles/            # tokens.css (HSL theme & @layer order) + app.css (Glance 1:1 UI)
│   └── js/
│       ├── app.js         # Page routing, progressive widget hydration
│       ├── settings.js    # Noctalia-style sidebar Settings UI (Theme, Pages/Widgets, Connection, Security)
│       ├── api.js         # Unified fetch client (same-origin OR extension bridge)
│       ├── theme.js       # Applies TOML [theme] HSL tokens to :root
│       ├── utils.js       # Safe DOM builder (no innerHTML), safeHref (http/https/magnet)
│       └── widgets/       # Modular widget registry + per-widget renderers
├── extension/
│   ├── manifest.json      # MV3 manifest (newtab override, popup, storage, localhost host_permissions)
│   ├── newtab.html        # Extension New Tab shell (loads ext-bridge.js + ./app/js/app.js)
│   ├── ext-bridge.js      # chrome.storage + optional host permission bridge + manifest version
│   ├── popup.{html,css,js}# Toolbar popup for API URL, health check, and version mismatch flag
│   ├── icons/             # Real PNG icons (16, 48, 128)
│   └── app/               # Synced copy of web/{styles,js,fonts} — DO NOT edit directly
├── scripts/
│   └── sync-extension.sh  # Syncs web/{styles,js,fonts} into extension/app/
├── .github/workflows/
│   ├── ci.yml             # Version parity check, extension sync check, JS syntax, cargo test/build
│   └── release.yml        # Tag v*.*.* release build (Linux x64/arm64, macOS arm64, Win x64 + extension zip)
└── unboard.example.toml   # Generic public sample config (never personal data)
```

## Hard Rules

- **NEVER commit personal user configs or data.** `unboard.toml` is gitignored; user configs live outside the repo (default `~/.config/unboard/config.toml`). Only generic placeholder data belongs in `unboard.example.toml`.
- **NEVER edit `extension/app/` directly.** Edit files in `web/` and always run `./scripts/sync-extension.sh` afterward. CI enforces `git diff --exit-code extension/app`.
- **NO server auto-updater / update system.** The extension flags version mismatches between `chrome.runtime.getManifest().version` and server `version` (`/api/health`, `/api/dashboard`) for visibility only.
- **Keep `Cargo.toml` and `extension/manifest.json` versions identical.** Both CI and the release workflow enforce exact parity (and release tags `vX.Y.Z` must match `X.Y.Z`).
- **Write unslopped release notes in `CHANGELOG.md` for every release.** Before creating a `vX.Y.Z` tag, add a `## vX.Y.Z` section to `CHANGELOG.md` following the `unslop` rules (concrete facts, complete active sentences, sentence-case headings, straight quotes, no em/en dashes, no filler adjectives, no bold-label-colon restatements, no emojis). `.github/workflows/release.yml` validates and publishes that section directly as the GitHub Release body.
- **Always use git properly** with clean, scoped commits — and **always ask the user to confirm the version is complete before creating or pushing a release tag (`v*.*.*`)**.

## Configuration (TOML)

Default lookup order (`src/config.rs`):
1. `--config <path>` or `UNBOARD_CONFIG`
2. `$XDG_CONFIG_HOME/unboard/config.toml`
3. `$HOME/.config/unboard/config.toml`
4. `./unboard.toml`

CLI/env overrides: `--host` (`UNBOARD_HOST`), `--port` (`UNBOARD_PORT`, default `6868`), `--web-dir` (`UNBOARD_WEB_DIR` to serve `web/` live from disk during frontend development). Config changes auto-reload via file mtime check without restarting the server. Edits made via the Settings UI write to a sibling `<stem>.override.toml` file (leaving the original config untouched), and optional settings lock stores an Argon2id PHC hash in `settings.lock` (`0600`).

## Frontend & Extension Guidelines

- **Zero-build, MV3 CSP-compliant**: vanilla ES Modules + modern CSS only. No `node_modules`, no bundlers, no `eval()`, no inline `<script>` or inline event handlers (`onclick`, etc.). Use safe DOM helpers (`el()` in `web/js/utils.js`) instead of `innerHTML`.
- **Chromium extension typography pitfall**: Chromium injects an unlayered stylesheet (`extension_fonts.css`: `body { font-family: sans-serif; font-size: 75% }`) into `chrome-extension://` pages, which overrides `@layer` rules. Always preserve the unlayered `body { font-family: 'JetBrains Mono', monospace; font-size: var(--font-size-base); }` rule at the bottom of `web/styles/app.css`.
- **CSS architecture**: maintain `@layer reset, base, theme, components, utilities;` with no global `*` reset, `:root { color-scheme: dark; }` + `:root[data-scheme="light"]`, `container-name: widget` on `.widget-content`, and the `!('closedBy' in HTMLDialogElement.prototype)` backdrop-dismiss fallback on `<dialog closedby="any">`.
- **Extension APIs**: always use `async`/`await` (no `.then()` chains), `chrome.storage.sync` for settings (`apiUrl`), `chrome.storage.local` for cached dashboard layout, and `chrome.permissions.request()` directly inside user click handlers for non-localhost origins.

## Adding a New Widget

1. **Client-only widget** (like `clock`, `calendar`, `search`, `bookmarks`):
   - Add a `WidgetSpec` variant and client config mapping in `src/config.rs`.
   - Create `web/js/widgets/<name>.js` exporting `render<Name>(container, widget, data)` (optionally returning a cleanup function).
   - Register it via `registerWidget('<name>', render<Name>)` in `web/js/app.js`.
   - Run `./scripts/sync-extension.sh`.
2. **Server-backed widget** (like `weather`, `rss`, `releases`, `videos`):
   - Same steps as above, plus mark `needs_server_fetch()` and `default_cache_secs()` in `src/config.rs`.
   - Implement `pub async fn fetch(spec, ctx) -> Result<Value, WidgetError>` in `src/widgets/<name>.rs` and wire it in `src/widgets/mod.rs`.

## Development & Verification

```sh
# Run unit tests
cargo test

# Run server with live frontend reload from disk
cargo run -- --web-dir ./web

# Sync web/ into extension/app/ and validate all JS syntax
./scripts/sync-extension.sh
for f in web/js/*.js web/js/widgets/*.js extension/ext-bridge.js extension/popup.js; do
  node --check "$f"
done

# Release build (embeds web/ directly into the binary)
cargo build --release
```
