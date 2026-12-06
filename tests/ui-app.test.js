import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { initApp } from '../ui/app.js';
import { QUESTION_STEPS } from '../ui/wizard.js';
import { createAppShellDom } from './helpers/mock-dom.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const schemes = JSON.parse(readFileSync(resolve(ROOT, 'data/schemes.json'), 'utf8'));
const enDict = JSON.parse(readFileSync(resolve(ROOT, 'i18n/en.json'), 'utf8'));
const hiDict = JSON.parse(readFileSync(resolve(ROOT, 'i18n/hi.json'), 'utf8'));

function createMockFetch({
  qaEnabled = true,
  failSchemes = false,
  failQa = false,
  failLang = null,
} = {}) {
  return async (url) => {
    if (url.includes('en.json'))
      return { ok: true, status: 200, json: async () => enDict };
    if (url.includes('hi.json')) {
      return failLang === 'hi'
        ? { ok: false, status: 500 }
        : { ok: true, status: 200, json: async () => hiDict };
    }
    if (url.includes('schemes.json')) {
      return failSchemes
        ? { ok: false, status: 500 }
        : { ok: true, status: 200, json: async () => schemes };
    }
    if (url.includes('api/config'))
      return { ok: true, status: 200, json: async () => ({ qaEnabled }) };
    if (url.includes('api/qa')) {
      if (failQa) throw new Error('network error');
      return {
        ok: true,
        status: 200,
        json: async () => ({ answer: 'Aadhaar needed.', matchedSchemes: [schemes[0]] }),
      };
    }
    return { ok: false, status: 404 };
  };
}

test('initApp bootstraps wizard, walks through steps, handles errors/Escape, and renders results', async () => {
  const { doc, win, findFirst } = createAppShellDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    await initApp(doc, win, createMockFetch({ qaEnabled: true }));
    assert.equal(doc.getElementById('qa-section').hidden, false);

    // Trigger validation error on step 0, then clear via Escape
    doc.getElementById('wizard-form').dispatchEvent('submit');
    assert.equal(doc.getElementById('question-error').hidden, false);
    doc.getElementById('wizard-form').dispatchEvent('keydown', { key: 'Escape' });
    assert.equal(doc.getElementById('question-error').hidden, true);

    // Fill step 0, advance, test Back, then skip through remaining steps to reach Results
    findFirst(
      doc.getElementById('question-container'),
      (n) => n.attrs.name === 'age'
    ).value = '35';
    doc.getElementById('wizard-form').dispatchEvent('submit');
    doc.getElementById('btn-back').dispatchEvent('click');
    for (let i = 0; i < QUESTION_STEPS.length; i += 1) {
      doc.getElementById('btn-skip').dispatchEvent('click');
    }
    assert.equal(doc.getElementById('results-section').hidden, false);

    // Re-render results via language switch
    doc.getElementById('lang-select').value = 'hi';
    await doc
      .getElementById('lang-select')
      .listeners.change[0]({ target: doc.getElementById('lang-select') });
    assert.equal(doc.documentElement.lang, 'hi');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('initApp switches between Check, How It Works, and Privacy views via clicks and URL hash', async () => {
  const { doc, win } = createAppShellDom('#how-it-works-card');
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    await initApp(doc, win, createMockFetch({ qaEnabled: false }));
    assert.equal(doc.getElementById('info-how-it-works').hidden, false);
    assert.equal(
      doc.getElementById('nav-how-it-works').getAttribute('aria-current'),
      'page'
    );

    doc.getElementById('nav-privacy').dispatchEvent('click');
    assert.equal(doc.getElementById('info-privacy').hidden, false);
    assert.equal(doc.getElementById('nav-privacy').getAttribute('aria-current'), 'page');

    doc.getElementById('btn-back-from-privacy').dispatchEvent('click');
    assert.equal(doc.getElementById('navigator-workspace').hidden, false);
    win.triggerHashChange('#footer-privacy');
    assert.equal(doc.getElementById('info-privacy').hidden, false);
    doc.getElementById('nav-navigator').dispatchEvent('click');
    assert.equal(doc.getElementById('navigator-workspace').hidden, false);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('initApp handles schemes load error + retry, Q&A submission + error, and locale error', async () => {
  const { doc, win, findFirst } = createAppShellDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  let shouldFailSchemes = true;
  const fetchFn = (url) =>
    createMockFetch({ qaEnabled: true, failSchemes: shouldFailSchemes, failLang: 'hi' })(
      url
    );

  try {
    await initApp(doc, win, fetchFn);
    const retryBtn = findFirst(
      doc.getElementById('question-container'),
      (n) => n.tagName === 'button'
    );
    assert.ok(retryBtn);

    shouldFailSchemes = false;
    await retryBtn.listeners.click[0]({});
    assert.equal(doc.getElementById('wizard-section').hidden, false);

    doc.getElementById('qa-input').value = 'PM-KISAN docs';
    await doc.getElementById('qa-form').listeners.submit[0]({ preventDefault: () => {} });
    assert.equal(doc.getElementById('qa-answer').hidden, false);

    doc.getElementById('lang-select').value = 'hi';
    await doc
      .getElementById('lang-select')
      .listeners.change[0]({ target: doc.getElementById('lang-select') });
    assert.equal(doc.getElementById('question-error').hidden, false);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
