import { normalizeApiUrl } from './utils.js';

const STORAGE_KEY_API = 'unboard_api_url';
const STORAGE_KEY_CACHE = 'unboard_dashboard_cache';
const SESSION_KEY_TOKEN = 'unboard_settings_token';

let memoryToken = '';
const readItemsSet = new Set();

function getBridge() {
  return globalThis.UNBOARD_EXT_BRIDGE || null;
}

export function isExtensionMode() {
  return Boolean(getBridge()) || location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:';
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

export async function getApiBaseUrl() {
  const bridge = getBridge();
  if (bridge && typeof bridge.getApiUrl === 'function') {
    const val = await bridge.getApiUrl();
    return normalizeApiUrl(val);
  }
  try {
    return normalizeApiUrl(localStorage.getItem(STORAGE_KEY_API) || '');
  } catch {
    return '';
  }
}

export async function setApiBaseUrl(rawUrl) {
  const normalized = normalizeApiUrl(rawUrl);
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

export function hydrateReadItems(urls) {
  if (!Array.isArray(urls)) return;
  for (const u of urls) {
    if (typeof u === 'string' && u.trim()) {
      readItemsSet.add(u.trim());
    }
  }
}

export function isItemRead(url) {
  if (!url || typeof url !== 'string') return false;
  return readItemsSet.has(url.trim());
}

export async function fetchReadItems() {
  const res = await requestJson('/api/read-items');
  if (Array.isArray(res.items)) {
    readItemsSet.clear();
    hydrateReadItems(res.items);
  }
  return readItemsSet;
}

export async function markItemRead(url) {
  if (!url || typeof url !== 'string' || url === '#') return;
  const trimmed = url.trim();
  if (!trimmed) return;
  readItemsSet.add(trimmed);
  try {
    const base = await getApiBaseUrl();
    await fetch(buildUrl(base, '/api/read-items'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ url: trimmed }),
      keepalive: true,
    });
  } catch {
    // Keep optimistic local read state even if server is briefly unreachable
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
