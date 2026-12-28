// Focused browser regression for the in-game settlement leaderboard.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createGame, legalSetup, playerAct, serialize } from '../game/engine.js';

const chromeBin = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find(p => fs.existsSync(p));
if (!chromeBin) throw new Error('Set CHROME_BIN to a Chrome/Chromium executable.');

const port = 30000 + Math.floor(Math.random() * 5000);
const origin = `http://127.0.0.1:${port}`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'catan-settlement-ui-'));
const output = path.resolve('artifacts/settlement-ui');
fs.mkdirSync(output, { recursive: true });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function gameSettings() {
  return {
    mapSize: 'large',
    targetVP: 10,
    startBonus: 'none',
    playerNames: ['阿岚', '小舟', '远山', '汐月', '青禾', '拾光', '云帆', '归雁'],
    playerKinds: ['human', 'human', 'bot', 'human', 'bot', 'human', 'human', 'bot'],
    playerDifficulties: ['medium', 'high', 'medium', 'low', 'very-high', 'medium', 'low', 'highest'],
  };
}

function setup(g) {
  while (g.phase === 'setup') {
    const step = g.setupSteps[g.setupStep];
    const action = step.kind === 'settlement'
      ? { type: 'placeSettlement', vertex: legalSetup(g)[0] }
      : { type: 'placeRoad', edge: legalSetup(g)[0] };
    assert.equal(playerAct(g, g.players[step.p].id, action), null);
  }
}

function finishedGame() {
  const g = createGame(gameSettings());
  setup(g);
  g.phase = 'over';
  g.winner = 0;
  g.endedAt = g.startedAt + 24 * 60 * 1000;
  g.turn = 37;
  g.longest = { holder: 1, len: 6 };
  g.army = { holder: 0, count: 5 };
  const vertices = g.map.vertices.map(v => v.id);
  const edges = g.map.edges.map(e => e.id);
  const cityCounts = [3, 4, 3, 3, 2, 2, 1, 0];
  const settlementCounts = [2, 1, 2, 2, 1, 2, 3, 3];
  const knights = [5, 3, 3, 2, 1, 1, 0, 0];
  let vertex = 0, edge = 0;
  for (const [i, p] of g.players.entries()) {
    const roads = Math.min(15, cityCounts[i] + settlementCounts[i] + 2);
    p.cities = vertices.slice(vertex, vertex + cityCounts[i]);
    vertex += cityCounts[i];
    p.settlements = vertices.slice(vertex, vertex + settlementCounts[i]);
    vertex += settlementCounts[i];
    p.roads = edges.slice(edge, edge + roads);
    edge += roads;
    p.knightsPlayed = knights[i];
    p.robberMoves = i % 4;
    p.dev.vp = 0;
  }
  g.players[4].dev.vp = 1;
  return g;
}

const finished = finishedGame();
const playerState = serialize(finished, finished.players[1].id);
const spectatorState = serialize(finished, null);
const liveState = serialize(createGame(gameSettings()), null);
const resultRoom = {
  code: 'TEST', isHost: true, mode: 'multiplayer', started: true, locked: false,
  rosterVersion: 1, viewerKind: 'human', viewerSeatId: playerState.players[1].id,
  spectatorCount: 0,
  settings: { ...playerState.settings, withBots: true, botCount: 3, botDifficulty: 'medium' },
  players: playerState.players.map((player, index) => ({
    seatId: player.id, name: player.name, kind: player.kind, difficulty: player.difficulty,
    isHost: index === 1, connected: true,
  })),
};

const server = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, PORT: String(port), CATAN_AI_BASE_URL: '', CATAN_AI_MODEL: '', CATAN_AI_KEY: '' },
  stdio: 'ignore',
});
const chrome = spawn(chromeBin, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let socket;
const errors = [];
let seq = 0;
const callbacks = new Map();
try {
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome startup timed out')), 45000);
    chrome.stderr.on('data', buffer => {
      const match = buffer.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    chrome.on('error', reject);
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(origin + '/api/rooms')).ok) break; } catch {}
    await pause(50);
  }
  const debuggerOrigin = endpoint.replace('ws:', 'http:').split('/devtools/')[0];
  const target = await fetch(debuggerOrigin + '/json/new?' + origin, { method: 'PUT' }).then(r => r.json());
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, 'open');
  socket.on('message', bytes => {
    const message = JSON.parse(bytes);
    if (message.id) {
      const callback = callbacks.get(message.id);
      if (callback) {
        callbacks.delete(message.id);
        message.error ? callback.reject(new Error(JSON.stringify(message.error))) : callback.resolve(message.result);
      }
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    }
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    callbacks.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const run = async expression => {
    const response = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    return response.result?.value;
  };
  const until = async (expression, ms = 10000) => {
    for (let i = 0; i < ms / 60; i++) {
      try { const value = await run(expression); if (value) return value; } catch {}
      await pause(60);
    }
    throw new Error('Timed out: ' + expression);
  };
  const viewport = async (width, height, mobile = false) => {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await call('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await pause(220);
  };
  const screenshot = async name => {
    await pause(160);
    const result = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, optimizeForSpeed: true });
    fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(result.data, 'base64'));
  };

  await call('Page.enable');
  await call('Runtime.enable');
  // Navigate after CDP attaches: Chrome may leave a newly-created target pending.
  await call('Page.navigate', { url: origin });
  await viewport(1440, 960);
  await until("document.readyState==='complete' && typeof render==='function' && typeof S!=='undefined'");
  await run('botCatalogReady');
  await until("typeof drawBoard==='function' && $('#result').hasAttribute('data-v-app')");

  await run(`currentRoom=${JSON.stringify(resultRoom)};S=${JSON.stringify(playerState)};showGame();render();`);
  await until("!$('#result').hidden && document.activeElement?.id==='resultSheet'");
  await run(`window.panelNodes = [$('#handTray .res-wood .hand-count'), $('#playerCards .avatar'), $('#resultRanking .result-row-toggle')];
    me().res.wood++;me().total++;render()`);
  assert.equal(await run("panelNodes.every(node=>node?.isConnected)"), true, 'same-game updates retain the hand counter, player avatar and ranking button');
  assert.equal(await run("Number(panelNodes[0].textContent)===me().res.wood"), true, 'the keyed hand also reflects in-place updates');
  assert.equal(await run("['#handTray','#playerCards','#result'].every(root=>$(root).hasAttribute('data-v-app')&&!$(root).querySelector('[onclick],[onerror]'))"), true, 'Vue owns all panel roots and binds their events');
  await run("me().res.wood--;me().total--;render()");
  await until("$('.result-panel-art').complete && $('.result-panel-art').naturalWidth===1122 && $('.result-panel-art').naturalHeight===1402");
  assert.equal(await run("fetch('/assets/ui/settlement-panel.webp').then(r=>r.headers.get('content-type'))"), 'image/webp', 'the settlement panel artwork is served as WebP');
  assert.equal(await run("fetch('/assets/ui/settlement-wood.webp').then(r=>r.headers.get('content-type'))"), 'image/webp', 'the wood background is served as WebP');
  assert.equal(await run("new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(img.naturalWidth===1600&&img.naturalHeight===1000);img.onerror=()=>resolve(false);img.src='/assets/ui/settlement-wood.webp';})"), true, 'the wood background image loads');
  const resultBackground = await run("getComputedStyle($('#result')).backgroundImage");
  assert.match(resultBackground, /settlement-wood\.webp/);
  assert.equal(resultBackground.includes('gradient'), false, 'the result backdrop is pure wood grain, not a gradient');
  assert.equal(await run("getComputedStyle($('.result-actions')).backgroundImage"), 'none', 'the footer leaves the wood background visible');

  const panelBox = await run("(()=>{const r=$('.result-panel').getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}})()");
  assert.ok(panelBox.top >= 0 && panelBox.bottom <= 960 && panelBox.left >= 0 && panelBox.right <= 1440, 'the whole panel fits the desktop viewport');
  assert.equal(await run("$('#result').getAttribute('role')"), null, 'the full-screen section owns the layout, not a modal wrapper');
  assert.equal(await run("$('#resultSheet').getAttribute('aria-labelledby')"), 'resultScreenTitle');
  assert.equal(await run("$('#resultScreenTitle').textContent.trim()"), '本局结算');
  assert.equal(await run("$('#game').inert"), true, 'the frozen game is inert while the settlement page is open');
  assert.match(await run("$('#resultMeta').textContent"), /大地图 · 8 位玩家 · 00:24:00 · 共 37 回合/);
  assert.match(await run("$('#resultChampion').textContent"), /阿岚/);
  assert.match(await run("$('#resultHero').textContent.replace(/\\s+/g,' ')"), /本局冠军.*阿岚.*10.*\/ 10 分/);
  assert.equal(await run("!!$('#resultHero .result-trophy')"), true, 'the central hexagon shows a trophy');
  assert.equal(await run("!!$('#resultHero .result-crown')"), false, 'the old crown emblem is gone');
  assert.equal(await run("(()=>{const a=$('.result-heading').getBoundingClientRect(),b=$('#resultScreenTitle').getBoundingClientRect();return Math.abs((a.top+a.bottom)/2-(b.top+b.bottom)/2)<=1.5})()"), true, 'the title is vertically centered inside the banner band');
  assert.equal(await run("getComputedStyle($('.result-champion')).alignItems"), 'center', 'the champion legend is centered on one line');
  assert.match(await run("$('#resultPersonal').textContent.replace(/\\s+/g,' ')"), /你的成绩.*第 2 名 · 11 分.*本局目标 10 分/);
  assert.match(await run("$('.result-actions-inner').textContent.replace(/\\s+/g,' ')"), /返回大厅.*大地图.*查看棋盘.*再来一局/);

  await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}))");
  assert.equal(await run("document.activeElement === document.querySelector('#resultRanking .result-row-toggle')"), true, 'Tab starts at the first ranking row');
  await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}))");
  assert.equal(await run("document.activeElement?.id"), 'resultRestart', 'Shift+Tab wraps to the last action without escaping the dialog');
  await run("$('#resultSheet').focus()");

  const rows = await run(`[...$('#resultRanking').querySelectorAll('.result-row')].map(row=>({player:Number(row.dataset.resultPlayer),rank:Number(row.querySelector('.result-rank-no').textContent),vp:Number(row.querySelector('.result-total b').textContent),champion:row.classList.contains('is-champion'),me:row.classList.contains('is-me'),ai:!!row.querySelector('.result-ai')}))`);
  assert.deepEqual(rows.map(row => row.player), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(rows.map(row => row.rank), [1, 2, 3, 3, 5, 5, 7, 8], 'champion first, then final score with shared ranks');
  assert.deepEqual(rows.map(row => row.vp), [10, 11, 8, 8, 6, 6, 5, 3]);
  assert.equal(rows[0].champion, true);
  assert.equal(rows[1].me, true, 'the seated viewer is highlighted');
  assert.equal(rows.filter(row => row.ai).length, 3, 'AI seats stay in the ranking and are labelled');
  assert.equal(rows.filter(row => row.me).length, 1);
  assert.match(await run("$('#resultRanking .result-row[data-result-player=\"0\"] .result-formula').textContent.replace(/\\s+/g,' ')"), /建筑 8.*最大骑士团 2/);
  assert.ok((await run("$('#resultRanking .result-row[data-result-player=\"1\"] .result-formula').textContent")).includes('最长路 2'));

  await run("document.querySelector('.result-row[data-result-player=\"1\"] .result-row-toggle').click()");
  assert.equal(await run("document.querySelector('.result-row[data-result-player=\"1\"] .result-row-toggle').getAttribute('aria-expanded')"), 'true');
  assert.equal(await run("$('#resultDetail1').hidden"), false);
  assert.match(await run("$('#resultDetail1').textContent.replace(/\\s+/g,' ')"), /城市\s*4.*村庄\s*1.*道路\s*7/s);
  await run("$('#resultRanking').scrollTop=0");
  await screenshot('settlement-desktop');

  await run("document.querySelector('.result-row[data-result-player=\"0\"] .result-row-toggle').click()");
  assert.equal(await run("$('#resultDetail1').hidden"), true, 'only one row detail is open at a time');
  assert.equal(await run("$('#resultDetail0').hidden"), false);

  await run("$('#resultViewBoard').click()");
  await until("$('#result').hidden");
  await until("document.activeElement?.id==='resultOpenBtn'");
  assert.equal(await run("$('#game').inert"), false);
  await run('render()');
  assert.equal(await run("$('#result').hidden"), true, 'the same game does not reopen after the viewer dismisses it');
  assert.ok((await run("$('#actionbar').textContent")).includes('查看本局结算'));

  await run("$('#helpBtn').click()");
  assert.equal(await run("$('#modal').hidden"), false);
  await run("$('#resultOpenBtn').click()");
  assert.equal(await run("$('#modal').hidden"), true, 'reopening the settlement dismisses the board modal');
  await until("!$('#result').hidden && document.activeElement?.id==='resultSheet'");
  await run("window.__originalSend=send;window.__sent=[];send=(message)=>{window.__sent.push(message);return true};");
  await run("$('#resultRestart').click()");
  await until("$('#resultRestart').getAttribute('aria-disabled')==='true' && $('#resultRestart').textContent.includes('正在开始') && document.activeElement?.id==='resultRestart'");
  assert.deepEqual(await run('window.__sent'), [{ type: 'restart' }]);
  assert.equal(await run("$('#resultRestart').getAttribute('aria-disabled')"), 'true');
  assert.match(await run("$('#resultRestart').textContent"), /正在开始/);
  assert.equal(await run("document.activeElement?.id"), 'resultRestart', 'the pending entry keeps focus while waiting');
  // A programmatic activation of the pending entry explains the wait and sends nothing.
  await run("$('#toasts').replaceChildren(); $('#resultRestart').click()");
  assert.equal(await run('window.__sent.length'), 1, 'pending restart is not submitted twice');
  await until("$('#toasts').textContent.includes('正在开始下一局')");
  assert.equal(await run("$('#toasts').children.length"), 1, 'a blocked pending restart explains once');
  await run("window.katanPresentation.error('重开失败')");
  await until("$('#resultRestart').getAttribute('aria-disabled')==='false' && document.activeElement?.id==='resultRestart'").catch(async error => { throw new Error(error.message + ' ' + JSON.stringify(await run("({active:document.activeElement?.id, disabled:$('#resultRestart').getAttribute('aria-disabled'), open:$('#result').hidden})"))); });
  assert.match(await run("$('#toasts').textContent"), /重开失败/, 'the restart error is visible');
  assert.equal(await run("$('#resultRestart').getAttribute('aria-disabled')"), 'false', 'a failed restart enables retry');
  assert.equal(await run("document.activeElement?.id"), 'resultRestart', 'a failed restart restores button focus');
  await run("document.activeElement?.blur()");
  await run("$('#resultRestart').click()");
  await until("$('#resultRestart').getAttribute('aria-disabled')==='true'");
  assert.deepEqual(await run('window.__sent'), [{ type: 'restart' }, { type: 'restart' }]);
  assert.equal(await run("$('#resultRestart').getAttribute('aria-disabled')"), 'true', 'the retried restart is pending before disconnect');
  // T7: the settlement render is Vue; reconnect failures just notify the store and Vue re-renders.
  await run("$('#resultRestart').focus();window.katanPresentation.disconnected(); 'ok'");
  await until("$('#resultRestart').getAttribute('aria-disabled')==='false'");
  assert.equal(await run("$('#resultRestart').getAttribute('aria-disabled')"), 'false', 'disconnect enables retry on the same settlement');
  assert.equal(await run("document.activeElement?.id"), 'resultRestart', 'disconnect restores restart focus to the visible settlement entry');
  assert.equal(await run('window.__sent.length'), 2, 'disconnect leaves retry to the host');
  await run("$('#resultRestart').click()");
  await until("$('#resultRestart').getAttribute('aria-disabled')==='true'");
  assert.deepEqual(await run('window.__sent'), [{ type: 'restart' }, { type: 'restart' }, { type: 'restart' }]);
  await run("send=window.__originalSend;delete window.__originalSend;");
  await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))");
  await until("$('#result').hidden");
  await until("document.activeElement?.id==='resultOpenBtn'");
  assert.equal(await run("document.activeElement?.id"), 'resultOpenBtn', 'Escape closes the settlement page and returns focus');

  await run("currentRoom={...currentRoom,isHost:false};$('#resultOpenBtn').click()");
  await until("!$('#result').hidden");
  assert.equal(await run("!!document.querySelector('#resultRestart')"), false, 'non-hosts do not receive the restart action');
  assert.match(await run("$('.result-wait').textContent"), /等待房主开始下一局/);
  await run("currentRoom={...currentRoom,isHost:true}; 'ok'");
  await until("!!document.querySelector('#resultRestart')");
  assert.equal(await run("!!document.querySelector('#resultRestart')"), true);

  // T7: row expansion is Vue reactive state; nothing to flush manually (collapsed by default).
  await run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
  await until("!$('#toasts').childElementCount");
  await viewport(390, 844, true);
  await run("$('.result-stage').scrollTop=0");
  assert.equal(await run("document.documentElement.scrollWidth<=innerWidth && document.body.scrollWidth<=innerWidth"), true, 'mobile settlement has no horizontal page overflow');
  assert.equal(await run("(()=>{const r=$('.result-panel').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"), true, 'the whole panel fits a portrait phone viewport');
  assert.equal(await run("[...$('#resultRanking').querySelectorAll('.result-row')].every(row=>{const r=row.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1})"), true, 'every ranking row fits a phone viewport');
  const mobileButtons = await run("(()=>{const a=$('#resultViewBoard').getBoundingClientRect(),b=$('#resultRestart').getBoundingClientRect();return a.bottom<=innerHeight&&b.bottom<=innerHeight&&a.left>=0&&b.right<=innerWidth})()");
  assert.equal(mobileButtons, true, 'both actions stay visible at the bottom on mobile');
  await screenshot('settlement-mobile');
  await run("document.querySelector('.result-row[data-result-player=\"0\"] .result-row-toggle').click()");
  await screenshot('settlement-mobile-detail');
  await run("document.querySelector('.result-row[data-result-player=\"0\"] .result-row-toggle').click()");

  await viewport(320, 568, true);
  await run("$('.result-stage').scrollTop=0");
  assert.equal(await run("document.documentElement.scrollWidth<=innerWidth && document.body.scrollWidth<=innerWidth"), true, '320px settlement has no horizontal overflow');
  assert.equal(await run("[...$('#resultRanking').querySelectorAll('.result-row')].every(row=>row.getBoundingClientRect().right<=innerWidth+1)"), true);
  await screenshot('settlement-320');

  await viewport(844, 390, true);
  await run("$('.result-stage').scrollTop=0");
  assert.equal(await run("document.documentElement.scrollWidth<=innerWidth && document.body.scrollWidth<=innerWidth"), true, 'landscape settlement has no horizontal overflow');
  const landscapeActions = await run("(()=>{const a=$('#resultViewBoard').getBoundingClientRect(),b=$('#resultRestart').getBoundingClientRect();return a.bottom<=innerHeight&&b.bottom<=innerHeight})()");
  assert.equal(landscapeActions, true, 'actions remain reachable in a short landscape viewport');
  await screenshot('settlement-landscape');

  await viewport(1440, 960);
  await run("$('#resultViewBoard').click()");
  await until("$('#result').hidden");

  // T7: the settlement render is Vue; resetting the shown game lets the next sync auto-open it.
  await run("window.katanSettlement.reset(); 'ok'");
  assert.equal(await run("$('#result').hidden"), true);
  await run(`S=${JSON.stringify(spectatorState)};render(); 'ok'`);
  await run("window.katanSettlement.sync(); 'ok'");
  await until("!$('#result').hidden");
  assert.match((await run("$('#resultPersonal').textContent")).replace(/\\s+/g,' '), /观战席.*观战中.*本局共 8 位玩家/s);
  assert.equal(await run("document.querySelectorAll('#resultRanking .is-me').length"), 0);

  assert.match(await run("$('#handTray').textContent"), /你正在观战/);
  assert.equal(await run("!!$('#handTray .hand-count, #handTray .hand-dev, #playerCards .you-tag')"), false, 'switching viewer removes all private hand nodes and seat markers');

  await run("window.katanSettlement.reset(); 'ok'");
  await run(`S=${JSON.stringify(liveState)};render(); 'ok'`);
  await run("window.katanSettlement.sync(); 'ok'");
  await until("$('#result').hidden");
  assert.equal(await run("$('#game').inert"), false, 'the settlement layer closes when the next game arrives');

  await run(`S=${JSON.stringify(playerState)};S.id='next-result';render()`);
  await until("!$('#result').hidden && document.activeElement?.id==='resultSheet'");
  assert.equal(await run("!!$('#resultRanking [aria-expanded=true]')"), false, 'a new result opens with all rows collapsed');
  await run("$('#handTray .res-wood img').dispatchEvent(new Event('error'))");
  await until("$('#handTray .res-wood img').complete && $('#handTray .res-wood img').naturalWidth>0");
  assert.equal(await run("$('#handTray .res-wood img').getAttribute('src')"), '/assets/wood.svg', 'a failed resource image falls back to its SVG');
  await run("showRoom({...currentRoom,started:false})");
  assert.equal(await run("$('#result').hidden && !$('#game').inert && !$('#handTray .hand-card') && !$('#playerCards .pcard')"), true, 'room reset clears all game panels');

  assert.deepEqual(errors, [], 'browser runtime errors');
  console.log(JSON.stringify({
    passed: true,
    featureChecks: [
      'vue-panel-ownership', 'stable-panel-updates', 'restart-retry', 'restart-disconnect-retry', 'private-hand-cleared', 'room-reset',
      'full-screen-settlement', 'wood-grain-background', 'trophy-emblem', 'centered-typography', 'champion-first-ranking', 'shared-ranks', 'score-breakdown', 'row-details',
      'dismiss-and-reopen', 'escape-focus-return', 'host-restart-pending', 'non-host-waiting', 'spectator-view',
      'mobile-390', 'mobile-320', 'landscape-844x390', 'next-game-close',
    ],
    screenshots: output,
  }, null, 2));
} finally {
  socket?.terminate();
  chrome.kill();
  server.kill();
  await pause(200);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
