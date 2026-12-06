import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, posix as pathPosix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { TRACED_ASSET_PATHS, createAppServer, resolveSafePath } from '../server.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

function startTestServer(options = {}) {
  const server = createAppServer(options);
  return new Promise((res) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      res({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeTestServer(server) {
  return new Promise((res) => server.close(res));
}

function collectHtmlAssets() {
  const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  const discovered = new Set(['/']);
  const entryScripts = [];
  const tagAttrRe = /<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/gi;

  for (const match of html.matchAll(tagAttrRe)) {
    const href = match[1];
    if (/^(data:|https?:)/i.test(href)) {
      continue;
    }
    const urlPath = `/${href.replace(/^\.\//, '')}`;
    discovered.add(urlPath);
    if (urlPath.endsWith('.js')) {
      entryScripts.push(urlPath);
    }
  }
  return { discovered, entryScripts };
}

function discoverImportedAssets(entryScripts, discovered) {
  const queue = [...entryScripts];
  const visited = new Set();
  const importRe = /(?:import\s+(?:[^'"]*?\s+from\s+)?|import\s*\()\s*['"]([^'"]+)['"]/g;

  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    const source = readFileSync(resolve(ROOT, current.slice(1)), 'utf8');
    const currentDir = dirname(current);

    for (const match of source.matchAll(importRe)) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue;
      const resolvedUrl = pathPosix.normalize(pathPosix.join(currentDir, spec));
      discovered.add(resolvedUrl);
      if (resolvedUrl.endsWith('.js') && !visited.has(resolvedUrl)) {
        queue.push(resolvedUrl);
      }
    }
  }
}

test('never uses innerHTML, storage APIs, cookies, or console logging in ui/ or engine/', () => {
  const forbidden =
    /\.(innerHTML|outerHTML)\b|\binsertAdjacentHTML\s*\(|\b(localStorage|sessionStorage)\b|\bdocument\.cookie\b|\bconsole\.(log|info|debug|warn|error)\b/;

  for (const dir of ['ui', 'engine']) {
    const fullDir = resolve(ROOT, dir);
    for (const file of readdirSync(fullDir).filter((f) => f.endsWith('.js'))) {
      const contents = readFileSync(resolve(fullDir, file), 'utf8');
      assert.equal(forbidden.test(contents), false, `${dir}/${file} uses forbidden API`);
    }
  }

  const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  assert.equal(
    /<style\b/i.test(html),
    false,
    'index.html must not contain inline <style>'
  );
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, 'No inline <script>');
});

test('blocks path traversal, private root files, server/, tests/, and hidden dotfiles', async () => {
  for (const bad of [
    '/../.env',
    '/%2e%2e/package.json',
    '/.git/config',
    '/.env',
    '/server.js',
    '/package.json',
    '/tests/engine.test.js',
    '/data/notes.txt',
  ]) {
    assert.equal(resolveSafePath(bad), null);
  }
  for (const okPath of [
    '/',
    '/ui/app.js',
    '/data/schemes.json',
    '/data/schema.js',
    '/i18n/en.json',
  ]) {
    assert.ok(resolveSafePath(okPath));
  }

  const { server, baseUrl } = await startTestServer();
  const blocked = [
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
    for (const p of blocked) {
      const res = await fetch(`${baseUrl}${p}`);
      assert.ok(
        res.status === 403 || res.status === 404,
        `Blocked path ${p} returned ${res.status}`
      );
    }
  } finally {
    await closeTestServer(server);
  }
});

test('discovers all HTML/JS/CSS/JSON assets dynamically and verifies HTTP 200', async () => {
  const { discovered, entryScripts } = collectHtmlAssets();
  discoverImportedAssets(entryScripts, discovered);
  for (const extra of [
    '/data/schemes.json',
    '/i18n/en.json',
    '/i18n/hi.json',
    '/i18n/pa.json',
  ]) {
    discovered.add(extra);
  }
  assert.ok(
    discovered.has('/ui/app.js') &&
      discovered.has('/data/schema.js') &&
      discovered.has('/engine/constants.js')
  );

  const { server, baseUrl } = await startTestServer();
  try {
    for (const p of discovered) {
      if (p !== '/') {
        assert.ok(
          Object.hasOwn(TRACED_ASSET_PATHS, p),
          `${p} missing from TRACED_ASSET_PATHS`
        );
      }
      const res = await fetch(`${baseUrl}${p}`);
      assert.equal(res.status, 200, `Asset ${p} returned ${res.status}`);
    }
  } finally {
    await closeTestServer(server);
  }
});

test('serves security headers, keeps Q&A disabled by default, and enforces 405/404/204', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    assert.ok(homeRes.headers.get('content-security-policy'));
    assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(homeRes.headers.get('referrer-policy'), 'no-referrer');

    const cfgJson = await (await fetch(`${baseUrl}/api/config`)).json();
    assert.equal(cfgJson.qaEnabled, false);
    assert.equal(
      (await fetch(`${baseUrl}/api/qa`, { method: 'POST', body: '{}' })).status,
      403
    );
    assert.equal((await fetch(`${baseUrl}/`, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(`${baseUrl}/favicon.ico`)).status, 204);
    assert.equal((await fetch(`${baseUrl}/`, { method: 'PUT' })).status, 405);
    assert.equal((await fetch(`${baseUrl}/ui/missing.js`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/ui/`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/%E0%A4%A`)).status, 404);
  } finally {
    await closeTestServer(server);
  }
});
