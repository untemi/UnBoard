import {
  fetchDashboard,
  fetchReadItems,
  fetchWidgetData,
  fetchWidgetsBatch,
  getCachedWidgetData,
  getCurrentIconTone,
  getExtensionVersion,
  getHideReadStorageKey,
  hydrateHideReadWidgets,
  hydrateReadItems,
  invalidateApiBaseUrlCache,
  isExtensionMode,
  isItemRead,
  isWidgetHideRead,
  loadBootCache,
  pruneWidgetDataCache,
  setCachedWidgetData,
  setCachedWidgetDataBatch,
  setSettingsToken,
  setWidgetHideRead,
  syncDashboardIcons,
} from './api.js';
import { applyTheme } from './theme.js';
import { el, svgIcon } from './utils.js';
import { getWidgetRenderer, registerWidget } from './widgets/registry.js';
import { hydrateBookmarkIconsInDom, renderBookmarks } from './widgets/bookmarks.js';
import { renderCalendar } from './widgets/calendar.js';
import { renderClock } from './widgets/clock.js';
import { renderReleases } from './widgets/releases.js';
import { refreshRssVisibility, renderRss } from './widgets/rss.js';
import { renderSearch } from './widgets/search.js';
import { renderVideos } from './widgets/videos.js';
import { renderWeather } from './widgets/weather.js';

registerWidget('clock', renderClock);
registerWidget('calendar', renderCalendar);
registerWidget('weather', renderWeather);
registerWidget('search', renderSearch);
registerWidget('bookmarks', renderBookmarks);
registerWidget('rss', renderRss);
registerWidget('releases', renderReleases);
registerWidget('videos', renderVideos);

const navEl = document.getElementById('page-nav');
const columnsEl = document.getElementById('page-columns');
const headingEl = document.getElementById('page-heading');
const bannerEl = document.getElementById('status-banner');
const footerVersionEl = document.getElementById('footer-version');
const footerModeEl = document.getElementById('footer-mode');

const btnSettings = document.getElementById('btn-settings');
const settingsDialog = document.getElementById('settings-dialog');

const FRAMELESS_WIDGETS = new Set(['search']);

let dashboardState = null;
let lastPagesFingerprint = '';
let currentPageSlug = null;
let activeCleanups = [];
let activeWidgets = new Map();
let dismissedMismatchKey = null;
let dashboardOffline = false;
let settingsControllerPromise = null;

async function openSettings(section = 'theme') {
  if (!settingsControllerPromise) {
    settingsControllerPromise = import('./settings.js').then(({ createSettingsController }) =>
      createSettingsController({
        dialog: settingsDialog,
        onConfigSaved: () => boot({ forceRefresh: true }),
        onApiChanged: () => {
          invalidateApiBaseUrlCache();
          dashboardState = null;
          lastPagesFingerprint = '';
          return boot({ forceRefresh: true });
        },
        onRefreshAll: () => refreshAllWidgets(),
        getLiveTheme: () => dashboardState?.theme || null,
      }),
    );
  }
  const controller = await settingsControllerPromise;
  await controller.open(section);
}

function runCleanups() {
  for (const fn of activeCleanups) {
    try {
      fn();
    } catch {
      // Ignore cleanup errors
    }
  }
  activeCleanups = [];
  activeWidgets.clear();
}

function getRequestedSlug(pages) {
  if (!Array.isArray(pages) || pages.length === 0) return null;
  if (isExtensionMode()) {
    const hashSlug = location.hash.replace(/^#\/?/, '').trim();
    if (hashSlug && pages.some((p) => p.slug === hashSlug)) return hashSlug;
    return pages[0].slug;
  }
  const pathSlug = location.pathname.replace(/^\/+|\/+$/g, '').trim();
  if (pathSlug && pages.some((p) => p.slug === pathSlug)) return pathSlug;
  const hashSlug = location.hash.replace(/^#\/?/, '').trim();
  if (hashSlug && pages.some((p) => p.slug === hashSlug)) return hashSlug;
  return pages[0].slug;
}

function showBanner(
  message,
  {
    variant = 'warn',
    actionLabel = null,
    onAction = () => openSettings('connection'),
    dismissible = false,
    onDismiss = null,
  } = {},
) {
  bannerEl.className = variant === 'warn' ? 'status-banner status-banner-warn' : 'status-banner';
  const actions = [];
  if (actionLabel) {
    actions.push(
      el('button', {
        type: 'button',
        class: 'btn btn-secondary',
        text: actionLabel,
        on: { click: onAction },
      }),
    );
  }
  if (dismissible) {
    actions.push(
      el('button', {
        type: 'button',
        class: 'btn btn-secondary',
        text: 'Dismiss',
        on: {
          click: () => {
            if (typeof onDismiss === 'function') onDismiss();
            hideBanner();
          },
        },
      }),
    );
  }
  bannerEl.replaceChildren(
    el('span', { text: message }),
    el('div', { class: 'flex items-center gap-7 shrink-0' }, actions),
  );
  bannerEl.hidden = false;
}

function hideBanner() {
  bannerEl.className = 'status-banner';
  bannerEl.hidden = true;
  bannerEl.replaceChildren();
}

function checkVersionMismatch(serverVersion) {
  if (!isExtensionMode() || !serverVersion) {
    hideBanner();
    return;
  }
  const extVersion = getExtensionVersion();
  if (!extVersion || extVersion === serverVersion) {
    hideBanner();
    return;
  }
  const key = `${extVersion}:${serverVersion}`;
  if (dismissedMismatchKey === key) return;
  showBanner(`Version mismatch: Extension v${extVersion} differs from Server v${serverVersion}.`, {
    variant: 'warn',
    actionLabel: null,
    dismissible: true,
    onDismiss: () => {
      dismissedMismatchKey = key;
    },
  });
}

function createSkeleton(widgetType) {
  const rows = widgetType === 'weather' ? 4 : 5;
  const widths = ['78%', '55%', '90%', '64%', '82%'];
  const lines = [];
  for (let i = 0; i < rows; i += 1) {
    const line = el('div', { class: 'skeleton-line' });
    line.style.width = widths[i % widths.length];
    lines.push(line);
  }
  return el(
    'div',
    { class: 'widget-skeleton', 'aria-busy': 'true', 'aria-label': 'Loading widget' },
    lines,
  );
}

const ICON_EYE_PATHS = [
  'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0',
  'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
];

const ICON_EYE_OFF_PATHS = [
  'M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49',
  'M14.084 14.158a3 3 0 0 1-4.242-4.242',
  'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143',
  'M2 2l20 20',
];

function updateHideReadButton(btn, widgetTitle, hideRead) {
  if (!btn) return;
  btn.classList.toggle('is-active', hideRead);
  btn.setAttribute('aria-pressed', String(hideRead));
  const label = hideRead
    ? `Show read items in ${widgetTitle}`
    : `Hide read items in ${widgetTitle}`;
  btn.setAttribute('aria-label', label);
  btn.title = label;
  btn.replaceChildren(svgIcon('0 0 24 24', hideRead ? ICON_EYE_OFF_PATHS : ICON_EYE_PATHS, 13));
}

function setRefreshButtonState(refreshBtn, widgetTitle, { spinning = false, error = null } = {}) {
  if (!refreshBtn) return;
  refreshBtn.classList.toggle('is-spinning', spinning);
  const hasError = Boolean(error);
  refreshBtn.classList.toggle('is-error', hasError);
  const label = hasError
    ? `Refresh ${widgetTitle} (failed: ${error})`
    : `Refresh ${widgetTitle}`;
  refreshBtn.setAttribute('aria-label', label);
  refreshBtn.title = label;
}

function shortLocationLabel(location) {
  if (!location || typeof location !== 'string') return '';
  return location.split(',')[0].trim();
}

function renderWidgetPayload(entry, data) {
  const { widget, contentEl } = entry;
  const serialized = JSON.stringify(data);
  if (entry.renderedDataJson === serialized && entry.hasData) {
    return;
  }
  const renderer = getWidgetRenderer(widget.type);
  const cleanup = renderer(contentEl, widget, data);
  if (typeof cleanup === 'function') activeCleanups.push(cleanup);
  if (widget.type === 'weather' && entry.headerMetaEl && !widget.config?.['hide-location']) {
    const loc = data?.location || widget.config?.location || '';
    const shortLoc = shortLocationLabel(loc);
    entry.headerMetaEl.textContent = shortLoc ? `· ${shortLoc}` : '';
    entry.headerMetaEl.title = loc;
    entry.headerMetaEl.hidden = !shortLoc;
  }
  entry.renderedDataJson = serialized;
  entry.hasData = true;
}

function handleWidgetFailure(entry, errMessage) {
  const { widget, contentEl, refreshBtn } = entry;
  setRefreshButtonState(refreshBtn, widget.title, { spinning: false, error: errMessage });
  // Keep previously rendered cached data completely intact.
  // Only replace loading skeletons on a brand-new widget with no stored data yet.
  if (!entry.hasData && contentEl.querySelector('.widget-skeleton')) {
    contentEl.replaceChildren(
      el('p', { class: 'color-subdue size-h5', text: 'Waiting for server…' }),
    );
  }
}

async function hydrateSingleWidget(widgetId, { forceRefresh = false } = {}) {
  const entry = activeWidgets.get(widgetId);
  if (!entry || !entry.widget.needs_fetch) return;

  const { widget, contentEl, refreshBtn } = entry;
  setRefreshButtonState(refreshBtn, widget.title, {
    spinning: true,
    error: refreshBtn?.classList.contains('is-error') ? 'retrying' : null,
  });

  if (!entry.hasData && !contentEl.hasChildNodes()) {
    contentEl.replaceChildren(createSkeleton(widget.type));
  }

  try {
    const res = await fetchWidgetData(widget.id, { refresh: forceRefresh });
    if (res.data !== undefined) {
      renderWidgetPayload(entry, res.data);
      await setCachedWidgetData(widget.id, res.data, res.fetched_at ?? null);
    }

    if (res.error) {
      setRefreshButtonState(refreshBtn, widget.title, { spinning: false, error: res.error });
    } else {
      setRefreshButtonState(refreshBtn, widget.title, { spinning: false, error: null });
      if (dashboardOffline) {
        syncDashboardQuietly();
      }
    }
  } catch (err) {
    handleWidgetFailure(entry, err.message || 'Failed to fetch');
  }
}

async function hydratePageWidgets({ forceRefresh = false } = {}) {
  const serverEntries = [];
  for (const entry of activeWidgets.values()) {
    if (entry.widget.needs_fetch) {
      serverEntries.push(entry);
    }
  }
  if (serverEntries.length === 0) return;

  for (const entry of serverEntries) {
    if (forceRefresh || entry.refreshBtn?.classList.contains('is-error')) {
      setRefreshButtonState(entry.refreshBtn, entry.widget.title, {
        spinning: true,
        error: entry.refreshBtn?.classList.contains('is-error') ? 'retrying' : null,
      });
    }
  }

  const ids = serverEntries.map((e) => e.widget.id);

  try {
    const batch = await fetchWidgetsBatch(ids, { refresh: forceRefresh });
    const cacheUpdates = [];

    for (const entry of serverEntries) {
      // Skip if page changed mid-flight
      if (activeWidgets.get(entry.widget.id) !== entry) continue;

      const res = batch[entry.widget.id];
      if (!res) {
        handleWidgetFailure(entry, 'Missing widget response');
        continue;
      }

      if (res.data !== undefined) {
        renderWidgetPayload(entry, res.data);
        cacheUpdates.push([entry.widget.id, { data: res.data, fetched_at: res.fetched_at ?? null }]);
      }

      if (res.error) {
        handleWidgetFailure(entry, res.error);
      } else {
        setRefreshButtonState(entry.refreshBtn, entry.widget.title, {
          spinning: false,
          error: null,
        });
      }
    }

    if (cacheUpdates.length > 0) {
      await setCachedWidgetDataBatch(cacheUpdates);
    }
  } catch (err) {
    const message = err.message || 'Failed to fetch';
    for (const entry of serverEntries) {
      if (activeWidgets.get(entry.widget.id) !== entry) continue;
      handleWidgetFailure(entry, message);
    }
  }
}

function renderNav(pages, activeSlug) {
  const links = pages.map((page) => {
    const isCurrent = page.slug === activeSlug;
    const href = isExtensionMode() ? `#${page.slug}` : `/${page.slug}`;
    return el('a', {
      class: isCurrent ? 'nav-item nav-item-current' : 'nav-item',
      href,
      text: page.name,
      'aria-current': isCurrent ? 'page' : undefined,
      on: {
        click: (ev) => {
          ev.preventDefault();
          if (page.slug === currentPageSlug) return;
          if (isExtensionMode()) {
            location.hash = `#${page.slug}`;
          } else {
            history.pushState({ slug: page.slug }, '', `/${page.slug}`);
          }
          renderPage(page.slug);
        },
      },
    });
  });
  navEl.replaceChildren(...links);
}

function renderPage(slug, { forceRefresh = false, hydrate = true } = {}) {
  if (!dashboardState || !Array.isArray(dashboardState.pages)) return;
  const page = dashboardState.pages.find((p) => p.slug === slug) || dashboardState.pages[0];
  if (!page) return;

  runCleanups();
  currentPageSlug = page.slug;
  document.title = page.name;
  headingEl.textContent = page.name;
  renderNav(dashboardState.pages, page.slug);

  const colNodes = [];

  for (const col of page.columns || []) {
    const colClass =
      col.size === 'small' ? 'page-column page-column-small' : 'page-column page-column-full';
    const widgetNodes = [];

    for (const widget of col.widgets || []) {
      let refreshBtn = null;
      let hideReadBtn = null;
      let headerMetaEl = null;
      const headerActions = [];

      if (widget.type === 'weather' && !widget.config?.['hide-location']) {
        const rawLoc = widget.config?.location || '';
        const shortLoc = shortLocationLabel(rawLoc);
        headerMetaEl = el('span', {
          class: 'widget-header-meta uppercase text-truncate',
          text: shortLoc ? `· ${shortLoc}` : '',
          title: rawLoc,
          hidden: !shortLoc,
        });
      }

      if (widget.type === 'rss') {
        hideReadBtn = el('button', {
          type: 'button',
          class: 'widget-action-btn widget-hide-read',
        });
        updateHideReadButton(hideReadBtn, widget.title, isWidgetHideRead(widget.id));
        headerActions.push(hideReadBtn);
      }

      if (widget.needs_fetch) {
        refreshBtn = el(
          'button',
          {
            type: 'button',
            class: 'widget-action-btn widget-refresh',
            'aria-label': `Refresh ${widget.title}`,
            title: `Refresh ${widget.title}`,
          },
          [svgIcon('0 0 24 24', ['M21 12a9 9 0 1 1-2.64-6.36L21 8', 'M21 3v5h-5'], 13)],
        );
        headerActions.push(refreshBtn);
      }

      const isFrameless = FRAMELESS_WIDGETS.has(widget.type);
      const contentEl = el('div', {
        class: isFrameless ? 'widget-content widget-content-frameless' : 'widget-content',
      });

      const headerTitle = headerMetaEl
        ? el('div', { class: 'widget-header-title' }, [
            el('h2', { class: 'uppercase shrink-0', text: widget.title }),
            headerMetaEl,
          ])
        : el('h2', { class: 'uppercase', text: widget.title });

      const header = el('div', { class: 'widget-header' }, [
        headerTitle,
        headerActions.length > 0 ? el('div', { class: 'widget-header-actions' }, headerActions) : null,
      ]);

      const section = el(
        'section',
        { class: `widget widget-type-${widget.type}`, dataset: { widgetId: widget.id } },
        [header, contentEl],
      );

      const entry = {
        widget,
        contentEl,
        refreshBtn,
        hideReadBtn,
        headerMetaEl,
        hasData: false,
        renderedDataJson: '',
      };

      if (hideReadBtn) {
        hideReadBtn.addEventListener('click', async () => {
          const next = !isWidgetHideRead(widget.id);
          await setWidgetHideRead(widget.id, next);
          updateHideReadButton(hideReadBtn, widget.title, next);
          refreshRssVisibility(contentEl);
        });
      }

      if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
          hydrateSingleWidget(widget.id, { forceRefresh: true });
        });
      }

      activeWidgets.set(widget.id, entry);
      widgetNodes.push(section);

      if (widget.needs_fetch) {
        const cached = getCachedWidgetData(widget.id);
        if (cached) {
          renderWidgetPayload(entry, cached.data);
        } else {
          contentEl.replaceChildren(createSkeleton(widget.type));
        }
      } else {
        const renderer = getWidgetRenderer(widget.type);
        const cleanup = renderer(contentEl, widget, widget.config);
        if (typeof cleanup === 'function') activeCleanups.push(cleanup);
        entry.hasData = true;
      }
    }

    colNodes.push(el('div', { class: colClass }, widgetNodes));
  }

  columnsEl.replaceChildren(...colNodes);
  if (hydrate) {
    hydratePageWidgets({ forceRefresh });
  }
}

function collectValidWidgetIds(pages) {
  const ids = new Set();
  for (const page of pages || []) {
    for (const col of page.columns || []) {
      for (const w of col.widgets || []) {
        if (w.needs_fetch) ids.add(w.id);
      }
    }
  }
  return ids;
}

function applyReadClassesInDom() {
  for (const li of document.querySelectorAll('[data-rss-url]')) {
    li.classList.toggle('rss-item-read', isItemRead(li.dataset.rssUrl));
  }
  syncAllRssVisibility();
}

function syncAllRssVisibility() {
  for (const entry of activeWidgets.values()) {
    if (entry.widget.type === 'rss') {
      updateHideReadButton(entry.hideReadBtn, entry.widget.title, isWidgetHideRead(entry.widget.id));
      refreshRssVisibility(entry.contentEl);
    }
  }
}

function renderEmptyOfflineState() {
  const settingsBtn = el('button', {
    type: 'button',
    class: 'btn btn-secondary',
    text: 'Open Settings',
    on: { click: () => openSettings('connection') },
  });
  const card = el('div', { class: 'widget-content empty-offline-card' }, [
    el('p', {
      class: 'color-subdue',
      text: 'Unable to reach UnBoard API. Check that the server is running or update the API address in Settings.',
    }),
    el('div', { class: 'margin-top-15' }, [settingsBtn]),
  ]);
  columnsEl.replaceChildren(el('div', { class: 'page-column page-column-full' }, [card]));
}

async function syncDashboardQuietly() {
  try {
    const live = await fetchDashboard();
    dashboardOffline = false;
    hydrateReadItems(live.read_items);
    const nextFingerprint = JSON.stringify(live.pages);
    const layoutChanged = !dashboardState || lastPagesFingerprint !== nextFingerprint;
    dashboardState = live;
    lastPagesFingerprint = nextFingerprint;
    applyTheme(live.theme);
    footerVersionEl.textContent = `v${live.version || '0.4.0'}`;
    checkVersionMismatch(live.version);
    pruneWidgetDataCache(collectValidWidgetIds(live.pages));

    if (layoutChanged) {
      renderPage(getRequestedSlug(live.pages), { forceRefresh: false });
    } else {
      applyReadClassesInDom();
    }
    syncDashboardIcons(getCurrentIconTone())
      .then((updated) => {
        if (updated) hydrateBookmarkIconsInDom();
      })
      .catch(() => {});
  } catch {
    dashboardOffline = true;
  }
}

async function boot({ forceRefresh = false } = {}) {
  footerModeEl.hidden = true;

  let renderedFromCache = false;
  if (!dashboardState) {
    const cached = await loadBootCache();
    if (cached && Array.isArray(cached.pages) && cached.pages.length > 0) {
      dashboardState = cached;
      lastPagesFingerprint = JSON.stringify(cached.pages);
      hydrateReadItems(cached.read_items, { persist: false });
      applyTheme(cached.theme);
      footerVersionEl.textContent = `v${cached.version || '0.4.0'}`;
      // Render immediately with stored widget data and kick off batched widget refresh in parallel with /api/dashboard
      renderPage(getRequestedSlug(cached.pages), { forceRefresh, hydrate: true });
      renderedFromCache = true;
    }
  }

  try {
    const live = await fetchDashboard();
    dashboardOffline = false;
    hydrateReadItems(live.read_items);
    const nextFingerprint = JSON.stringify(live.pages);
    const layoutChanged = !dashboardState || lastPagesFingerprint !== nextFingerprint;
    dashboardState = live;
    lastPagesFingerprint = nextFingerprint;
    applyTheme(live.theme);
    footerVersionEl.textContent = `v${live.version || '0.4.0'}`;
    checkVersionMismatch(live.version);
    pruneWidgetDataCache(collectValidWidgetIds(live.pages));

    if (layoutChanged) {
      renderPage(getRequestedSlug(live.pages), { forceRefresh, hydrate: true });
    } else if (forceRefresh && !renderedFromCache) {
      await hydratePageWidgets({ forceRefresh: true });
    } else {
      applyReadClassesInDom();
    }

    syncDashboardIcons(getCurrentIconTone())
      .then((updated) => {
        if (updated) hydrateBookmarkIconsInDom();
      })
      .catch(() => {});
  } catch (err) {
    dashboardOffline = true;
    if (!dashboardState) {
      renderEmptyOfflineState();
      return;
    }
    // Keep cached dashboard & widget data visible cleanly; only mark reload buttons red
    const message = err.message || 'API unreachable';
    for (const entry of activeWidgets.values()) {
      if (entry.widget.needs_fetch && !entry.refreshBtn?.classList.contains('is-spinning')) {
        handleWidgetFailure(entry, message);
      }
    }
  }
}

async function refreshAllWidgets() {
  await syncDashboardQuietly();
  await hydratePageWidgets({ forceRefresh: true });
}

btnSettings.addEventListener('click', () => {
  openSettings('theme');
});

// Keyboard shortcuts: 's' focuses search, 'Escape' blurs search
document.addEventListener('keydown', (ev) => {
  if (settingsDialog.open) return;
  const active = document.activeElement;
  const inInput =
    active &&
    (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);

  if (ev.key === 'Escape' && active && active.dataset?.unboardSearch === 'true') {
    active.blur();
    return;
  }

  if (!inInput && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === 's') {
    const searchInput = document.querySelector('input[data-unboard-search="true"]');
    if (searchInput) {
      ev.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  }
});

window.addEventListener('popstate', () => {
  if (dashboardState) {
    renderPage(getRequestedSlug(dashboardState.pages));
  }
});

window.addEventListener('hashchange', () => {
  if (isExtensionMode() && dashboardState) {
    renderPage(getRequestedSlug(dashboardState.pages));
  }
});

if (
  globalThis.UNBOARD_EXT_BRIDGE &&
  typeof globalThis.UNBOARD_EXT_BRIDGE.onApiUrlChanged === 'function'
) {
  globalThis.UNBOARD_EXT_BRIDGE.onApiUrlChanged(async () => {
    invalidateApiBaseUrlCache();
    dashboardState = null;
    lastPagesFingerprint = '';
    setSettingsToken('');
    await boot({ forceRefresh: true });
  });
}

if (
  globalThis.UNBOARD_EXT_BRIDGE &&
  typeof globalThis.UNBOARD_EXT_BRIDGE.onReadItemsChanged === 'function'
) {
  globalThis.UNBOARD_EXT_BRIDGE.onReadItemsChanged((items) => {
    hydrateReadItems(items, { persist: false });
    applyReadClassesInDom();
  });
}

if (
  globalThis.UNBOARD_EXT_BRIDGE &&
  typeof globalThis.UNBOARD_EXT_BRIDGE.onHideReadWidgetsChanged === 'function'
) {
  globalThis.UNBOARD_EXT_BRIDGE.onHideReadWidgetsChanged((map) => {
    hydrateHideReadWidgets(map);
    syncAllRssVisibility();
  });
}

window.addEventListener('storage', (ev) => {
  if (ev.key === getHideReadStorageKey()) {
    try {
      hydrateHideReadWidgets(ev.newValue ? JSON.parse(ev.newValue) : {});
      syncAllRssVisibility();
    } catch {
      // Ignore malformed storage payload
    }
  }
});

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  try {
    await fetchReadItems();
    applyReadClassesInDom();
  } catch {
    // Ignore transient offline errors
  }
});

boot();
