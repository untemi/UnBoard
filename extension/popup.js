const DEFAULT_API_URL = 'http://127.0.0.1:6868';
const KEY_API_URL = 'apiUrl';
const EXT_VERSION = chrome.runtime.getManifest().version;

const form = document.getElementById('popup-form');
const input = document.getElementById('api-url');
const statusPill = document.getElementById('status-pill');
const messageEl = document.getElementById('message');
const btnTest = document.getElementById('btn-test');
const btnOpenTab = document.getElementById('btn-open-tab');

function normalizeUrl(raw) {
  return (raw || '').trim().replace(/\/+$/, '');
}

function toOriginPattern(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.origin}/*`;
  } catch {
    return null;
  }
}

function setMessage(text, state) {
  messageEl.textContent = text;
  messageEl.className = `message ${state ? `is-${state}` : ''}`;
}

function setPill(text, state) {
  statusPill.textContent = text;
  statusPill.className = `status-pill ${state ? `is-${state}` : ''}`;
}

async function ensurePermission(url) {
  const pattern = toOriginPattern(url);
  if (!pattern) return false;
  try {
    const has = await chrome.permissions.contains({ origins: [pattern] });
    if (has) return true;
    return await chrome.permissions.request({ origins: [pattern] });
  } catch {
    return false;
  }
}

async function checkHealth(url) {
  const started = performance.now();
  const resp = await fetch(`${url}/api/health`, {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  return { ...data, latencyMs: Math.round(performance.now() - started) };
}

function applyHealthResult(info, { verbose = false } = {}) {
  const mismatch = Boolean(info.version && EXT_VERSION && info.version !== EXT_VERSION);
  if (mismatch) {
    setPill('Mismatch', 'warn');
    setMessage(
      `Version mismatch: Extension v${EXT_VERSION} vs Server v${info.version}`,
      'warn',
    );
  } else {
    setPill(`Online · ${info.latencyMs}ms`, 'ok');
    if (verbose) {
      setMessage(`Connected to ${info.name} v${info.version}`, 'ok');
    }
  }
}

async function init() {
  try {
    const stored = await chrome.storage.sync.get({ [KEY_API_URL]: DEFAULT_API_URL });
    const url = normalizeUrl(stored[KEY_API_URL] || DEFAULT_API_URL);
    input.value = url;

    try {
      const info = await checkHealth(url);
      applyHealthResult(info);
    } catch {
      setPill('Offline', 'err');
    }
  } catch (err) {
    setPill('Error', 'err');
    setMessage(err.message, 'err');
  }
}

btnTest.addEventListener('click', async () => {
  const url = normalizeUrl(input.value);
  if (!toOriginPattern(url)) {
    setMessage('Enter a valid http:// or https:// URL.', 'err');
    return;
  }
  const granted = await ensurePermission(url);
  if (!granted) {
    setMessage('Host permission denied.', 'err');
    return;
  }
  setMessage('Testing...', null);
  try {
    const info = await checkHealth(url);
    applyHealthResult(info, { verbose: true });
  } catch (err) {
    setPill('Offline', 'err');
    setMessage(`Cannot connect: ${err.message}`, 'err');
  }
});

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const url = normalizeUrl(input.value);
  if (!toOriginPattern(url)) {
    setMessage('Enter a valid http:// or https:// URL.', 'err');
    return;
  }
  const granted = await ensurePermission(url);
  if (!granted) {
    setMessage('Host permission is required for this address.', 'err');
    return;
  }
  try {
    await chrome.storage.sync.set({ [KEY_API_URL]: url });
    setMessage('Saved! New tabs will use this API.', 'ok');
    try {
      const info = await checkHealth(url);
      applyHealthResult(info);
    } catch {
      setPill('Offline', 'err');
    }
  } catch (err) {
    setMessage(`Failed to save: ${err.message}`, 'err');
  }
});

btnOpenTab.addEventListener('click', async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL('newtab.html') });
  window.close();
});

init();
