import { normalizeApiUrl } from './utils.js';

const STORAGE_KEY_API = 'unboard_api_url';
const STORAGE_KEY_CACHE = 'unboard_dashboard_cache';
const STORAGE_KEY_WIDGETS = 'unboard_widget_cache';
const STORAGE_KEY_READ = 'unboard_read_items';
const STORAGE_KEY_HIDE_READ = 'unboard_hide_read_widgets';
const SESSION_KEY_TOKEN = 'unboard_settings_token';
const MAX_LOCAL_READ_ITEMS = 2000;

let memoryToken = '';
let cachedApiBaseUrl = undefined;
let widgetDataCache = Object.create(null);
let widgetCacheLoaded = false;
let batchEndpointSupported = true;
let hideReadWidgetsMap = Object.create(null);
const readItemsSet = new Set();

function getBridge() {
  return globalThis.UNBOARD_EXT_BRIDGE || null;
}

export function isExtensionMode() {
  return (
    Boolean(getBridge()) ||
    location.protocol === 'chrome-extension:' ||
    location.protocol === 'moz-extension:'
  );
}

export function getExtensionVersion() {
  const bridge = getBridge();
  if (bridge && typeof bridge.getExtensionVersion === 'function') {
    return bridge.getExtensionVersion();
  }
  return null;
}

export function getSettingsToken() {
  if (memoryToken) return memoryToken;
  try {
    return sessionStorage.getItem(SESSION_KEY_TOKEN) || '';
  } catch {
    return '';
  }
}

export function setSettingsToken(token) {
  memoryToken = token || '';
  try {
    if (memoryToken) {
      sessionStorage.setItem(SESSION_KEY_TOKEN, memoryToken);
    } else {
      sessionStorage.removeItem(SESSION_KEY_TOKEN);
    }
  } catch {
    // Ignore storage errors
  }
}

export function invalidateApiBaseUrlCache() {
  cachedApiBaseUrl = undefined;
  batchEndpointSupported = true;
}

export async function getApiBaseUrl() {
  if (cachedApiBaseUrl !== undefined) {
    return cachedApiBaseUrl;
  }
  const bridge = getBridge();
  if (bridge && typeof bridge.getApiUrl === 'function') {
    const val = await bridge.getApiUrl();
    cachedApiBaseUrl = normalizeApiUrl(val);
    return cachedApiBaseUrl;
  }
  try {
    cachedApiBaseUrl = normalizeApiUrl(localStorage.getItem(STORAGE_KEY_API) || '');
    return cachedApiBaseUrl;
  } catch {
    cachedApiBaseUrl = '';
    return '';
  }
}

export async function setApiBaseUrl(rawUrl) {
  const normalized = normalizeApiUrl(rawUrl);
  cachedApiBaseUrl = normalized;
  batchEndpointSupported = true;
  const bridge = getBridge();
  if (bridge && typeof bridge.setApiUrl === 'function') {
    await bridge.setApiUrl(normalized);
    return normalized;
  }
  try {
    if (normalized) {
      localStorage.setItem(STORAGE_KEY_API, normalized);
    } else {
      localStorage.removeItem(STORAGE_KEY_API);
    }
  } catch {
    // Ignore storage quota errors
  }
  return normalized;
}

export async function loadBootCache() {
  const bridge = getBridge();
  if (bridge && typeof bridge.getBootCache === 'function') {
    const boot = await bridge.getBootCache();
    widgetDataCache =
      boot.widgets && typeof boot.widgets === 'object' ? { ...boot.widgets } : Object.create(null);
    widgetCacheLoaded = true;
    hydrateReadItems(boot.readItems, { persist: false });
    hydrateHideReadWidgets(boot.hideReadWidgets);
    return boot.dashboard || null;
  }

  let dashboard = null;
  try {
    const rawDash = localStorage.getItem(STORAGE_KEY_CACHE);
    dashboard = rawDash ? JSON.parse(rawDash) : null;
  } catch {
    dashboard = null;
  }

  try {
    const rawWidgets = localStorage.getItem(STORAGE_KEY_WIDGETS);
    const parsed = rawWidgets ? JSON.parse(rawWidgets) : null;
    widgetDataCache = parsed && typeof parsed === 'object' ? { ...parsed } : Object.create(null);
  } catch {
    widgetDataCache = Object.create(null);
  }
  widgetCacheLoaded = true;

  try {
    const rawRead = localStorage.getItem(STORAGE_KEY_READ);
    if (rawRead) {
      hydrateReadItems(JSON.parse(rawRead), { persist: false });
    }
  } catch {
    // Ignore malformed local storage
  }

  try {
    const rawHideRead = localStorage.getItem(STORAGE_KEY_HIDE_READ);
    if (rawHideRead) {
      hydrateHideReadWidgets(JSON.parse(rawHideRead));
    }
  } catch {
    // Ignore malformed local storage
  }

  return dashboard;
}

export async function getCachedDashboard() {
  const bridge = getBridge();
  if (bridge && typeof bridge.getCachedDashboard === 'function') {
    return await bridge.getCachedDashboard();
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CACHE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function setCachedDashboard(payload) {
  const bridge = getBridge();
  if (bridge && typeof bridge.setCachedDashboard === 'function') {
    await bridge.setCachedDashboard(payload);
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY_CACHE, JSON.stringify(payload));
  } catch {
    // Ignore
  }
}

export function getCachedWidgetData(widgetId) {
  const entry = widgetDataCache[widgetId];
  if (!entry || entry.data === undefined) return null;
  return entry;
}

async function persistWidgetDataCache() {
  const bridge = getBridge();
  if (bridge && typeof bridge.setWidgetDataCache === 'function') {
    await bridge.setWidgetDataCache(widgetDataCache);
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY_WIDGETS, JSON.stringify(widgetDataCache));
  } catch {
    // Ignore storage quota errors
  }
}

export async function setCachedWidgetData(widgetId, data, fetchedAt = null) {
  if (!widgetId || data === undefined) return;
  widgetDataCache[widgetId] = { data, fetched_at: fetchedAt };
  await persistWidgetDataCache();
}

export async function setCachedWidgetDataBatch(entries) {
  let changed = false;
  for (const [id, entry] of entries) {
    if (!id || !entry || entry.data === undefined) continue;
    widgetDataCache[id] = { data: entry.data, fetched_at: entry.fetched_at ?? null };
    changed = true;
  }
  if (changed) {
    await persistWidgetDataCache();
  }
}

export async function pruneWidgetDataCache(validIds) {
  if (!widgetCacheLoaded || !validIds) return;
  let removed = false;
  for (const id of Object.keys(widgetDataCache)) {
    if (!validIds.has(id)) {
      delete widgetDataCache[id];
      removed = true;
    }
  }
  if (removed) {
    await persistWidgetDataCache();
  }
}

function buildUrl(base, path) {
  if (!base) return path;
  return `${base}${path}`;
}

function authHeaders(extra = {}) {
  const headers = { Accept: 'application/json', ...extra };
  const token = getSettingsToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function requestJson(path, { method = 'GET', body, baseOverride } = {}) {
  const base = baseOverride !== undefined ? normalizeApiUrl(baseOverride) : await getApiBaseUrl();
  const headers = authHeaders(body !== undefined ? { 'Content-Type': 'application/json' } : {});
  const resp = await fetch(buildUrl(base, path), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(payload.error || `HTTP ${resp.status}`);
    err.status = resp.status;
    throw err;
  }
  return payload;
}

export async function fetchHealth(baseOverride) {
  const base = baseOverride !== undefined ? normalizeApiUrl(baseOverride) : await getApiBaseUrl();
  const started = performance.now();
  const resp = await fetch(buildUrl(base, '/api/health'), {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const json = await resp.json();
  return { ...json, latencyMs: Math.round(performance.now() - started) };
}

export async function fetchDashboard() {
  const base = await getApiBaseUrl();
  const resp = await fetch(buildUrl(base, '/api/dashboard'), {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Failed to load dashboard (HTTP ${resp.status})`);
  }
  const data = await resp.json();
  await setCachedDashboard(data);
  return data;
}

export async function fetchWidgetData(widgetId, { refresh = false } = {}) {
  const base = await getApiBaseUrl();
  const qs = refresh ? '?refresh=true' : '';
  const resp = await fetch(buildUrl(base, `/api/widgets/${encodeURIComponent(widgetId)}${qs}`), {
    headers: { Accept: 'application/json' },
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload.error || `HTTP ${resp.status}`);
  }
  return payload;
}

/**
 * Fetches multiple server-backed widgets in a single HTTP round-trip via
 * GET /api/widgets?ids=... with transparent fallback to individual requests
 * when talking to older UnBoard servers that don't expose /api/widgets.
 */
export async function fetchWidgetsBatch(widgetIds, { refresh = false } = {}) {
  if (!Array.isArray(widgetIds) || widgetIds.length === 0) {
    return {};
  }

  const base = await getApiBaseUrl();
  if (batchEndpointSupported) {
    const params = new URLSearchParams();
    params.set('ids', widgetIds.join(','));
    if (refresh) params.set('refresh', 'true');

    const resp = await fetch(buildUrl(base, `/api/widgets?${params.toString()}`), {
      headers: { Accept: 'application/json' },
    });

    if (resp.status === 404) {
      batchEndpointSupported = false;
    } else {
      const payload = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(payload.error || `HTTP ${resp.status}`);
      }
      return payload.widgets && typeof payload.widgets === 'object' ? payload.widgets : {};
    }
  }

  // Fallback for older servers without /api/widgets batch endpoint
  const entries = await Promise.all(
    widgetIds.map(async (id) => {
      try {
        const res = await fetchWidgetData(id, { refresh });
        return [id, res];
      } catch (err) {
        return [id, { id, stale: true, error: err.message }];
      }
    }),
  );
  return Object.fromEntries(entries);
}

async function persistLocalReadItems() {
  const arr = Array.from(readItemsSet).slice(-MAX_LOCAL_READ_ITEMS);
  const bridge = getBridge();
  if (bridge && typeof bridge.setLocalReadItems === 'function') {
    await bridge.setLocalReadItems(arr);
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY_READ, JSON.stringify(arr));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadLocalReadItems() {
  const bridge = getBridge();
  if (bridge && typeof bridge.getLocalReadItems === 'function') {
    const items = await bridge.getLocalReadItems();
    hydrateReadItems(items, { persist: false });
    return;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_READ);
    if (raw) {
      hydrateReadItems(JSON.parse(raw), { persist: false });
    }
  } catch {
    // Ignore malformed local storage
  }
}

export function hydrateReadItems(urls, { persist = true } = {}) {
  if (!Array.isArray(urls)) return;
  let changed = false;
  for (const u of urls) {
    if (typeof u === 'string' && u.trim()) {
      const trimmed = u.trim();
      if (!readItemsSet.has(trimmed)) {
        readItemsSet.add(trimmed);
        changed = true;
      }
    }
  }
  if (changed && persist) {
    persistLocalReadItems();
  }
}

export function isItemRead(url) {
  if (!url || typeof url !== 'string') return false;
  return readItemsSet.has(url.trim());
}

export function hydrateHideReadWidgets(map) {
  const next = Object.create(null);
  if (map && typeof map === 'object') {
    for (const [id, enabled] of Object.entries(map)) {
      if (enabled) next[id] = true;
    }
  }
  hideReadWidgetsMap = next;
}

export function isWidgetHideRead(widgetId) {
  return Boolean(widgetId && hideReadWidgetsMap[widgetId]);
}

async function persistHideReadWidgets() {
  const plain = { ...hideReadWidgetsMap };
  const bridge = getBridge();
  if (bridge && typeof bridge.setHideReadWidgets === 'function') {
    await bridge.setHideReadWidgets(plain);
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY_HIDE_READ, JSON.stringify(plain));
  } catch {
    // Ignore storage quota errors
  }
}

export async function setWidgetHideRead(widgetId, hidden) {
  if (!widgetId) return false;
  if (hidden) {
    hideReadWidgetsMap[widgetId] = true;
  } else {
    delete hideReadWidgetsMap[widgetId];
  }
  await persistHideReadWidgets();
  return Boolean(hidden);
}

export function getHideReadStorageKey() {
  return STORAGE_KEY_HIDE_READ;
}

export async function fetchReadItems() {
  const res = await requestJson('/api/read-items');
  if (Array.isArray(res.items)) {
    hydrateReadItems(res.items);
  }
  return readItemsSet;
}

export async function markItemRead(url) {
  if (!url || typeof url !== 'string' || url === '#') return;
  const trimmed = url.trim();
  if (!trimmed) return;
  readItemsSet.add(trimmed);
  await persistLocalReadItems();
  try {
    const base = await getApiBaseUrl();
    await fetch(buildUrl(base, '/api/read-items'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ url: trimmed }),
    });
  } catch {
    // Local storage already persisted read state even if server is offline/older
  }
}

export async function triggerServerReload(baseOverride) {
  return await requestJson('/api/reload', { method: 'POST', baseOverride });
}

export async function fetchSettingsStatus() {
  return await requestJson('/api/settings/status');
}

export async function unlockSettings(password) {
  const res = await requestJson('/api/settings/unlock', {
    method: 'POST',
    body: { password },
  });
  if (res.token) setSettingsToken(res.token);
  return res;
}

export async function lockSettings() {
  try {
    await requestJson('/api/settings/lock', { method: 'POST' });
  } finally {
    setSettingsToken('');
  }
}

export async function fetchSettingsConfig() {
  return await requestJson('/api/settings/config');
}

export async function saveSettingsConfig(config) {
  return await requestJson('/api/settings/config', {
    method: 'PUT',
    body: { config },
  });
}

export async function resetSettingsOverride() {
  return await requestJson('/api/settings/override', { method: 'DELETE' });
}

export async function setSettingsPassword({ currentPassword, newPassword }) {
  const res = await requestJson('/api/settings/password', {
    method: 'POST',
    body: {
      current_password: currentPassword || null,
      new_password: newPassword,
    },
  });
  if (res.token) setSettingsToken(res.token);
  return res;
}

export async function removeSettingsPassword(password) {
  const res = await requestJson('/api/settings/password', {
    method: 'DELETE',
    body: { password },
  });
  setSettingsToken('');
  return res;
}
