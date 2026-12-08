import { el, parseHslTriplet, safeHref } from '../utils.js';

function createIcon(link) {
  const initial = (link.title || '?').trim().charAt(0).toUpperCase() || '?';
  if (!link.icon) {
    return el('span', { class: 'bookmarks-icon-fallback', text: initial, 'aria-hidden': 'true' });
  }

  const img = el('img', {
    class: 'bookmarks-icon',
    src: link.icon,
    alt: '',
    width: 20,
    height: 20,
    loading: 'lazy',
    decoding: 'async',
    referrerpolicy: 'no-referrer',
  });

  img.addEventListener('error', () => {
    img.replaceWith(
      el('span', { class: 'bookmarks-icon-fallback', text: initial, 'aria-hidden': 'true' }),
    );
  });

  return img;
}

export function renderBookmarks(container, widget) {
  const cfg = widget.config || {};
  const groups = Array.isArray(cfg.groups) ? cfg.groups : [];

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
      const sameTab = typeof link['same-tab'] === 'boolean' ? link['same-tab'] : Boolean(group['same-tab']);
      const a = el('a', {
        class: 'bookmarks-link color-highlight size-h4',
        href: safeHref(link.url),
        target: sameTab ? undefined : '_blank',
        rel: 'noreferrer',
        text: link.title,
      });

      const row = el('div', { class: 'flex items-center gap-10' }, [
        el('div', { class: 'bookmarks-icon-container' }, [createIcon(link)]),
        a,
      ]);

      list.appendChild(el('li', {}, [row]));
    }

    const section = el('div', { class: 'bookmarks-group', styleVars: groupStyle }, [
      group.title ? el('h3', { class: 'bookmarks-group-title size-h3 margin-bottom-3', text: group.title }) : null,
      list,
    ]);

    grid.appendChild(section);
  }

  container.replaceChildren(grid);
}
