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
│   ├── main.rs            # CLI (clap), Axum router, CORS, embedded/disk static serving (embeds extension/)
│   ├── api.rs             # /api/health, /api/dashboard, /api/widgets/{id}, /api/read-items, /api/reload, /api/settings/*
│   ├── auth.rs            # Optional Argon2id settings password lock (settings.lock) & session tokens
│   ├── read_items.rs      # Persisted read RSS item URLs (read-items.json) shared across web and extension
│   ├── config.rs          # TOML config schema, base + *.override.toml support, XDG lookup, mtime hot-reload
│   ├── cache.rs           # In-memory concurrent per-widget TTL cache
│   └── widgets/           # Server-backed widgets (weather, rss, releases, videos)
├── extension/             # Single frontend source of truth (embedded by Rust server AND loaded unpacked as MV3 extension)
│   ├── manifest.json      # MV3 manifest (newtab override -> index.html, popup, storage, localhost host_permissions)
│   ├── index.html         # Unified HTML shell for both web server and extension New Tab
│   ├── ext-bridge.js      # Extension-only chrome.storage bridge (safe no-op when served by web server)
│   ├── popup.{html,css,js}# Toolbar popup for API URL, health check, and version mismatch flag
│   ├── icons/             # Real PNG icons (16, 48, 128) + web favicon
│   ├── fonts/             # Bundled JetBrainsMono-Regular.woff2
│   ├── styles/            # tokens.css (HSL theme & @layer order) + app.css (Glance 1:1 UI)
│   └── js/
│       ├── app.js         # Page routing, progressive widget hydration
│       ├── settings.js    # Noctalia-style sidebar Settings UI (Theme, Pages/Widgets, Connection, Security)
│       ├── api.js         # Unified fetch client (same-origin OR extension bridge) + read RSS sync
│       ├── theme.js       # Applies TOML [theme] HSL tokens to :root
│       ├── utils.js       # Safe DOM builder (no innerHTML), safeHref (http/https/magnet)
│       └── widgets/       # Modular widget registry + per-widget renderers
├── .github/workflows/
│   ├── ci.yml             # Version parity check, JS syntax, cargo test/build
│   └── release.yml        # Tag v*.*.* release build (Linux x64/arm64, macOS arm64, Win x64 + extension zip + CHANGELOG notes)
├── CHANGELOG.md           # Unslopped release notes published verbatim by release.yml
└── unboard.example.toml   # Generic public sample config (never personal data)
```

## Hard Rules

- **NEVER commit personal user configs or data.** `unboard.toml`, `*.override.toml`, `settings.lock`, and `read-items.json` are gitignored; user configs live outside the repo (default `~/.config/unboard/config.toml`). Only generic placeholder data belongs in `unboard.example.toml`.
- **Single frontend source of truth in `extension/`.** Both the Rust server (`rust-embed`, excluding `manifest.json` and `popup.*`) and the MV3 browser extension use `extension/` directly. Do not duplicate frontend files or reintroduce sync scripts.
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

CLI/env overrides: `--host` (`UNBOARD_HOST`), `--port` (`UNBOARD_PORT`, default `6868`), `--web-dir` (`UNBOARD_WEB_DIR` to serve `extension/` live from disk during frontend development). Config changes auto-reload via file mtime check without restarting the server. Edits made via the Settings UI write to a sibling `<stem>.override.toml` file (leaving the original config untouched), and optional settings lock stores an Argon2id PHC hash in `settings.lock` (`0600`).

## Frontend & Extension Guidelines

- **Zero-build, MV3 CSP-compliant**: vanilla ES Modules + modern CSS only. No `node_modules`, no bundlers, no `eval()`, no inline `<script>` or inline event handlers (`onclick`, etc.). Use safe DOM helpers (`el()` in `extension/js/utils.js`) instead of `innerHTML`.
- **Chromium extension typography pitfall**: Chromium injects an unlayered stylesheet (`extension_fonts.css`: `body { font-family: sans-serif; font-size: 75% }`) into `chrome-extension://` pages, which overrides `@layer` rules. Always preserve the unlayered `body { font-family: 'JetBrains Mono', monospace; font-size: var(--font-size-base); }` rule at the bottom of `extension/styles/app.css`.
- **CSS architecture**: maintain `@layer reset, base, theme, components, utilities;` with no global `*` reset, `:root { color-scheme: dark; }` + `:root[data-scheme="light"]`, `container-name: widget` on `.widget-content`, and the `!('closedBy' in HTMLDialogElement.prototype)` backdrop-dismiss fallback on `<dialog closedby="any">`.
- **Extension APIs**: always use `async`/`await` (no `.then()` chains), `chrome.storage.sync` for settings (`apiUrl`), `chrome.storage.local` for cached dashboard layout and local read RSS items, and `chrome.permissions.request()` directly inside user click handlers for non-localhost origins. Keep `ext-bridge.js` guarded by `chrome?.storage?.sync && chrome?.runtime?.id` so it is a safe no-op in direct web server mode.

## Adding a New Widget

1. **Client-only widget** (like `clock`, `calendar`, `search`, `bookmarks`):
   - Add a `WidgetSpec` variant and client config mapping in `src/config.rs`.
   - Create `extension/js/widgets/<name>.js` exporting `render<Name>(container, widget, data)` (optionally returning a cleanup function).
   - Register it via `registerWidget('<name>', render<Name>)` in `extension/js/app.js`.
2. **Server-backed widget** (like `weather`, `rss`, `releases`, `videos`):
   - Same steps as above, plus mark `needs_server_fetch()` and `default_cache_secs()` in `src/config.rs`.
   - Implement `pub async fn fetch(spec, ctx) -> Result<Value, WidgetError>` in `src/widgets/<name>.rs` and wire it in `src/widgets/mod.rs`.

## Development & Verification

```sh
# Run unit tests
cargo test --locked

# Run server with live frontend reload from disk
cargo run -- --web-dir ./extension

# Validate all JS syntax
for f in extension/js/*.js extension/js/widgets/*.js extension/ext-bridge.js extension/popup.js; do
  node --check "$f"
done

# Install locally (embeds extension/ directly into the binary; prefer this over `cargo build --release`)
cargo install --path .
```
