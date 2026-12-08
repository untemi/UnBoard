import { el, safeHref, svgIcon } from '../utils.js';

export function renderSearch(container, widget) {
  const cfg = widget.config || {};
  const engineTemplate = cfg['search-engine'] || 'https://duckduckgo.com/?q={QUERY}';
  const placeholder = cfg.placeholder || 'Type here to search…';
  const newTab = Boolean(cfg['new-tab']);
  const bangs = Array.isArray(cfg.bangs) ? cfg.bangs : [];

  const bangBadge = el('div', { class: 'search-bang' });
  let activeBang = null;

  const input = el('input', {
    class: 'search-input',
    type: 'text',
    name: 'q',
    placeholder,
    autocomplete: 'off',
    'aria-label': widget.title || 'Search',
    dataset: { unboardSearch: 'true' },
  });

  if (cfg.autofocus) {
    queueMicrotask(() => input.focus());
  }

  input.addEventListener('input', () => {
    const val = input.value;
    if (val.startsWith('!') && bangs.length > 0) {
      const spaceIdx = val.indexOf(' ');
      if (spaceIdx > 1) {
        const shortcut = val.slice(0, spaceIdx);
        const found = bangs.find((b) => b.shortcut === shortcut);
        if (found) {
          activeBang = found;
          bangBadge.textContent = found.title;
          input.value = val.slice(spaceIdx + 1);
        }
      }
    }
  });

  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Backspace' && input.value === '' && activeBang) {
      activeBang = null;
      bangBadge.textContent = '';
    }
  });

  const kbd = el('kbd', {
    text: 'S',
    title: 'Press [S] to focus the search input',
    on: {
      click: () => {
        input.focus();
        input.select();
      },
    },
  });

  const iconSvg = svgIcon(
    '0 0 24 24',
    ['m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z'],
    23,
    'search-icon',
  );
  iconSvg.setAttribute('stroke', 'var(--color-text-subdue)');
  iconSvg.setAttribute('stroke-width', '1.5');

  const form = el(
    'form',
    {
      class: 'search widget-content-frame padding-inline-widget flex gap-15 items-center',
      on: {
        submit: (ev) => {
          ev.preventDefault();
          const raw = input.value.trim();
          if (!raw && !activeBang) return;

          let template = activeBang ? activeBang.url : engineTemplate;
          let query = raw;

          if (!activeBang && raw.startsWith('!') && bangs.length > 0) {
            const spaceIdx = raw.indexOf(' ');
            const token = spaceIdx === -1 ? raw : raw.slice(0, spaceIdx);
            const matched = bangs.find((b) => b.shortcut === token);
            if (matched && matched.url) {
              template = matched.url;
              query = spaceIdx === -1 ? '' : raw.slice(spaceIdx + 1).trim();
            }
          }

          const targetUrl = template.includes('{QUERY}')
            ? template.replaceAll('{QUERY}', encodeURIComponent(query))
            : `${template}${encodeURIComponent(query)}`;

          const href = safeHref(targetUrl);
          if (href === '#') return;

          if (newTab) {
            window.open(href, '_blank', 'noopener,noreferrer');
          } else {
            window.location.assign(href);
          }
        },
      },
    },
    [
      el('div', { class: 'search-icon-container' }, [iconSvg]),
      input,
      bangBadge,
      kbd,
    ],
  );

  container.replaceChildren(el('search', {}, [form]));
}
