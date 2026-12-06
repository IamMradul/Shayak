/**
 * @fileoverview Lightweight pure-JS mock DOM/Window helpers for zero-dependency UI tests.
 */

function findFirst(root, pred) {
  if (pred(root)) return root;
  for (const child of root.children || []) {
    const hit = findFirst(child, pred);
    if (hit) return hit;
  }
  return null;
}

function collectNodes(root, pred, out = []) {
  if (pred(root)) out.push(root);
  for (const child of root.children || []) collectNodes(child, pred, out);
  return out;
}

function makeClassList(node) {
  return {
    toggle: (cls, force) => {
      const list = new Set(
        String(node.className || '')
          .split(/\s+/)
          .filter(Boolean)
      );
      if (force) list.add(cls);
      else list.delete(cls);
      node.className = [...list].join(' ');
    },
  };
}

class MockNode {
  constructor(tagName, byId) {
    this.tagName = tagName;
    this._byId = byId;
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
    this.scrolledIntoView = false;
    this.classList = makeClassList(this);
    this.elements = {
      namedItem: (name) => findFirst(this, (n) => n.attrs.name === name),
    };
  }
  setAttribute(k, v) {
    this.attrs[k] = v;
    if (k === 'id') this._byId.set(v, this);
    else if (k === 'value') this.value = String(v);
  }
  getAttribute(k) {
    return this.attrs[k];
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  appendChild(child) {
    this.children.push(child);
    return child;
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  addEventListener(type, fn) {
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  }
  dispatchEvent(type, extra = {}) {
    const event = { type, target: this, preventDefault: () => {}, ...extra };
    for (const fn of this.listeners[type] || []) fn(event);
  }
  focus() {
    this.focused = true;
  }
  scrollIntoView() {
    this.scrolledIntoView = true;
  }
  querySelector(selector) {
    if (selector.includes(':checked')) {
      const name = selector.match(/name="([^"]+)"/)?.[1];
      return findFirst(
        this,
        (n) => (!name || n.attrs.name === name) && n.checked === true
      );
    }
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      return findFirst(this, (n) => String(n.className).split(/\s+/).includes(cls));
    }
    return null;
  }
}

/**
 * Creates a fresh isolated mock Document, Window, and query helpers.
 * @param {string} [initialHash]
 */
export function createMockDom(initialHash = '') {
  const byId = new Map();
  const anchors = [];
  const winListeners = {};

  const registerEl = (tag, id, attrs = {}) => {
    const node = new MockNode(tag, byId);
    if (id) node.setAttribute('id', id);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };

  const doc = {
    documentElement: { lang: 'en' },
    title: '',
    createElement: (tag) => new MockNode(tag.toLowerCase(), byId),
    createTextNode: (text) => ({ textContent: String(text), children: [] }),
    getElementById: (id) => byId.get(id) || null,
    querySelectorAll: () => anchors,
  };

  const win = {
    location: { hash: initialHash },
    setTimeout: (fn) => fn(),
    print: () => {
      win.printed = true;
    },
    addEventListener: (type, fn) => {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    triggerHashChange: (hash) => {
      win.location.hash = hash;
      for (const fn of winListeners.hashchange || []) fn();
    },
  };

  return { doc, win, MockNode, anchors, registerEl, findFirst, collectNodes };
}

/**
 * Populates a mock Document with all static element IDs expected by initApp().
 * @param {string} [initialHash]
 */
export function createAppShellDom(initialHash = '') {
  const ctx = createMockDom(initialHash);
  const { registerEl, anchors } = ctx;
  const ids = [
    ['div', 'navigator-workspace'],
    ['section', 'wizard-section'],
    ['ol', 'step-dots'],
    ['dl', 'profile-snapshot-list'],
    ['section', 'results-section'],
    ['section', 'info-how-it-works', { hidden: true }],
    ['section', 'info-privacy', { hidden: true }],
    ['button', 'btn-back-from-how'],
    ['button', 'btn-back-from-privacy'],
    ['div', 'results-container'],
    ['div', 'question-container'],
    ['p', 'progress-label'],
    ['div', 'progress-bar'],
    ['div', 'progress-fill'],
    ['button', 'btn-back'],
    ['button', 'btn-skip'],
    ['button', 'btn-next'],
    ['p', 'question-error'],
    ['div', 'sr-live'],
    ['select', 'lang-select'],
    ['section', 'qa-section'],
    ['form', 'qa-form'],
    ['input', 'qa-input'],
    ['div', 'qa-answer'],
  ];
  for (const [tag, id, extra] of ids) {
    const node = registerEl(tag, id, extra || {});
    if (extra?.hidden) node.hidden = true;
  }
  ctx.doc.getElementById('lang-select').value = 'en';
  const wizardForm = registerEl('form', 'wizard-form');
  const actionsDiv = registerEl('div', null);
  actionsDiv.className = 'wizard-actions';
  wizardForm.appendChild(actionsDiv);

  const navTargets = [
    ['nav-navigator', '#navigator-workspace'],
    ['nav-how-it-works', '#how-it-works-card'],
    ['nav-privacy', '#footer-privacy'],
  ];
  for (const [id, href] of navTargets) {
    anchors.push(registerEl('a', id, { href }));
  }
  return ctx;
}
