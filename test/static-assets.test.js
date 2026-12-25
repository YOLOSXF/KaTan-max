import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createStaticHandler, selectStaticRoot } from '../server/static.js';

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'katan-static-'));
  const root = path.join(dir, 'client');
  await mkdir(path.join(root, 'assets'), { recursive: true });
  await writeFile(path.join(root, 'index.html'), '<!doctype html><title>KatanPro</title>');
  await writeFile(path.join(root, 'assets', 'index-aBcD1234.js'), 'export const game = 1;\n'.repeat(150));
  await writeFile(path.join(root, 'assets', 'wood.webp'), Buffer.from('RIFF-image'));
  await writeFile(path.join(dir, 'private.txt'), 'private');
  await symlink(path.join(dir, 'private.txt'), path.join(root, 'escape.txt'));
  const server = http.createServer(createStaticHandler({ root,
    embeddedAssets: { 'public/fallback.css': Buffer.from('body { color: green; }') } }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); await rm(dir, { recursive: true, force: true }); });
  const port = server.address().port;
  const request = (url = '/', { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: url, method, headers }, res => {
      const chunks = []; res.on('data', b => chunks.push(b));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.end();
  });
  return { root, request };
}

test('compiled HTML and bundles share the server with safe cache headers and HEAD', async t => {
  const { request } = await fixture(t);
  const index = await request('/?room=ABCD');
  assert.equal(index.status, 200); assert.match(index.body.toString(), /KatanPro/);
  assert.equal(index.headers['cache-control'], 'no-store');
  assert.equal(index.headers['x-content-type-options'], 'nosniff');
  const bundle = await request('/assets/index-aBcD1234.js');
  assert.equal(bundle.status, 200); assert.match(bundle.headers['content-type'], /javascript/);
  assert.match(bundle.headers['cache-control'], /immutable/);
  const head = await request('/assets/index-aBcD1234.js', { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(head.body.length, 0);
  assert.equal(+head.headers['content-length'], bundle.body.length);
  assert.equal((await request('/', { method: 'POST' })).status, 405);
});

test('ETag validation and gzip negotiation preserve content and stable asset freshness', async t => {
  const { request, root } = await fixture(t);
  const url = '/assets/index-aBcD1234.js';
  const plain = await request(url);
  const cached = await request(url, { headers: { 'If-None-Match': plain.headers.etag } });
  assert.equal(cached.status, 304); assert.equal(cached.body.length, 0);
  const gzip = await request(url, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(gzip.headers['content-encoding'], 'gzip');
  assert.match(gzip.headers.vary, /Accept-Encoding/);
  assert.deepEqual(gunzipSync(gzip.body), plain.body);
  assert.notEqual(gzip.headers.etag, plain.headers.etag);
  const disabled = await request(url, { headers: { 'Accept-Encoding': 'gzip;q=0, identity' } });
  assert.equal(disabled.headers['content-encoding'], undefined);
  const image = await request('/assets/wood.webp', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(image.headers['content-encoding'], undefined);
  assert.equal(image.headers['cache-control'], 'no-cache');
  await writeFile(path.join(root, 'assets/wood.webp'), 'updated-image');
  const changed = await request('/assets/wood.webp', { headers: { 'If-None-Match': image.headers.etag } });
  assert.equal(changed.status, 200); assert.notEqual(changed.headers.etag, image.headers.etag);
});

test('malformed paths, traversal and symlinks cannot expose files outside the frontend root', async t => {
  const { request } = await fixture(t);
  for (const url of ['/a%00b', '/%E0%A4%A']) assert.equal((await request(url)).status, 400);
  for (const url of ['/..%2fprivate.txt', '/%2e%2e/private.txt', '/escape.txt']) {
    assert.equal((await request(url)).status, 403, url);
  }
  assert.equal((await request('/missing')).status, 404);
  assert.equal((await request('/assets/')).status, 404);
});

test('SEA falls back to embedded frontend assets while disk overrides take precedence', async t => {
  const { request, root } = await fixture(t);
  const embedded = await request('/fallback.css');
  assert.equal(embedded.status, 200); assert.match(embedded.body.toString(), /green/);
  await writeFile(path.join(root, 'fallback.css'), 'body { color: blue; }');
  const disk = await request('/fallback.css');
  assert.match(disk.body.toString(), /blue/);
});

test('SEA always uses adjacent public overrides while source mode prefers the compiled client', async t => {
  const base = await mkdtemp(path.join(tmpdir(), 'katan-roots-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const compiled = path.join(base, 'dist/client');
  const overrides = path.join(base, 'public');
  await mkdir(compiled, { recursive: true });
  await writeFile(path.join(compiled, 'index.html'), 'unrelated source build');
  assert.equal(selectStaticRoot(base, true), overrides, 'missing override directory permits embedded fallback');
  await mkdir(overrides);
  await writeFile(path.join(overrides, 'index.html'), 'SEA override');
  assert.equal(selectStaticRoot(base, true), overrides);
  assert.equal(selectStaticRoot(base, false), compiled);
});
