/**
 * @fileoverview Safe static asset path resolution and file serving.
 */

import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendResponse } from './headers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = existsSync(path.resolve(__dirname, '..', 'index.html'))
  ? path.resolve(__dirname, '..')
  : path.resolve(process.cwd());

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
});

const ALLOWED_STATIC_DIRS = ['/ui/', '/engine/', '/data/', '/i18n/'];
const ALLOWED_EXTENSIONS = new Set(['.html', '.css', '.js', '.json']);

// Literal path.join(__dirname, ...) entries ensure Vercel's Node File Tracer (@vercel/nft)
// bundles every client asset alongside server.js and api/index.js.
export const TRACED_ASSET_PATHS = Object.freeze({
  '/index.html': path.join(__dirname, '..', 'index.html'),
  '/ui/styles.css': path.join(__dirname, '..', 'ui', 'styles.css'),
  '/ui/app.js': path.join(__dirname, '..', 'ui', 'app.js'),
  '/ui/controller.js': path.join(__dirname, '..', 'ui', 'controller.js'),
  '/ui/dom.js': path.join(__dirname, '..', 'ui', 'dom.js'),
  '/ui/navigation.js': path.join(__dirname, '..', 'ui', 'navigation.js'),
  '/ui/results.js': path.join(__dirname, '..', 'ui', 'results.js'),
  '/ui/scheme-card.js': path.join(__dirname, '..', 'ui', 'scheme-card.js'),
  '/ui/shell.js': path.join(__dirname, '..', 'ui', 'shell.js'),
  '/ui/state.js': path.join(__dirname, '..', 'ui', 'state.js'),
  '/ui/wizard.js': path.join(__dirname, '..', 'ui', 'wizard.js'),
  '/engine/constants.js': path.join(__dirname, '..', 'engine', 'constants.js'),
  '/engine/evaluator.js': path.join(__dirname, '..', 'engine', 'evaluator.js'),
  '/engine/explanations.js': path.join(__dirname, '..', 'engine', 'explanations.js'),
  '/engine/qa.js': path.join(__dirname, '..', 'engine', 'qa.js'),
  '/engine/ranker.js': path.join(__dirname, '..', 'engine', 'ranker.js'),
  '/engine/validator.js': path.join(__dirname, '..', 'engine', 'validator.js'),
  '/data/schema.js': path.join(__dirname, '..', 'data', 'schema.js'),
  '/data/schemes.json': path.join(__dirname, '..', 'data', 'schemes.json'),
  '/i18n/loader.js': path.join(__dirname, '..', 'i18n', 'loader.js'),
  '/i18n/en.json': path.join(__dirname, '..', 'i18n', 'en.json'),
  '/i18n/hi.json': path.join(__dirname, '..', 'i18n', 'hi.json'),
  '/i18n/pa.json': path.join(__dirname, '..', 'i18n', 'pa.json'),
});

/**
 * Decodes and checks a request URL pathname for null bytes, backslashes, and hidden segments.
 * @param {string} requestPathname
 * @returns {string|null}
 */
function normalizeSafeUrl(requestPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPathname);
  } catch {
    return null;
  }

  const normalizedUrl = decoded === '/' ? '/index.html' : decoded;
  const hasInvalidChars = normalizedUrl.includes('\0') || normalizedUrl.includes('\\');
  const hasHiddenOrParent = normalizedUrl
    .split('/')
    .filter(Boolean)
    .some((seg) => seg === '..' || seg.startsWith('.'));

  return hasInvalidChars || hasHiddenOrParent ? null : normalizedUrl;
}

/**
 * Checks whether a normalized pathname points to /index.html or an allowlisted asset directory.
 * @param {string} normalizedUrl
 * @returns {boolean}
 */
function isAllowlistedStaticUrl(normalizedUrl) {
  if (normalizedUrl === '/index.html') {
    return true;
  }
  const inAllowedDir = ALLOWED_STATIC_DIRS.some((dir) => normalizedUrl.startsWith(dir));
  const ext = path.extname(normalizedUrl).toLowerCase();
  return inAllowedDir && ALLOWED_EXTENSIONS.has(ext);
}

/**
 * Resolves a request pathname safely inside ROOT_DIR, blocking path traversal and private files.
 * @param {string} requestPathname
 * @returns {string|null}
 */
export function resolveSafePath(requestPathname) {
  const normalizedUrl = normalizeSafeUrl(requestPathname);
  if (!normalizedUrl || !isAllowlistedStaticUrl(normalizedUrl)) {
    return null;
  }

  if (
    Object.hasOwn(TRACED_ASSET_PATHS, normalizedUrl) &&
    existsSync(TRACED_ASSET_PATHS[normalizedUrl])
  ) {
    return TRACED_ASSET_PATHS[normalizedUrl];
  }

  const candidate = path.resolve(ROOT_DIR, `.${normalizedUrl}`);
  const insideRoot =
    candidate.startsWith(ROOT_DIR + path.sep) ||
    candidate === path.join(ROOT_DIR, 'index.html');
  return insideRoot ? candidate : null;
}

/**
 * Serves a static asset from the allowlisted directories or returns 404.
 * @param {string} pathname
 * @param {string} method
 * @param {import('node:http').ServerResponse} res
 * @param {(path: string) => Promise<import('node:fs').Stats>} [statFn]
 */
export async function serveStaticFile(pathname, method, res, statFn = stat) {
  const filePath = resolveSafePath(pathname);
  if (!filePath) {
    sendResponse(res, 404, 'text/plain; charset=utf-8', 'Not Found');
    return;
  }

  try {
    const info = await statFn(filePath);
    if (!info.isFile()) {
      sendResponse(res, 404, 'text/plain; charset=utf-8', 'Not Found');
      return;
    }
    const mime = MIME_TYPES[path.extname(filePath)] || 'application/octet-stream';
    const content = method === 'HEAD' ? '' : await readFile(filePath);
    sendResponse(res, 200, mime, content);
  } catch {
    sendResponse(res, 404, 'text/plain; charset=utf-8', 'Not Found');
  }
}
