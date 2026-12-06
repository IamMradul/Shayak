/**
 * @fileoverview Lazy-loading i18n manager for English (en), Hindi (hi), and Punjabi (pa).
 */

export const SUPPORTED_LANGS = Object.freeze(['en', 'hi', 'pa']);
export const DEFAULT_LANG = 'en';

/**
 * Formats {var} placeholders in a translation string safely.
 * @param {string} template
 * @param {Record<string, string|number>} [vars]
 * @returns {string}
 */
export function formatTemplate(template, vars = {}) {
  return String(template).replace(/\{(\w+)\}/g, (_, key) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`
  );
}

/**
 * Creates a lazy-loading translation store.
 * Only fetches the requested locale JSON on demand and caches it in memory.
 * @param {(url: string) => Promise<Response>} [fetcher]
 */
export function createI18nManager(fetcher = (url) => fetch(url)) {
  const cache = new Map();
  let activeLang = DEFAULT_LANG;

  /**
   * Loads a single locale JSON file if not already cached.
   * @param {string} lang
   * @returns {Promise<Record<string, string>>}
   */
  async function loadLocale(lang) {
    const normalized = SUPPORTED_LANGS.includes(lang) ? lang : DEFAULT_LANG;
    if (cache.has(normalized)) {
      return cache.get(normalized);
    }

    const res = await fetcher(`./i18n/${normalized}.json`);
    if (!res.ok) {
      throw new Error(`Failed to load locale ${normalized}: HTTP ${res.status}`);
    }
    const dict = await res.json();
    cache.set(normalized, dict);
    return dict;
  }

  /**
   * Switches the active language, lazy-loading it (and English fallback if needed).
   * @param {string} lang
   * @returns {Promise<string>}
   */
  async function setLanguage(lang) {
    const target = SUPPORTED_LANGS.includes(lang) ? lang : DEFAULT_LANG;
    if (!cache.has(DEFAULT_LANG)) {
      await loadLocale(DEFAULT_LANG);
    }
    if (target !== DEFAULT_LANG) {
      await loadLocale(target);
    }
    activeLang = target;
    return activeLang;
  }

  /**
   * Translates a key in the active language with English fallback.
   * @param {string} key
   * @param {Record<string, string|number>} [vars]
   * @returns {string}
   */
  function t(key, vars = {}) {
    const activeDict = cache.get(activeLang) || {};
    const fallbackDict = cache.get(DEFAULT_LANG) || {};
    const raw = activeDict[key] || fallbackDict[key] || '';
    return raw ? formatTemplate(raw, vars) : '';
  }

  return {
    setLanguage,
    loadLocale,
    t,
    getLanguage: () => activeLang,
    getLoadedLanguages: () => [...cache.keys()],
  };
}
