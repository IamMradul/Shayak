import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createI18nManager, SUPPORTED_LANGS } from '../i18n/loader.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

function loadLocaleFile(lang) {
  return JSON.parse(readFileSync(resolve(ROOT, `i18n/${lang}.json`), 'utf8'));
}

function extractPlaceholders(str) {
  return [...String(str).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

describe('i18n translation files and lazy loader', () => {
  const en = loadLocaleFile('en');
  const hi = loadLocaleFile('hi');
  const pa = loadLocaleFile('pa');
  const schemes = JSON.parse(readFileSync(resolve(ROOT, 'data/schemes.json'), 'utf8'));

  it('has every key from en.json present and non-empty in hi.json and pa.json', () => {
    const enKeys = Object.keys(en);
    assert.ok(enKeys.length > 0);

    for (const key of enKeys) {
      assert.equal(typeof en[key], 'string');
      assert.ok(en[key].trim().length > 0, `en.json key "${key}" must be non-empty`);

      assert.ok(Object.hasOwn(hi, key), `hi.json is missing key "${key}"`);
      assert.ok(hi[key].trim().length > 0, `hi.json key "${key}" must be non-empty`);

      assert.ok(Object.hasOwn(pa, key), `pa.json is missing key "${key}"`);
      assert.ok(pa[key].trim().length > 0, `pa.json key "${key}" must be non-empty`);

      const enVars = extractPlaceholders(en[key]);
      assert.deepEqual(
        extractPlaceholders(hi[key]),
        enVars,
        `hi.json placeholders mismatch for "${key}"`
      );
      assert.deepEqual(
        extractPlaceholders(pa[key]),
        enVars,
        `pa.json placeholders mismatch for "${key}"`
      );
    }
  });

  it('includes localized title and benefit keys for every scheme in schemes.json', () => {
    for (const scheme of schemes) {
      assert.ok(
        Object.hasOwn(en, `schemes.${scheme.id}.name`),
        `Missing i18n name key for ${scheme.id}`
      );
      assert.ok(
        Object.hasOwn(en, `schemes.${scheme.id}.benefit`),
        `Missing i18n benefit key for ${scheme.id}`
      );
    }
  });

  it('lazy-loads locale files on demand and caches them', async () => {
    const fetchedUrls = [];
    const locales = { en, hi, pa };
    const manager = createI18nManager(async (url) => {
      fetchedUrls.push(url);
      const match = url.match(/\/([a-z]{2})\.json$/);
      const lang = match?.[1];
      if (!lang || !SUPPORTED_LANGS.includes(lang)) {
        return { ok: false, status: 404 };
      }
      return {
        ok: true,
        status: 200,
        json: async () => locales[lang],
      };
    });

    await manager.setLanguage('en');
    assert.deepEqual(fetchedUrls, ['./i18n/en.json']);
    assert.deepEqual(manager.getLoadedLanguages(), ['en']);

    await manager.setLanguage('hi');
    assert.deepEqual(fetchedUrls, ['./i18n/en.json', './i18n/hi.json']);
    assert.equal(manager.getLanguage(), 'hi');
    assert.equal(manager.t('app.title'), hi['app.title']);

    await manager.setLanguage('hi');
    assert.equal(fetchedUrls.length, 2, 'Cached locale should not be re-fetched');

    await manager.setLanguage('pa');
    assert.deepEqual(fetchedUrls, ['./i18n/en.json', './i18n/hi.json', './i18n/pa.json']);
    assert.equal(manager.t('app.title'), pa['app.title']);
  });
});
