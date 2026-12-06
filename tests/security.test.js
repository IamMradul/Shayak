import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAppServer, resolveSafePath } from '../server.js';
import { answerQuestionFromSchemes } from '../engine/qa.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const schemes = JSON.parse(readFileSync(resolve(ROOT, 'data/schemes.json'), 'utf8'));

describe('Security and safe rendering checks', () => {
  it('never uses innerHTML, outerHTML, or insertAdjacentHTML in ui/ or engine/', () => {
    const dirs = ['ui', 'engine'];
    const forbidden = /\.(innerHTML|outerHTML)\b|\binsertAdjacentHTML\s*\(/;

    for (const dir of dirs) {
      const fullDir = resolve(ROOT, dir);
      const files = readdirSync(fullDir).filter((f) => f.endsWith('.js'));
      for (const file of files) {
        const contents = readFileSync(resolve(fullDir, file), 'utf8');
        assert.equal(
          forbidden.test(contents),
          false,
          `${dir}/${file} must not use innerHTML/outerHTML/insertAdjacentHTML`
        );
      }
    }
  });

  it('blocks path traversal and hidden dotfiles in resolveSafePath', () => {
    assert.equal(resolveSafePath('/../.env'), null);
    assert.equal(resolveSafePath('/%2e%2e/package.json'), null);
    assert.equal(resolveSafePath('/.git/config'), null);
    assert.equal(resolveSafePath('/.env'), null);
    assert.equal(resolveSafePath('/server.js'), null);
    assert.ok(resolveSafePath('/'));
    assert.ok(resolveSafePath('/ui/app.js'));
    assert.ok(resolveSafePath('/data/schemes.json'));
    assert.ok(resolveSafePath('/data/schema.js'));
  });

  it('serves all client ES modules and CSS referenced by the UI with HTTP 200', async () => {
    const server = createAppServer();
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const clientPaths = [
      '/',
      '/ui/styles.css',
      '/ui/app.js',
      '/ui/dom.js',
      '/ui/wizard.js',
      '/ui/results.js',
      '/engine/validator.js',
      '/engine/evaluator.js',
      '/engine/ranker.js',
      '/data/schema.js',
      '/data/schemes.json',
    ];

    try {
      for (const p of clientPaths) {
        const res = await fetch(`${baseUrl}${p}`);
        assert.equal(res.status, 200, `Expected 200 for ${p}, got ${res.status}`);
      }
    } finally {
      await new Promise((resolvePromise) => server.close(resolvePromise));
    }
  });

  it('serves static files with required security headers and keeps Q&A disabled by default', async () => {
    const server = createAppServer();
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const homeRes = await fetch(`${baseUrl}/`);
      assert.equal(homeRes.status, 200);
      assert.ok(homeRes.headers.get('content-security-policy'));
      assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(homeRes.headers.get('referrer-policy'), 'no-referrer');

      const traversalRes = await fetch(`${baseUrl}/ui/../.env`);
      assert.equal(traversalRes.status, 404);

      const configRes = await fetch(`${baseUrl}/api/config`);
      assert.equal(configRes.status, 200);
      const configJson = await configRes.json();
      assert.equal(configJson.qaEnabled, false);

      const qaRes = await fetch(`${baseUrl}/api/qa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'Tell me about PM-KISAN' }),
      });
      assert.equal(qaRes.status, 403);
    } finally {
      await new Promise((resolvePromise) => server.close(resolvePromise));
    }
  });

  it('grounds Q&A responses strictly in schemes.json and enforces body size cap when enabled', async () => {
    const res = answerQuestionFromSchemes(
      'What documents are required for PM-KISAN?',
      schemes
    );
    assert.match(res.answer, /Aadhaar Card/i);
    assert.ok(res.matchedSchemes.some((m) => m.id === 'pm-kisan'));

    const server = createAppServer({ qaEnabled: true });
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const okRes = await fetch(`${baseUrl}/api/qa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'PM-KISAN documents' }),
      });
      assert.equal(okRes.status, 200);

      const bigBody = JSON.stringify({ question: 'a'.repeat(20000) });
      const bigRes = await fetch(`${baseUrl}/api/qa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bigBody,
      });
      assert.equal(bigRes.status, 413);
    } finally {
      await new Promise((resolvePromise) => server.close(resolvePromise));
    }
  });
});
