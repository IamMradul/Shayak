import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CERTAINTIES } from '../engine/constants.js';
import { evaluateScheme } from '../engine/evaluator.js';
import { SUPPORTED_LANGS, createI18nManager } from '../i18n/loader.js';
import { applyShellTranslations } from '../ui/app.js';
import { formatLocalizedExplanation } from '../ui/results.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const loadLocaleFile = (lang) =>
  JSON.parse(readFileSync(resolve(ROOT, `i18n/${lang}.json`), 'utf8'));

const en = loadLocaleFile('en');
const hi = loadLocaleFile('hi');
const pa = loadLocaleFile('pa');
const SCHEMES = JSON.parse(readFileSync(resolve(ROOT, 'data/schemes.json'), 'utf8'));
const extractPlaceholders = (str) =>
  [...String(str).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function collectLeafRules(nodes, out = []) {
  for (const node of nodes) {
    if (Array.isArray(node.anyOf)) collectLeafRules(node.anyOf, out);
    else if (Array.isArray(node.allOf)) collectLeafRules(node.allOf, out);
    else out.push(node);
  }
  return out;
}

test('has every key from en.json present and non-empty with matching placeholders in hi/pa', () => {
  const enKeys = Object.keys(en);
  assert.ok(enKeys.length > 0);
  for (const key of enKeys) {
    assert.equal(typeof en[key], 'string');
    assert.ok(
      en[key].trim().length > 0 &&
        hi[key]?.trim().length > 0 &&
        pa[key]?.trim().length > 0
    );
    const enVars = extractPlaceholders(en[key]);
    assert.deepEqual(
      extractPlaceholders(hi[key]),
      enVars,
      `hi.json mismatch for "${key}"`
    );
    assert.deepEqual(
      extractPlaceholders(pa[key]),
      enVars,
      `pa.json mismatch for "${key}"`
    );
  }
});

test('includes localized title, benefit, documents, steps, and rule keys for every scheme', () => {
  for (const scheme of SCHEMES) {
    const keys = [
      `schemes.${scheme.id}.name`,
      `schemes.${scheme.id}.benefit`,
      ...scheme.required_documents.map((_, i) => `schemes.${scheme.id}.docs.${i}`),
      ...scheme.application_steps.map((_, i) => `schemes.${scheme.id}.steps.${i}`),
      ...(scheme.verify_notes || []).map(
        (n) => `schemes.${scheme.id}.verify_notes.${n.key}`
      ),
    ];
    for (const leaf of collectLeafRules(scheme.eligibility.rules)) {
      keys.push(`schemes.${scheme.id}.rules.${leaf.key}.label`);
      if (leaf.certainty === CERTAINTIES.MAYBE) {
        keys.push(`schemes.${scheme.id}.rules.${leaf.key}.reason`);
      }
    }
    for (const key of keys) {
      assert.ok(
        Object.hasOwn(en, key) && Object.hasOwn(hi, key) && Object.hasOwn(pa, key),
        `Missing ${key}`
      );
    }
  }
});

test('localizes evaluator explanation messages in Hindi and Punjabi', async () => {
  const locales = { en, hi, pa };
  const manager = createI18nManager(async (url) => {
    const lang = url.match(/\/([a-z]{2})\.json$/)?.[1];
    return { ok: true, status: 200, json: async () => locales[lang] };
  });

  const pmKisan = SCHEMES.find((s) => s.id === 'pm-kisan');
  const evaluated = evaluateScheme(pmKisan, {
    age: 35,
    occupation: 'farmer',
    annual_income: 100000,
  });

  await manager.setLanguage('hi');
  assert.match(formatLocalizedExplanation(evaluated, manager.t), /PM-KISAN|वयस्क किसान/);
  await manager.setLanguage('pa');
  assert.match(formatLocalizedExplanation(evaluated, manager.t), /PM-KISAN|ਬਾਲਗ ਕਿਸਾਨ/);
});

test('lazy-loads locale files, skips duplicate fetches on cache hit, and updates <html lang>', async () => {
  const fetchedUrls = [];
  const locales = { en, hi, pa };
  const manager = createI18nManager(async (url) => {
    fetchedUrls.push(url);
    const lang = url.match(/\/([a-z]{2})\.json$/)?.[1];
    return lang && SUPPORTED_LANGS.includes(lang)
      ? { ok: true, status: 200, json: async () => locales[lang] }
      : { ok: false, status: 404 };
  });

  const elements = new Map([['app-title', { textContent: '' }]]);
  const mockDoc = {
    documentElement: { lang: 'en' },
    title: '',
    getElementById: (id) => elements.get(id) || null,
  };

  await manager.setLanguage('en');
  applyShellTranslations(manager.t, 'en', mockDoc);
  await manager.setLanguage('hi');
  await manager.setLanguage('hi');
  assert.deepEqual(fetchedUrls, ['./i18n/en.json', './i18n/hi.json']);
  assert.equal(manager.getLanguage(), 'hi');
  assert.deepEqual(manager.getLoadedLanguages(), ['en', 'hi']);
  applyShellTranslations(manager.t, 'hi', mockDoc);
  assert.equal(mockDoc.documentElement.lang, 'hi');
  assert.equal(elements.get('app-title').textContent, hi['app.title']);
});

test('handles missing keys, fallback templates, unsupported languages, and fetch errors in loader.js', async () => {
  const partialManager = createI18nManager(async (url) => {
    const lang = url.match(/\/([a-z]{2})\.json$/)?.[1];
    return {
      ok: true,
      status: 200,
      json: async () =>
        lang === 'en' ? { onlyEn: 'English fallback', greet: 'Hi {name}' } : {},
    };
  });

  assert.equal(partialManager.t('non.existent.before.load'), '');
  await partialManager.setLanguage('fr');
  assert.equal(partialManager.getLanguage(), 'en');

  await partialManager.setLanguage('hi');
  assert.equal(partialManager.t('onlyEn'), 'English fallback');
  assert.equal(partialManager.t('missing.key'), '');
  assert.equal(partialManager.t('greet', {}), 'Hi {name}');

  const failingManager = createI18nManager(async () => ({ ok: false, status: 503 }));
  await assert.rejects(() => failingManager.loadLocale('en'), /HTTP 503/);
});
