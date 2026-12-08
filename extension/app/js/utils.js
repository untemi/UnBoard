/**
 * Create a DOM element safely without innerHTML.
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null || val === false) continue;
    if (key === 'class') {
      node.className = val;
    } else if (key === 'text') {
      node.textContent = String(val);
    } else if (key === 'dataset' && typeof val === 'object') {
      for (const [dk, dv] of Object.entries(val)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (key === 'styleVars' && typeof val === 'object') {
      for (const [sk, sv] of Object.entries(val)) {
        if (sv !== undefined && sv !== null) node.style.setProperty(sk, String(sv));
      }
    } else if (key === 'on' && typeof val === 'object') {
      for (const [ev, fn] of Object.entries(val)) {
        node.addEventListener(ev, fn);
      }
    } else if (val === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(val));
    }
  }

  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
  return node;
}

/**
 * Create an SVG element safely.
 */
export function svgIcon(viewBox, paths, size = 16, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);

  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

/**
 * Validate URLs allowed in links (supports http, https, and magnet URIs natively).
 */
export function safeHref(raw) {
  if (!raw || typeof raw !== 'string') return '#';
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('magnet:')) {
    return trimmed;
  }
  return '#';
}

/**
 * Glance-style compact relative timestamp (e.g., "17h", "2d", "1mo", "1y").
 */
export function formatRelativeTime(unixSeconds) {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return '';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diff < 60) return 'now';
  const mins = Math.floor(diff / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  const years = Math.floor(days / 365);
  return `${years}y`;
}

/**
 * Parse Glance HSL triplet like "235 18 12" or "235, 18%, 12%".
 */
export function parseHslTriplet(input) {
  if (!input || typeof input !== 'string') return null;
  const parts = input
    .replaceAll(',', ' ')
    .replaceAll('%', '')
    .trim()
    .split(/\s+/)
    .map(Number);
  if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
  return { h: parts[0], s: parts[1], l: parts[2] };
}

/**
 * Normalize an API base URL (trim trailing slashes).
 */
export function normalizeApiUrl(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}
