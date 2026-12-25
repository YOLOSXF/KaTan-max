// Exercise a built SEA or minimal source release using only local HTTP/WebSocket.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import path from 'node:path';
import WebSocket from 'ws';

const [mode, artifact] = process.argv.slice(2);
if (!['sea', 'release'].includes(mode) || !artifact) throw new Error('用法：node scripts/smoke-deployment.mjs <sea|release> <path>');
const probe = net.createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise(r => probe.close(r));
const artifactPath = path.resolve(artifact);
const child = spawn(mode === 'sea' ? artifactPath : process.execPath,
  mode === 'sea' ? [] : ['server.js'], {
    cwd: mode === 'sea' ? path.dirname(artifactPath) : artifactPath,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port),
      CATAN_AI_BASE_URL: '', CATAN_AI_MODEL: '', CATAN_AI_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const closed = new Promise(resolve => child.once('close', resolve));
let stderr = ''; let launchError;
child.stderr.on('data', b => { stderr += b; });
child.on('error', error => { launchError = error; });
const pause = ms => new Promise(r => setTimeout(r, ms));
const origin = `http://127.0.0.1:${port}`;
let socket, deadline;
try {
  let ready = false;
  for (let n = 0; n < 100 && !ready; n++) {
    if (launchError) throw launchError;
    if (child.exitCode != null) throw new Error(`进程退出：${child.exitCode}\n${stderr}`);
    try { ready = (await fetch(origin + '/api/rooms')).ok; } catch {}
    if (!ready) await pause(50);
  }
  assert.ok(ready, `服务启动失败：${stderr}`);
  assert.deepEqual(await fetch(origin + '/api/rooms').then(r => r.json()), []);
  const html = await fetch(origin).then(r => r.text());
  assert.match(html, /KatanPro/);
  const entry = html.match(/<script[^>]+src="([^"]+)"/);
  assert.ok(entry, 'compiled Vue entry exists');
  const js = await fetch(origin + entry[1]);
  assert.equal(js.status, 200); assert.match(js.headers.get('content-type'), /javascript/);
  const text = await js.text();
  assert.ok(text.length > 1000);
  // Vite's ?url scripts remain classic scripts with working shared lexical scope.
  const classicScripts = [...new Set(text.match(/\/assets\/(?:game|board)-[A-Za-z0-9_-]+\.js/g) || [])];
  assert.equal(classicScripts.length, 2, 'both classic game and board assets are emitted');
  for (const script of classicScripts) {
    assert.equal((await fetch(origin + script)).status, 200, script);
  }
  assert.equal((await fetch(origin + '/assets/terrain/wood.webp')).status, 200);
  socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  // The first message requires a successful handshake. Bound both with one deadline.
  const [message] = await Promise.race([
    once(socket, 'message'),
    new Promise((_, reject) => {
      deadline = setTimeout(() => reject(new Error('WebSocket 握手或等待首条消息超时')), 5000);
    }),
  ]);
  const created = JSON.parse(message);
  assert.equal(created.type, 'created'); assert.match(created.code, /^[A-Z2-9]{4}$/);
  assert.equal(stderr, '');
  console.log(`${mode} smoke passed: compiled Vue assets, legacy renderer, terrain, room API and WebSocket`);
} finally {
  clearTimeout(deadline);
  socket?.terminate();
  if (child.pid && child.exitCode == null && child.signalCode == null) child.kill();
  const forceKill = setTimeout(() => child.kill('SIGKILL'), 1000);
  try { await closed; } finally { clearTimeout(forceKill); }
}
