import { buildIconProxyUrl, getCachedIconDataUri, getCurrentIconTone } from '../api.js';
import { el, parseHslTriplet, safeHref } from '../utils.js';

function isHttpUrl(raw) {
  const lower = (raw || '').trim().toLowerCase();
  return lower.startsWith('http://') || lower.startsWith('https://');
}

function createIconNode(rawIcon, initial, tone) {
  const trimmed = (rawIcon || '').trim();
  if (!trimmed) {
    return el('span', { class: 'bookmarks-icon-fallback', text: initial, 'aria-hidden': 'true' });
  }

  const cachedUri = getCachedIconDataUri(trimmed, tone);
  const initialSrc = cachedUri || buildIconProxyUrl(trimmed, tone);
  let triedDirectFallback = Boolean(cachedUri);

  const img = el('img', {
    class: 'bookmarks-icon',
    src: initialSrc,
    alt: '',
    width: 20,
    height: 20,
    decoding: 'async',
    referrerpolicy: 'no-referrer',
    dataset: { iconRef: trimmed, iconInitial: initial },
  });

  img.addEventListener('error', () => {
    // Graceful fallback if connected to an older server without /api/icon
    if (!triedDirectFallback && isHttpUrl(trimmed)) {
      triedDirectFallback = true;
      img.src = trimmed;
      return;
    }
    img.replaceWith(
      el('span', {
        class: 'bookmarks-icon-fallback',
        text: initial,
        'aria-hidden': 'true',
        dataset: { iconRef: trimmed, iconInitial: initial },
      }),
    );
  });

  return img;
}

export function hydrateBookmarkIconsInDom() {
  const tone = getCurrentIconTone();
  for (const node of document.querySelectorAll('[data-icon-ref]')) {
    const ref = node.dataset.iconRef;
    const cachedUri = getCachedIconDataUri(ref, tone);
    if (!cachedUri) continue;
    if (node.tagName === 'IMG') {
      if (node.src !== cachedUri) node.src = cachedUri;
    } else {
      const initial = node.dataset.iconInitial || '?';
      node.replaceWith(createIconNode(ref, initial, tone));
    }
  }
}

export function renderBookmarks(container, widget) {
  const cfg = widget.config || {};
  const groups = Array.isArray(cfg.groups) ? cfg.groups : [];
  const tone = getCurrentIconTone();

  const grid = el('div', { class: 'dynamic-columns list-gap-24 list-with-separator' });

  for (const group of groups) {
    const groupStyle = {};
    if (group.color) {
      const hsl = parseHslTriplet(group.color);
      if (hsl) {
        groupStyle['--bookmarks-group-color'] = `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
      }
    }

    const list = el('ul', { class: 'list list-gap-2' });
    const links = Array.isArray(group.links) ? group.links : [];

    for (const link of links) {
      const sameTab =
        typeof link['same-tab'] === 'boolean' ? link['same-tab'] : Boolean(group['same-tab']);
      const initial = (link.title || '?').trim().charAt(0).toUpperCase() || '?';
      const a = el('a', {
        class: 'bookmarks-link color-highlight size-h4',
        href: safeHref(link.url),
        target: sameTab ? undefined : '_blank',
        rel: 'noreferrer',
        text: link.title,
      });

      const row = el('div', { class: 'flex items-center gap-10' }, [
        el('div', { class: 'bookmarks-icon-container' }, [createIconNode(link.icon, initial, tone)]),
        a,
      ]);

      list.appendChild(el('li', {}, [row]));
    }

    const section = el('div', { class: 'bookmarks-group', styleVars: groupStyle }, [
      group.title
        ? el('h3', { class: 'bookmarks-group-title size-h3 margin-bottom-3', text: group.title })
        : null,
      list,
    ]);

    grid.appendChild(section);
  }

  container.replaceChildren(grid);
}
