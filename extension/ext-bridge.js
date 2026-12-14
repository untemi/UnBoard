(() => {
  // Only initialize the extension bridge when running inside a browser extension context.
  // When index.html is served directly by the Rust web server, this script is a safe no-op.
  if (!globalThis.chrome?.storage?.sync || !globalThis.chrome?.runtime?.id) {
    return;
  }

  const DEFAULT_API_URL = 'http://127.0.0.1:6868';
  const KEY_API_URL = 'apiUrl';
  const KEY_DASHBOARD_CACHE = 'dashboardCache';
  const KEY_WIDGET_CACHE = 'widgetDataCache';
  const KEY_READ_ITEMS = 'readItems';
  const KEY_HIDE_READ_WIDGETS = 'hideReadWidgets';
  const KEY_ICON_CACHE = 'iconCache';

  function toOriginPattern(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return `${parsed.origin}/*`;
    } catch {
      return null;
    }
  }

  globalThis.UNBOARD_EXT_BRIDGE = {
    getExtensionVersion() {
      try {
        return chrome.runtime.getManifest().version || null;
      } catch {
        return null;
      }
    },

    async getApiUrl() {
      try {
        const result = await chrome.storage.sync.get({ [KEY_API_URL]: DEFAULT_API_URL });
        return result[KEY_API_URL] || DEFAULT_API_URL;
      } catch {
        return DEFAULT_API_URL;
      }
    },

    async setApiUrl(url) {
      const value = (url || '').trim().replace(/\/+$/, '') || DEFAULT_API_URL;
      await chrome.storage.sync.set({ [KEY_API_URL]: value });
      return value;
    },

    async getBootCache() {
      try {
        const result = await chrome.storage.local.get([
          KEY_DASHBOARD_CACHE,
          KEY_WIDGET_CACHE,
          KEY_READ_ITEMS,
          KEY_HIDE_READ_WIDGETS,
          KEY_ICON_CACHE,
        ]);
        return {
          dashboard: result[KEY_DASHBOARD_CACHE] || null,
          widgets:
            result[KEY_WIDGET_CACHE] && typeof result[KEY_WIDGET_CACHE] === 'object'
              ? result[KEY_WIDGET_CACHE]
              : {},
          readItems: Array.isArray(result[KEY_READ_ITEMS]) ? result[KEY_READ_ITEMS] : [],
          hideReadWidgets:
            result[KEY_HIDE_READ_WIDGETS] && typeof result[KEY_HIDE_READ_WIDGETS] === 'object'
              ? result[KEY_HIDE_READ_WIDGETS]
              : {},
          icons:
            result[KEY_ICON_CACHE] && typeof result[KEY_ICON_CACHE] === 'object'
              ? result[KEY_ICON_CACHE]
              : {},
        };
      } catch {
        return { dashboard: null, widgets: {}, readItems: [], hideReadWidgets: {}, icons: {} };
      }
    },

    async getCachedDashboard() {
      try {
        const result = await chrome.storage.local.get(KEY_DASHBOARD_CACHE);
        return result[KEY_DASHBOARD_CACHE] || null;
      } catch {
        return null;
      }
    },

    async setCachedDashboard(payload) {
      try {
        await chrome.storage.local.set({ [KEY_DASHBOARD_CACHE]: payload });
      } catch {
        // Ignore quota errors
      }
    },

    async getWidgetDataCache() {
      try {
        const result = await chrome.storage.local.get(KEY_WIDGET_CACHE);
        return result[KEY_WIDGET_CACHE] && typeof result[KEY_WIDGET_CACHE] === 'object'
          ? result[KEY_WIDGET_CACHE]
          : {};
      } catch {
        return {};
      }
    },

    async setWidgetDataCache(cacheMap) {
      try {
        await chrome.storage.local.set({ [KEY_WIDGET_CACHE]: cacheMap });
      } catch {
        // Ignore quota errors
      }
    },

    async getLocalReadItems() {
      try {
        const result = await chrome.storage.local.get(KEY_READ_ITEMS);
        return Array.isArray(result[KEY_READ_ITEMS]) ? result[KEY_READ_ITEMS] : [];
      } catch {
        return [];
      }
    },

    async setLocalReadItems(items) {
      try {
        await chrome.storage.local.set({ [KEY_READ_ITEMS]: items });
      } catch {
        // Ignore quota errors
      }
    },

    onReadItemsChanged(callback) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes[KEY_READ_ITEMS]) {
          const val = changes[KEY_READ_ITEMS].newValue;
          if (Array.isArray(val)) callback(val);
        }
      });
    },

    async setHideReadWidgets(map) {
      try {
        await chrome.storage.local.set({ [KEY_HIDE_READ_WIDGETS]: map });
      } catch {
        // Ignore quota errors
      }
    },

    onHideReadWidgetsChanged(callback) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes[KEY_HIDE_READ_WIDGETS]) {
          const val = changes[KEY_HIDE_READ_WIDGETS].newValue;
          if (val && typeof val === 'object') callback(val);
        }
      });
    },

    async setIconCache(map) {
      try {
        await chrome.storage.local.set({ [KEY_ICON_CACHE]: map });
      } catch {
        // Ignore quota errors
      }
    },

    async ensureHostPermission(rawUrl) {
      const pattern = toOriginPattern(rawUrl);
      if (!pattern) return false;
      try {
        const alreadyHas = await chrome.permissions.contains({ origins: [pattern] });
        if (alreadyHas) return true;
        return await chrome.permissions.request({ origins: [pattern] });
      } catch {
        return false;
      }
    },

    onApiUrlChanged(callback) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'sync' && changes[KEY_API_URL]) {
          callback(changes[KEY_API_URL].newValue);
        }
      });
    },
  };
})();
