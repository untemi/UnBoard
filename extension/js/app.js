import {
  fetchDashboard,
  fetchReadItems,
  fetchWidgetData,
  getApiBaseUrl,
  getCachedDashboard,
  getExtensionVersion,
  hydrateReadItems,
  isExtensionMode,
  isItemRead,
  loadLocalReadItems,
  setSettingsToken,
} from './api.js';
import { createSettingsController } from './settings.js';
import { applyTheme } from './theme.js';
import { el, svgIcon } from './utils.js';
import { getWidgetRenderer, registerWidget } from './widgets/registry.js';
import { renderBookmarks } from './widgets/bookmarks.js';
import { renderCalendar } from './widgets/calendar.js';
import { renderClock } from './widgets/clock.js';
import { renderReleases } from './widgets/releases.js';
import { renderRss } from './widgets/rss.js';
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
let currentPageSlug = null;
let activeCleanups = [];
let activeWidgets = new Map();
let dismissedMismatchKey = null;

const settings = createSettingsController({
  dialog: settingsDialog,
  onConfigSaved: () => boot({ forceRefresh: true }),
  onApiChanged: () => {
    dashboardState = null;
    return boot({ forceRefresh: true });
  },
  onRefreshAll: () => refreshAllWidgets(),
  getLiveTheme: () => dashboardState?.theme || null,
});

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
    variant = 'error',
    actionLabel = 'Settings',
    onAction = () => settings.open('connection'),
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
  return el('div', { class: 'widget-skeleton', 'aria-busy': 'true', 'aria-label': 'Loading widget' }, lines);
}

async function hydrateWidget(widget, contentEl, refreshBtn, { forceRefresh = false } = {}) {
  const renderer = getWidgetRenderer(widget.type);
  if (!widget.needs_fetch) {
    const cleanup = renderer(contentEl, widget, widget.config);
    if (typeof cleanup === 'function') activeCleanups.push(cleanup);
    return;
  }

  if (refreshBtn) refreshBtn.classList.add('is-spinning');
  if (!contentEl.hasChildNodes() || contentEl.querySelector('.widget-error')) {
    contentEl.replaceChildren(createSkeleton(widget.type));
  }

  try {
    const res = await fetchWidgetData(widget.id, { refresh: forceRefresh });
    const cleanup = renderer(contentEl, widget, res.data);
    if (typeof cleanup === 'function') activeCleanups.push(cleanup);
  } catch (err) {
    const retryBtn = el('button', {
      type: 'button',
      class: 'btn btn-secondary',
      text: 'Retry',
      on: {
        click: () => hydrateWidget(widget, contentEl, refreshBtn, { forceRefresh: true }),
      },
    });
    contentEl.replaceChildren(
      el('div', { class: 'widget-error' }, [
        el('span', { text: `Failed to load ${widget.title}: ${err.message}` }),
        el('div', {}, [retryBtn]),
      ]),
    );
  } finally {
    if (refreshBtn) refreshBtn.classList.remove('is-spinning');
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

function renderPage(slug, { forceRefresh = false } = {}) {
  if (!dashboardState || !Array.isArray(dashboardState.pages)) return;
  const page = dashboardState.pages.find((p) => p.slug === slug) || dashboardState.pages[0];
  if (!page) return;

  runCleanups();
  currentPageSlug = page.slug;
  document.title = page.name;
  headingEl.textContent = page.name;
  renderNav(dashboardState.pages, page.slug);

  const colNodes = [];
  const fetchTasks = [];

  for (const col of page.columns || []) {
    const colClass =
      col.size === 'small' ? 'page-column page-column-small' : 'page-column page-column-full';
    const widgetNodes = [];

    for (const widget of col.widgets || []) {
      let refreshBtn = null;
      if (widget.needs_fetch) {
        refreshBtn = el(
          'button',
          {
            type: 'button',
            class: 'widget-refresh',
            'aria-label': `Refresh ${widget.title}`,
            title: `Refresh ${widget.title}`,
          },
          [svgIcon('0 0 24 24', ['M21 12a9 9 0 1 1-2.64-6.36L21 8', 'M21 3v5h-5'], 13)],
        );
      }

      const isFrameless = FRAMELESS_WIDGETS.has(widget.type);
      const contentEl = el('div', {
        class: isFrameless ? 'widget-content widget-content-frameless' : 'widget-content',
      });

      const header = el('div', { class: 'widget-header' }, [
        el('h2', { class: 'uppercase', text: widget.title }),
        refreshBtn,
      ]);

      const section = el(
        'section',
        { class: `widget widget-type-${widget.type}`, dataset: { widgetId: widget.id } },
        [header, contentEl],
      );

      if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
          hydrateWidget(widget, contentEl, refreshBtn, { forceRefresh: true });
        });
      }

      activeWidgets.set(widget.id, { widget, contentEl, refreshBtn });
      widgetNodes.push(section);

      if (widget.needs_fetch) {
        contentEl.replaceChildren(createSkeleton(widget.type));
        fetchTasks.push(() => hydrateWidget(widget, contentEl, refreshBtn, { forceRefresh }));
      } else {
        hydrateWidget(widget, contentEl, null);
      }
    }

    colNodes.push(el('div', { class: colClass }, widgetNodes));
  }

  columnsEl.replaceChildren(...colNodes);
  Promise.allSettled(fetchTasks.map((fn) => fn()));
}

function applyReadClassesInDom() {
  for (const li of document.querySelectorAll('[data-rss-url]')) {
    li.classList.toggle('rss-item-read', isItemRead(li.dataset.rssUrl));
  }
}

async function boot({ forceRefresh = false } = {}) {
  footerModeEl.hidden = true;
  await loadLocalReadItems();

  if (!dashboardState) {
    const cached = await getCachedDashboard();
    if (cached && Array.isArray(cached.pages) && cached.pages.length > 0) {
      dashboardState = cached;
      hydrateReadItems(cached.read_items);
      applyTheme(cached.theme);
      footerVersionEl.textContent = `v${cached.version || '0.1.0'}`;
      renderPage(getRequestedSlug(cached.pages), { forceRefresh: false });
    }
  }

  try {
    const live = await fetchDashboard();
    hydrateReadItems(live.read_items);
    const layoutChanged =
      !dashboardState || JSON.stringify(dashboardState.pages) !== JSON.stringify(live.pages);
    dashboardState = live;
    applyTheme(live.theme);
    footerVersionEl.textContent = `v${live.version || '0.1.0'}`;
    checkVersionMismatch(live.version);

    if (layoutChanged || forceRefresh) {
      renderPage(getRequestedSlug(live.pages), { forceRefresh });
    } else {
      applyReadClassesInDom();
    }
  } catch (err) {
    const apiBase = await getApiBaseUrl();
    const target = apiBase || location.origin;
    showBanner(`Cannot reach UnBoard API at ${target} (${err.message}).`);
  }
}

async function refreshAllWidgets() {
  await boot({ forceRefresh: true });
  const tasks = [];
  for (const { widget, contentEl, refreshBtn } of activeWidgets.values()) {
    if (widget.needs_fetch) {
      tasks.push(hydrateWidget(widget, contentEl, refreshBtn, { forceRefresh: true }));
    }
  }
  await Promise.allSettled(tasks);
}

btnSettings.addEventListener('click', () => settings.open('theme'));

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

if (globalThis.UNBOARD_EXT_BRIDGE && typeof globalThis.UNBOARD_EXT_BRIDGE.onApiUrlChanged === 'function') {
  globalThis.UNBOARD_EXT_BRIDGE.onApiUrlChanged(async () => {
    dashboardState = null;
    setSettingsToken('');
    await boot({ forceRefresh: true });
  });
}

if (globalThis.UNBOARD_EXT_BRIDGE && typeof globalThis.UNBOARD_EXT_BRIDGE.onReadItemsChanged === 'function') {
  globalThis.UNBOARD_EXT_BRIDGE.onReadItemsChanged((items) => {
    hydrateReadItems(items, { persist: false });
    applyReadClassesInDom();
  });
}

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
