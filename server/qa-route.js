/**
 * @fileoverview Feature-flagged Q&A endpoint handler and bounded request body reader.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { answerQuestionFromSchemes } from '../engine/qa.js';
import { sendJson } from './headers.js';
import { ROOT_DIR } from './static.js';

const MAX_BODY_BYTES = 16 * 1024;

/**
 * Creates an HTTP 413 payload size error.
 * @returns {Error & { statusCode: number }}
 */
function createPayloadTooLargeError() {
  const err = new Error('Payload too large');
  err.statusCode = 413;
  return err;
}

/**
 * Streams request body bytes up to MAX_BODY_BYTES, rejecting on overflow or stream error.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<string>}
 */
function readStreamBody(req) {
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
        rejectPromise(createPayloadTooLargeError());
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
 * Reads an HTTP request body from pre-parsed req.body or an incoming stream up to MAX_BODY_BYTES.
 * @param {import('node:http').IncomingMessage & { body?: unknown }} req
 * @returns {Promise<string>}
 */
export function readLimitedBody(req) {
  if (req.body !== undefined) {
    const serialized = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
      return Promise.reject(createPayloadTooLargeError());
    }
    return Promise.resolve(serialized);
  }
  return readStreamBody(req);
}

/**
 * Serializes verified scheme metadata for grounded LLM context prompts.
 * @param {Array<Record<string, any>>} schemes
 * @returns {string}
 */
function buildSchemesContextJson(schemes) {
  return JSON.stringify(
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
}

/**
 * Extracts a trimmed assistant message from an OpenAI-compatible JSON payload.
 * @param {any} payload
 * @returns {{ answer: string, matchedSchemes: never[] } | null}
 */
function extractLlmReply(payload) {
  const text = payload?.choices?.[0]?.message?.content;
  const validText = typeof text === 'string' && text.trim().length > 0;
  return validText ? { answer: text.trim(), matchedSchemes: [] } : null;
}

/**
 * Calls a configured OpenAI-compatible Q&A endpoint with grounded scheme JSON context.
 * @param {string} question
 * @param {Array<Record<string, any>>} schemes
 * @param {typeof fetch} [fetchImpl]
 */
async function queryExternalLlm(question, schemes, fetchImpl = fetch) {
  const apiUrl = process.env.LLM_API_URL;
  const apiKey = process.env.LLM_API_KEY;
  if (!apiUrl || !apiKey) {
    return null;
  }

  const context = buildSchemesContextJson(schemes);
  const apiResponse = await fetchImpl(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: process.env.LLM_MODEL || 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'Answer strictly using the provided JSON list of Indian government schemes. Do not invent thresholds or benefits. Keep answers short and simple.',
        },
        { role: 'user', content: `Schemes JSON:\n${context}\n\nQuestion: ${question}` },
      ],
    }),
  });

  return apiResponse.ok ? extractLlmReply(await apiResponse.json()) : null;
}

/**
 * Optionally forwards a schemes-grounded question to a configured LLM API, or falls back locally.
 * @param {string} question
 * @param {Array<Record<string, any>>} schemes
 * @param {typeof fetch} [fetchImpl]
 */
export async function handleQaQuestion(question, schemes, fetchImpl = fetch) {
  const externalReply = await queryExternalLlm(question, schemes, fetchImpl);
  return externalReply || answerQuestionFromSchemes(question, schemes);
}

/**
 * Parses and validates the Q&A question string from the bounded JSON body.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<string|null>}
 */
async function parseValidQuestion(req) {
  const body = JSON.parse(await readLimitedBody(req));
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  return question && question.length <= 500 ? question : null;
}

/**
 * Processes POST /api/qa requests when enabled, enforcing size and input limits.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {boolean} qaEnabled
 */
export async function handleQaRoute(req, res, qaEnabled) {
  if (!qaEnabled) {
    sendJson(res, 403, { error: 'Q&A feature is disabled.' });
    return;
  }

  try {
    const question = await parseValidQuestion(req);
    if (!question) {
      sendJson(res, 400, { error: 'Question must be 1 to 500 characters.' });
      return;
    }

    const schemesRaw = await readFile(
      path.join(ROOT_DIR, 'data', 'schemes.json'),
      'utf8'
    );
    const reply = await handleQaQuestion(question, JSON.parse(schemesRaw));
    sendJson(res, 200, reply);
  } catch (err) {
    const isTooLarge = err?.statusCode === 413;
    const status = isTooLarge ? 413 : 400;
    const message = isTooLarge ? 'Request too large.' : 'Invalid request.';
    sendJson(res, status, { error: message }, isTooLarge ? { Connection: 'close' } : {});
  }
}
