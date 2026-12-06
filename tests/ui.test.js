import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { clearElement, el, sanitizeExternalUrl } from '../ui/dom.js';
import {
  QUESTION_STEPS,
  humanizeSlug,
  readAndValidateStep,
  renderWizardStep,
} from '../ui/wizard.js';
import { formatLocalizedExplanation, renderResultsView } from '../ui/results.js';
import { evaluateAllSchemes } from '../engine/evaluator.js';
import { rankResults } from '../engine/ranker.js';
import { applyShellTranslations } from '../ui/app.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const schemes = JSON.parse(readFileSync(resolve(ROOT, 'data/schemes.json'), 'utf8'));
const enDict = JSON.parse(readFileSync(resolve(ROOT, 'i18n/en.json'), 'utf8'));

function createTranslator(dict) {
  return (key, vars = {}) => {
    const tpl = dict[key];
    if (!tpl) {
      return '';
    }
    return String(tpl).replace(/\{(\w+)\}/g, (_, k) =>
      vars[k] !== undefined ? String(vars[k]) : `{${k}}`
    );
  };
}

function createMockDom() {
  const byId = new Map();

  class MockNode {
    constructor(tagName) {
      this.tagName = tagName;
      this.attrs = {};
      this.children = [];
      this.listeners = {};
      this.textContent = '';
      this.className = '';
      this.value = '';
      this.checked = false;
      this.selected = false;
      this.disabled = false;
      this.hidden = false;
      this.placeholder = '';
      this.focused = false;
    }

    setAttribute(k, v) {
      this.attrs[k] = v;
      if (k === 'id') {
        byId.set(v, this);
      } else if (k === 'value') {
        this.value = String(v);
      }
    }

    getAttribute(k) {
      return this.attrs[k];
    }

    appendChild(child) {
      this.children.push(child);
      return child;
    }

    replaceChildren(...nodes) {
      this.children = nodes;
    }

    addEventListener(type, fn) {
      this.listeners[type] = this.listeners[type] || [];
      this.listeners[type].push(fn);
    }

    dispatchEvent(type) {
      for (const fn of this.listeners[type] || []) {
        fn({ type, target: this });
      }
    }

    focus() {
      this.focused = true;
    }

    querySelector(selector) {
      if (selector.includes(':checked')) {
        const match = selector.match(/name="([^"]+)"/);
        const targetName = match ? match[1] : null;
        return findFirst(
          this,
          (n) => (!targetName || n.attrs.name === targetName) && n.checked === true
        );
      }
      return null;
    }
  }

  function findFirst(root, pred) {
    if (pred(root)) {
      return root;
    }
    for (const child of root.children || []) {
      const hit = findFirst(child, pred);
      if (hit) {
        return hit;
      }
    }
    return null;
  }

  const doc = {
    documentElement: { lang: 'en' },
    title: '',
    createElement(tag) {
      return new MockNode(tag.toLowerCase());
    },
    createTextNode(text) {
      return { textContent: String(text), children: [] };
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
  };

  return { doc, MockNode, byId, findFirst };
}

describe('UI DOM helpers, wizard renderer, and results view', () => {
  const t = createTranslator(enDict);

  it('safely creates DOM nodes, filters URLs, and formats slugs', () => {
    const { doc, MockNode } = createMockDom();
    const prevDoc = globalThis.document;
    globalThis.document = doc;

    try {
      let clicked = false;
      const box = el(
        'div',
        {
          id: 'test-box',
          className: 'sample',
          disabled: false,
          hidden: true,
          htmlFor: 'field-a',
          onClick: () => {
            clicked = true;
          },
        },
        [null, undefined, 'hello', el('span', { text: 'world' })]
      );
      assert.equal(box.className, 'sample');
      assert.equal(box.getAttribute('for'), 'field-a');
      assert.equal(box.getAttribute('hidden'), '');
      assert.equal(box.children.length, 2);
      box.dispatchEvent('click');
      assert.equal(clicked, true);

      clearElement(box);
      assert.equal(box.children.length, 0);
      assert.ok(box instanceof MockNode);

      assert.equal(
        sanitizeExternalUrl('https://pmkisan.gov.in'),
        'https://pmkisan.gov.in/'
      );
      assert.equal(sanitizeExternalUrl('http://example.org'), 'http://example.org/');
      assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '#');
      assert.equal(sanitizeExternalUrl(42), '#');
      assert.equal(sanitizeExternalUrl('not a url'), '#');

      assert.equal(humanizeSlug('street_vendor'), 'Street Vendor');
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it('renders wizard steps across number, select, radio, and boolean inputs and validates them', () => {
    const { doc, findFirst } = createMockDom();
    const prevDoc = globalThis.document;
    globalThis.document = doc;

    try {
      const container = doc.createElement('div');
      const progressLabel = doc.createElement('p');
      const progressBar = doc.createElement('div');
      const progressFill = doc.createElement('div');
      progressFill.style = {};
      const backBtn = doc.createElement('button');
      const nextBtn = doc.createElement('button');
      const skipBtn = doc.createElement('button');
      const errorEl = doc.createElement('p');

      const answers = {
        age: 35,
        gender: 'female',
        state: 'punjab',
        occupation: 'farmer',
        disability_status: true,
      };

      for (let i = 0; i < QUESTION_STEPS.length; i += 1) {
        renderWizardStep({
          stepIndex: i,
          answers,
          t,
          container,
          progressLabel,
          progressBar,
          progressFill,
          backButton: backBtn,
          nextButton: nextBtn,
          skipButton: skipBtn,
          errorEl,
          focusHeading: i === 0,
        });
      }

      // Render step 0 (number) and test form reading
      renderWizardStep({
        stepIndex: 0,
        answers: { age: 40 },
        t,
        container,
        progressLabel,
        progressBar,
        progressFill,
        backButton: backBtn,
        nextButton: nextBtn,
        skipButton: skipBtn,
        errorEl,
        focusHeading: true,
      });
      const ageInput = findFirst(container, (n) => n.attrs.name === 'age');
      const numberForm = { elements: { namedItem: () => ageInput } };
      assert.equal(readAndValidateStep(0, numberForm).value, 40);
      ageInput.value = ' ';
      assert.equal(readAndValidateStep(0, numberForm).errorCode, 'validation.required');

      // Render step 1 (radio) and validate checked / unchecked
      renderWizardStep({
        stepIndex: 1,
        answers: { gender: 'female' },
        t,
        container,
        progressLabel,
        progressBar,
        progressFill,
        backButton: backBtn,
        nextButton: nextBtn,
        skipButton: skipBtn,
        errorEl,
        focusHeading: false,
      });
      assert.equal(readAndValidateStep(1, container).value, 'female');
      assert.equal(
        readAndValidateStep(1, doc.createElement('form')).errorCode,
        'validation.required'
      );
      assert.equal(backBtn.disabled, false);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it('renders full results view, triggers filters/docs/restart/print, and translates shell elements', () => {
    const { doc, findFirst } = createMockDom();
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    let printed = false;
    globalThis.document = doc;
    globalThis.window = {
      print: () => {
        printed = true;
      },
    };

    try {
      const container = doc.createElement('div');
      const evaluated = evaluateAllSchemes(schemes, {
        age: 20,
        gender: 'female',
        state: 'punjab',
        occupation: 'unemployed',
        annual_income: 50000,
        social_category: 'sc',
        disability_status: true,
        student_status: true,
      });
      const ranked = rankResults(evaluated.results, evaluated.profile.state);
      const checkedDocs = new Set(['punjab-post-matric-sc::0']);
      let lastFilter = null;
      let toggled = null;
      let restarted = false;

      renderResultsView({
        rankedResults: ranked,
        filters: { status: 'all', scope: 'all', category: 'all' },
        checkedDocs,
        onFilterChange: (next) => {
          lastFilter = next;
        },
        onToggleDoc: (k, checked) => {
          toggled = { k, checked };
        },
        onRestart: () => {
          restarted = true;
        },
        t,
        container,
        focusHeading: true,
      });

      const statusSel = doc.getElementById('filter-status');
      statusSel.value = 'eligible';
      statusSel.dispatchEvent('change');
      assert.equal(lastFilter.status, 'eligible');

      const scopeSel = doc.getElementById('filter-scope');
      scopeSel.value = 'state';
      scopeSel.dispatchEvent('change');
      assert.equal(lastFilter.scope, 'state');

      const catSel = doc.getElementById('filter-category');
      catSel.value = 'education';
      catSel.dispatchEvent('change');
      assert.equal(lastFilter.category, 'education');

      const firstDoc = findFirst(container, (n) => n.attrs.type === 'checkbox');
      firstDoc.checked = false;
      firstDoc.dispatchEvent('change');
      assert.deepEqual(toggled, { k: 'punjab-post-matric-sc::0', checked: false });

      const buttons = [];
      const collectButtons = (node) => {
        if (node.tagName === 'button') buttons.push(node);
        for (const c of node.children || []) collectButtons(c);
      };
      collectButtons(container);
      buttons[0].dispatchEvent('click');
      buttons[1].dispatchEvent('click');
      assert.equal(restarted, true);
      assert.equal(printed, true);

      // Filtered empty state
      renderResultsView({
        rankedResults: ranked,
        filters: { status: 'eligible', scope: 'state', category: 'agriculture' },
        checkedDocs,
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

      assert.equal(
        formatLocalizedExplanation({ explanation: 'fallback text' }, t),
        'fallback text'
      );

      const qaInput = doc.createElement('input');
      qaInput.setAttribute('id', 'qa-input');
      const footerHeading = doc.createElement('h2');
      footerHeading.setAttribute('id', 'footer-links-heading');
      applyShellTranslations(t, 'en', doc);
      assert.equal(footerHeading.textContent, enDict['footer.linksHeading']);
      assert.equal(qaInput.placeholder, enDict['qa.placeholder']);
    } finally {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
    }
  });
});
