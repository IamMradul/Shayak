import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import apiHandler from '../api/index.js';
import { handleQaQuestion, handleQaRoute, readLimitedBody } from '../server/qa-route.js';
import { serveStaticFile } from '../server/static.js';
import { createAppServer } from '../server.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const schemes = JSON.parse(readFileSync(resolve(ROOT, 'data/schemes.json'), 'utf8'));

function makeMockRes() {
  const state = { statusCode: 0, headers: {}, body: '' };
  return {
    state,
    res: {
      writeHead(code, hdrs) {
        state.statusCode = code;
        state.headers = hdrs;
      },
      end(chunk) {
        state.body = chunk ? String(chunk) : '';
      },
    },
  };
}

async function invokeApi(reqOverrides, opts) {
  const { state, res } = makeMockRes();
  await apiHandler(reqOverrides, res, opts);
  return state;
}

test('vercel.json includes server/, ui/, engine/, data/, i18n/, CSP headers, and /api/index rewrite', () => {
  const vercelCfg = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));
  const includeFiles = vercelCfg.functions['api/index.js'].includeFiles;
  for (const dir of [
    'index.html',
    'server/**',
    'ui/**',
    'engine/**',
    'data/**',
    'i18n/**',
  ]) {
    assert.ok(includeFiles.includes(dir), `includeFiles missing ${dir}`);
  }
  assert.equal(vercelCfg.rewrites[0].destination, '/api/index?__sahayak_path=/$1');
  assert.ok(
    vercelCfg.headers[0].headers.some((h) => h.key === 'Content-Security-Policy')
  );
});

test('api/index.js serves rewritten paths, config, and enforces Q&A validation and size caps', async () => {
  const home = await invokeApi({ method: 'GET', url: '/api/index?__sahayak_path=/' });
  assert.equal(home.statusCode, 200);
  assert.match(home.body, /Sahayak/);

  const blocked = await invokeApi({
    method: 'GET',
    url: '/api/index?__sahayak_path=/server.js',
  });
  assert.equal(blocked.statusCode, 404);

  const cfg = await invokeApi({ method: 'GET', url: '/api/config' });
  assert.equal(cfg.statusCode, 200);
  assert.equal(JSON.parse(cfg.body).qaEnabled, false);

  const qaOk = await invokeApi(
    { method: 'POST', url: '/api/qa', body: { question: 'PM-KISAN' } },
    { qaEnabled: true }
  );
  assert.equal(qaOk.statusCode, 200);

  const qaTooBig = await invokeApi(
    { method: 'POST', url: '/api/qa', body: { question: 'a'.repeat(20000) } },
    { qaEnabled: true }
  );
  assert.equal(qaTooBig.statusCode, 413);
});

test('HTTP server Q&A endpoint rejects empty, malformed JSON, and oversized payloads', async () => {
  const server = createAppServer({ qaEnabled: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal(
      (
        await fetch(`${baseUrl}/api/qa`, {
          method: 'POST',
          body: JSON.stringify({ question: '  ' }),
        })
      ).status,
      400
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/qa`, { method: 'POST', body: '{bad' })).status,
      400
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/qa`, {
          method: 'POST',
          body: JSON.stringify({ question: 'a'.repeat(20000) }),
        })
      ).status,
      413
    );
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('readLimitedBody enforces 16 KB stream caps, settled guards, and stream errors', async () => {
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
});

test('serveStaticFile handles non-files and handleQaQuestion falls back safely on LLM errors', async () => {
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
    const ok = await handleQaQuestion('PM-KISAN?', schemes, async () => ({
      ok: true,
      async json() {
        return { choices: [{ message: { content: '  Grounded LLM reply.  ' } }] };
      },
    }));
    assert.equal(ok.answer, 'Grounded LLM reply.');

    const fallback = await handleQaQuestion('PM-KISAN', schemes, async () => ({
      ok: false,
    }));
    assert.match(fallback.answer, /Kisan Samman Nidhi/i);
  } finally {
    if (prevUrl === undefined) delete process.env.LLM_API_URL;
    else process.env.LLM_API_URL = prevUrl;
    if (prevKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = prevKey;
  }
});
