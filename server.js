/**
 * @fileoverview Zero-dependency HTTP static server and optional feature-flagged Q&A proxy.
 */

import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerQuestionFromSchemes } from './engine/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = existsSync(path.join(__dirname, 'index.html'))
  ? path.resolve(__dirname)
  : path.resolve(process.cwd());
const PORT = Number(process.env.PORT) || 3000;
const QA_ENABLED = process.env.ENABLE_QA === 'true';
const MAX_BODY_BYTES = 16 * 1024;

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
});

const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
});

const ALLOWED_STATIC_DIRS = ['/ui/', '/engine/', '/data/', '/i18n/'];
const ALLOWED_EXTENSIONS = new Set(['.html', '.css', '.js', '.json']);

// Literal path.join(__dirname, ...) entries ensure Vercel's Node File Tracer (@vercel/nft)
// bundles every client asset alongside server.js and api/index.js.
export const TRACED_ASSET_PATHS = Object.freeze({
  '/index.html': path.join(__dirname, 'index.html'),
  '/ui/styles.css': path.join(__dirname, 'ui', 'styles.css'),
  '/ui/app.js': path.join(__dirname, 'ui', 'app.js'),
  '/ui/dom.js': path.join(__dirname, 'ui', 'dom.js'),
  '/ui/wizard.js': path.join(__dirname, 'ui', 'wizard.js'),
  '/ui/results.js': path.join(__dirname, 'ui', 'results.js'),
  '/engine/validator.js': path.join(__dirname, 'engine', 'validator.js'),
  '/engine/evaluator.js': path.join(__dirname, 'engine', 'evaluator.js'),
  '/engine/ranker.js': path.join(__dirname, 'engine', 'ranker.js'),
  '/engine/qa.js': path.join(__dirname, 'engine', 'qa.js'),
  '/data/schema.js': path.join(__dirname, 'data', 'schema.js'),
  '/data/schemes.json': path.join(__dirname, 'data', 'schemes.json'),
  '/i18n/loader.js': path.join(__dirname, 'i18n', 'loader.js'),
  '/i18n/en.json': path.join(__dirname, 'i18n', 'en.json'),
  '/i18n/hi.json': path.join(__dirname, 'i18n', 'hi.json'),
  '/i18n/pa.json': path.join(__dirname, 'i18n', 'pa.json'),
});

/**
 * Sends a response with standard security headers.
 * @param {http.ServerResponse} res
 * @param {number} statusCode
 * @param {string} contentType
 * @param {string|Buffer} body
 */
function sendResponse(res, statusCode, contentType, body, extraHeaders = {}) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    ...extraHeaders,
  });
  res.end(body);
}

/**
 * Resolves a request pathname safely inside ROOT_DIR, blocking path traversal and private files.
 * @param {string} requestPathname
 * @returns {string|null}
 */
export function resolveSafePath(requestPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPathname);
  } catch {
    return null;
  }

  const normalizedUrl = decoded === '/' ? '/index.html' : decoded;
  if (normalizedUrl.includes('\0') || normalizedUrl.includes('\\')) {
    return null;
  }

  const segments = normalizedUrl.split('/').filter(Boolean);
  if (segments.some((seg) => seg === '..' || seg.startsWith('.'))) {
    return null;
  }

  const isIndex = normalizedUrl === '/index.html';
  const inAllowedDir = ALLOWED_STATIC_DIRS.some((dir) => normalizedUrl.startsWith(dir));
  const ext = path.extname(normalizedUrl).toLowerCase();

  if (!isIndex && (!inAllowedDir || !ALLOWED_EXTENSIONS.has(ext))) {
    return null;
  }

  if (
    Object.hasOwn(TRACED_ASSET_PATHS, normalizedUrl) &&
    existsSync(TRACED_ASSET_PATHS[normalizedUrl])
  ) {
    return TRACED_ASSET_PATHS[normalizedUrl];
  }

  const candidate = path.resolve(ROOT_DIR, `.${normalizedUrl}`);
  if (
    !candidate.startsWith(ROOT_DIR + path.sep) &&
    candidate !== path.join(ROOT_DIR, 'index.html')
  ) {
    return null;
  }
  return candidate;
}

/**
 * Reads an HTTP request body up to MAX_BODY_BYTES.
 * @param {http.IncomingMessage} req
 * @returns {Promise<string>}
 */
function readLimitedBody(req) {
  if (req.body !== undefined) {
    const serialized = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      return Promise.reject(err);
    }
    return Promise.resolve(serialized);
  }

  return new Promise((resolvePromise, rejectPromise) => {
    let totalBytes = 0;
    let settled = false;
    const chunks = [];

    req.on('data', (chunk) => {
      if (settled) {
        return;
      }
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        rejectPromise(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolvePromise(Buffer.concat(chunks).toString('utf8'));
      }
    });

    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        rejectPromise(err);
      }
    });
  });
}

/**
 * Optionally forwards a schemes-grounded question to a configured LLM API, or falls back locally.
 * @param {string} question
 * @param {Array<Record<string, any>>} schemes
 */
async function handleQaQuestion(question, schemes) {
  const apiUrl = process.env.LLM_API_URL;
  const apiKey = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL || 'gpt-4o-mini';

  if (apiUrl && apiKey) {
    const context = JSON.stringify(
      schemes.map((s) => ({
        id: s.id,
        name: s.name,
        scope: s.scope,
        state: s.state,
        benefit: s.benefit,
        required_documents: s.required_documents,
        application_steps: s.application_steps,
        official_url: s.official_url,
      }))
    );

    const apiResponse = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content:
              'Answer strictly using the provided JSON list of Indian government schemes. Do not invent thresholds or benefits. Keep answers short and simple.',
          },
          {
            role: 'user',
            content: `Schemes JSON:\n${context}\n\nQuestion: ${question}`,
          },
        ],
      }),
    });

    if (apiResponse.ok) {
      const payload = await apiResponse.json();
      const text = payload?.choices?.[0]?.message?.content;
      if (typeof text === 'string' && text.trim()) {
        return { answer: text.trim(), matchedSchemes: [] };
      }
    }
  }

  return answerQuestionFromSchemes(question, schemes);
}

/**
 * Handles an incoming HTTP request (used by both local http.Server and Vercel serverless).
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {{ qaEnabled?: boolean }} [options]
 */
export async function handleRequest(req, res, { qaEnabled = QA_ENABLED } = {}) {
  const method = req.method || 'GET';
  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const rewrittenPath = parsedUrl.searchParams.get('__sahayak_path');
  const pathname = rewrittenPath
    ? rewrittenPath.startsWith('/')
      ? rewrittenPath
      : `/${rewrittenPath}`
    : parsedUrl.pathname;

  if (method === 'GET' && pathname === '/favicon.ico') {
    res.writeHead(204, SECURITY_HEADERS);
    res.end();
    return;
  }

  if (method === 'GET' && pathname === '/api/config') {
    sendResponse(
      res,
      200,
      'application/json; charset=utf-8',
      JSON.stringify({ qaEnabled })
    );
    return;
  }

  if (method === 'POST' && pathname === '/api/qa') {
    if (!qaEnabled) {
      sendResponse(
        res,
        403,
        'application/json; charset=utf-8',
        JSON.stringify({ error: 'Q&A feature is disabled.' })
      );
      return;
    }

    try {
      const rawBody = await readLimitedBody(req);
      const body = JSON.parse(rawBody);
      const question = typeof body?.question === 'string' ? body.question.trim() : '';
      if (!question || question.length > 500) {
        sendResponse(
          res,
          400,
          'application/json; charset=utf-8',
          JSON.stringify({ error: 'Question must be 1 to 500 characters.' })
        );
        return;
      }

      const schemesRaw = await readFile(
        path.join(ROOT_DIR, 'data', 'schemes.json'),
        'utf8'
      );
      const schemes = JSON.parse(schemesRaw);
      const reply = await handleQaQuestion(question, schemes);
      sendResponse(res, 200, 'application/json; charset=utf-8', JSON.stringify(reply));
    } catch (err) {
      const status = err?.statusCode === 413 ? 413 : 400;
      sendResponse(
        res,
        status,
        'application/json; charset=utf-8',
        JSON.stringify({
          error: status === 413 ? 'Request too large.' : 'Invalid request.',
        }),
        status === 413 ? { Connection: 'close' } : {}
      );
    }
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    sendResponse(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed');
    return;
  }

  const filePath = resolveSafePath(pathname);
  if (!filePath) {
    sendResponse(res, 404, 'text/plain; charset=utf-8', 'Not Found');
    return;
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      sendResponse(res, 404, 'text/plain; charset=utf-8', 'Not Found');
      return;
    }
    const ext = path.extname(filePath);
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const content = method === 'HEAD' ? '' : await readFile(filePath);
    sendResponse(res, 200, mime, content);
  } catch {
    sendResponse(res, 404, 'text/plain; charset=utf-8', 'Not Found');
  }
}

/**
 * Creates the HTTP server instance.
 * @param {{ qaEnabled?: boolean }} [options]
 * @returns {http.Server}
 */
export function createAppServer(options = {}) {
  return http.createServer((req, res) => handleRequest(req, res, options));
}

export default handleRequest;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createAppServer();
  server.listen(PORT, () => {
    console.log(`Sahayak server running at http://localhost:${PORT}`);
  });
}
