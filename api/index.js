/**
 * @fileoverview Thin Vercel Serverless Function entrypoint delegating all routing to server.js.
 */

import handleRequest from '../server.js';

/**
 * Handles incoming Vercel serverless HTTP requests via shared application router.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ qaEnabled?: boolean }} [options]
 * @returns {Promise<void>}
 */
export default async function handler(req, res, options) {
  return handleRequest(req, res, options);
}
