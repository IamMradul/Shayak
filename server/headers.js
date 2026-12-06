/**
 * @fileoverview HTTP security headers and standardized response helpers.
 */

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
});

/**
 * Sends a response with standard security headers.
 * @param {import('node:http').ServerResponse} res
 * @param {number} statusCode
 * @param {string} contentType
 * @param {string|Buffer} body
 * @param {Record<string, string>} [extraHeaders]
 */
export function sendResponse(res, statusCode, contentType, body, extraHeaders = {}) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    ...extraHeaders,
  });
  res.end(body);
}

/**
 * Sends a UTF-8 JSON response with security headers.
 * @param {import('node:http').ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} payload
 * @param {Record<string, string>} [extraHeaders]
 */
export function sendJson(res, statusCode, payload, extraHeaders = {}) {
  sendResponse(
    res,
    statusCode,
    'application/json; charset=utf-8',
    JSON.stringify(payload),
    extraHeaders
  );
}
