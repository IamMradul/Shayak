/**
 * @fileoverview Zero-dependency HTTP static server and optional feature-flagged Q&A proxy.
 */

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SECURITY_HEADERS, sendJson, sendResponse } from './server/headers.js';
import { handleQaRoute } from './server/qa-route.js';
import { TRACED_ASSET_PATHS, resolveSafePath, serveStaticFile } from './server/static.js';

export { TRACED_ASSET_PATHS, resolveSafePath };

const PORT = Number(process.env.PORT) || 3000;
const QA_ENABLED = process.env.ENABLE_QA === 'true';

/**
 * Extracts and normalizes the effective request pathname, including Vercel rewrite query params.
 * @param {string|undefined} rawUrl
 * @returns {string}
 */
function normalizePathname(rawUrl) {
  const parsedUrl = new URL(rawUrl || '/', 'http://localhost');
  const rewrittenPath = parsedUrl.searchParams.get('__sahayak_path');
  if (!rewrittenPath) {
    return parsedUrl.pathname;
  }
  return rewrittenPath.startsWith('/') ? rewrittenPath : `/${rewrittenPath}`;
}

/**
 * Dispatches lightweight GET endpoints (/favicon.ico, /api/config) when matched.
 * @param {string} pathname
 * @param {http.ServerResponse} res
 * @param {boolean} qaEnabled
 * @returns {boolean} True when response was already handled.
 */
function handleMetadataGet(pathname, res, qaEnabled) {
  if (pathname === '/favicon.ico') {
    res.writeHead(204, SECURITY_HEADERS);
    res.end();
    return true;
  }
  if (pathname === '/api/config') {
    sendJson(res, 200, { qaEnabled });
    return true;
  }
  return false;
}

/**
 * Handles an incoming HTTP request (used by both local http.Server and Vercel serverless).
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {{ qaEnabled?: boolean }} [options]
 */
export async function handleRequest(req, res, { qaEnabled = QA_ENABLED } = {}) {
  const method = req.method || 'GET';
  const pathname = normalizePathname(req.url);

  if (method === 'GET' && handleMetadataGet(pathname, res, qaEnabled)) {
    return;
  }

  if (method === 'POST' && pathname === '/api/qa') {
    await handleQaRoute(req, res, qaEnabled);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    sendResponse(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed');
    return;
  }

  await serveStaticFile(pathname, method, res);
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
