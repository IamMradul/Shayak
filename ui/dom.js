/**
 * @fileoverview Safe DOM construction helpers using textContent only (never innerHTML).
 */

/**
 * Clears all child nodes of an element safely.
 * @param {HTMLElement} container
 */
export function clearElement(container) {
  container.replaceChildren();
}

/**
 * Applies a single attribute or event handler onto a DOM node.
 * @param {HTMLElement} node
 * @param {string} key
 * @param {unknown} value
 */
function applyAttribute(node, key, value) {
  if (value === null || value === undefined || value === false) {
    return;
  }
  if (key === 'className') {
    node.className = String(value);
  } else if (key === 'text') {
    node.textContent = String(value);
  } else if (key === 'htmlFor') {
    node.setAttribute('for', String(value));
  } else if (key.startsWith('on') && typeof value === 'function') {
    node.addEventListener(key.slice(2).toLowerCase(), value);
  } else {
    node.setAttribute(key, value === true ? '' : String(value));
  }
}

/**
 * Appends string, number, or DOM Node children while skipping null/undefined values.
 * @param {HTMLElement} node
 * @param {Array<Node|string|number|null|undefined>} children
 */
function appendChildren(node, children) {
  for (const child of children) {
    if (child === null || child === undefined) {
      continue;
    }
    const childNode =
      typeof child === 'string' || typeof child === 'number'
        ? document.createTextNode(String(child))
        : child;
    node.appendChild(childNode);
  }
}

/**
 * Creates a DOM element safely using attributes and textContent/Node children.
 * @param {string} tag
 * @param {Record<string, unknown>} [attrs]
 * @param {Array<Node|string|null|undefined>} [children]
 * @returns {HTMLElement}
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    applyAttribute(node, key, value);
  }
  appendChildren(node, children);
  return node;
}

/**
 * Returns a safe https:// URL string or '#' if invalid.
 * @param {unknown} rawUrl
 * @returns {string}
 */
export function sanitizeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return '#';
  }
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.href
      : '#';
  } catch {
    return '#';
  }
}
