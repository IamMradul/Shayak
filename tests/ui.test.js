import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FILTER_ALL, SCOPES, STATUS } from '../engine/constants.js';
import { evaluateAllSchemes } from '../engine/evaluator.js';
import { rankResults } from '../engine/ranker.js';
import { clearElement, el, sanitizeExternalUrl } from '../ui/dom.js';
import { formatLocalizedExplanation, renderResultsView } from '../ui/results.js';
import { applyShellTranslations } from '../ui/shell.js';
import {
  QUESTION_STEPS,
  humanizeSlug,
  readAndValidateStep,
  renderWizardStep,
} from '../ui/wizard.js';
import { createMockDom } from './helpers/mock-dom.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const schemes = JSON.parse(readFileSync(resolve(ROOT, 'data/schemes.json'), 'utf8'));
const enDict = JSON.parse(readFileSync(resolve(ROOT, 'i18n/en.json'), 'utf8'));

function t(key, vars = {}) {
  const tpl = enDict[key];
  return tpl
    ? String(tpl).replace(/\{(\w+)\}/g, (_, k) =>
        vars[k] !== undefined ? String(vars[k]) : `{${k}}`
      )
    : '';
}

function makeWizardParams(doc, container) {
  const back = doc.createElement('button');
  return {
    answers: {
      age: 35,
      gender: 'female',
      state: 'punjab',
      occupation: 'farmer',
      disability_status: true,
    },
    t,
    container,
    progressLabel: doc.createElement('p'),
    progressBar: doc.createElement('div'),
    progressFill: doc.createElement('div'),
    backButton: back,
    nextButton: doc.createElement('button'),
    skipButton: doc.createElement('button'),
    errorEl: doc.createElement('p'),
  };
}

function buildRankedSample() {
  const evalOut = evaluateAllSchemes(schemes, {
    age: 20,
    gender: 'female',
    state: 'punjab',
    occupation: 'unemployed',
    annual_income: 50000,
    social_category: 'sc',
    disability_status: true,
    student_status: true,
  });
  return rankResults(evalOut.results, evalOut.profile.state);
}

test('dom.js creates elements, handles events, clears nodes, and sanitizes URLs', () => {
  const { doc } = createMockDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    let clicked = false;
    const box = el(
      'div',
      {
        id: 'b',
        className: 'c',
        disabled: false,
        hidden: true,
        htmlFor: 'f',
        onClick: () => (clicked = true),
      },
      [null, undefined, 'hello', el('span', { text: 'world' })]
    );
    assert.equal(box.getAttribute('for'), 'f');
    assert.equal(box.getAttribute('hidden'), '');
    box.dispatchEvent('click');
    assert.equal(clicked, true);
    clearElement(box);
    assert.equal(box.children.length, 0);
    assert.equal(
      sanitizeExternalUrl('https://pmkisan.gov.in'),
      'https://pmkisan.gov.in/'
    );
    assert.equal(sanitizeExternalUrl('http://example.org'), 'http://example.org/');
    assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '#');
    assert.equal(sanitizeExternalUrl(42), '#');
    assert.equal(sanitizeExternalUrl('bad-url'), '#');
    assert.equal(humanizeSlug('street_vendor'), 'Street Vendor');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('wizard.js renders all 8 step types and reads/validates numeric and radio inputs', () => {
  const { doc, findFirst } = createMockDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const container = doc.createElement('div');
    const common = makeWizardParams(doc, container);
    for (let i = 0; i < QUESTION_STEPS.length; i += 1) {
      renderWizardStep({ ...common, stepIndex: i, focusHeading: i === 0 });
    }
    renderWizardStep({
      ...common,
      stepIndex: 0,
      answers: { age: 40 },
      focusHeading: true,
    });
    const ageInput = findFirst(container, (n) => n.attrs.name === 'age');
    const formMock = { elements: { namedItem: () => ageInput } };
    assert.equal(readAndValidateStep(0, formMock).value, 40);
    ageInput.value = ' ';
    assert.equal(readAndValidateStep(0, formMock).errorCode, 'validation.required');

    renderWizardStep({
      ...common,
      stepIndex: 1,
      answers: { gender: 'female' },
      focusHeading: false,
    });
    assert.equal(readAndValidateStep(1, container).value, 'female');
    assert.equal(
      readAndValidateStep(1, doc.createElement('form')).errorCode,
      'validation.required'
    );
    assert.equal(common.backButton.disabled, false);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('results.js renders interactive cards, triggers filters/docs/restart/print', () => {
  const { doc, win, findFirst, collectNodes } = createMockDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    const container = doc.createElement('div');
    const hooks = { filter: null, toggled: null, restarted: false };
    renderResultsView({
      rankedResults: buildRankedSample(),
      filters: { status: FILTER_ALL, scope: FILTER_ALL, category: FILTER_ALL },
      checkedDocs: new Set(['punjab-post-matric-sc::0']),
      onFilterChange: (f) => (hooks.filter = f),
      onToggleDoc: (k, c) => (hooks.toggled = { k, c }),
      onRestart: () => (hooks.restarted = true),
      t,
      container,
    });
    doc.getElementById('filter-status').value = STATUS.ELIGIBLE;
    doc.getElementById('filter-status').dispatchEvent('change');
    assert.equal(hooks.filter.status, STATUS.ELIGIBLE);
    doc.getElementById('filter-scope').value = SCOPES.STATE;
    doc.getElementById('filter-scope').dispatchEvent('change');
    assert.equal(hooks.filter.scope, SCOPES.STATE);
    doc.getElementById('filter-category').value = 'education';
    doc.getElementById('filter-category').dispatchEvent('change');
    assert.equal(hooks.filter.category, 'education');

    const firstDoc = findFirst(container, (n) => n.attrs.type === 'checkbox');
    firstDoc.checked = false;
    firstDoc.dispatchEvent('change');
    assert.deepEqual(hooks.toggled, { k: 'punjab-post-matric-sc::0', c: false });

    const buttons = collectNodes(container, (n) => n.tagName === 'button');
    buttons[0].dispatchEvent('click');
    buttons[1].dispatchEvent('click');
    assert.equal(hooks.restarted, true);
    assert.equal(win.printed, true);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('results.js renders empty filtered banner, fallback explanations, and placeholder binding', () => {
  const { doc, findFirst } = createMockDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const container = doc.createElement('div');
    renderResultsView({
      rankedResults: buildRankedSample(),
      filters: { status: STATUS.ELIGIBLE, scope: SCOPES.STATE, category: 'agriculture' },
      checkedDocs: new Set(),
      onFilterChange: () => {},
      onToggleDoc: () => {},
      onRestart: () => {},
      t,
      container,
      focusHeading: false,
    });
    assert.ok(
      findFirst(container, (n) => n.textContent === enDict['results.emptyFiltered'])
    );
    assert.equal(formatLocalizedExplanation({ explanation: 'fallback' }, t), 'fallback');

    const qaInput = doc.createElement('input');
    qaInput.setAttribute('id', 'qa-input');
    applyShellTranslations(t, 'en', doc);
    assert.equal(qaInput.placeholder, enDict['qa.placeholder']);
  } finally {
    globalThis.document = prevDoc;
  }
});
