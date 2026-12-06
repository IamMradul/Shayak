import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createI18nManager, SUPPORTED_LANGS } from '../i18n/loader.js';
import { evaluateScheme } from '../engine/evaluator.js';
import { formatLocalizedExplanation } from '../ui/results.js';
import { applyShellTranslations } from '../ui/app.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

function loadLocaleFile(lang) {
  return JSON.parse(readFileSync(resolve(ROOT, `i18n/${lang}.json`), 'utf8'));
}

function extractPlaceholders(str) {
  return [...String(str).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

function collectLeafRules(nodes, out = []) {
  for (const node of nodes) {
    if (Array.isArray(node.anyOf)) {
      collectLeafRules(node.anyOf, out);
    } else if (Array.isArray(node.allOf)) {
      collectLeafRules(node.allOf, out);
    } else {
      out.push(node);
    }
  }
  return out;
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

  it('includes localized title, benefit, documents, steps, and rule keys for every scheme in all 3 languages', () => {
    for (const scheme of schemes) {
      const requiredKeys = [
        `schemes.${scheme.id}.name`,
        `schemes.${scheme.id}.benefit`,
        ...scheme.required_documents.map((_, i) => `schemes.${scheme.id}.docs.${i}`),
        ...scheme.application_steps.map((_, i) => `schemes.${scheme.id}.steps.${i}`),
      ];

      for (const leaf of collectLeafRules(scheme.eligibility.rules)) {
        requiredKeys.push(`schemes.${scheme.id}.rules.${leaf.key}.label`);
        if (leaf.certainty === 'maybe') {
          requiredKeys.push(`schemes.${scheme.id}.rules.${leaf.key}.reason`);
        }
      }

      if (Array.isArray(scheme.verify_notes)) {
        for (const note of scheme.verify_notes) {
          requiredKeys.push(`schemes.${scheme.id}.verify_notes.${note.key}`);
        }
      }

      for (const key of requiredKeys) {
        assert.ok(Object.hasOwn(en, key), `en.json missing ${key}`);
        assert.ok(Object.hasOwn(hi, key), `hi.json missing ${key}`);
        assert.ok(Object.hasOwn(pa, key), `pa.json missing ${key}`);
      }
    }
  });

  it('localizes evaluator explanation messages in Hindi and Punjabi', async () => {
    const locales = { en, hi, pa };
    const manager = createI18nManager(async (url) => {
      const lang = url.match(/\/([a-z]{2})\.json$/)?.[1];
      return { ok: true, status: 200, json: async () => locales[lang] };
    });

    const pmKisan = schemes.find((s) => s.id === 'pm-kisan');
    const evaluated = evaluateScheme(pmKisan, {
      age: 35,
      occupation: 'farmer',
      annual_income: 100000,
    });

    await manager.setLanguage('hi');
    const hiText = formatLocalizedExplanation(evaluated, manager.t);
    assert.match(hiText, /PM-KISAN|वयस्क किसान/);

    await manager.setLanguage('pa');
    const paText = formatLocalizedExplanation(evaluated, manager.t);
    assert.match(paText, /PM-KISAN|ਬਾਲਗ ਕਿਸਾਨ/);
  });

  it('lazy-loads locale files on demand, updates <html lang>, and provides language announcement', async () => {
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

    const elements = new Map([
      ['app-title', { textContent: '' }],
      ['lang-label', { textContent: '' }],
    ]);
    const mockDoc = {
      documentElement: { lang: 'en' },
      title: '',
      getElementById: (id) => elements.get(id) || null,
    };

    await manager.setLanguage('en');
    assert.deepEqual(fetchedUrls, ['./i18n/en.json']);
    applyShellTranslations(manager.t, 'en', mockDoc);
    assert.equal(mockDoc.documentElement.lang, 'en');

    await manager.setLanguage('hi');
    assert.deepEqual(fetchedUrls, ['./i18n/en.json', './i18n/hi.json']);
    applyShellTranslations(manager.t, 'hi', mockDoc);
    assert.equal(mockDoc.documentElement.lang, 'hi');
    assert.equal(elements.get('app-title').textContent, hi['app.title']);
    assert.ok(manager.t('app.langChanged').includes('हिन्दी'));

    await manager.setLanguage('hi');
    assert.equal(fetchedUrls.length, 2, 'Cached locale should not be re-fetched');

    await manager.setLanguage('pa');
    assert.deepEqual(fetchedUrls, ['./i18n/en.json', './i18n/hi.json', './i18n/pa.json']);
    applyShellTranslations(manager.t, 'pa', mockDoc);
    assert.equal(mockDoc.documentElement.lang, 'pa');
    assert.ok(manager.t('app.langChanged').includes('ਪੰਜਾਬੀ'));
  });
});
