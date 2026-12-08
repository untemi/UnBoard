import { normalizeApiUrl } from './utils.js';

const STORAGE_KEY_API = 'unboard_api_url';
const STORAGE_KEY_CACHE = 'unboard_dashboard_cache';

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

export async function triggerServerReload(baseOverride) {
  const base = baseOverride !== undefined ? normalizeApiUrl(baseOverride) : await getApiBaseUrl();
  const resp = await fetch(buildUrl(base, '/api/reload'), {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    const body = await resp.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${resp.status}`);
  }
  return await resp.json();
}
