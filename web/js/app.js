import {
  fetchDashboard,
  fetchHealth,
  fetchSettingsConfig,
  fetchSettingsStatus,
  fetchWidgetData,
  getApiBaseUrl,
  getCachedDashboard,
  getExtensionVersion,
  isExtensionMode,
  lockSettings,
  removeSettingsPassword,
  resetSettingsOverride,
  saveSettingsConfig,
  setApiBaseUrl,
  setSettingsPassword,
  setSettingsToken,
  triggerServerReload,
  unlockSettings,
} from './api.js';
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

// Settings modal elements
const btnSettings = document.getElementById('btn-settings');
const settingsDialog = document.getElementById('settings-dialog');
const btnCloseSettings = document.getElementById('btn-close-settings');
const badgeOverride = document.getElementById('badge-override');
const badgeLocked = document.getElementById('badge-locked');
const settingsTabs = Array.from(document.querySelectorAll('.settings-tab'));

const unlockGate = document.getElementById('settings-unlock-gate');
const unlockForm = document.getElementById('unlock-form');
const unlockPasswordInput = document.getElementById('unlock-password');
const unlockStatusEl = document.getElementById('unlock-status');

const panelConfig = document.getElementById('panel-config');
const configForm = document.getElementById('config-form');
const configSourceHint = document.getElementById('config-source-hint');
const configEditor = document.getElementById('config-editor');
const configStatusEl = document.getElementById('config-status');
const btnResetOverride = document.getElementById('btn-reset-override');
const btnReloadConfig = document.getElementById('btn-reload-config');

const panelSecurity = document.getElementById('panel-security');
const passwordSetForm = document.getElementById('password-set-form');
const currentPasswordGroup = document.getElementById('current-password-group');
const currentPasswordInput = document.getElementById('current-password');
const newPasswordInput = document.getElementById('new-password');
const securityHint = document.getElementById('security-hint');
const securityStatusEl = document.getElementById('security-status');
const btnSetPassword = document.getElementById('btn-set-password');
const btnLockNow = document.getElementById('btn-lock-now');
const removeLockSep = document.getElementById('remove-lock-sep');
const passwordRemoveForm = document.getElementById('password-remove-form');
const removePasswordInput = document.getElementById('remove-password');

const panelConnection = document.getElementById('panel-connection');
const connectionForm = document.getElementById('connection-form');
const apiUrlInput = document.getElementById('api-url-input');
const connectionStatusEl = document.getElementById('connection-status');
const btnTestApi = document.getElementById('btn-test-api');
const btnRefreshAll = document.getElementById('btn-refresh-all');

const FRAMELESS_WIDGETS = new Set(['search']);

let dashboardState = null;
let currentPageSlug = null;
let activeCleanups = [];
let activeWidgets = new Map();
let dismissedMismatchKey = null;

let activeSettingsTab = 'config';
let settingsState = { locked: false, authorized: true, has_override: false };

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
    onAction = () => openSettingsDialog('connection'),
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

async function updateFooterMode() {
  footerModeEl.hidden = true;
}

async function boot({ forceRefresh = false } = {}) {
  await updateFooterMode();

  if (!dashboardState) {
    const cached = await getCachedDashboard();
    if (cached && Array.isArray(cached.pages) && cached.pages.length > 0) {
      dashboardState = cached;
      applyTheme(cached.theme);
      footerVersionEl.textContent = `v${cached.version || '0.1.0'}`;
      renderPage(getRequestedSlug(cached.pages), { forceRefresh: false });
    }
  }

  try {
    const live = await fetchDashboard();
    const layoutChanged =
      !dashboardState || JSON.stringify(dashboardState.pages) !== JSON.stringify(live.pages);
    dashboardState = live;
    applyTheme(live.theme);
    footerVersionEl.textContent = `v${live.version || '0.1.0'}`;
    checkVersionMismatch(live.version);

    if (layoutChanged || forceRefresh) {
      renderPage(getRequestedSlug(live.pages), { forceRefresh });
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

// --- Settings Dialog (with mandatory light-dismiss fallback for browsers without closedby) ---

function setStatus(node, text, kind = '') {
  node.textContent = text;
  node.className = kind ? `settings-status is-${kind}` : 'settings-status';
}

function updateSettingsBadgesAndSecurityUI() {
  badgeOverride.hidden = !settingsState.has_override;
  badgeLocked.hidden = !settingsState.locked;

  btnResetOverride.disabled = !settingsState.has_override;
  configSourceHint.textContent = settingsState.has_override
    ? 'Override active (config.override.toml). Your original config file is untouched.'
    : 'Using original config. Saving writes config.override.toml without editing the original.';

  const isLocked = settingsState.locked;
  currentPasswordGroup.hidden = !isLocked;
  currentPasswordInput.required = isLocked;
  btnSetPassword.textContent = isLocked ? 'Update Password' : 'Enable Lock';
  btnLockNow.hidden = !isLocked;
  removeLockSep.hidden = !isLocked;
  passwordRemoveForm.hidden = !isLocked;
  securityHint.textContent = isLocked
    ? 'Settings lock is active (Argon2id). You can change or remove the password below.'
    : 'Optionally protect settings with an Argon2id-hashed password. The dashboard itself remains readable.';
}

function applyVisibleSettingsTab() {
  const needsUnlock = settingsState.locked && !settingsState.authorized;
  const isProtectedTab = activeSettingsTab === 'config' || activeSettingsTab === 'security';

  for (const tab of settingsTabs) {
    const selected = tab.dataset.tab === activeSettingsTab;
    tab.setAttribute('aria-selected', String(selected));
  }

  unlockGate.hidden = !(needsUnlock && isProtectedTab);
  panelConfig.hidden = activeSettingsTab !== 'config' || needsUnlock;
  panelSecurity.hidden = activeSettingsTab !== 'security' || needsUnlock;
  panelConnection.hidden = activeSettingsTab !== 'connection';
}

async function loadConfigIntoEditor() {
  setStatus(configStatusEl, 'Loading config...', '');
  try {
    const data = await fetchSettingsConfig();
    configEditor.value = data.toml || '';
    settingsState.has_override = Boolean(data.has_override);
    updateSettingsBadgesAndSecurityUI();
    setStatus(configStatusEl, '', '');
  } catch (err) {
    if (err.status === 401) {
      setSettingsToken('');
      settingsState.locked = true;
      settingsState.authorized = false;
      updateSettingsBadgesAndSecurityUI();
      applyVisibleSettingsTab();
      return;
    }
    setStatus(configStatusEl, `Failed to load config: ${err.message}`, 'err');
  }
}

async function syncSettingsState() {
  try {
    const st = await fetchSettingsStatus();
    settingsState = {
      locked: Boolean(st.locked),
      authorized: Boolean(st.authorized),
      has_override: Boolean(st.has_override),
    };
    updateSettingsBadgesAndSecurityUI();
    applyVisibleSettingsTab();

    if (settingsState.authorized && activeSettingsTab === 'config') {
      await loadConfigIntoEditor();
    }
  } catch (err) {
    // If server is unreachable, still allow Connection tab to configure API URL
    settingsState = { locked: false, authorized: true, has_override: false };
    updateSettingsBadgesAndSecurityUI();
    applyVisibleSettingsTab();
    setStatus(configStatusEl, `Cannot reach server: ${err.message}`, 'err');
  }
}

async function openSettingsDialog(initialTab = 'config') {
  activeSettingsTab = initialTab;
  apiUrlInput.value = await getApiBaseUrl();
  setStatus(unlockStatusEl, '', '');
  setStatus(configStatusEl, '', '');
  setStatus(securityStatusEl, '', '');
  setStatus(connectionStatusEl, '', '');
  unlockPasswordInput.value = '';
  currentPasswordInput.value = '';
  newPasswordInput.value = '';
  removePasswordInput.value = '';

  applyVisibleSettingsTab();
  settingsDialog.showModal();
  await syncSettingsState();
}

if (!('closedBy' in HTMLDialogElement.prototype)) {
  settingsDialog.addEventListener('click', (event) => {
    if (event.target !== settingsDialog) return;
    const rect = settingsDialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) {
      settingsDialog.close();
    }
  });
}

btnSettings.addEventListener('click', () => openSettingsDialog('config'));
btnCloseSettings.addEventListener('click', () => settingsDialog.close());

// Tab selection (click + Left/Right arrow keyboard navigation)
for (const tab of settingsTabs) {
  tab.addEventListener('click', async () => {
    activeSettingsTab = tab.dataset.tab;
    applyVisibleSettingsTab();
    if (activeSettingsTab === 'config' && settingsState.authorized) {
      await loadConfigIntoEditor();
    }
  });

  tab.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    ev.preventDefault();
    const idx = settingsTabs.indexOf(tab);
    const nextIdx =
      ev.key === 'ArrowRight'
        ? (idx + 1) % settingsTabs.length
        : (idx - 1 + settingsTabs.length) % settingsTabs.length;
    settingsTabs[nextIdx].focus();
    settingsTabs[nextIdx].click();
  });
}

// Accessible Show/Hide password toggles
for (const toggleBtn of document.querySelectorAll('[data-toggle-password]')) {
  toggleBtn.addEventListener('click', () => {
    const target = document.getElementById(toggleBtn.dataset.togglePassword);
    if (!target) return;
    const showing = target.type === 'text';
    target.type = showing ? 'password' : 'text';
    toggleBtn.setAttribute('aria-pressed', String(!showing));
    toggleBtn.textContent = showing ? 'Show' : 'Hide';
  });
}

// Unlock form
unlockForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const pw = unlockPasswordInput.value;
  if (!pw) return;
  setStatus(unlockStatusEl, 'Unlocking...', '');
  try {
    await unlockSettings(pw);
    unlockPasswordInput.value = '';
    setStatus(unlockStatusEl, '', '');
    settingsState.authorized = true;
    updateSettingsBadgesAndSecurityUI();
    applyVisibleSettingsTab();
    if (activeSettingsTab === 'config') {
      await loadConfigIntoEditor();
    }
  } catch (err) {
    setStatus(unlockStatusEl, err.message, 'err');
  }
});

// Save override config
configForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  setStatus(configStatusEl, 'Validating & saving override...', '');
  try {
    const res = await saveSettingsConfig(configEditor.value);
    settingsState.has_override = true;
    updateSettingsBadgesAndSecurityUI();
    setStatus(
      configStatusEl,
      `Override saved (${res.pages} pages, ${res.widgets} widgets). Original config untouched.`,
      'ok',
    );
    await boot({ forceRefresh: true });
  } catch (err) {
    if (err.status === 401) {
      await syncSettingsState();
      return;
    }
    setStatus(configStatusEl, err.message, 'err');
  }
});

// Reset override back to original config
btnResetOverride.addEventListener('click', async () => {
  setStatus(configStatusEl, 'Resetting to original config...', '');
  try {
    const res = await resetSettingsOverride();
    settingsState.has_override = Boolean(res.has_override);
    configEditor.value = res.toml || '';
    updateSettingsBadgesAndSecurityUI();
    setStatus(configStatusEl, 'Override removed. Restored original config.', 'ok');
    await boot({ forceRefresh: true });
  } catch (err) {
    if (err.status === 401) {
      await syncSettingsState();
      return;
    }
    setStatus(configStatusEl, err.message, 'err');
  }
});

// Reload config from disk
btnReloadConfig.addEventListener('click', async () => {
  setStatus(configStatusEl, 'Reloading...', '');
  try {
    const res = await triggerServerReload();
    settingsState.has_override = Boolean(res.has_override);
    await loadConfigIntoEditor();
    setStatus(configStatusEl, `Reloaded (${res.pages} pages, ${res.widgets} widgets).`, 'ok');
    await boot({ forceRefresh: true });
  } catch (err) {
    if (err.status === 401) {
      await syncSettingsState();
      return;
    }
    setStatus(configStatusEl, err.message, 'err');
  }
});

// Enable or change password lock
passwordSetForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  setStatus(securityStatusEl, 'Hashing password...', '');
  try {
    await setSettingsPassword({
      currentPassword: currentPasswordInput.value,
      newPassword: newPasswordInput.value,
    });
    currentPasswordInput.value = '';
    newPasswordInput.value = '';
    settingsState.locked = true;
    settingsState.authorized = true;
    updateSettingsBadgesAndSecurityUI();
    setStatus(securityStatusEl, 'Settings lock saved (Argon2id).', 'ok');
  } catch (err) {
    setStatus(securityStatusEl, err.message, 'err');
  }
});

// Lock current session immediately
btnLockNow.addEventListener('click', async () => {
  await lockSettings();
  settingsState.authorized = false;
  updateSettingsBadgesAndSecurityUI();
  applyVisibleSettingsTab();
});

// Remove password lock
passwordRemoveForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  setStatus(securityStatusEl, 'Removing lock...', '');
  try {
    await removeSettingsPassword(removePasswordInput.value);
    removePasswordInput.value = '';
    settingsState.locked = false;
    settingsState.authorized = true;
    updateSettingsBadgesAndSecurityUI();
    setStatus(securityStatusEl, 'Settings lock disabled.', 'ok');
  } catch (err) {
    setStatus(securityStatusEl, err.message, 'err');
  }
});

// Connection tab: Test, Refresh, Save
btnTestApi.addEventListener('click', async () => {
  const url = apiUrlInput.value.trim();
  const bridge = globalThis.UNBOARD_EXT_BRIDGE;
  if (bridge && typeof bridge.ensureHostPermission === 'function' && url) {
    const granted = await bridge.ensureHostPermission(url);
    if (!granted) {
      setStatus(connectionStatusEl, 'Host permission was not granted for that address.', 'err');
      return;
    }
  }
  setStatus(connectionStatusEl, 'Testing connection...', '');
  try {
    const info = await fetchHealth(url);
    const extVersion = getExtensionVersion();
    if (isExtensionMode() && extVersion && info.version && extVersion !== info.version) {
      setStatus(
        connectionStatusEl,
        `Connected (${info.latencyMs}ms) — Version mismatch: Extension v${extVersion} vs Server v${info.version}`,
        'warn',
      );
    } else {
      setStatus(connectionStatusEl, `Connected to ${info.name} v${info.version} (${info.latencyMs}ms)`, 'ok');
    }
  } catch (err) {
    setStatus(connectionStatusEl, `Connection failed: ${err.message}`, 'err');
  }
});

btnRefreshAll.addEventListener('click', async () => {
  settingsDialog.close();
  await refreshAllWidgets();
});

connectionForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const url = apiUrlInput.value.trim();
  const bridge = globalThis.UNBOARD_EXT_BRIDGE;
  if (bridge && typeof bridge.ensureHostPermission === 'function' && url) {
    const granted = await bridge.ensureHostPermission(url);
    if (!granted) {
      setStatus(connectionStatusEl, 'Host permission is required for external API addresses.', 'err');
      return;
    }
  }
  await setApiBaseUrl(url);
  setSettingsToken('');
  settingsDialog.close();
  dashboardState = null;
  await boot({ forceRefresh: true });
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

if (globalThis.UNBOARD_EXT_BRIDGE && typeof globalThis.UNBOARD_EXT_BRIDGE.onApiUrlChanged === 'function') {
  globalThis.UNBOARD_EXT_BRIDGE.onApiUrlChanged(async () => {
    dashboardState = null;
    setSettingsToken('');
    await boot({ forceRefresh: true });
  });
}

boot();
