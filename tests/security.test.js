import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, posix as pathPosix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EventEmitter } from 'node:events';
import handleRequest, {
  TRACED_ASSET_PATHS,
  createAppServer,
  resolveSafePath,
} from '../server.js';
import { serveStaticFile } from '../server/static.js';
import { handleQaQuestion, handleQaRoute, readLimitedBody } from '../server/qa-route.js';
import { answerQuestionFromSchemes } from '../engine/qa.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const schemes = JSON.parse(readFileSync(resolve(ROOT, 'data/schemes.json'), 'utf8'));

describe('Security and safe rendering checks', () => {
  it('never uses innerHTML, storage APIs, cookies, or console logging in ui/ or engine/', () => {
    const dirs = ['ui', 'engine'];
    const forbidden =
      /\.(innerHTML|outerHTML)\b|\binsertAdjacentHTML\s*\(|\b(localStorage|sessionStorage)\b|\bdocument\.cookie\b|\bconsole\.(log|info|debug|warn|error)\b/;

    for (const dir of dirs) {
      const fullDir = resolve(ROOT, dir);
      const files = readdirSync(fullDir).filter((f) => f.endsWith('.js'));
      for (const file of files) {
        const contents = readFileSync(resolve(fullDir, file), 'utf8');
        assert.equal(
          forbidden.test(contents),
          false,
          `${dir}/${file} must not use unsafe DOM, storage, cookie, or console APIs`
        );
      }
    }

    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    assert.equal(
      /<style\b/i.test(html),
      false,
      'index.html must not contain inline <style>'
    );
    assert.equal(
      /<script(?![^>]*\bsrc=)[^>]*>/i.test(html),
      false,
      'index.html must not contain inline <script>'
    );
  });

  it('blocks path traversal, private root files, tests/, and hidden dotfiles', async () => {
    assert.equal(resolveSafePath('/../.env'), null);
    assert.equal(resolveSafePath('/%2e%2e/package.json'), null);
    assert.equal(resolveSafePath('/.git/config'), null);
    assert.equal(resolveSafePath('/.env'), null);
    assert.equal(resolveSafePath('/server.js'), null);
    assert.equal(resolveSafePath('/package.json'), null);
    assert.equal(resolveSafePath('/tests/engine.test.js'), null);
    assert.equal(resolveSafePath('/data/notes.txt'), null);
    assert.ok(resolveSafePath('/'));
    assert.ok(resolveSafePath('/ui/app.js'));
    assert.ok(resolveSafePath('/data/schemes.json'));
    assert.ok(resolveSafePath('/data/schema.js'));
    assert.ok(resolveSafePath('/i18n/en.json'));

    const server = createAppServer();
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const blockedPaths = [
      '/server.js',
      '/server/headers.js',
      '/server/static.js',
      '/server/qa-route.js',
      '/package.json',
      '/.env',
      '/tests/',
      '/tests/engine.test.js',
      '/ui/../.env',
      '/../package.json',
      '/%2e%2e/package.json',
    ];

    try {
      for (const p of blockedPaths) {
        const res = await fetch(`${baseUrl}${p}`);
        assert.ok(
          res.status === 403 || res.status === 404,
          `Expected 403 or 404 for blocked path ${p}, got ${res.status}`
        );
      }
    } finally {
      await new Promise((resolvePromise) => server.close(resolvePromise));
    }
  });

  it('discovers all HTML/JS/CSS assets dynamically and verifies HTTP 200', async () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const discovered = new Set(['/']);

    const tagAttrRe = /<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/gi;
    const entryScripts = [];
    for (const match of html.matchAll(tagAttrRe)) {
      const href = match[1];
      if (/^(data:|https?:)/i.test(href)) {
        continue;
      }
      const urlPath = '/' + href.replace(/^\.\//, '');
      discovered.add(urlPath);
      if (urlPath.endsWith('.js')) {
        entryScripts.push(urlPath);
      }
    }

    const queue = [...entryScripts];
    const visited = new Set();
    const importRe =
      /(?:import\s+(?:[^'"]*?\s+from\s+)?|import\s*\()\s*['"]([^'"]+)['"]/g;

    while (queue.length > 0) {
      const current = queue.shift();
      if (visited.has(current)) {
        continue;
      }
      visited.add(current);

      const diskPath = resolve(ROOT, current.slice(1));
      const source = readFileSync(diskPath, 'utf8');
      const currentDir = dirname(current);

      for (const match of source.matchAll(importRe)) {
        const spec = match[1];
        if (!spec.startsWith('.')) {
          continue;
        }
        const resolvedUrl = pathPosix.normalize(pathPosix.join(currentDir, spec));
        discovered.add(resolvedUrl);
        if (resolvedUrl.endsWith('.js') && !visited.has(resolvedUrl)) {
          queue.push(resolvedUrl);
        }
      }
    }

    const server = createAppServer();
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    discovered.add('/data/schemes.json');
    discovered.add('/i18n/en.json');
    discovered.add('/i18n/hi.json');
    discovered.add('/i18n/pa.json');

    try {
      assert.ok(
        discovered.has('/ui/app.js'),
        'Should discover /ui/app.js from index.html'
      );
      assert.ok(
        discovered.has('/data/schema.js'),
        'Should discover /data/schema.js from ES imports'
      );
      for (const p of discovered) {
        if (p !== '/') {
          assert.ok(
            Object.hasOwn(TRACED_ASSET_PATHS, p),
            `Discovered asset ${p} must be registered in TRACED_ASSET_PATHS for serverless bundling`
          );
        }
        const res = await fetch(`${baseUrl}${p}`);
        assert.equal(
          res.status,
          200,
          `Expected 200 for discovered asset ${p}, got ${res.status}`
        );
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

      const emptyQRes = await fetch(`${baseUrl}/api/qa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: '   ' }),
      });
      assert.equal(emptyQRes.status, 400);

      const badJsonRes = await fetch(`${baseUrl}/api/qa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      });
      assert.equal(badJsonRes.status, 400);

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

  it('handles HTTP error paths, HEAD, favicon, 405, and malformed URLs cleanly', async () => {
    const server = createAppServer();
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const headRes = await fetch(`${baseUrl}/`, { method: 'HEAD' });
      assert.equal(headRes.status, 200);
      assert.equal(await headRes.text(), '');

      const favRes = await fetch(`${baseUrl}/favicon.ico`);
      assert.equal(favRes.status, 204);

      const methodRes = await fetch(`${baseUrl}/`, { method: 'PUT' });
      assert.equal(methodRes.status, 405);

      const missingRes = await fetch(`${baseUrl}/ui/nonexistent-file.js`);
      assert.equal(missingRes.status, 404);

      const dirRes = await fetch(`${baseUrl}/ui/`);
      assert.equal(dirRes.status, 404);

      const badEncodingRes = await fetch(`${baseUrl}/%E0%A4%A`);
      assert.equal(badEncodingRes.status, 404);
    } finally {
      await new Promise((resolvePromise) => server.close(resolvePromise));
    }
  });

  it('supports serverless handleRequest invocations, rewritten paths, and pre-parsed req.body', async () => {
    const invoke = async (reqOverrides, opts) => {
      let statusCode = 0;
      let headers = {};
      let body = '';
      const res = {
        writeHead(code, hdrs) {
          statusCode = code;
          headers = hdrs;
        },
        end(chunk) {
          body = chunk ? String(chunk) : '';
        },
      };
      await handleRequest(reqOverrides, res, opts);
      return { statusCode, headers, body };
    };

    const home = await invoke({ method: 'GET', url: '/api/index?__sahayak_path=/' });
    assert.equal(home.statusCode, 200);
    assert.match(home.body, /Sahayak/);

    const blocked = await invoke({
      method: 'GET',
      url: '/api/index?__sahayak_path=/server.js',
    });
    assert.equal(blocked.statusCode, 404);

    const qaOk = await invoke(
      { method: 'POST', url: '/api/qa', body: { question: 'PM-KISAN' } },
      { qaEnabled: true }
    );
    assert.equal(qaOk.statusCode, 200);

    const qaTooBig = await invoke(
      {
        method: 'POST',
        url: '/api/qa',
        body: { question: 'a'.repeat(20000) },
      },
      { qaEnabled: true }
    );
    assert.equal(qaTooBig.statusCode, 413);
  });

  it('handles body stream errors, LLM Q&A proxy fallback, and non-file static checks', async () => {
    const okStream = new EventEmitter();
    const okPromise = readLimitedBody(okStream);
    okStream.emit('data', Buffer.from('{"question":"hello"}'));
    okStream.emit('end');
    assert.equal(await okPromise, '{"question":"hello"}');

    const bigStream = new EventEmitter();
    const bigPromise = readLimitedBody(bigStream);
    bigStream.emit('data', Buffer.alloc(17000, 97));
    bigStream.emit('data', Buffer.from('ignored-after-settle'));
    bigStream.emit('end');
    bigStream.emit('error', new Error('ignored'));
    await assert.rejects(bigPromise, (err) => err.statusCode === 413);

    const errStream = new EventEmitter();
    const errPromise = readLimitedBody(errStream);
    errStream.emit('error', new Error('stream reset'));
    await assert.rejects(errPromise, /stream reset/);

    const makeMockRes = () => {
      const state = { statusCode: 0, body: '' };
      return {
        state,
        res: {
          writeHead(code) {
            state.statusCode = code;
          },
          end(chunk) {
            state.body = chunk ? String(chunk) : '';
          },
        },
      };
    };

    const dirMock = makeMockRes();
    await serveStaticFile('/index.html', 'GET', dirMock.res, async () => ({
      isFile: () => false,
    }));
    assert.equal(dirMock.state.statusCode, 404);

    const badLenMock = makeMockRes();
    await handleQaRoute({ body: { question: 'x'.repeat(501) } }, badLenMock.res, true);
    assert.equal(badLenMock.state.statusCode, 400);

    const prevUrl = process.env.LLM_API_URL;
    const prevKey = process.env.LLM_API_KEY;
    try {
      process.env.LLM_API_URL = 'https://llm.example.test/v1/chat';
      process.env.LLM_API_KEY = 'test-key';

      const llmOk = await handleQaQuestion('PM-KISAN?', schemes, async () => ({
        ok: true,
        async json() {
          return { choices: [{ message: { content: '  Grounded LLM reply.  ' } }] };
        },
      }));
      assert.equal(llmOk.answer, 'Grounded LLM reply.');

      const llmFallback = await handleQaQuestion('PM-KISAN', schemes, async () => ({
        ok: false,
      }));
      assert.match(llmFallback.answer, /Kisan Samman Nidhi/i);
    } finally {
      if (prevUrl === undefined) delete process.env.LLM_API_URL;
      else process.env.LLM_API_URL = prevUrl;
      if (prevKey === undefined) delete process.env.LLM_API_KEY;
      else process.env.LLM_API_KEY = prevKey;
    }
  });
});
