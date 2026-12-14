import {
  buildIconProxyUrl,
  fetchHealth,
  fetchSettingsConfig,
  fetchSettingsStatus,
  getApiBaseUrl,
  getCachedIconDataUri,
  getCurrentIconTone,
  getExtensionVersion,
  isExtensionMode,
  lockSettings,
  removeSettingsPassword,
  resetSettingsOverride,
  saveSettingsConfig,
  searchIconify,
  setApiBaseUrl,
  setSettingsPassword,
  setSettingsToken,
  triggerServerReload,
  unlockSettings,
} from './api.js';
import { applyTheme } from './theme.js';
import { el, parseHslTriplet, svgIcon } from './utils.js';

const ICONIFY_FILTER_SETS = [
  { id: '', label: 'All' },
  { id: 'simple-icons', label: 'simple-icons' },
  { id: 'mdi', label: 'mdi' },
  { id: 'lucide', label: 'lucide' },
  { id: 'logos', label: 'logos' },
  { id: 'tabler', label: 'tabler' },
];

const POPULAR_ICONIFY_ICONS = [
  'simple-icons:github',
  'simple-icons:youtube',
  'simple-icons:reddit',
  'simple-icons:x',
  'simple-icons:discord',
  'simple-icons:twitch',
  'simple-icons:openai',
  'simple-icons:anthropic',
  'simple-icons:whatsapp',
  'simple-icons:telegram',
  'simple-icons:spotify',
  'simple-icons:steam',
  'simple-icons:archlinux',
  'simple-icons:rust',
  'simple-icons:docker',
  'simple-icons:excalidraw',
  'simple-icons:anilist',
  'simple-icons:obsidian',
  'simple-icons:notion',
  'simple-icons:jellyfin',
  'simple-icons:homeassistant',
  'mdi:home',
  'mdi:server',
  'mdi:folder',
  'lucide:terminal',
  'lucide:globe',
  'lucide:bookmark',
  'logos:rust',
  'logos:docker-icon',
  'tabler:brand-github',
];

function parseIconSource(rawIcon) {
  const trimmed = (rawIcon || '').trim();
  if (!trimmed) return { mode: 'iconify', value: '' };
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    return { mode: 'url', value: trimmed };
  }
  if (lower.startsWith('iconify:')) {
    return { mode: 'iconify', value: trimmed.slice('iconify:'.length).trim().replace('/', ':') };
  }
  if (/^[a-z0-9-_]+[:/][a-z0-9-_]+$/i.test(trimmed)) {
    return { mode: 'iconify', value: trimmed.replace('/', ':').toLowerCase() };
  }
  return { mode: 'url', value: trimmed };
}

function serializeIconSource(mode, rawValue) {
  const trimmed = (rawValue || '').trim();
  if (!trimmed) return '';
  if (mode === 'iconify') {
    const cleaned = trimmed
      .replace(/^iconify:/i, '')
      .trim()
      .replace('/', ':')
      .toLowerCase();
    return cleaned ? `iconify:${cleaned}` : '';
  }
  return trimmed;
}

function renderIconPreviewBox(previewEl, rawIcon, title) {
  const initial = (title || '?').trim().charAt(0).toUpperCase() || '?';
  const trimmed = (rawIcon || '').trim();
  if (!trimmed) {
    previewEl.replaceChildren(
      el('span', { class: 'bookmark-icon-preview-fallback', text: initial, 'aria-hidden': 'true' }),
    );
    return;
  }

  const tone = getCurrentIconTone();
  const cached = getCachedIconDataUri(trimmed, tone);
  const img = el('img', {
    class: 'bookmarks-icon',
    src: cached || buildIconProxyUrl(trimmed, tone),
    alt: '',
    width: 20,
    height: 20,
    decoding: 'async',
    referrerpolicy: 'no-referrer',
  });
  img.addEventListener('error', () => {
    img.replaceWith(
      el('span', { class: 'bookmark-icon-preview-fallback', text: initial, 'aria-hidden': 'true' }),
    );
  });
  previewEl.replaceChildren(img);
}

const BUILTIN_THEME_PROFILES = [
  {
    name: 'Tokyo Night',
    'background-color': '235 18 12',
    'primary-color': '220 88 72',
    'positive-color': '105 72 61',
    'negative-color': '348 88 72',
    'contrast-multiplier': 1.1,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
  {
    name: 'Glance Dark',
    'background-color': '240 8 9',
    'primary-color': '43 50 70',
    'positive-color': '43 50 70',
    'negative-color': '0 70 70',
    'contrast-multiplier': 1.0,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
  {
    name: 'Glance Light',
    'background-color': '240 13 95',
    'primary-color': '230 100 30',
    'positive-color': '140 60 35',
    'negative-color': '0 70 50',
    'contrast-multiplier': 1.0,
    'text-saturation-multiplier': 1.0,
    light: true,
  },
  {
    name: 'Catppuccin Mocha',
    'background-color': '240 21 15',
    'primary-color': '267 84 81',
    'positive-color': '115 54 76',
    'negative-color': '343 81 75',
    'contrast-multiplier': 1.1,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
  {
    name: 'Gruvbox Dark',
    'background-color': '0 0 16',
    'primary-color': '42 95 58',
    'positive-color': '61 66 44',
    'negative-color': '6 96 59',
    'contrast-multiplier': 1.1,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
  {
    name: 'Nord',
    'background-color': '220 16 22',
    'primary-color': '193 43 67',
    'positive-color': '92 28 65',
    'negative-color': '354 42 56',
    'contrast-multiplier': 1.1,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
  {
    name: 'Dracula',
    'background-color': '231 15 18',
    'primary-color': '265 89 78',
    'positive-color': '135 94 65',
    'negative-color': '0 100 67',
    'contrast-multiplier': 1.1,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
  {
    name: 'Rosé Pine',
    'background-color': '249 22 12',
    'primary-color': '2 55 83',
    'positive-color': '189 43 73',
    'negative-color': '343 76 68',
    'contrast-multiplier': 1.1,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
  {
    name: 'Everforest',
    'background-color': '200 13 20',
    'primary-color': '90 36 66',
    'positive-color': '90 36 66',
    'negative-color': '358 68 72',
    'contrast-multiplier': 1.1,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
  {
    name: 'Solarized Dark',
    'background-color': '193 100 11',
    'primary-color': '205 69 49',
    'positive-color': '68 100 30',
    'negative-color': '1 71 52',
    'contrast-multiplier': 1.1,
    'text-saturation-multiplier': 1.0,
    light: false,
  },
];

function normalizeHslKey(str) {
  const p = parseHslTriplet(str);
  return p ? `${Math.round(p.h)} ${Math.round(p.s)} ${Math.round(p.l)}` : '';
}

function themeMatchesProfile(theme, profile) {
  return (
    normalizeHslKey(theme['background-color']) === normalizeHslKey(profile['background-color']) &&
    normalizeHslKey(theme['primary-color']) === normalizeHslKey(profile['primary-color']) &&
    normalizeHslKey(theme['positive-color']) === normalizeHslKey(profile['positive-color']) &&
    normalizeHslKey(theme['negative-color']) === normalizeHslKey(profile['negative-color']) &&
    Boolean(theme.light) === Boolean(profile.light)
  );
}

const WIDGET_TYPES = [
  { value: 'clock', label: 'Clock' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'weather', label: 'Weather' },
  { value: 'search', label: 'Search' },
  { value: 'bookmarks', label: 'Bookmarks' },
  { value: 'rss', label: 'RSS Feeds' },
  { value: 'releases', label: 'GitHub Releases' },
  { value: 'videos', label: 'YouTube Videos' },
];

function defaultWidgetFor(type) {
  switch (type) {
    case 'clock':
      return { type: 'clock', 'hour-format': '24h', timezones: [] };
    case 'calendar':
      return { type: 'calendar', 'first-day-of-week': 'monday' };
    case 'weather':
      return { type: 'weather', location: 'London, United Kingdom', units: 'metric', 'hour-format': '12h' };
    case 'search':
      return { type: 'search', 'search-engine': 'https://duckduckgo.com/?q={QUERY}', placeholder: 'Type here to search...' };
    case 'bookmarks':
      return { type: 'bookmarks', title: 'Bookmarks', groups: [{ title: 'Links', 'same-tab': true, links: [{ title: 'GitHub', url: 'https://github.com/', icon: '' }] }] };
    case 'rss':
      return { type: 'rss', title: 'News', limit: 10, 'collapse-after': 5, style: 'detailed-list', feeds: [{ url: '', title: '' }] };
    case 'releases':
      return { type: 'releases', title: 'Recent Releases', limit: 10, 'collapse-after': 5, repositories: ['rust-lang/rust'] };
    case 'videos':
      return { type: 'videos', title: 'Videos', limit: 9, 'collapse-after-rows': 2, channels: [] };
    default:
      return { type };
  }
}

// --- HSL ("H S L") <-> #rrggbb helpers for native color swatches ---

function hslTripletToHex(str, fallback = '#78a2f7') {
  const parsed = parseHslTriplet(str);
  if (!parsed) return fallback;
  const h = ((parsed.h % 360) + 360) % 360;
  const s = Math.max(0, Math.min(100, parsed.s)) / 100;
  const l = Math.max(0, Math.min(100, parsed.l)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0; let g = 0; let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHslTriplet(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return `${Math.round(h)} ${Math.round(s * 100)} ${Math.round(l * 100)}`;
}

function deepClone(obj) {
  return structuredClone ? structuredClone(obj) : JSON.parse(JSON.stringify(obj));
}

function makePasswordInput({ id, name, autocomplete, required = false, minlength }) {
  const input = el('input', {
    id,
    name,
    class: 'field-input',
    type: 'password',
    autocomplete,
    required,
    minlength,
  });
  const toggle = el('button', {
    type: 'button',
    class: 'btn btn-secondary',
    'aria-pressed': 'false',
    text: 'Show',
    on: {
      click: () => {
        const showing = input.type === 'text';
        input.type = showing ? 'password' : 'text';
        toggle.setAttribute('aria-pressed', String(!showing));
        toggle.textContent = showing ? 'Show' : 'Hide';
      },
    },
  });
  return { row: el('div', { class: 'password-row' }, [input, toggle]), input };
}

function swapItems(arr, i, j) {
  if (i < 0 || j < 0 || i >= arr.length || j >= arr.length) return;
  const tmp = arr[i];
  arr[i] = arr[j];
  arr[j] = tmp;
}

export function createSettingsController({ dialog, onConfigSaved, onApiChanged, onRefreshAll, getLiveTheme }) {
  let activeTab = 'theme';
  let status = { locked: false, authorized: true, has_override: false };
  let originalConfig = null;
  let draftConfig = null;
  let dirty = false;
  let selectedPageIdx = 0;
  let expandedWidgetKey = null;
  let barStatusText = '';
  let barStatusKind = '';

  // Mandatory light-dismiss fallback for browsers without closedby
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }

  // Revert unsaved live theme preview on close
  dialog.addEventListener('close', () => {
    if (dirty) {
      const liveTheme = getLiveTheme();
      if (liveTheme) applyTheme(liveTheme);
    }
  });

  function markDirty() {
    dirty = true;
    barStatusText = 'Unsaved changes';
    barStatusKind = 'warn';
    updateFooterBar();
  }

  function clearDirty(msg = '', kind = '') {
    dirty = false;
    barStatusText = msg;
    barStatusKind = kind;
    updateFooterBar();
  }

  // --- Shell references ---
  const badgeOverride = el('span', { class: 'settings-badge', text: 'Override', hidden: true });
  const badgeLocked = el('span', { class: 'settings-badge is-locked', text: 'Locked', hidden: true });
  const navContainer = el('div', { class: 'settings-nav', role: 'tablist', 'aria-label': 'Settings sections', 'aria-orientation': 'vertical' });
  const sidebarFoot = el('div', { class: 'settings-sidebar-foot' });

  const topbarTitle = el('div', { class: 'settings-topbar-title', text: 'Theme' });
  const closeBtn = el(
    'button',
    {
      type: 'button',
      class: 'settings-close-btn',
      'aria-label': 'Close settings',
      on: { click: () => dialog.close() },
    },
    [svgIcon('0 0 24 24', ['M18 6 6 18', 'M6 6l12 12'], 16)],
  );

  const scrollBody = el('div', { class: 'settings-scroll' });
  const barStatusEl = el('div', { class: 'settings-status', role: 'status', 'aria-live': 'polite' });
  const btnDiscard = el('button', {
    type: 'button',
    class: 'btn btn-secondary',
    text: 'Discard',
    on: {
      click: () => {
        if (!originalConfig) return;
        draftConfig = deepClone(originalConfig);
        applyTheme(draftConfig.theme);
        clearDirty('Reverted unsaved changes.', '');
        renderContent();
      },
    },
  });
  const btnSave = el('button', {
    type: 'button',
    class: 'btn btn-primary',
    text: 'Save Override',
    on: { click: () => handleSaveOverride() },
  });
  const bottomBar = el('div', { class: 'settings-bar', hidden: true }, [
    barStatusEl,
    el('div', { class: 'settings-actions' }, [btnDiscard, btnSave]),
  ]);

  const TABS = [
    {
      id: 'theme',
      label: 'Theme',
      icon: ['M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 2-2 2 2 0 0 1 2-2h1a3 3 0 0 0 3-3 9 9 0 0 0-9-11Z'],
    },
    {
      id: 'pages',
      label: 'Pages',
      icon: ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M3 14h7v7H3z', 'M14 14h7v7h-7z'],
    },
    {
      id: 'connection',
      label: 'Connection',
      icon: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
    },
    {
      id: 'security',
      label: 'Security',
      icon: ['M7 11V7a5 5 0 0 1 10 0v4', 'M5 11h14v10H5z'],
    },
  ];

  const tabButtons = TABS.map((t) => {
    const btn = el(
      'button',
      {
        type: 'button',
        role: 'tab',
        class: 'settings-tab',
        dataset: { tab: t.id },
        'aria-selected': String(t.id === activeTab),
        on: {
          click: () => selectTab(t.id),
          keydown: (ev) => {
            if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp' && ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
            ev.preventDefault();
            const idx = TABS.findIndex((item) => item.id === t.id);
            const delta = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : -1;
            const next = (idx + delta + TABS.length) % TABS.length;
            tabButtons[next].focus();
            selectTab(TABS[next].id);
          },
        },
      },
      [svgIcon('0 0 24 24', t.icon, 16), el('span', { text: t.label })],
    );
    return btn;
  });
  navContainer.append(...tabButtons);

  const sidebar = el('aside', { class: 'settings-sidebar' }, [
    el('div', { class: 'settings-sidebar-head' }, [el('h2', { id: 'settings-title', text: 'Settings' })]),
    el('div', { class: 'settings-badges' }, [badgeOverride, badgeLocked]),
    navContainer,
    sidebarFoot,
  ]);

  const mainArea = el('div', { class: 'settings-main' }, [
    el('div', { class: 'settings-topbar' }, [topbarTitle, closeBtn]),
    scrollBody,
    bottomBar,
  ]);

  dialog.replaceChildren(el('div', { class: 'settings-layout' }, [sidebar, mainArea]));

  // --- Reusable Iconify Picker Popup (<dialog closedby="any">) ---
  const iconifyDialog = el('dialog', {
    class: 'iconify-dialog',
    closedby: 'any',
    'aria-labelledby': 'iconify-dialog-title',
  });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    iconifyDialog.addEventListener('click', (event) => {
      if (event.target !== iconifyDialog) return;
      const rect = iconifyDialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) iconifyDialog.close();
    });
  }

  let iconifyActiveValue = '';
  let iconifyActivePrefix = '';
  let iconifyOnSelect = null;
  let iconifySearchTimer = null;
  let iconifySearchSeq = 0;

  const iconifyTitleEl = el('h3', {
    id: 'iconify-dialog-title',
    class: 'iconify-dialog-title',
    text: 'Choose Icon',
  });
  const iconifyTargetEl = el('span', { class: 'iconify-dialog-target' });
  const iconifyCloseBtn = el(
    'button',
    {
      type: 'button',
      class: 'settings-close-btn',
      'aria-label': 'Close icon picker',
      on: { click: () => iconifyDialog.close() },
    },
    [svgIcon('0 0 24 24', ['M18 6 6 18', 'M6 6l12 12'], 16)],
  );

  const iconifySearchInput = el('input', {
    type: 'search',
    class: 'field-input field-input-full',
    placeholder: 'Search icons...',
    'aria-label': 'Search Iconify icons',
    spellcheck: 'false',
  });
  const iconifyStatusEl = el('div', { class: 'iconify-picker-status', text: 'Popular' });
  const iconifyGridEl = el('div', { class: 'iconify-dialog-grid' });

  const iconifyFilterButtons = ICONIFY_FILTER_SETS.map((setInfo) =>
    el('button', {
      type: 'button',
      class: 'pill-btn iconify-filter-pill',
      dataset: { prefix: setInfo.id },
      'aria-pressed': String(setInfo.id === ''),
      text: setInfo.label,
      on: {
        click: () => {
          iconifyActivePrefix = setInfo.id;
          for (const b of iconifyFilterButtons) {
            b.setAttribute('aria-pressed', String(b.dataset.prefix === iconifyActivePrefix));
          }
          runIconifyPopupSearch(iconifySearchInput.value);
        },
      },
    }),
  );

  function renderIconifyPopupTiles(iconNames) {
    if (!Array.isArray(iconNames) || iconNames.length === 0) {
      iconifyGridEl.replaceChildren(
        el('div', { class: 'iconify-empty', text: 'No icons found.' }),
      );
      return;
    }
    const tone = getCurrentIconTone();
    const activeNorm = iconifyActiveValue.trim().toLowerCase();
    const tiles = iconNames.map((fullName) => {
      const [prefix, ...rest] = fullName.split(':');
      const shortName = rest.join(':') || fullName;
      const isSelected = activeNorm === fullName.toLowerCase();
      const ref = `iconify:${fullName}`;
      const src = getCachedIconDataUri(ref, tone) || buildIconProxyUrl(ref, tone);
      return el(
        'button',
        {
          type: 'button',
          class: isSelected ? 'iconify-tile is-selected' : 'iconify-tile',
          title: fullName,
          on: {
            click: () => {
              if (typeof iconifyOnSelect === 'function') {
                iconifyOnSelect(fullName);
              }
              iconifyDialog.close();
            },
          },
        },
        [
          el('img', {
            class: 'iconify-tile-img',
            src,
            alt: '',
            width: 24,
            height: 24,
            loading: 'lazy',
            decoding: 'async',
          }),
          el('span', { class: 'iconify-tile-name', text: shortName }),
          el('span', { class: 'iconify-tile-set', text: prefix || '' }),
        ],
      );
    });
    iconifyGridEl.replaceChildren(...tiles);
  }

  async function runIconifyPopupSearch(rawQuery) {
    const trimmed = rawQuery.trim();
    const seq = ++iconifySearchSeq;
    if (!trimmed) {
      const filtered = iconifyActivePrefix
        ? POPULAR_ICONIFY_ICONS.filter((n) => n.startsWith(`${iconifyActivePrefix}:`))
        : POPULAR_ICONIFY_ICONS;
      iconifyStatusEl.textContent = iconifyActivePrefix ? `${filtered.length} popular` : 'Popular';
      renderIconifyPopupTiles(filtered);
      return;
    }
    iconifyStatusEl.textContent = 'Searching...';
    try {
      const res = await searchIconify(trimmed, 48, iconifyActivePrefix);
      if (seq !== iconifySearchSeq) return;
      const list = Array.isArray(res.icons) ? res.icons : [];
      const total = typeof res.total === 'number' ? res.total : list.length;
      iconifyStatusEl.textContent = list.length > 0 ? `${total} matches` : 'No matches';
      renderIconifyPopupTiles(list);
    } catch (err) {
      if (seq !== iconifySearchSeq) return;
      iconifyStatusEl.textContent = err.message || 'Offline';
      const fallback = POPULAR_ICONIFY_ICONS.filter(
        (n) =>
          (!iconifyActivePrefix || n.startsWith(`${iconifyActivePrefix}:`)) &&
          n.toLowerCase().includes(trimmed.toLowerCase()),
      );
      renderIconifyPopupTiles(fallback);
    }
  }

  iconifySearchInput.addEventListener('input', () => {
    clearTimeout(iconifySearchTimer);
    iconifySearchTimer = setTimeout(() => {
      runIconifyPopupSearch(iconifySearchInput.value);
    }, 220);
  });

  iconifyDialog.replaceChildren(
    el('div', { class: 'iconify-dialog-shell' }, [
      el('div', { class: 'iconify-dialog-head' }, [
        el('div', { class: 'flex items-center gap-10 min-width-0' }, [
          iconifyTitleEl,
          iconifyTargetEl,
        ]),
        iconifyCloseBtn,
      ]),
      el('div', { class: 'iconify-dialog-controls' }, [
        el('div', { class: 'iconify-picker-bar' }, [iconifySearchInput, iconifyStatusEl]),
        el('div', { class: 'pill-bar' }, iconifyFilterButtons),
      ]),
      el('div', { class: 'iconify-dialog-body' }, [iconifyGridEl]),
    ]),
  );
  document.body.appendChild(iconifyDialog);

  function openIconifyPicker({ title, currentValue, onSelect }) {
    iconifyTargetEl.textContent = title || '';
    iconifyActiveValue = currentValue || '';
    iconifyActivePrefix = '';
    iconifyOnSelect = onSelect;
    iconifySearchInput.value = '';
    for (const b of iconifyFilterButtons) {
      b.setAttribute('aria-pressed', String(b.dataset.prefix === ''));
    }
    runIconifyPopupSearch('');
    if (!iconifyDialog.open) {
      iconifyDialog.showModal();
    }
    queueMicrotask(() => iconifySearchInput.focus());
  }

  dialog.addEventListener('close', () => {
    if (iconifyDialog.open) iconifyDialog.close();
  });

  function updateSidebarChrome() {
    badgeOverride.hidden = !status.has_override;
    badgeLocked.hidden = !status.locked;

    for (const btn of tabButtons) {
      btn.setAttribute('aria-selected', String(btn.dataset.tab === activeTab));
    }

    const activeMeta = TABS.find((t) => t.id === activeTab);
    topbarTitle.textContent = activeMeta ? activeMeta.label : 'Settings';

    const footButtons = [];
    if (status.has_override && status.authorized) {
      footButtons.push(
        el('button', {
          type: 'button',
          class: 'btn btn-danger',
          text: 'Reset Override',
          on: { click: () => handleResetOverride() },
        }),
      );
    }
    if (status.locked && status.authorized) {
      footButtons.push(
        el('button', {
          type: 'button',
          class: 'btn btn-secondary',
          text: 'Lock Now',
          on: {
            click: async () => {
              await lockSettings();
              status.authorized = false;
              draftConfig = null;
              originalConfig = null;
              dirty = false;
              updateSidebarChrome();
              renderContent();
            },
          },
        }),
      );
    }
    sidebarFoot.replaceChildren(...footButtons);
    sidebarFoot.hidden = footButtons.length === 0;
  }

  function updateFooterBar() {
    const showBar =
      (activeTab === 'theme' || activeTab === 'pages') &&
      status.authorized &&
      Boolean(draftConfig);
    bottomBar.hidden = !showBar;
    if (!showBar) return;

    barStatusEl.textContent =
      barStatusText || (status.has_override ? 'Override active' : 'Original config');
    barStatusEl.className = barStatusKind ? `settings-status is-${barStatusKind}` : 'settings-status';
    btnDiscard.disabled = !dirty;
    btnSave.disabled = !dirty;
  }

  async function handleSaveOverride() {
    if (!draftConfig) return;
    btnSave.disabled = true;
    barStatusText = 'Saving...';
    barStatusKind = '';
    updateFooterBar();

    try {
      await saveSettingsConfig(draftConfig);
      originalConfig = deepClone(draftConfig);
      status.has_override = true;
      clearDirty('Saved to override config.', 'ok');
      updateSidebarChrome();
      await onConfigSaved();
    } catch (err) {
      if (err.status === 401) {
        setSettingsToken('');
        status.locked = true;
        status.authorized = false;
        updateSidebarChrome();
        renderContent();
        return;
      }
      barStatusText = err.message;
      barStatusKind = 'err';
      btnSave.disabled = false;
      updateFooterBar();
    }
  }

  async function handleResetOverride() {
    barStatusText = 'Resetting...';
    barStatusKind = '';
    updateFooterBar();
    try {
      const res = await resetSettingsOverride();
      status.has_override = Boolean(res.has_override);
      if (res.config) {
        originalConfig = deepClone(res.config);
        draftConfig = deepClone(res.config);
        applyTheme(draftConfig.theme);
      }
      selectedPageIdx = 0;
      expandedWidgetKey = null;
      clearDirty('Restored original config.', 'ok');
      updateSidebarChrome();
      renderContent();
      await onConfigSaved();
    } catch (err) {
      barStatusText = err.message;
      barStatusKind = 'err';
      updateFooterBar();
    }
  }

  function selectTab(tabId) {
    activeTab = tabId;
    updateSidebarChrome();
    renderContent();
  }

  // --- Panel Renderers ---

  function renderUnlockGate() {
    const statusEl = el('div', { class: 'settings-status', role: 'status', 'aria-live': 'polite' });
    const pw = makePasswordInput({
      id: 'unlock-password',
      name: 'password',
      autocomplete: 'current-password',
      required: true,
    });

    const form = el(
      'form',
      {
        class: 'settings-card',
        'aria-labelledby': 'unlock-title',
        on: {
          submit: async (ev) => {
            ev.preventDefault();
            statusEl.textContent = 'Unlocking...';
            statusEl.className = 'settings-status';
            try {
              await unlockSettings(pw.input.value);
              status.authorized = true;
              await loadConfigFromServer();
              updateSidebarChrome();
              renderContent();
            } catch (err) {
              statusEl.textContent = err.message;
              statusEl.className = 'settings-status is-err';
            }
          },
        },
      },
      [
        el('div', { class: 'setting-row-stack' }, [
          el('label', { id: 'unlock-title', class: 'setting-label', for: 'unlock-password', text: 'Settings Password' }),
          pw.row,
        ]),
        statusEl,
        el('div', { class: 'settings-actions' }, [
          el('button', { type: 'submit', class: 'btn btn-primary', text: 'Unlock' }),
        ]),
      ],
    );

    scrollBody.replaceChildren(form);
    queueMicrotask(() => pw.input.focus());
  }

  function renderThemePanel() {
    if (!draftConfig) {
      scrollBody.replaceChildren(
        el('div', { class: 'settings-card' }, [
          el('p', { class: 'field-label', text: 'Server offline.' }),
        ]),
      );
      return;
    }

    const theme = draftConfig.theme || (draftConfig.theme = {});
    if (!theme.presets || typeof theme.presets !== 'object') {
      theme.presets = {};
    }

    function applyProfile(profile) {
      theme['background-color'] = profile['background-color'];
      theme['primary-color'] = profile['primary-color'];
      theme['positive-color'] = profile['positive-color'];
      theme['negative-color'] = profile['negative-color'];
      theme['contrast-multiplier'] =
        typeof profile['contrast-multiplier'] === 'number' ? profile['contrast-multiplier'] : 1.1;
      theme['text-saturation-multiplier'] =
        typeof profile['text-saturation-multiplier'] === 'number'
          ? profile['text-saturation-multiplier']
          : 1.0;
      theme.light = Boolean(profile.light);
      applyTheme(theme);
      markDirty();
      renderThemePanel();
    }

    function buildProfileCard(name, profile, { custom = false } = {}) {
      const isActive = themeMatchesProfile(theme, profile);
      const bgHex = hslTripletToHex(profile['background-color'], '#191a24');
      const priHex = hslTripletToHex(profile['primary-color'], '#78a2f7');
      const posHex = hslTripletToHex(profile['positive-color'], '#7ae453');
      const negHex = hslTripletToHex(profile['negative-color'], '#f77892');

      const swatch = el(
        'span',
        { class: 'theme-profile-swatch', styleVars: { '--p-bg': bgHex }, 'aria-hidden': 'true' },
        [
          el('span', { class: 'theme-profile-dot', styleVars: { '--dot-color': priHex } }),
          el('span', { class: 'theme-profile-dot', styleVars: { '--dot-color': posHex } }),
          el('span', { class: 'theme-profile-dot', styleVars: { '--dot-color': negHex } }),
        ],
      );

      const selectBtn = el(
        'button',
        {
          type: 'button',
          class: 'theme-profile-btn',
          'aria-pressed': String(isActive),
          on: { click: () => applyProfile(profile) },
        },
        [swatch, el('span', { class: 'text-truncate', text: name })],
      );

      const children = [selectBtn];
      if (custom) {
        children.push(
          el('button', {
            type: 'button',
            class: 'theme-profile-del',
            text: '×',
            'aria-label': `Delete profile ${name}`,
            title: `Delete ${name}`,
            on: {
              click: () => {
                delete theme.presets[name];
                markDirty();
                renderThemePanel();
              },
            },
          }),
        );
      }

      return el('div', { class: isActive ? 'theme-profile-item is-active' : 'theme-profile-item' }, children);
    }

    const profileCards = BUILTIN_THEME_PROFILES.map((p) => buildProfileCard(p.name, p));
    for (const [customName, customProfile] of Object.entries(theme.presets)) {
      if (customProfile && typeof customProfile === 'object') {
        profileCards.push(buildProfileCard(customName, customProfile, { custom: true }));
      }
    }

    const newProfileInput = el('input', {
      type: 'text',
      class: 'field-input',
      placeholder: 'Custom profile name...',
      'aria-label': 'Custom profile name',
      maxlength: 32,
    });

    const saveProfileForm = el(
      'form',
      {
        class: 'sub-list-row',
        on: {
          submit: (ev) => {
            ev.preventDefault();
            const name = newProfileInput.value.trim();
            if (!name) return;
            theme.presets[name] = {
              'background-color': theme['background-color'] || '235 18 12',
              'primary-color': theme['primary-color'] || '220 88 72',
              'positive-color': theme['positive-color'] || '105 72 61',
              'negative-color': theme['negative-color'] || '348 88 72',
              'contrast-multiplier':
                typeof theme['contrast-multiplier'] === 'number' ? theme['contrast-multiplier'] : 1.1,
              'text-saturation-multiplier':
                typeof theme['text-saturation-multiplier'] === 'number'
                  ? theme['text-saturation-multiplier']
                  : 1.0,
              light: Boolean(theme.light),
            };
            newProfileInput.value = '';
            markDirty();
            renderThemePanel();
          },
        },
      },
      [
        newProfileInput,
        el('button', { type: 'submit', class: 'btn btn-secondary', text: 'Save Profile' }),
      ],
    );

    const profilesGroup = el('section', { class: 'settings-group' }, [
      el('h3', { class: 'settings-group-title', text: 'Profiles' }),
      el('div', { class: 'settings-card' }, [
        el('div', { class: 'theme-profiles-grid' }, profileCards),
        el('div', { class: 'setting-row-stack' }, [saveProfileForm]),
      ]),
    ]);

    function colorTile(label, key, fallbackHex) {
      const readout = el('span', { class: 'color-hsl-readout', text: theme[key] || '' });
      const swatch = el('input', {
        type: 'color',
        class: 'color-swatch',
        value: hslTripletToHex(theme[key], fallbackHex),
        'aria-label': label,
        on: {
          input: () => {
            const hsl = hexToHslTriplet(swatch.value);
            theme[key] = hsl;
            readout.textContent = hsl;
            applyTheme(theme);
            markDirty();
          },
        },
      });
      return el('div', { class: 'color-tile' }, [
        swatch,
        el('div', { class: 'setting-info' }, [
          el('span', { class: 'setting-label', text: label }),
          readout,
        ]),
      ]);
    }

    function rangeRow(label, key, { min, max, step, fallback }) {
      const cur = typeof theme[key] === 'number' ? theme[key] : fallback;
      const valEl = el('span', { class: 'range-value', text: cur.toFixed(2) });
      const slider = el('input', {
        type: 'range',
        class: 'range-input',
        min,
        max,
        step,
        value: cur,
        'aria-label': label,
        on: {
          input: () => {
            const num = Number(slider.value);
            theme[key] = num;
            valEl.textContent = num.toFixed(2);
            applyTheme(theme);
            markDirty();
          },
        },
      });
      return el('div', { class: 'setting-row' }, [
        el('span', { class: 'setting-label', text: label }),
        el('div', { class: 'range-control' }, [slider, valEl]),
      ]);
    }

    const lightToggle = el('input', {
      id: 'theme-light-toggle',
      type: 'checkbox',
      class: 'toggle-switch',
      checked: Boolean(theme.light),
      on: {
        change: () => {
          theme.light = lightToggle.checked;
          applyTheme(theme);
          markDirty();
        },
      },
    });

    const appearanceGroup = el('section', { class: 'settings-group' }, [
      el('h3', { class: 'settings-group-title', text: 'Appearance' }),
      el('div', { class: 'settings-card' }, [
        el('div', { class: 'setting-row' }, [
          el('label', { class: 'setting-label', for: 'theme-light-toggle', text: 'Light Mode' }),
          lightToggle,
        ]),
        rangeRow('Contrast', 'contrast-multiplier', {
          min: 0.7,
          max: 1.5,
          step: 0.05,
          fallback: 1.1,
        }),
        rangeRow('Text Saturation', 'text-saturation-multiplier', {
          min: 0.0,
          max: 1.5,
          step: 0.05,
          fallback: 1.0,
        }),
      ]),
    ]);

    const paletteGroup = el('section', { class: 'settings-group' }, [
      el('h3', { class: 'settings-group-title', text: 'Colors' }),
      el('div', { class: 'settings-card' }, [
        el('div', { class: 'color-grid' }, [
          colorTile('Background', 'background-color', '#191a24'),
          colorTile('Primary', 'primary-color', '#78a2f7'),
          colorTile('Positive', 'positive-color', '#7ae453'),
          colorTile('Negative', 'negative-color', '#f77892'),
        ]),
      ]),
    ]);

    scrollBody.replaceChildren(profilesGroup, paletteGroup, appearanceGroup);
  }

  function renderWidgetFields(widget) {
    const type = widget.type || 'unknown';
    const fields = [];

    function textInputRow(label, key, placeholder = '') {
      const input = el('input', {
        type: 'text',
        class: 'field-input field-input-full',
        value: widget[key] ?? '',
        placeholder,
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
        on: {
          input: () => {
            if (input.value === '') delete widget[key];
            else widget[key] = input.value;
            markDirty();
          },
        },
      });
      return el('div', { class: 'field-group' }, [
        el('label', { class: 'field-label', text: label }),
        input,
      ]);
    }

    function numberInputRow(label, key, fallback) {
      const input = el('input', {
        type: 'number',
        class: 'field-input field-input-full',
        value: widget[key] ?? fallback,
        min: 0,
        on: {
          input: () => {
            const n = parseInt(input.value, 10);
            if (!Number.isNaN(n)) {
              widget[key] = n;
              markDirty();
            }
          },
        },
      });
      return el('div', { class: 'field-group' }, [
        el('label', { class: 'field-label', text: label }),
        input,
      ]);
    }

    function selectRow(label, key, options, fallback) {
      const current = widget[key] || fallback;
      const sel = el(
        'select',
        {
          class: 'field-select',
          on: {
            change: () => {
              widget[key] = sel.value;
              markDirty();
            },
          },
        },
        options.map(([val, text]) => el('option', { value: val, text, selected: val === current })),
      );
      return el('div', { class: 'field-group' }, [
        el('label', { class: 'field-label', text: label }),
        sel,
      ]);
    }

    function toggleRow(label, key) {
      const chk = el('input', {
        type: 'checkbox',
        class: 'toggle-switch',
        checked: Boolean(widget[key]),
        on: {
          change: () => {
            widget[key] = chk.checked;
            markDirty();
          },
        },
      });
      return el('div', { class: 'setting-row' }, [
        el('span', { class: 'field-label', text: label }),
        chk,
      ]);
    }

    function stringListEditor(label, key, placeholder) {
      if (!Array.isArray(widget[key])) widget[key] = [];
      const arr = widget[key];
      const list = el('div', { class: 'sub-list' });
      arr.forEach((val, idx) => {
        const inp = el('input', {
          type: 'text',
          class: 'field-input',
          value: val || '',
          placeholder,
          autocorrect: 'off',
          autocapitalize: 'none',
          spellcheck: 'false',
          on: {
            input: () => {
              arr[idx] = inp.value;
              markDirty();
            },
          },
        });
        list.appendChild(
          el('div', { class: 'sub-list-row' }, [
            inp,
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-danger',
              text: '×',
              'aria-label': `Remove ${label}`,
              on: {
                click: () => {
                  arr.splice(idx, 1);
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
          ]),
        );
      });
      return el('div', { class: 'field-group' }, [
        el('div', { class: 'flex justify-between items-center' }, [
          el('span', { class: 'field-label', text: label }),
          el('button', {
            type: 'button',
            class: 'btn btn-sm btn-secondary',
            text: '+ Add',
            on: {
              click: () => {
                arr.push('');
                markDirty();
                renderPagesPanel();
              },
            },
          }),
        ]),
        list,
      ]);
    }

    // Common title input
    fields.push(textInputRow('Title', 'title', type));

    if (type === 'clock') {
      fields.push(selectRow('Hour Format', 'hour-format', [['24h', '24-hour'], ['12h', '12-hour']], '24h'));
      if (!Array.isArray(widget.timezones)) widget.timezones = [];
      const tzList = el('div', { class: 'sub-list' });
      widget.timezones.forEach((tz, idx) => {
        const tzInp = el('input', {
          type: 'text',
          class: 'field-input',
          value: tz.timezone || '',
          placeholder: 'Europe/Paris',
          spellcheck: 'false',
          on: { input: () => { tz.timezone = tzInp.value; markDirty(); } },
        });
        const lblInp = el('input', {
          type: 'text',
          class: 'field-input field-input-sm',
          value: tz.label || '',
          placeholder: 'CET',
          on: { input: () => { tz.label = lblInp.value; markDirty(); } },
        });
        tzList.appendChild(
          el('div', { class: 'sub-list-row' }, [
            tzInp,
            lblInp,
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-danger',
              text: '×',
              on: {
                click: () => {
                  widget.timezones.splice(idx, 1);
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
          ]),
        );
      });
      fields.push(
        el('div', { class: 'field-group' }, [
          el('div', { class: 'flex justify-between items-center' }, [
            el('span', { class: 'field-label', text: 'Timezones' }),
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-secondary',
              text: '+ Add Timezone',
              on: {
                click: () => {
                  widget.timezones.push({ timezone: 'UTC', label: 'UTC' });
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
          ]),
          tzList,
        ]),
      );
    } else if (type === 'calendar') {
      fields.push(selectRow('First Day of Week', 'first-day-of-week', [['monday', 'Monday'], ['sunday', 'Sunday']], 'monday'));
    } else if (type === 'weather') {
      fields.push(
        el('div', { class: 'mini-grid' }, [
          textInputRow('Location', 'location', 'London, United Kingdom'),
          selectRow('Units', 'units', [['metric', 'Metric (°C)'], ['imperial', 'Imperial (°F)']], 'metric'),
          selectRow('Time Format', 'hour-format', [['12h', '12-hour'], ['24h', '24-hour']], '12h'),
        ]),
        toggleRow('Hide location', 'hide-location'),
      );
    } else if (type === 'search') {
      fields.push(
        textInputRow('Search Engine URL ({QUERY})', 'search-engine', 'https://duckduckgo.com/?q={QUERY}'),
        textInputRow('Placeholder', 'placeholder', 'Type here to search...'),
        toggleRow('Open results in new tab', 'new-tab'),
        toggleRow('Autofocus on page load', 'autofocus'),
      );
    } else if (type === 'bookmarks') {
      if (!Array.isArray(widget.groups)) widget.groups = [];
      const groupsEl = el('div', { class: 'sub-list' });
      widget.groups.forEach((grp, gIdx) => {
        if (!Array.isArray(grp.links)) grp.links = [];
        const grpTitle = el('input', {
          type: 'text',
          class: 'field-input',
          value: grp.title || '',
          placeholder: 'Group title',
          on: { input: () => { grp.title = grpTitle.value; markDirty(); } },
        });
        const sameTab = el('input', {
          type: 'checkbox',
          class: 'toggle-switch',
          checked: Boolean(grp['same-tab']),
          'aria-label': 'Open links in same tab',
          on: { change: () => { grp['same-tab'] = sameTab.checked; markDirty(); } },
        });

        const linksList = el('div', { class: 'sub-list' });
        grp.links.forEach((lnk, lIdx) => {
          const parsedIcon = parseIconSource(lnk.icon);
          let iconMode = parsedIcon.mode;
          let iconDraftValue = parsedIcon.value;
          let previewTimer = null;

          const previewBox = el('button', {
            type: 'button',
            class: 'bookmark-icon-preview',
            title: 'Choose icon',
            'aria-label': `Choose icon for ${lnk.title || 'bookmark'}`,
          });
          renderIconPreviewBox(previewBox, lnk.icon, lnk.title);

          function schedulePreview() {
            clearTimeout(previewTimer);
            previewTimer = setTimeout(() => {
              renderIconPreviewBox(previewBox, lnk.icon, lnk.title);
            }, 220);
          }

          const tIn = el('input', {
            type: 'text',
            class: 'field-input bookmark-field-title',
            value: lnk.title || '',
            placeholder: 'Title',
            'aria-label': 'Bookmark title',
            on: {
              input: () => {
                lnk.title = tIn.value;
                if (!lnk.icon) renderIconPreviewBox(previewBox, '', lnk.title);
                markDirty();
              },
            },
          });

          const uIn = el('input', {
            type: 'url',
            class: 'field-input bookmark-field-url',
            value: lnk.url || '',
            placeholder: 'https://example.com',
            'aria-label': 'Bookmark URL',
            spellcheck: 'false',
            on: {
              input: () => {
                lnk.url = uIn.value;
                markDirty();
              },
            },
          });

          const removeBtn = el('button', {
            type: 'button',
            class: 'btn btn-sm btn-danger',
            text: '×',
            'aria-label': `Remove ${lnk.title || 'bookmark'}`,
            title: 'Remove bookmark',
            on: {
              click: () => {
                grp.links.splice(lIdx, 1);
                markDirty();
                renderPagesPanel();
              },
            },
          });

          const iconInput = el('input', {
            type: iconMode === 'url' ? 'url' : 'text',
            class: 'field-input',
            value: iconDraftValue,
            placeholder:
              iconMode === 'iconify'
                ? 'e.g. simple-icons:github or mdi:home'
                : 'https://example.com/icon.png',
            'aria-label': iconMode === 'iconify' ? 'Iconify icon path' : 'Manual icon URL',
            spellcheck: 'false',
          });

          const clearIconBtn = el('button', {
            type: 'button',
            class: 'btn btn-sm btn-secondary',
            text: 'Clear',
            disabled: !lnk.icon,
          });

          const browseBtn = el('button', {
            type: 'button',
            class: 'btn btn-sm btn-secondary',
            text: 'Pick',
            hidden: iconMode !== 'iconify',
          });

          function commitIconValue(nextVal, { immediatePreview = false } = {}) {
            iconDraftValue = nextVal;
            const serialized = serializeIconSource(iconMode, nextVal);
            if (!serialized) {
              delete lnk.icon;
            } else {
              lnk.icon = serialized;
            }
            clearIconBtn.disabled = !lnk.icon;
            markDirty();
            if (immediatePreview) {
              clearTimeout(previewTimer);
              renderIconPreviewBox(previewBox, lnk.icon, lnk.title);
            } else {
              schedulePreview();
            }
          }

          function openPickerForLink() {
            if (iconMode !== 'iconify') {
              switchIconMode('iconify');
            }
            openIconifyPicker({
              title: lnk.title || 'Bookmark',
              currentValue: iconDraftValue,
              onSelect: (fullName) => {
                iconMode = 'iconify';
                iconInput.value = fullName;
                commitIconValue(fullName, { immediatePreview: true });
              },
            });
          }

          iconInput.addEventListener('input', () => {
            commitIconValue(iconInput.value);
          });

          clearIconBtn.addEventListener('click', () => {
            iconInput.value = '';
            commitIconValue('', { immediatePreview: true });
          });

          browseBtn.addEventListener('click', openPickerForLink);
          previewBox.addEventListener('click', openPickerForLink);

          const btnModeIconify = el('button', {
            type: 'button',
            class: iconMode === 'iconify' ? 'icon-mode-btn is-active' : 'icon-mode-btn',
            text: 'Iconify',
            'aria-pressed': String(iconMode === 'iconify'),
          });
          const btnModeUrl = el('button', {
            type: 'button',
            class: iconMode === 'url' ? 'icon-mode-btn is-active' : 'icon-mode-btn',
            text: 'URL',
            'aria-pressed': String(iconMode === 'url'),
          });

          function switchIconMode(nextMode) {
            if (iconMode === nextMode) return;
            iconMode = nextMode;
            btnModeIconify.classList.toggle('is-active', nextMode === 'iconify');
            btnModeIconify.setAttribute('aria-pressed', String(nextMode === 'iconify'));
            btnModeUrl.classList.toggle('is-active', nextMode === 'url');
            btnModeUrl.setAttribute('aria-pressed', String(nextMode === 'url'));

            iconInput.type = nextMode === 'url' ? 'url' : 'text';
            iconInput.placeholder =
              nextMode === 'iconify'
                ? 'e.g. simple-icons:github or mdi:home'
                : 'https://example.com/icon.png';
            iconInput.setAttribute(
              'aria-label',
              nextMode === 'iconify' ? 'Iconify icon path' : 'Manual icon URL',
            );
            browseBtn.hidden = nextMode !== 'iconify';

            // Clear incompatible text when switching modes so users never save invalid values
            const current = iconInput.value.trim();
            const looksUrl = /^https?:\/\//i.test(current);
            if ((nextMode === 'iconify' && looksUrl) || (nextMode === 'url' && !looksUrl && current)) {
              iconInput.value = '';
              commitIconValue('', { immediatePreview: true });
            } else {
              commitIconValue(current, { immediatePreview: true });
            }
          }

          btnModeIconify.addEventListener('click', () => switchIconMode('iconify'));
          btnModeUrl.addEventListener('click', () => switchIconMode('url'));

          const modeSwitch = el('div', { class: 'icon-mode-switch', role: 'group', 'aria-label': 'Icon source type' }, [
            btnModeIconify,
            btnModeUrl,
          ]);

          linksList.appendChild(
            el('div', { class: 'bookmark-link-card' }, [
              el('div', { class: 'bookmark-link-top' }, [previewBox, tIn, uIn, removeBtn]),
              el('div', { class: 'bookmark-link-icon-row' }, [
                modeSwitch,
                iconInput,
                browseBtn,
                clearIconBtn,
              ]),
            ]),
          );
        });

        groupsEl.appendChild(
          el('div', { class: 'sub-group-box' }, [
            el('div', { class: 'sub-group-head' }, [
              grpTitle,
              el('label', { class: 'sub-group-toggle' }, [
                el('span', { text: 'Same tab' }),
                sameTab,
              ]),
              el('button', {
                type: 'button',
                class: 'btn btn-sm btn-danger',
                text: 'Remove',
                on: {
                  click: () => {
                    widget.groups.splice(gIdx, 1);
                    markDirty();
                    renderPagesPanel();
                  },
                },
              }),
            ]),
            linksList,
            el('div', {}, [
              el('button', {
                type: 'button',
                class: 'btn btn-sm btn-secondary',
                text: '+ Add Link',
                on: {
                  click: () => {
                    grp.links.push({ title: 'New Link', url: 'https://example.com/' });
                    markDirty();
                    renderPagesPanel();
                  },
                },
              }),
            ]),
          ]),
        );
      });
      fields.push(
        el('div', { class: 'field-group' }, [
          el('div', { class: 'flex justify-between items-center' }, [
            el('span', { class: 'field-label', text: 'Groups' }),
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-secondary',
              text: '+ Add Group',
              on: {
                click: () => {
                  widget.groups.push({ title: 'New Group', 'same-tab': true, links: [] });
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
          ]),
          groupsEl,
        ]),
      );
    } else if (type === 'rss') {
      fields.push(
        el('div', { class: 'mini-grid' }, [
          selectRow('Style', 'style', [['detailed-list', 'Detailed list'], ['vertical-list', 'Vertical list']], 'detailed-list'),
          numberInputRow('Limit', 'limit', 15),
          numberInputRow('Collapse After', 'collapse-after', 5),
          textInputRow('Cache (e.g. 5m, 15m)', 'cache', '15m'),
        ]),
      );
      if (!Array.isArray(widget.feeds)) widget.feeds = [];
      const feedList = el('div', { class: 'sub-list' });
      widget.feeds.forEach((f, fIdx) => {
        const uIn = el('input', {
          type: 'url',
          class: 'field-input',
          value: f.url || '',
          placeholder: 'https://example.com/feed.xml',
          spellcheck: 'false',
          on: { input: () => { f.url = uIn.value; markDirty(); } },
        });
        const tIn = el('input', {
          type: 'text',
          class: 'field-input field-input-sm',
          value: f.title || '',
          placeholder: 'Label (opt)',
          on: {
            input: () => {
              if (tIn.value === '') delete f.title;
              else f.title = tIn.value;
              markDirty();
            },
          },
        });
        feedList.appendChild(
          el('div', { class: 'sub-list-row' }, [
            uIn,
            tIn,
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-danger',
              text: '×',
              on: {
                click: () => {
                  widget.feeds.splice(fIdx, 1);
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
          ]),
        );
      });
      fields.push(
        el('div', { class: 'field-group' }, [
          el('div', { class: 'flex justify-between items-center' }, [
            el('span', { class: 'field-label', text: 'Feeds' }),
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-secondary',
              text: '+ Add Feed',
              on: {
                click: () => {
                  widget.feeds.push({ url: '' });
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
          ]),
          feedList,
        ]),
      );
    } else if (type === 'releases') {
      fields.push(
        el('div', { class: 'mini-grid' }, [
          numberInputRow('Limit', 'limit', 15),
          numberInputRow('Collapse After', 'collapse-after', 5),
        ]),
        stringListEditor('GitHub Repositories (owner/repo)', 'repositories', 'owner/repo'),
      );
    } else if (type === 'videos') {
      fields.push(
        el('div', { class: 'mini-grid' }, [
          numberInputRow('Limit', 'limit', 9),
          numberInputRow('Collapse After Rows', 'collapse-after-rows', 2),
        ]),
        stringListEditor('YouTube Channel IDs', 'channels', 'UC...'),
      );
    }

    return el('div', { class: 'widget-editor-body' }, fields);
  }

  function renderPagesPanel() {
    if (!draftConfig) {
      scrollBody.replaceChildren(
        el('div', { class: 'settings-card' }, [
          el('p', { class: 'field-label', text: 'Server offline.' }),
        ]),
      );
      return;
    }

    if (!Array.isArray(draftConfig.pages) || draftConfig.pages.length === 0) {
      draftConfig.pages = [{ name: 'Home', columns: [{ size: 'full', widgets: [] }] }];
    }
    if (selectedPageIdx >= draftConfig.pages.length) selectedPageIdx = 0;

    const page = draftConfig.pages[selectedPageIdx];
    if (!Array.isArray(page.columns)) page.columns = [];

    // Page selector pills
    const pills = draftConfig.pages.map((p, idx) =>
      el('button', {
        type: 'button',
        class: 'pill-btn',
        'aria-pressed': String(idx === selectedPageIdx),
        text: p.name || `Page ${idx + 1}`,
        on: {
          click: () => {
            selectedPageIdx = idx;
            expandedWidgetKey = null;
            renderPagesPanel();
          },
        },
      }),
    );
    pills.push(
      el('button', {
        type: 'button',
        class: 'btn btn-sm btn-secondary',
        text: '+ Add Page',
        on: {
          click: () => {
            draftConfig.pages.push({
              name: `Page ${draftConfig.pages.length + 1}`,
              columns: [{ size: 'full', widgets: [] }],
            });
            selectedPageIdx = draftConfig.pages.length - 1;
            expandedWidgetKey = null;
            markDirty();
            renderPagesPanel();
          },
        },
      }),
    );

    const pageNameInput = el('input', {
      type: 'text',
      class: 'field-input',
      value: page.name || '',
      'aria-label': 'Page name',
      on: {
        input: () => {
          page.name = pageNameInput.value || 'Page';
          pills[selectedPageIdx].textContent = page.name;
          markDirty();
        },
      },
    });

    const pageCard = el('section', { class: 'settings-group' }, [
      el('h3', { class: 'settings-group-title', text: 'Pages' }),
      el('div', { class: 'settings-card' }, [
        el('div', { class: 'pill-bar' }, pills),
        el('div', { class: 'setting-row' }, [
          el('span', { class: 'setting-label', text: 'Page Name' }),
          el('div', { class: 'settings-actions' }, [
            pageNameInput,
            el('button', {
              type: 'button',
              class: 'btn btn-danger',
              text: 'Delete',
              disabled: draftConfig.pages.length <= 1,
              on: {
                click: () => {
                  if (draftConfig.pages.length <= 1) return;
                  draftConfig.pages.splice(selectedPageIdx, 1);
                  selectedPageIdx = Math.max(0, selectedPageIdx - 1);
                  expandedWidgetKey = null;
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
          ]),
        ]),
      ]),
    ]);

    // Columns & widgets
    const colCards = page.columns.map((col, cIdx) => {
      if (!Array.isArray(col.widgets)) col.widgets = [];
      const sizeSelect = el(
        'select',
        {
          class: 'field-select',
          'aria-label': `Column ${cIdx + 1} width`,
          on: {
            change: () => {
              col.size = sizeSelect.value;
              markDirty();
            },
          },
        },
        [
          el('option', { value: 'small', text: 'Small (300px)', selected: col.size === 'small' }),
          el('option', { value: 'full', text: 'Full (flex)', selected: col.size !== 'small' }),
        ],
      );

      const widgetItems = col.widgets.map((w, wIdx) => {
        const key = `${selectedPageIdx}-${cIdx}-${wIdx}`;
        const isOpen = expandedWidgetKey === key;
        const label = w.title || w.type || 'Widget';

        const row = el('div', { class: 'widget-editor-row' }, [
          el(
            'button',
            {
              type: 'button',
              class: 'widget-editor-toggle',
              'aria-expanded': String(isOpen),
              on: {
                click: () => {
                  expandedWidgetKey = isOpen ? null : key;
                  renderPagesPanel();
                },
              },
            },
            [
              el('span', { text: isOpen ? '▾' : '▸', 'aria-hidden': 'true' }),
              el('span', { class: 'widget-type-tag', text: w.type || 'custom' }),
              el('span', { class: 'text-truncate', text: label }),
            ],
          ),
          el('button', {
            type: 'button',
            class: 'btn btn-sm btn-secondary',
            text: '↑',
            disabled: wIdx === 0,
            'aria-label': 'Move widget up',
            on: {
              click: () => {
                swapItems(col.widgets, wIdx, wIdx - 1);
                expandedWidgetKey = null;
                markDirty();
                renderPagesPanel();
              },
            },
          }),
          el('button', {
            type: 'button',
            class: 'btn btn-sm btn-secondary',
            text: '↓',
            disabled: wIdx === col.widgets.length - 1,
            'aria-label': 'Move widget down',
            on: {
              click: () => {
                swapItems(col.widgets, wIdx, wIdx + 1);
                expandedWidgetKey = null;
                markDirty();
                renderPagesPanel();
              },
            },
          }),
          el('button', {
            type: 'button',
            class: 'btn btn-sm btn-danger',
            text: '×',
            'aria-label': `Remove ${label}`,
            on: {
              click: () => {
                col.widgets.splice(wIdx, 1);
                expandedWidgetKey = null;
                markDirty();
                renderPagesPanel();
              },
            },
          }),
        ]);

        return el('div', { class: isOpen ? 'widget-editor-item is-open' : 'widget-editor-item' }, [
          row,
          isOpen ? renderWidgetFields(w) : null,
        ]);
      });

      const addTypeSel = el(
        'select',
        { class: 'field-select', 'aria-label': 'Widget type to add' },
        WIDGET_TYPES.map((t) => el('option', { value: t.value, text: t.label })),
      );
      const addWidgetRow = el('div', { class: 'settings-actions' }, [
        addTypeSel,
        el('button', {
          type: 'button',
          class: 'btn btn-sm btn-secondary',
          text: '+ Add Widget',
          on: {
            click: () => {
              col.widgets.push(defaultWidgetFor(addTypeSel.value));
              expandedWidgetKey = `${selectedPageIdx}-${cIdx}-${col.widgets.length - 1}`;
              markDirty();
              renderPagesPanel();
            },
          },
        }),
      ]);

      return el('div', { class: 'column-card' }, [
        el('div', { class: 'column-card-head' }, [
          el('div', { class: 'settings-actions' }, [
            el('span', { class: 'setting-label', text: `Column ${cIdx + 1}` }),
            sizeSelect,
          ]),
          el('div', { class: 'settings-actions' }, [
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-secondary',
              text: '↑',
              disabled: cIdx === 0,
              'aria-label': 'Move column earlier',
              on: {
                click: () => {
                  swapItems(page.columns, cIdx, cIdx - 1);
                  expandedWidgetKey = null;
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-secondary',
              text: '↓',
              disabled: cIdx === page.columns.length - 1,
              'aria-label': 'Move column later',
              on: {
                click: () => {
                  swapItems(page.columns, cIdx, cIdx + 1);
                  expandedWidgetKey = null;
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-danger',
              text: 'Delete',
              disabled: page.columns.length <= 1,
              on: {
                click: () => {
                  if (page.columns.length <= 1) return;
                  page.columns.splice(cIdx, 1);
                  expandedWidgetKey = null;
                  markDirty();
                  renderPagesPanel();
                },
              },
            }),
          ]),
        ]),
        el('div', { class: 'column-card-body' }, [...widgetItems, addWidgetRow]),
      ]);
    });

    const columnsGroup = el('section', { class: 'settings-group' }, [
      el('div', { class: 'flex justify-between items-center' }, [
        el('h3', { class: 'settings-group-title', text: 'Columns & Widgets' }),
        el('button', {
          type: 'button',
          class: 'btn btn-sm btn-secondary',
          text: '+ Add Column',
          on: {
            click: () => {
              page.columns.push({ size: 'small', widgets: [] });
              markDirty();
              renderPagesPanel();
            },
          },
        }),
      ]),
      ...colCards,
    ]);

    scrollBody.replaceChildren(pageCard, columnsGroup);
  }

  async function renderConnectionPanel() {
    const currentUrl = await getApiBaseUrl();
    const statusEl = el('div', { class: 'settings-status', role: 'status', 'aria-live': 'polite' });
    const urlInput = el('input', {
      id: 'api-url-input',
      name: 'api_url',
      class: 'field-input field-input-full',
      type: 'url',
      inputmode: 'url',
      autocorrect: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      value: currentUrl,
      placeholder: isExtensionMode() ? 'http://127.0.0.1:6868' : 'Empty = same origin',
    });

    const form = el(
      'form',
      {
        class: 'settings-card',
        'aria-labelledby': 'conn-heading',
        on: {
          submit: async (ev) => {
            ev.preventDefault();
            const url = urlInput.value.trim();
            const bridge = globalThis.UNBOARD_EXT_BRIDGE;
            if (bridge && typeof bridge.ensureHostPermission === 'function' && url) {
              const granted = await bridge.ensureHostPermission(url);
              if (!granted) {
                statusEl.textContent = 'Host permission required.';
                statusEl.className = 'settings-status is-err';
                return;
              }
            }
            await setApiBaseUrl(url);
            setSettingsToken('');
            dialog.close();
            await onApiChanged();
          },
        },
      },
      [
        el('div', { class: 'field-group' }, [
          el('label', { id: 'conn-heading', class: 'setting-label', for: 'api-url-input', text: 'API URL' }),
          urlInput,
        ]),
        statusEl,
        el('div', { class: 'settings-actions' }, [
          el('button', { type: 'submit', class: 'btn btn-primary', text: 'Save' }),
          el('button', {
            type: 'button',
            class: 'btn btn-secondary',
            text: 'Test',
            on: {
              click: async () => {
                const url = urlInput.value.trim();
                const bridge = globalThis.UNBOARD_EXT_BRIDGE;
                if (bridge && typeof bridge.ensureHostPermission === 'function' && url) {
                  const granted = await bridge.ensureHostPermission(url);
                  if (!granted) {
                    statusEl.textContent = 'Host permission denied.';
                    statusEl.className = 'settings-status is-err';
                    return;
                  }
                }
                statusEl.textContent = 'Testing...';
                statusEl.className = 'settings-status';
                try {
                  const info = await fetchHealth(url);
                  const extVersion = getExtensionVersion();
                  if (isExtensionMode() && extVersion && info.version && extVersion !== info.version) {
                    statusEl.textContent = `Connected (${info.latencyMs}ms) — v${extVersion} vs Server v${info.version}`;
                    statusEl.className = 'settings-status is-warn';
                  } else {
                    statusEl.textContent = `Connected — v${info.version} (${info.latencyMs}ms)`;
                    statusEl.className = 'settings-status is-ok';
                  }
                } catch (err) {
                  statusEl.textContent = `Failed: ${err.message}`;
                  statusEl.className = 'settings-status is-err';
                }
              },
            },
          }),
        ]),
      ],
    );

    const actionsCard = el('div', { class: 'settings-card' }, [
      el('div', { class: 'setting-row' }, [
        el('span', { class: 'setting-label', text: 'Reload Server Config' }),
        el('button', {
          type: 'button',
          class: 'btn btn-secondary',
          text: 'Reload',
          on: {
            click: async () => {
              statusEl.textContent = 'Reloading...';
              statusEl.className = 'settings-status';
              try {
                const res = await triggerServerReload(urlInput.value.trim());
                statusEl.textContent = `Reloaded (${res.pages} pages, ${res.widgets} widgets).`;
                statusEl.className = 'settings-status is-ok';
                await onConfigSaved();
              } catch (err) {
                statusEl.textContent = `Reload failed: ${err.message}`;
                statusEl.className = 'settings-status is-err';
              }
            },
          },
        }),
      ]),
      el('div', { class: 'setting-row' }, [
        el('span', { class: 'setting-label', text: 'Refresh All Widgets' }),
        el('button', {
          type: 'button',
          class: 'btn btn-secondary',
          text: 'Refresh',
          on: {
            click: async () => {
              dialog.close();
              await onRefreshAll();
            },
          },
        }),
      ]),
    ]);

    scrollBody.replaceChildren(
      el('section', { class: 'settings-group' }, [
        el('h3', { class: 'settings-group-title', text: 'Server' }),
        form,
      ]),
      el('section', { class: 'settings-group' }, [
        el('h3', { class: 'settings-group-title', text: 'Actions' }),
        actionsCard,
      ]),
    );
  }

  function renderSecurityPanel() {
    const statusEl = el('div', { class: 'settings-status', role: 'status', 'aria-live': 'polite' });
    const isLocked = status.locked;

    const curPw = makePasswordInput({
      id: 'sec-current-pw',
      name: 'current_password',
      autocomplete: 'current-password',
      required: isLocked,
    });
    const newPw = makePasswordInput({
      id: 'sec-new-pw',
      name: 'new_password',
      autocomplete: 'new-password',
      required: true,
      minlength: 4,
    });
    newPw.input.placeholder = 'Min 4 characters';

    const setFormChildren = [];

    if (isLocked) {
      setFormChildren.push(
        el('div', { class: 'field-group' }, [
          el('label', { class: 'setting-label', for: 'sec-current-pw', text: 'Current Password' }),
          curPw.row,
        ]),
      );
    }

    setFormChildren.push(
      el('div', { class: 'field-group' }, [
        el('label', { class: 'setting-label', for: 'sec-new-pw', text: isLocked ? 'New Password' : 'Password' }),
        newPw.row,
      ]),
      statusEl,
      el('div', { class: 'settings-actions' }, [
        el('button', {
          type: 'submit',
          class: 'btn btn-primary',
          text: isLocked ? 'Update Password' : 'Enable Lock',
        }),
      ]),
    );

    const setForm = el(
      'form',
      {
        class: 'settings-card',
        'aria-label': isLocked ? 'Change settings password' : 'Enable settings password lock',
        on: {
          submit: async (ev) => {
            ev.preventDefault();
            statusEl.textContent = 'Hashing password (Argon2id)...';
            statusEl.className = 'settings-status';
            try {
              await setSettingsPassword({
                currentPassword: isLocked ? curPw.input.value : null,
                newPassword: newPw.input.value,
              });
              status.locked = true;
              status.authorized = true;
              updateSidebarChrome();
              renderSecurityPanel();
            } catch (err) {
              statusEl.textContent = err.message;
              statusEl.className = 'settings-status is-err';
            }
          },
        },
      },
      setFormChildren,
    );

    const sections = [
      el('section', { class: 'settings-group' }, [
        el('h3', { class: 'settings-group-title', text: 'Password Lock' }),
        setForm,
      ]),
    ];

    if (isLocked) {
      const remStatus = el('div', { class: 'settings-status', role: 'status', 'aria-live': 'polite' });
      const remPw = makePasswordInput({
        id: 'sec-remove-pw',
        name: 'password',
        autocomplete: 'current-password',
        required: true,
      });

      const removeForm = el(
        'form',
        {
          class: 'settings-card',
          'aria-label': 'Disable settings lock',
          on: {
            submit: async (ev) => {
              ev.preventDefault();
              remStatus.textContent = 'Removing lock...';
              remStatus.className = 'settings-status';
              try {
                await removeSettingsPassword(remPw.input.value);
                status.locked = false;
                status.authorized = true;
                updateSidebarChrome();
                renderSecurityPanel();
              } catch (err) {
                remStatus.textContent = err.message;
                remStatus.className = 'settings-status is-err';
              }
            },
          },
        },
        [
          el('div', { class: 'field-group' }, [
            el('label', { class: 'setting-label', for: 'sec-remove-pw', text: 'Current Password' }),
            remPw.row,
          ]),
          remStatus,
          el('div', { class: 'settings-actions' }, [
            el('button', { type: 'submit', class: 'btn btn-danger', text: 'Disable Lock' }),
          ]),
        ],
      );

      sections.push(
        el('section', { class: 'settings-group' }, [
          el('h3', { class: 'settings-group-title', text: 'Remove Lock' }),
          removeForm,
        ]),
      );
    }

    scrollBody.replaceChildren(...sections);
  }

  function renderContent() {
    updateFooterBar();
    const needsUnlock = status.locked && !status.authorized;
    if (needsUnlock && activeTab !== 'connection') {
      renderUnlockGate();
      return;
    }

    if (activeTab === 'theme') renderThemePanel();
    else if (activeTab === 'pages') renderPagesPanel();
    else if (activeTab === 'connection') renderConnectionPanel();
    else if (activeTab === 'security') renderSecurityPanel();
  }

  async function loadConfigFromServer() {
    try {
      const res = await fetchSettingsConfig();
      status.has_override = Boolean(res.has_override);
      originalConfig = deepClone(res.config);
      draftConfig = deepClone(res.config);
      dirty = false;
      barStatusText = '';
      barStatusKind = '';
    } catch (err) {
      if (err.status === 401) {
        setSettingsToken('');
        status.locked = true;
        status.authorized = false;
      } else {
        originalConfig = null;
        draftConfig = null;
      }
    }
  }

  async function open(initialTab = 'theme') {
    activeTab = initialTab;
    expandedWidgetKey = null;
    dirty = false;
    barStatusText = '';
    barStatusKind = '';
    updateSidebarChrome();
    scrollBody.replaceChildren(
      el('div', { class: 'settings-card' }, [el('span', { class: 'field-label', text: 'Loading...' })]),
    );
    dialog.showModal();

    try {
      const st = await fetchSettingsStatus();
      status = {
        locked: Boolean(st.locked),
        authorized: Boolean(st.authorized),
        has_override: Boolean(st.has_override),
      };
      if (status.authorized) {
        await loadConfigFromServer();
      } else {
        originalConfig = null;
        draftConfig = null;
      }
    } catch {
      status = { locked: false, authorized: true, has_override: false };
      originalConfig = null;
      draftConfig = null;
    }

    updateSidebarChrome();
    renderContent();
  }

  return { open };
}
