# Changelog

## Unreleased

- The weather widget uses a compact Micro Hourly layout with current temperature, feels-like temperature, daily low/high, condition, wind speed, a 4-slot upcoming hourly forecast (icon, temperature, and rain probability), and the city name in the widget header.
- The weather backend fetches current wind speed (`wind_speed_10m`) and hourly weather codes (`weather_code`) in the existing Open-Meteo request to populate `wind_speed`, `wind_unit`, and `next_hours`.

## v0.4.0

- The weather widget uses a Clock-style layout showing current temperature, a day/night condition icon, feels-like temperature, a daily min/max range bar, peak rain chance, daylight hours, and location.
- Bookmark icons use a three-tier cache combining local client data-URI storage, server memory caching, and a 30-day disk cache in `icon-cache/`. The server pre-warms configured bookmark icons on startup and serves them through `/api/icons` and `/api/icon`.
- Bookmark links accept Iconify paths (`iconify:prefix:name` or `prefix:name`) alongside manual URLs. Each link card in Settings includes a live icon preview, an `Iconify` / `URL` mode switch, and a popup Iconify picker with collection filters backed by `/api/iconify/search`.
- The Settings dialog uses larger high-contrast labels, stepped surface contrast across columns, widgets, groups, and inputs, a 2x2 color swatch grid, and direct labels without helper paragraphs.

## v0.3.0

- The web frontend and browser extension share a single `extension/` directory embedded by the Rust server, removing `web/`, `extension/app/`, `extension/newtab.html`, and `scripts/sync-extension.sh`.
- The server stores read RSS item URLs in `read-items.json` and exposes `/api/read-items` so read state stays synced across the web app and the browser extension.
- Clicking or middle-clicking an RSS entry dims it in both clients, including `magnet:` and proxy links, and caches read state in `chrome.storage.local` or `localStorage`.
- Each RSS widget header includes an auto-hiding eye toggle next to the refresh button that hides read items, re-adjusts `collapse-after` pagination, and persists its state per widget in frontend storage.
- The server uses stale-while-revalidate widget caching with singleflight request deduplication, caches Open-Meteo geocoding lookups in memory, pre-warms server-backed widgets on startup, and exposes a batched `/api/widgets` endpoint.
- The server persists `read-items.json` asynchronously, throttles config modification time checks to once per second, enables `TCP_NODELAY` and connection pooling on upstream HTTP requests, and serves bundled fonts and icons with 24-hour `Cache-Control` headers.
- Both the web frontend and browser extension persist widget data locally and render stored widgets immediately on load without replacing cached content on offline or upstream errors. Failed widget refreshes keep existing data visible and highlight only the widget reload icon in red.
- The frontend lazy-loads `settings.js` on demand, preloads JetBrains Mono, batches extension boot cache reads into one storage call, skips redundant DOM re-renders, applies CSS `contain: layout style` to widget cards, and aligns clock updates to minute boundaries while pausing in hidden tabs.
- Tag releases publish release notes directly from `CHANGELOG.md`.

## v0.2.0

- The top-right bar uses a settings gear button that opens a sidebar settings dialog.
- The settings menu includes visual editors for theme settings, pages, columns, and all eight widget types.
- The theme panel ships with preloaded color profiles for Tokyo Night, Glance Dark, Glance Light, Catppuccin Mocha, Gruvbox Dark, Nord, Dracula, Rosé Pine, Everforest, and Solarized Dark. You can save custom color profiles under `[theme.presets]`.
- Saving from the settings menu writes to a sibling `*.override.toml` file and leaves the original configuration file untouched.
- You can set an optional Argon2id password lock for settings. The server stores the hash in `settings.lock` with `0600` permissions, and the dashboard stays readable without a password.

## v0.1.0

- The Rust Axum server reads TOML configuration from `~/.config/unboard/config.toml` or `./unboard.toml`, reloads on file modification time changes, and caches upstream widget responses per widget.
- UnBoard includes eight widgets: `clock`, `calendar`, `weather`, `search`, `bookmarks`, `rss`, `releases`, and `videos`.
- The zero-build ES module frontend matches Glance's layout and styling, bundles JetBrains Mono, and embeds into the server binary through `rust-embed`.
- The Manifest V3 browser extension overrides the new tab page, caches layout data in `chrome.storage.local`, connects to any configured UnBoard API address, and flags version mismatches between the extension and the server.
- GitHub Actions workflows run tests on pull requests and build Linux, macOS, Windows, and browser extension archives on version tags.
