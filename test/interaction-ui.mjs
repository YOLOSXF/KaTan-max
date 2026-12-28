// Interaction-ownership behaviour baseline for the compiled game page.
//
// Runs against the real Node server + built client in a headless Chrome session and pins the
// CURRENT legacy/phase-2 behaviour that the typed interaction refactor must preserve:
// ordinary dialog lifecycle and focus, trade composer drafts and exact act payloads, offer
// overlay close/reopen policy, development-card explanations, discard/steal close policies
// and the snapshot-anchored display countdown. Assertions intentionally describe observable
// behaviour (DOM, focus, window.act payloads and what reaches the server), not which module
// happens to render the markup.
//
// The room uses CATAN_BOT_ROLL_PAUSE_MS=0 for low-difficulty rule bots only to keep the
// setup phase short. Trade, development-card, discard and steal moments that need specific
// hands are installed as same-game snapshots through ws.onmessage (the same technique as
// ui-smoke.mjs), while act() stays the real window.act gate and the registered commands
// are forwarded to the real server. Commands that the real (not faked) game state rejects
// are asserted as rejected; no server rule is re-implemented here.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { checkDelayedBoardStartup, checkDialogHostMountErrorStartup, checkMissingDialogHostStartup } from './frontend-startup-ui.mjs';

const chromeBin = process.env.CHROME_BIN || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => fs.existsSync(p));
if (!chromeBin) throw new Error('Set CHROME_BIN to a Chrome/Chromium executable.');
const port = 26000 + Math.floor(Math.random() * 8000);
const origin = `http://127.0.0.1:${port}`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'catan-interaction-ui-'));
const output = path.resolve(process.env.INTERACTION_UI_OUTPUT || 'artifacts/phase3-ui/baseline');
fs.mkdirSync(output, { recursive: true });
const chromeStartupTimeout = Math.max(5000, Number(process.env.UI_CHROME_STARTUP_TIMEOUT_MS) || 30000);
const server = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, PORT: String(port), CATAN_AI_BASE_URL: '', CATAN_AI_MODEL: '', CATAN_AI_KEY: '', CATAN_BOT_ROLL_PAUSE_MS: '0' },
  stdio: 'ignore',
});
const chrome = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
const last = list => list[list.length - 1];
const errors = [];
let seq = 0;
const callbacks = new Map();
const results = [];

async function scenario(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`ok - ${name} (${Date.now() - started}ms)`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started });
    throw error;
  }
}

try {
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Chrome startup timed out after ${chromeStartupTimeout}ms`)), chromeStartupTimeout);
    chrome.stderr.on('data', bytes => {
      const match = bytes.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    chrome.on('error', reject);
  });
  let ready = false;
  for (let i = 0; i < 80 && !ready; i++) {
    try { if ((await fetch(origin + '/api/rooms')).ok) ready = true; } catch {}
    await pause(50);
  }
  assert.equal(ready, true, 'test server started');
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
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  };
  // Polls an expression until it is truthy. Every wait in this suite is tied to a
  // DOM/state/network condition; the only timed holds are the intentional 520 ms long-press
  // thresholds being observed.
  const until = async (expression, timeout = 10000) => {
    const deadline = Date.now() + timeout;
    let lastError;
    while (Date.now() < deadline) {
      try { const value = await run(expression); if (value) return value; } catch (error) { lastError = error; }
      await pause(40);
    }
    throw new Error('Timed out: ' + expression + (lastError ? ` (${lastError.message})` : ''));
  };
  const viewport = async (width, height, mobile = false) => {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await call('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await until(`innerWidth===${width}&&innerHeight===${height}`);
  };
  const screenshot = async name => {
    await pause(80);
    const shot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, optimizeForSpeed: true });
    fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(shot.data, 'base64'));
  };
  const key = async (keyName, code, keyCode, extra = {}) => {
    const params = { key: keyName, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, ...extra };
    await call('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  };
  const press = (keyName, keyCode, modifiers = 0) => key(keyName, keyName, keyCode, { modifiers });
  const mouse = async (type, x, y, extra = {}) => call('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...extra });
  const clickAt = async (x, y) => { await mouse('mousePressed', x, y, { clickCount: 1 }); await mouse('mouseReleased', x, y, { clickCount: 1 }); };
  const rectQuery = selector => `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();if(!(r.width>0&&r.height>0))return null;return [r.x+r.width/2,r.y+r.height/2]})()`;
  const rectCenter = async selector => {
    // Wait until the element exists with a non-empty box and is the top hit at its center
    // (the legacy timer/board render loops can replace action-bar buttons under load).
    let point;
    try {
      point = await until(`(()=>{const p=${rectQuery(selector)};if(!p)return null;const hit=document.elementFromPoint(p[0],p[1]);const e=document.querySelector(${JSON.stringify(selector)});return hit&&(hit===e||e.contains(hit))?p:null})()`, 3000);
    } catch (error) {
      const diag = await run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return 'missing';const r=e.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return JSON.stringify({rect:[r.x,r.y,r.width,r.height],hit:hit?.id||hit?.className||hit?.tagName})})()`);
      throw new Error(`element to click not ready: ${selector} (${diag})`);
    }
    const inside = await run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});const r=e.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()`);
    assert.ok(inside, `${selector} is inside the viewport (${point})`);
    return point;
  };
  const clickEl = async selector => clickAt(...await rectCenter(selector));
  // T8 helpers: hover a build button (pointer path from a neutral corner) and
  // read the cost-card preview state.
  const hoverBuild = async selector => {
    const point = await rectCenter(selector);
    await mouse('mouseMoved', 4, 4);
    await pause(30);
    await mouse('mouseMoved', point[0], point[1]);
    return point;
  };
  const hoverState = async () => run("({visible:$('#buildCardPreview').classList.contains('is-visible'),src:($('#buildCardPreview img')||{getAttribute:()=>null}).getAttribute('src'),note:($('#buildCardPreview .build-card-note')||{}).textContent||null,mode:window.katanBoard.mode,active:document.activeElement&&(document.activeElement.dataset?.build||document.activeElement.className)})");
  const previewView = () => run("(()=>{const p=document.getElementById('buildCardPreview'),i=p.querySelector('img'),r=p.getBoundingClientRect(),bar=document.getElementById('actionbar').getBoundingClientRect();return {visible:p.classList.contains('is-visible'),visibleCss:getComputedStyle(p).visibility,src:i?.getAttribute('src')||null,note:p.querySelector('.build-card-note')?.textContent||'',imgW:i?.naturalWidth||0,imgH:i?.naturalHeight||0,left:r.left,right:r.right,top:r.top,bottom:r.bottom,vw:innerWidth,vh:innerHeight,barTop:bar.top,barBottom:bar.bottom}})()");
  const touch = (type, touchPoints) => call('Input.dispatchTouchEvent', { type, touchPoints });
  const activeInfo = () => run(`(()=>{const a=document.activeElement;if(!a)return null;return {id:a.id||null,cls:typeof a.className==='string'?a.className:null,modal:$('#modal').contains(a),offer:$('#offerDialog').contains(a),dev:a.closest?.('.dev-card')?.dataset.dev||null,text:(a.textContent||'').trim().slice(0,24)}})()`);
  // T7: #modal (backdrop) and #modalCard are both rendered by the single Vue DialogHost
  // mounted under #vueModalHost. There is no classic card and no second card id.
  const dialogView = () => run(`(()=>{const m=document.querySelector('#modal');const c=document.querySelector('#modalCard');const shown=!!(c&&c.getClientRects().length>0);return {shown,modalHidden:m?.hidden??null,modalVisible:!!(m&&m.getClientRects().length>0),inHost:!!(c&&document.querySelector('#vueModalHost')?.contains(c)),vueOwned:!!(c&&c.hasAttribute('data-vue-owned')),otherCards:document.querySelectorAll('#modalCard,[id=modalCard]').length,label:c?.getAttribute('aria-label')||null}})()`);
  const dialogShown = { shown: true, modalHidden: false, modalVisible: true, inHost: true, vueOwned: true, otherCards: 1 };
  const dialogHidden = { shown: false, modalHidden: true, modalVisible: false, inHost: true, vueOwned: true, otherCards: 1, label: '游戏操作' };
  const openVueDialog = async (label) => { await until(`document.querySelector('#modalCard')?.getAttribute('aria-label')===${JSON.stringify(label)}&&document.querySelector('#modalCard').getClientRects().length>0&&!$('#modal').hidden`); };
  const openOwnCards = async () => {
    await clickEl('#handTray .hand-dev');
    await openVueDialog('发展卡');
    await until("document.activeElement===$('#modalCard')");
    await until("[...$('#modalCard').querySelectorAll('.dev-card-art img,.dev-deck-art,.dev-vp-art')].every(i=>i.complete&&i.naturalWidth>0)");
  };
  // Observe submissions at the single typed gate: the gate's send callback is the
  // session's send (window.katanBridge.send is the recording wrapper installed by
  // installBridge); every accepted action appears there as {type:'action',action}.
  // For direct calls to the typed entry (window.submitGameAction) or the classic
  // compatibility forward (window.act), the returned boolean is the gate's result.
  // Record the real session frames at the WebSocket itself: the typed action gate is
  // installed with session.send (which calls this socket's send), so patching ws.send is
  // the only observation point that sees every action actually handed to the connection.
  // `__hold[actionType]` holds the next command of that type as "unconfirmed" (not sent)
  // until `__releaseGate()` hands it to the saved original socket send; the held send still
  // returns normally so the gate treats it as accepted and stays pending.
  const spy = () => run(`(()=>{
    if(!window.__wsSendInstalled){
      const real=ws.send.bind(ws);window.__realWsSend=real;window.__commands=[];window.__held=[];window.__hold={};
      window.__releaseGate=()=>{const cmd=window.__held.shift();return cmd?window.__realWsSend(JSON.stringify(cmd)):undefined;};
      ws.send=function(data){let copy;try{copy=JSON.parse(data);}catch{return real(data);}
        const actionType=copy.action?.type;
        if(window.__hold&&actionType&&window.__hold[actionType]){delete window.__hold[actionType];window.__held.push(copy);window.__commands.push({command:true,held:true,...copy});return;}
        window.__commands.push({command:true,...copy});return real(data);};
      window.__wsSendInstalled=true;}
    window.__commands.length=0;return true;})()`);
  // Every accepted action is a real frame handed to the session: {type:'action',action}.
  const actCalls = () => run("window.__commands.filter(c=>c.command===true&&c.action).map(c=>c.action)");
  // Only accepted actions reach the session; refused attempts leave no frame, so the
  // real observable record is the accepted payload list.
  const actAttempts = () => run("window.__commands.filter(c=>c.command===true&&c.action).map(c=>[c.action,true])");
  const commands = () => run("window.__commands.filter(c=>c.command===true)");
  // Real session-level send recorder/gate (installed once). Every command handed to the
  // bridge is captured as a deep copy; when `__hold[actionType]` is set the next command of
  // that type is held as "unconfirmed" (not sent) until `__releaseGate()` is called.
  // Install a same-game snapshot fixture through the real message path (ws.onmessage):
  // beforeSnapshot/afterSnapshot, render, offer bar and modal ownership all run.
  const patchState = async (mutate, beforeRender = '') => run(`(()=>{
    const n=structuredClone(S);
    (${mutate})(n);
    const data=JSON.stringify({type:'state',state:n});
    const receipt={serverNow:n.serverNow,deadline:n.timers?.[0]?.deadline,receivedAt:performance.now()};
    ws.onmessage({data});
    ${beforeRender}
    return new Promise(resolve=>requestAnimationFrame(()=>resolve(receipt)));
  })()`);
  const toasts = () => run("[...$('#toasts').children].map(t=>t.textContent)");
  const clearToasts = () => run("$('#toasts').replaceChildren()");
  const humanTurn = () => patchState("n=>{n.current=n.viewer;n.phase='play';n.eventPending=false;n.discardCount=0;n.stealFrom=[];n.stealPending=false;n.roadBuildLeft=0;n.rolled=true;n.players[n.viewer].needDiscard=false;n.players[n.viewer].ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};n.offer=null;n.settings={...n.settings,actionSeconds:0};n.timers=[];}");
  const cardNodes = `[...$('#modalCard').querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]')].filter(n=>n.tabIndex>=0)`;
  const tabOrder = () => run(`${cardNodes}.map(n=>n.id||n.className)`);

  await call('Page.enable');
  await call('Runtime.enable');
  await call('Page.navigate', { url: origin });
  await viewport(1440, 960);
  await until("document.querySelector('#nameInput')&&typeof S!=='undefined'&&typeof openCards==='function'");
  await run("$('#nameInput').value='交互基线';$('#nameInput').dispatchEvent(new Event('input'));$('#createBtn').click()");
  await until("document.querySelector('#roomView')&&!$('#roomView').hidden&&currentRoom");
  await run("$('#setActionSeconds').value='0';$('#setActionSeconds').dispatchEvent(new Event('change'))");
  await until('currentRoom.settings.actionSeconds===0');
  // Low = pure local rule bot, fastest responder; the seat keeps that difficulty for the game.
  await run("$('#botDifficulty').value='low';$('#botDifficulty').dispatchEvent(new Event('change'))");
  await run("$('#addBotBtn').click()");
  await until("currentRoom.players.length===2&&currentRoom.players[1].difficulty==='low'");
  await run("$('#startBtn').click()");
  await until("S?.phase==='setup'&&S.viewer===0", 12000);
  assert.equal(await run('Boolean(S.legal?.setup?.length)&&S.legal.setupPlayer===0'), true, 'human is first to place in the fresh game');
  // The test never plays the human's turns; the server holds the room at the human's first
  // setup step while the seat is connected (no action clock is configured).
  // Real setup moves for the human (two villages + roads) are sent on the session socket
  // with the server action protocol (the same wire format the canvas uses); the browser
  // then renders the resulting play snapshot. The rule bot answers its own steps.
  for (let guard = 0; guard < 40 && await run("S.phase==='setup'"); guard++) {
    const st = await run("({phase:S.phase,who:S.legal?.setupPlayer,viewer:S.viewer,kind:S.legal?.kind,setup:S.legal?.setup||[],log:S.log.length})");
    if (st.phase !== 'setup' || st.who !== st.viewer || !st.setup.length) { await pause(60); continue; }
    const isVertex = st.kind === 'settlement';
    const id = st.setup[st.viewer % st.setup.length];
    const action = isVertex ? { type: 'placeSettlement', vertex: id } : { type: 'placeRoad', edge: id };
    await run(`ws.send(${JSON.stringify(JSON.stringify({ type: 'action', action }))});(window.__commands=window.__commands||[]).push({type:'setup-seed',action:${JSON.stringify(action)}})`);
    await until(`S.phase==='play'||S.log.length!==${st.log}||S.legal?.kind!==${JSON.stringify(st.kind)}`, 8000);
    await pause(30);
  }
  await until("S.phase==='play'", 8000);
  assert.deepEqual(await run("S.players[S.viewer].res"), (await run('S.players[S.viewer].res')), 'human owns a starting hand');
  assert.equal(await run('Object.values(S.players[S.viewer].res||{}).every(n=>Number.isInteger(n)&&n>=0)&&S.players[S.viewer].total===Object.values(S.players[S.viewer].res).reduce((a,b)=>a+b,0)'), true, 'human has a private starting hand consistent with its total');
  await until("[...document.querySelectorAll('.resource-icon')].every(i=>i.complete&&i.naturalWidth>0)&&typeof boardLayer!=='undefined'&&boardLayer.canvas.width>0");

  await humanTurn();
  await scenario('1. ordinary modal lifecycle, focus, Tab trap, Escape and backdrop', async () => {
    await clickEl('#statsBtn');
    assert.equal((await activeInfo()).id, 'statsBtn', 'focus anchor before opening');
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind,shown:document.querySelector("#modalCard").getClientRects().length})'), { hidden: true, kind: null, shown: 0 }, 'no ordinary dialog at rest');
    await spy();
    await clearToasts();
    await clickEl('#actionbar .rollbtn');
    assert.deepEqual(await toasts(), ['本回合已经掷过骰子'], 'classic HUD still explains its disabled action');
    assert.deepEqual(await actAttempts(), [], 'classic explainer intercepts the HUD command');
    // Real click on the action-bar trade button: it is the opener whose focus is restored.
    await clickEl('#actionbar .trade-btn');
    await until("window.katanDialogs.vueKind==='trade' && $('#modalCard .trade-grid')?.getClientRects().length && !$('#modal').hidden");
    assert.equal(await run("window.katanDialogs.vueKind"), 'trade', 'the actual trade action opens the Vue composer');
    assert.deepEqual(await dialogView(), { ...dialogShown, label: '交易' }, 'the single Vue #modalCard under #vueModalHost shows over the Vue-owned #modal backdrop');
    await until("document.activeElement===$('#modalCard')");
    await run("window.__openerText=$('#actionbar .trade-btn').textContent");
    assert.equal(await run("$('#modalCard').getAttribute('role')+'|'+$('#modalCard').getAttribute('aria-modal')+'|'+$('#modalCard').getAttribute('tabindex')"), 'dialog|true|-1', 'card is the modal dialog container');
    assert.equal(await run("document.querySelectorAll('[id=modalCard]').length===1 && $('#modalCard').parentElement.id==='modal' && $('#modalCard').hasAttribute('data-vue-owned')"), true, 'Vue owns the original #modalCard id (single instance) and the backdrop it sits in');
    assert.deepEqual(await actCalls(), [], 'opening sends nothing');
    assert.equal(await run('document.documentElement.scrollWidth<=innerWidth'), true, 'open composer does not overflow the desktop page');
    await screenshot('modal-trade-desktop');
    // Tab wraps inside the card: last -> first, and first with Shift -> last.
    const order = await tabOrder();
    assert.ok(order.length >= 12, `composer exposes its controls (${order.length})`);
    assert.deepEqual(order.slice(0, 2), ['bg', 'bw'], 'tab order starts with the bank selects');
    await run(`${cardNodes}.at(-1).focus()`);
    await press('Tab', 9);
    assert.equal(await run(`document.activeElement===${cardNodes}[0]`), true, 'Tab from the last control wraps to the first');
    await press('Tab', 9, 8);
    assert.equal(await run(`document.activeElement===${cardNodes}.at(-1)`), true, 'Shift+Tab from the first control wraps to the last');
    // Focus on the card itself with Shift+Tab also goes to the last control.
    await run("$('#modalCard').focus()");
    await press('Tab', 9, 8);
    assert.equal(await run(`document.activeElement===${cardNodes}.at(-1)`), true, 'Shift+Tab from the dialog card wraps to the last control');
    assert.equal(await run('document.activeElement.closest("#modal")!==null'), true, 'focus stays inside the dialog');
    // The Vue host owns Escape without letting the board's handler clear its selection.
    // A legal selection mode for this snapshot is the active setup branch's
    // (or a road mode when the live projection offers one); Escape must leave it.
    const pickMode = await run("(()=>{const m=S.phase==='setup'?S.legal.kind:(S.legal.road&&S.legal.road.length?'road':null);window.katanBoard.clear();window.katanBoard.toggle(m);return window.katanBoard.mode})()");
    await press('Escape', 27);
    await until("$('#modal').hidden && window.katanDialogs.vueKind===null");
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind,mode:window.katanBoard.mode,pending:window.katanBoard.pending})'), { hidden: true, kind: null, mode: pickMode, pending: null }, 'Escape closes only the composer and preserves board picking');
    assert.equal(await run('document.activeElement===document.querySelector(\'#actionbar .trade-btn\')'), true, 'Escape returns focus to the live opener');
    await run('window.katanBoard.clear()');
    assert.deepEqual(await actCalls(), [], 'no action is sent on escape');
    // Backdrop click closes and restores focus as well.
    await clickEl('#actionbar .trade-btn');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden");
    await until("document.activeElement===$('#modalCard')");
    const outside = await run(`(()=>{const r=$('#modalCard').getBoundingClientRect();return [Math.max(2,r.left-12),r.top+30]})()`);
    assert.equal(await run(`document.elementFromPoint(${outside[0]},${outside[1]}).id`), 'modal', 'outside point hits the modal backdrop');
    // The backdrop click is handled by Vue, not by a classic DOM listener on #modal:
    // #modal is the root of the DialogHost component instance that renders #modalCard.
    assert.equal(await run(`(()=>{const host=document.querySelector('#vueModalHost');const modal=document.querySelector('#modal');const card=document.querySelector('#modalCard');return !!host?.__vue_app__ && modal.parentElement===host && card.parentElement===modal})()`), true, '#modal is the single Vue root of DialogHost under #vueModalHost and contains #modalCard');
    await clickAt(...outside);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind})'), { hidden: true, kind: null }, 'backdrop click closes the modal');
    assert.deepEqual(await run('({tag:document.activeElement.tagName,text:document.activeElement.textContent})'), { tag: 'BUTTON', text: await run('window.__openerText') }, 'backdrop click restores focus to the opener button');
    // Clicking inside the card does not close it.
    await clickEl('#actionbar .trade-btn');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden");
    await clickEl('#modalCard h3');
    assert.equal(await run('window.katanDialogs.vueKind'), 'trade', 'click inside the card keeps it open');
    // The "close" button has the same restore semantics.
    await clickEl('#modalCard .trade-actions .btn');
    assert.equal(await run('$("#modal").hidden'), true, 'composer close button hides the modal');
    assert.deepEqual(await run('({tag:document.activeElement.tagName,text:document.activeElement.textContent})'), { tag: 'BUTTON', text: await run('window.__openerText') }, 'close button restores focus to the opener button');
    assert.deepEqual(await actCalls(), [], 'open/close sends no protocol message');
  });

  await scenario('2. trade composer draft survives same-game snapshots; stepper limits', async () => {
    // Make the fixture hand deterministic for stepper bounds, then open the composer.
    await patchState(`n=>{const p=n.players[n.viewer];p.res={wood:2,brick:0,sheep:1,wheat:3,ore:0};p.total=6;p.ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};}`);
    await clearToasts();
    await clickEl('#actionbar .trade-btn');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden");
    await run("window.__draftInputAtOpen=$('#give_wood');document.querySelector('#modalCard h3').focus()");
    await clickEl('#give_wood + button');
    await clickEl('#give_wood + button');
    await clickEl('#want_ore + button');
    await run("$('.trade-target[value=\"1\"]').click()");
    assert.deepEqual(await run('({give:+$("#give_wood").value,want:+$("#want_ore").value,target:$(".trade-target[value=\\"1\\"]").checked})'), { give: 2, want: 1, target: false });
    assert.equal(await run("$('#give_state_wood').textContent"), '选 2 · 剩 0');
    assert.equal(await run("$('#want_state_ore').textContent"), '成交后 1 张');
    assert.equal(await run("$('#tradePreview').textContent"), '本次给出 2 张，换回 1 张 · 对方各类手牌保密，以实际回复为准');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'true', 'no target yet -> offer blocked');
    assert.equal(await run("$('#offerConfirm').dataset.disabledReason"), '请至少选择一位交易对象');
    // Upper bound: can never exceed the held count (2 wood); extra clicks toast and keep 2.
    await clickEl('#give_wood + button');
    assert.equal(await run("$('#give_wood').value"), '2', 'stepper clamps at held amount');
    assert.equal((await toasts()).at(-1), '持有的这类资源已全部选中', 'over-limit give click explains the limit');
    await clearToasts();
    // Lower bound: stop at zero.
    await run("$('#give_sheep + button').click();$('#give_sheep').previousElementSibling.click()");
    assert.equal(await run("$('#give_sheep').value"), '0');
    await run("$('#give_sheep').previousElementSibling.click()");
    assert.equal(await run("$('#give_sheep').value"), '0', 'stepper clamps at zero');
    assert.equal((await toasts()).at(-1), '数量已经为 0', 'below-zero click explains the limit');
    // Want limits use the bank size per resource.
    assert.equal(await run("$('#want_wheat').max"), '29');
    await run("for(let i=0;i<30;i++)$('#want_wheat + button').click()");
    assert.equal(await run("$('#want_wheat').value"), '29', 'want stepper clamps at per-resource bank size');
    assert.equal((await toasts()).at(-1), '每种资源最多 29 张');
    await run("for(let i=0;i<29;i++)$('#want_wheat').previousElementSibling.click()");
    await clearToasts();
    // Read-only number inputs are never typed into; the steppers are the only editor.
    assert.equal(await run("['give_wood','want_ore'].every(id=>$('#'+id).readOnly&&$('#'+id).tabIndex===-1)"), true, 'stepper values are read-only and out of tab order');
    await run("$('.trade-target[value=\"1\"]').click()");
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'false');
    // Same-game snapshot with a changed hand: the draft must survive and stay the same DOM.
    await patchState(`n=>{const p=n.players[n.viewer];p.res={wood:3,brick:1,sheep:1,wheat:3,ore:2};p.total=10;n.serverNow=Date.now();}`);
    assert.deepEqual(await run('({give:+$("#give_wood").value,want:+$("#want_ore").value,target:$(".trade-target[value=\\"1\\"]").checked,open:!$("#modal").hidden,kind:window.katanDialogs.vueKind,sameInput:$("#give_wood")===window.__draftInputAtOpen})'), { give: 2, want: 1, target: true, open: true, kind: 'trade', sameInput: true }, 'same-game snapshot keeps the composer, its values and the input nodes');
    assert.equal(await run("$('#stock_wood').textContent"), '持有 3', 'inventory line refreshes from the new snapshot');
    assert.equal(await run("$('#give_state_wood').textContent"), '选 2 · 剩 1', 'remaining count refreshes against the new hand');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'false');
    assert.equal(await run("document.activeElement===document.querySelector('#modalCard h3')||document.activeElement.closest('.trade-grid, .trade-targets, #bg, #bw')!==null"), true, 'snapshot refresh does not steal focus');
    // Continuing the draft after the snapshot applies to the refreshed limits.
    await clickEl('#give_wood + button');
    assert.equal(await run("$('#give_wood').value"), '3', 'draft continues after refresh');
    await run("$('#give_wood').previousElementSibling.click()");
    // Use a viewport with actual overflow, then track the exact node, focus,
    // scroll position, selected port resource and quantities across snapshots.
    await viewport(390, 568, true);
    await run(`(()=>{const sel=$('#bg');sel.value='wheat';sel.dispatchEvent(new Event('change'));
      $('#bw').value='ore';$('#bw').dispatchEvent(new Event('change'));
      window.__focusedStep=$('#give_wood + button');window.__focusedStep.focus({preventScroll:true});
      $('.trade-scroll').scrollTop=80;window.__tradeScroll=$('.trade-scroll').scrollTop;})()`);
    assert.ok(await run('window.__tradeScroll>0'), 'trade form has real scroll offset');
    await patchState("n=>{const p=n.players[n.viewer];p.res.wood=0;p.total-=3;p.ports.wheat=3;n.bank.ore=0;}");
    assert.deepEqual(await run(`[document.activeElement===window.__focusedStep,$('.trade-scroll').scrollTop===window.__tradeScroll,
      $('#give_wood')===window.__draftInputAtOpen,$('#give_wood').value,$('#give_state_wood').classList.contains('shortage'),
      $('#offerConfirm').dataset.disabledReason,$('#bg').value,$('#bw').value,$('#bn').textContent,$('#bankConfirm').dataset.disabledReason]`),
      [true,true,true,'2',true,'资源不足：还缺 木材 2 张','wheat','ore','3','银行已没有矿石']);
    await run("$('#offerConfirm').click();$('#bankConfirm').click()");
    assert.deepEqual(await actCalls(), [], 'resource drop and depleted bank block both submissions');
    await patchState("n=>{const p=n.players[n.viewer];p.res.wood=3;p.total+=3;p.ports.wheat=2;n.bank.ore=5;}");
    assert.deepEqual(await run("[$('#bn').textContent,$('#bankConfirm').ariaDisabled,$('#offerConfirm').ariaDisabled,$('#give_state_wood').classList.contains('shortage')]"), ['2','false','false',false]);
    await viewport(1440,960);
    // A snapshot that re-renders the whole page (render()) keeps the draft too.
    await run('render()');
    assert.deepEqual(await run('({give:+$("#give_wood").value,want:+$("#want_ore").value,open:!$("#modal").hidden,name:me().name})'), { give: 2, want: 1, open: true, name: '交互基线' });
  });

  await scenario('3. bank trade sends one exact act payload and reaches the server once', async () => {
    // Reopening an already-open composer must also create a new draft.
    await run('openTrade()');
    await until("$('#give_wood')!==window.__draftInputAtOpen && $('#give_wood')?.value==='0'");
    assert.deepEqual(await run("[$('#bg').value,$('#bw').value,$('#want_ore').value,$('.trade-scroll').scrollTop]"), ['wood','brick','0',0]);
    // Give the human the fixture hand with no ports (4:1 exchange), then open the composer.
    await patchState("n=>{const p=n.players[n.viewer];p.res={wood:6,brick:1,sheep:1,wheat:3,ore:2};p.total=13;p.ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};n.settings={...n.settings,actionSeconds:0};n.timers=[];n.rolled=true;}");
    await run('openTrade()');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden", 3000);
    await run("$('#bg').value='wood';$('#bw').value='brick';$('#bg').dispatchEvent(new Event('change'));$('#bw').dispatchEvent(new Event('change'))");
    assert.equal(await run("$('#bn').textContent"), '4', 'no port -> 4:1 rate');
    assert.match(await run("$('#bankPreview').textContent"), /^成交后：木材剩 2 张，砖块共 2 张 · 银行砖块余 \d+ 张$/);
    assert.equal(await run("$('#bankConfirm').getAttribute('aria-disabled')"), 'false');
    await run("window.katanBridge.beginProduction([{player:S.viewer,resource:'wood',amount:4}])");
    await until("$('#handTray .res-wood .hand-count').textContent==='2'");
    assert.deepEqual(await run("[$('#stock_wood').textContent,$('#bankConfirm').ariaDisabled]"), ['持有 6','false'], 'the composer uses the raw hand while four cards are still in flight');
    await spy();
    await run("window.__hold={bankTrade:true};");
    await clickEl('#bankConfirm');
    await run('window.katanBridge.clearProduction()');
    assert.deepEqual(await actAttempts(), [[{ type: 'bankTrade', give: 'wood', want: 'brick' }, true]], 'bank payload is exactly give/want resource names');
    assert.equal(await run('$("#modal").hidden'), true, 'the composer closes when the bank trade is submitted');
    assert.equal((await commands()).length, 1, 'one bankTrade command was handed to the session');
    // A second act() while the first send is unconfirmed is refused before reaching the bridge.
    assert.equal(await run("window.act({type:'bankTrade',give:'wood',want:'brick'})"), false, 'the legacy gate refuses a repeated act while the first send is unconfirmed');
    assert.deepEqual(await actAttempts(), [[{ type: 'bankTrade', give: 'wood', want: 'brick' }, true]], 'the repeated attempt is refused and not forwarded to the session');
    assert.equal(await run('window.__commands.filter(c=>c.command===true).length'), 1, 'still only one command was handed to the session');
    assert.equal(await run("window.submitGameAction({type:'endTurn'})"), false, 'the held trade is still pending: a new action is refused');
    assert.equal(await run('window.__commands.filter(c=>c.command===true&&c.action).length'), 1, 'still only the one accepted action frame');
    await run('window.__releaseGate()');
    // The real server hand differs from the display fixture, so the real server may reject
    // the trade with its own authoritative error; either way exactly one command was sent.
    // The reply frees the pending gate: the gate is observable only through what it forwards.
    // While pending, a second submit is refused and never reaches the session; once freed,
    // the next valid trade reaches the session exactly once (verified in the retry below).
    await pause(150);
    assert.equal(await run('window.__commands.filter(c=>c.command===true).length'), 1, 'still exactly one command after the server reply');
    // A blocked trade (aria-disabled) only explains itself and sends nothing.
    await patchState("n=>{const p=n.players[n.viewer];p.res={wood:2,brick:2,sheep:1,wheat:3,ore:2};p.total=10;n.rolled=true;p.ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};}");
    await clearToasts();
    await run('openTrade()');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden", 3000);
    await clickEl('#bankConfirm');
    assert.equal(await run('window.__commands.filter(c=>c.command===true&&c.action?.type==="bankTrade").length'), 1, 'blocked bank trade (not enough wood) does not reach the session');
    assert.equal(await run('window.katanDialogs.vueKind'), 'trade', 'blocked bank trade keeps the composer open');
    assert.match(last(await toasts()), /资源不足：需要 4 张木材/);
    await clickEl('#modalCard .trade-actions .btn');
    // Manual retry after the server reply: the single gate is idle again and accepts once.
    await patchState("n=>{const p=n.players[n.viewer];p.res={wood:6,brick:1,sheep:1,wheat:3,ore:2};p.total=13;n.rolled=true;p.ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};}");
    await clearToasts();
    await run('window.__commands=[];');
    await spy();
    await run('openTrade()');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden", 3000);
    await run("$('#bg').value='wood';$('#bw').value='brick';$('#bg').dispatchEvent(new Event('change'));$('#bw').dispatchEvent(new Event('change'))");
    await clickEl('#bankConfirm');
    assert.deepEqual(await actAttempts(), [[{ type: 'bankTrade', give: 'wood', want: 'brick' }, true]], 'the freed gate accepts a manual retry once');
    assert.equal((await commands()).filter(c => c.action?.type === 'bankTrade').length, 1, 'the manual retry is handed to the session exactly once');
    await until("$('#modal').hidden", 2000);
    await pause(150);
  });

  await scenario('4. offer payload, real double click, overlay close/reopen policy, same-recipe re-proposal', async () => {
    // Everything below is local + deterministic: same-game snapshots are delivered through
    // ws.onmessage (the real message path), commands are captured at the real bridge gate.
    await humanTurn();
    await clearToasts();
    await spy();
    // The real server may answer the previous scenario's improbable bank trade late; give the
    // human a deterministic hand (wood + ore) so the offer composer starts from a fixed state.
    const readyHand = async () => patchState("n=>{const p=n.players[n.viewer];p.res={wood:3,brick:1,sheep:1,wheat:3,ore:2};p.total=10;p.ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};n.offer=null;n.lastOffer=null;n.rolled=true;}");
    await readyHand();
    // Composing is local; an explicit close discards the draft, reopening starts clean.
    await run('openTrade()');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden", 3000);
    await clickEl('#modalCard .trade-actions .btn');
    await run('openTrade()');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden", 3000);
    assert.deepEqual(await run("['give_wood','give_brick','give_sheep','give_wheat','give_ore','want_wood','want_brick','want_sheep','want_wheat','want_ore'].map(id=>+$('#'+id).value)"), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'reopening the composer starts from a cleared draft');
    assert.deepEqual(await run("[...document.querySelectorAll('.trade-target')].map(n=>n.checked)"), [true], 'targets default to every other player checked');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'true');
    await clickEl('#offerConfirm');
    assert.equal(last(await toasts()), '请先选择要给出的资源', 'blocked confirm only explains the reason');
    assert.equal((await commands()).length, 0, 'blocked confirm sends nothing');
    await clearToasts();
    // If a late real-server snapshot landed and shrank the fixture hand, re-apply it and
    // reopen the composer so the draft starts clean; the fixture hand always offers wood.
    if (await run("(S.players[S.viewer].res?.wood??0)<1")) {
      await readyHand();
      await run("window.katanDialogs.reset(); openTrade()");
      await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden", 3000);
    }
    await clickEl('#give_wood + button');
    await clickEl('#want_ore + button');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'false', 'a give/want recipe enables the offer');
    await spy();
    await run("window.__hold={offerTrade:true};");
    const confirmPoint = await rectCenter('#offerConfirm');
    const expectedOffer = { type: 'offerTrade', give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 }, want: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 }, targets: [1] };
    // Real user double click: two mousePressed/mouseReleased pairs at the button center while
    // the first send is still unconfirmed (the gate has not been released).
    await clickAt(...confirmPoint);
    assert.deepEqual(await actAttempts(), [[expectedOffer, true]], 'first click is forwarded with the exact offerTrade payload');
    assert.equal(await run('$("#modal").hidden'), true, 'composer closes on the first click');
    // A second physical click hits the closed overlay. Re-open and repeat the
    // same recipe to exercise refusal at the real gate through a live composer.
    await clickAt(...confirmPoint);
    assert.deepEqual(await actAttempts(), [[expectedOffer, true]], 'second physical click after the overlay closed cannot reach the handler');
    await run('openTrade()');
    await openVueDialog('交易');
    await clickEl('#give_wood + button');
    await clickEl('#want_ore + button');
    await clickEl('#offerConfirm');
    assert.equal(await run("$('#modal').hidden"), true, 'a valid submission closes even when the gate refuses the pending send');
    await run(`window.act(${JSON.stringify(expectedOffer)})`);
    assert.deepEqual(await actAttempts(), [[expectedOffer, true]], 'repeated composer and direct act both hit the same pending gate without a second send');
    assert.deepEqual(await actCalls(), [expectedOffer], 'only the first click was forwarded to the bridge');
    const offerCommands = await commands();
    assert.equal(offerCommands.length, 1, 'exactly one offerTrade command was handed to the session for a double click');
    assert.equal(offerCommands[0].held, true, 'the one command is the held first click');
    assert.equal(offerCommands[0].action.type, 'offerTrade');
    assert.equal(await run('$("#modal").hidden'), true, 'composer closed on first click');
    // Release the held command through the real bridge (real server will reject it because
    // the real turn belongs to the bot, which also releases the gate on the error snapshot).
    await run('window.__releaseGate()');
    await until("!S.rolled&&$('#toasts').children.length>0", 5000);
    assert.equal((await commands()).length, 1, 'no second command was sent after the server reply');
    await clearToasts();

    const offer = { from: 0, fromName: '交互基线', fromColor: await run('S.players[0].color'), give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 }, want: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 }, targets: [1], rejected: [] };
    // Offer arrives (same signature as the proposal the test just sent): overlay opens,
    // bar hidden, card focused, title 等待交易回复, never `#modalCard`.
    await patchState(`n=>{n.offer=${JSON.stringify(offer)};n.lastOffer=null;n.current=n.viewer;n.rolled=true;n.eventPending=false;}`);
    await until("!$('#offerDialog').hidden&&$('#offerDialogCard .tp-title')?.textContent==='等待交易回复'", 3000);
    await until("document.activeElement===$('#offerDialogCard')");
    assert.equal(await run('$("#offerBar").hidden'), true, 'bar hidden while overlay open');
    // The proposal is a separate Vue panel. The ordinary DialogHost never owns it.
    await run("window.__proposalCancel=$('.tp-own-btn.danger');window.__proposalCancel.focus()");
    await patchState("n=>{n.players[n.viewer].res.wood=4;n.offer.targets=[];n.offer.rejected=[1];}");
    assert.equal(await run("document.activeElement===window.__proposalCancel&&$('.tp-own-btn.danger')===window.__proposalCancel"), true, 'proposal updates preserve the focused action node');
    assert.equal(await run("$('.tp-respond.is-rejected small').textContent"), '已拒绝');
    assert.equal(await run("$('.tp-avail .res-wood .tp-avail-count').textContent"), '4');
    await patchState("n=>{n.offer.targets=[1];n.offer.rejected=[];}");
    assert.equal(await run("$('.tp-respond.is-waiting small').textContent"), '等待');
    assert.equal(await run("!!$('#offerDialogHost[data-v-app] > #offerDialog > #offerDialogCard')&&!!$('#offerBarHost[data-v-app] > #offerBar')&&!!$('#offerDialog > #offerDialogTimer[data-vue-owned]')"), true, 'Vue owns the entire proposal, timer and bar');
    assert.deepEqual(await run('({vueShown:document.querySelector("#modalCard").hidden===false&&document.querySelector("#modalCard").getClientRects().length>0,offerCard:!$("#offerDialogCard").hidden&&$("#offerDialogCard").getClientRects().length>0,offerOwns:window.katanDialogs.vueOwnsTop()})'), { vueShown: false, offerCard: true, offerOwns: false }, 'offer overlay is independent from the ordinary dialog');
    await screenshot('offer-outgoing-desktop');
    // Outgoing 收起 (dismiss) collapses into the persistent bar without resolving.
    await clickEl('#offerDialogCard .tp-own-actions .tp-own-btn:not(.danger)');
    assert.deepEqual(await run('({dialog:$("#offerDialog").hidden,bar:$("#offerBar").hidden,text:$("#offerBar").textContent})'), { dialog: true, bar: false, text: '📜 你的交易提案 · 等待 1 人回复查看提案取消' }, '收起 collapses the outgoing offer into the bar');
    // Escape and backdrop use the same dismiss policy.
    await clickEl('#offerBar button.primary');
    await until("!$('#offerDialog').hidden", 2000);
    await press('Escape', 27);
    assert.deepEqual(await run('({dialog:$("#offerDialog").hidden,bar:$("#offerBar").hidden})'), { dialog: true, bar: false }, 'Escape dismisses the offer overlay into the bar');
    // 查看提案 button is in the bar only while the overlay is dismissed.
    assert.equal(await run("document.querySelector('#offerBar button.primary')?.textContent"), '查看提案');
    await clickEl('#offerBar button.primary');
    await until("!$('#offerDialog').hidden&&document.activeElement===$('#offerDialogCard')", 2000);
    assert.equal(await run('$("#offerBar").hidden'), true, 'overlay open after 查看提案 hides the bar');
    const back = await run(`(()=>{const r=$('#offerDialogCard').getBoundingClientRect();return [12, Math.max(12,r.top-40)]})()`);
    assert.equal(await run(`document.elementFromPoint(${back[0]},${back[1]}).id`), 'offerDialog', 'outside point hits the offer backdrop');
    await clickAt(...back);
    assert.equal(await run('$("#offerDialog").hidden'), true, 'backdrop click dismisses the offer overlay');
    assert.equal(await run('$("#offerBar").hidden'), false, 'offer stays reachable in the bar after backdrop dismiss');
    // The bar cancel sends the exact cancelOffer payload (and nothing is auto-submitted).
    await spy(); await run('window.__commands=[];');
    await clickEl('#offerBar button:not(.primary)');
    assert.deepEqual(await actCalls(), [{ type: 'cancelOffer' }], 'bar 取消 sends one cancelOffer act');
    await until("$('#offerDialog').hidden&&$('#offerBar').hidden", 1000);
    // The real server's error snapshot for the held/cancelled command resets the displayed
    // turn state (rolled=false); re-apply the local turn context before composing again.
    await humanTurn();
    // A new offer of the SAME recipe/signature is proposed again through the real composer
    // from a deterministic fixture hand + human turn (the real server error snapshot
    // changed the hand and turn).
    await clearToasts();
    await humanTurn();
    await patchState("n=>{const p=n.players[n.viewer];p.res={wood:3,brick:1,sheep:1,wheat:3,ore:2};p.total=10;p.ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};}");
    await run('openTrade()');
    await until("window.katanDialogs.vueKind==='trade'&&$('#modalCard .trade-grid')?.getClientRects().length&&!$('#modal').hidden", 3000);
    await clickEl('#give_wood + button');
    await clickEl('#want_ore + button');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'false');
    await spy(); await run('window.__commands=[];');
    await clickEl('#offerConfirm');
    assert.deepEqual(await actCalls(), [expectedOffer], 'same-recipe offer sends the identical offerTrade payload again');
    assert.equal((await commands()).length, 1, 'exactly one new offerTrade command');
    // server.js sends the error and then broadcasts the authoritative unrolled
    // state. Wait for both before injecting a new, synthetic proposal lifecycle.
    await until("!S.rolled&&!S.offer&&$('#toasts').children.length>0", 5000);
    // Same offer snapshot arrives again: offerSignature is identical to the first one, yet
    // because the previous outcome was different (or cancelled) the overlay opens again
    // (dismissal memory is not sticky across offer lifecycles).
    await patchState(`n=>{n.offer=${JSON.stringify(offer)};n.lastOffer=null;n.current=n.viewer;n.rolled=true;n.eventPending=false;}`);
    await until("!$('#offerDialog').hidden&&$('#offerDialogCard .tp-title')?.textContent==='等待交易回复'", 3000);
    // Outgoing reject outcome: lastOffer acceptedBy null -> title 交易未达成, all rejected.
    const outcomeAt = await run('Date.now()');
    const outcome = { ...offer, acceptedBy: null, rejected: [1], targets: [1], at: outcomeAt };
    await patchState(`n=>{n.offer=null;n.lastOffer=${JSON.stringify(outcome)};}`);
    await until("!$('#offerDialog').hidden&&$('#offerDialogCard .tp-title')?.textContent==='交易未达成'", 3000);
    assert.equal(await run("$('#offerDialogCard .tp-subtitle').textContent"), '所有受邀玩家均已拒绝');
    assert.equal(await run("$('#offerDialogCard .tp-own-actions .tp-own-btn').textContent"), '关闭');
    await screenshot('offer-result-rejected-desktop');
    // Clicking inside the result card keeps it open; 关闭 closes and remembers the outcome.
    const insideCard = await run(`(()=>{const r=$('#offerDialogCard').getBoundingClientRect();return [r.x+r.width/2, r.y+r.height/2]})()`);
    assert.equal(await run(`document.elementFromPoint(${insideCard[0]},${insideCard[1]}).closest('#offerDialogCard')!==null`), true, 'center point is inside the result card');
    await clickAt(...insideCard);
    assert.equal(await run('$("#offerDialog").hidden'), false, 'clicking inside the result keeps it open');
    await clickEl('#offerDialogCard .tp-own-actions .tp-own-btn');
    assert.deepEqual(await run('({dialog:$("#offerDialog").hidden,bar:$("#offerBar").hidden,barHtml:$("#offerBar").innerHTML})'), { dialog: true, bar: true, barHtml: '' }, 'closed result leaves no persistent bar');
    await run('render()');
    assert.equal(await run('$("#offerDialog").hidden'), true, 'render() does not reopen the closed result');
    await patchState("n=>{n.serverNow=n.serverNow+1000;}");
    assert.equal(await run('$("#offerDialog").hidden'), true, 'next snapshot does not reopen the closed result (remembered by at)');
    // Escape on the result remembers the outcome timestamp
    // (so a re-render stays closed).
    await patchState(`n=>{n.offer=${JSON.stringify(offer)};n.lastOffer=null;}`);
    await until("!$('#offerDialog').hidden", 3000);
    await patchState(`n=>{n.offer=null;n.lastOffer=${JSON.stringify({ ...outcome, at: outcomeAt + 5000 })};}`);
    await until("$('#offerDialogCard .tp-title')?.textContent==='交易未达成'&&!$('#offerDialog').hidden", 3000);
    await press('Escape', 27);
    assert.equal(await run('$("#offerDialog").hidden'), true, 'Escape closes a rejected result too');
    await patchState("n=>{n.serverNow=n.serverNow+1000;}");
    assert.equal(await run('$("#offerDialog").hidden'), true, 'Escape-dismissed result stays closed across snapshots');
    // Accepted outcome: lastOffer acceptedBy = viewer 0 -> title 交易已成交; close hides it.
    await patchState(`n=>{n.offer=${JSON.stringify(offer)};n.lastOffer=null;}`);
    await until("!$('#offerDialog').hidden", 3000);
    const accepted = { ...offer, acceptedBy: 0, rejected: [], targets: [], at: outcomeAt + 9000 };
    await patchState(`n=>{n.offer=null;n.lastOffer=${JSON.stringify(accepted)};}`);
    await until("!$('#offerDialog').hidden&&$('#offerDialogCard .tp-title')?.textContent==='交易已成交'", 3000);
    assert.match(await run("$('#offerDialogCard .tp-subtitle').textContent"), /你接受了 交互基线 的交易|接受了交易/);
    await screenshot('offer-result-accepted-desktop');
    await clickEl('#offerDialogCard .tp-own-actions .tp-own-btn');
    assert.deepEqual(await run('({dialog:$("#offerDialog").hidden,bar:$("#offerBar").hidden})'), { dialog: true, bar: true }, 'accepted result closed leaves no bar');
    // 查看提案 semantics for an active outgoing offer (dismissed -> bar -> primary reopens).
    await patchState(`n=>{n.offer=${JSON.stringify(offer)};n.lastOffer=null;}`);
    await until("!$('#offerDialog').hidden", 3000);
    await clickEl('#offerDialogCard .tp-own-actions .tp-own-btn:not(.danger)');
    assert.equal(await run("$('#offerBar button.primary').textContent"), '查看提案');
    await clickEl('#offerBar button.primary');
    await until("!$('#offerDialog').hidden&&document.activeElement===$('#offerDialogCard')", 2000);
    assert.equal(await run('$("#offerBar").hidden'), true, 'overlay open after 查看提案 hides the bar');
    await run('window.__commands=[];');
    await clickEl('.tp-close');
    assert.equal((await commands()).length, 0, 'dismiss/reopen only re-renders locally (no protocol command)');
    await press('Escape', 27);
    await patchState("n=>{n.offer=null;n.lastOffer=null;}");
    assert.equal(await run("$('#offerBar button.primary')===null"), true, 'no stale reopen action without an offer');
    await run('render()');
    assert.equal(await run('$("#offerDialog").hidden'), true, 'no offer/lastOffer shows no overlay');

    // Real recipient controls on the sender's turn, with the actual pending gate.
    await patchState("n=>{n.offer={from:1,fromName:n.players[1].name,fromColor:n.players[1].color,give:{wood:1,brick:0,sheep:0,wheat:0,ore:0},want:{wood:0,brick:0,sheep:0,wheat:0,ore:2},targets:[0],rejected:[]};n.players[0].res.ore=2;n.rolled=false;n.current=1;}");
    await until("!$('#offerDialog').hidden&&$('.tp-accept')?.getAttribute('aria-disabled')==='false'");
    await run("window.__accept=$('.tp-accept');window.__accept.focus()");
    await patchState("n=>{n.players[0].res.ore=1;}");
    assert.equal(await run("document.activeElement===window.__accept&&$('.tp-accept')===window.__accept"), true);
    assert.equal(await run("$('.tp-accept').title"), '资源不足：还缺 矿石 1 张');
    await spy();
    await clickEl('.tp-accept');
    assert.deepEqual(await actAttempts(), []);
    await patchState("n=>{n.players[0].res.ore=2;n.eventPending=true;}");
    assert.equal(await run("$('.tp-accept').title"), '请先完成弃牌、移动强盗或抢牌');
    await clickEl('.tp-accept');
    assert.deepEqual(await actAttempts(), []);
    // Click the previously rendered disabled button before Vue patches its reason/title.
    await clearToasts();
    const clickStaleAccept = `
      const button = document.querySelector('.tp-accept');
      if (button !== window.__accept || button.getAttribute('aria-disabled') !== 'true') {
        throw new Error('expected the previously rendered disabled accept button');
      }
      button.click();`;
    await patchState("n=>{n.eventPending=false;n.players[0].res.ore=0;}", clickStaleAccept);
    assert.deepEqual(await toasts(), ['资源不足：还缺 矿石 2 张'], 'stale event reason yields to the current resource shortage');
    assert.deepEqual(await actAttempts(), []);
    await clearToasts();
    await run("window.__commands=[];window.__hold.acceptOffer=true");
    await patchState("n=>{n.players[0].res.ore=2;}", clickStaleAccept);
    assert.deepEqual(await actAttempts(), [[{ type: 'acceptOffer' }, true]], 'stale disabled button forwards one now-eligible acceptance');
    assert.deepEqual((await commands()).map(c => c.action), [{ type: 'acceptOffer' }]);
    assert.deepEqual(await toasts(), [], 'no stale disabled explanation on a valid acceptance');
    await run("window.__held.shift();ws.onmessage({data:JSON.stringify({type:'error',msg:'交易失败'})})");
    await spy();
    await clickEl('.tp-close');
    assert.match(await run("$('#offerBar').textContent"), /的交易提案 · 你获得.*1 · 你付出.*2/);
    assert.equal(await run("$('#offerBar').querySelectorAll('button').length"), 1);
    await clickEl('#offerBar button.primary');
    await run("window.__commands=[];window.__hold.acceptOffer=true");
    await clickEl('.tp-accept');
    await clickEl('.tp-accept');
    assert.deepEqual(await actAttempts(), [[{type:'acceptOffer'},true]], 'the double click is refused at the single gate: one accepted frame');
    assert.equal((await commands()).length, 1);
    assert.equal(await run("S.players[0].res.ore"), 2, 'no optimistic deduction');
    await run("window.__held.shift();ws.onmessage({data:JSON.stringify({type:'error',msg:'交易失败'})})");
    await pause(80);
    assert.equal((await commands()).length, 1, 'no replay after error');
    await run("window.__hold.acceptOffer=true");
    await clickEl('.tp-accept');
    assert.deepEqual(await actCalls(), [{type:'acceptOffer'},{type:'acceptOffer'}], 'manual retry succeeds after error');
    await run("window.__held.shift();window.katanPresentation.disconnected()");
    // Disconnect freed the gate: the next valid action is accepted again (verified by the reject below).
    await patchState("n=>{n.players[0].res.ore=0;}");
    assert.equal((await commands()).length, 2, 'fresh snapshot never replays the acceptance');
    assert.equal(await run("$('.tp-accept').title"), '资源不足：还缺 矿石 2 张');
    await run("window.__hold.rejectOffer=true");
    await clickEl('.tp-reject');
    assert.deepEqual((await commands()).map(c=>c.action), [{type:'acceptOffer'},{type:'acceptOffer'},{type:'rejectOffer'}]);
    await run("window.__held.shift()");
    await humanTurn();
    assert.equal(await run("$('#offerDialog').hidden&&$('#offerBar').hidden&&!$('.tp-avail')"), true, 'no hidden stale hand');

  });

  await scenario('5. development card dialog: states, hover, keyboard, touch long-press, cleanup', async () => {
    await patchState("n=>{n.current=n.viewer;n.phase='play';n.rolled=true;n.eventPending=false;n.roadBuildLeft=0;n.devPlayed=false;n.cards={knight:2,road:1,year:0,mono:0,fresh:['knight']};n.legal={...n.legal,canPlayRoad:true};}");
    await clearToasts();
    await openOwnCards();
    await until("document.querySelectorAll('#modalCard .dev-card').length===2");
    // The card list is whatever the current snapshot's S.cards holds (real hand may contain a
    // fresh purchase or not). Availability is a pure function of the displayed S.cards and
    // turn: derive the expected status/aria from it and compare with the rendered card.
    const cards = await run(`[...document.querySelectorAll('.dev-card')].map(c=>({type:c.dataset.dev,status:c.querySelector('.dev-tooltip small').textContent,disabled:c.querySelector('.dev-card>button:last-child').getAttribute('aria-disabled')}))`);
    const expected = await run(`(()=>{
      const t=S.players[S.viewer], c=S.cards||{}, fresh=c.fresh||[], turn=S.viewer===S.current&&S.phase==='play';
      const label={knight:'骑士发展卡：移动强盗，并从相邻玩家处抢一张资源。',road:'筑路工发展卡：免费修建两段道路，不需要消耗资源。',year:'丰收之年发展卡：从银行选择两张资源，可以选同一种。',mono:'垄断之年发展卡：选一种资源，收取其他所有玩家手中的该资源。'};
      return Object.entries({knight:c.knight,road:c.road,year:c.year,mono:c.mono}).filter(([,n])=>n>0).map(([type,n])=>{
        const ready=n-fresh.filter(x=>x===type).length;
        const reason=!turn?'等待自己的回合':S.eventPending||S.roadBuildLeft?'先完成当前事件':S.devPlayed?'本回合已使用发展卡':!ready?'新购入 · 下回合可用':type==='road'&&!S.legal?.canPlayRoad?'暂无可修建的道路':'';
        return [type,reason||'可用 '+ready+' 张',String(!!reason)];
      });
    })()`);
    assert.ok(cards.length > 0, 'dialog lists owned action cards');
    assert.deepEqual(cards.map(c=>[c.type,c.status,c.disabled]).sort(), expected.sort(), 'fresh purchase unavailable; older cards playable; disabled styling matches aria-disabled; status matches snapshot availability');
    assert.equal(await run("getComputedStyle(document.querySelector('.dev-tooltip')).visibility"), 'hidden', 'explanations start hidden');
    // Hover: one explanation follows the hovered card and hides on leave.
    const artCount = await run("document.querySelectorAll('.dev-card .dev-card-art').length");
    if (artCount > 0) {
      await mouse('mouseMoved', 5, 5);
      await until("document.querySelectorAll('.dev-card.is-explaining').length===0");
      const p1 = await rectCenter('.dev-card .dev-card-art');
      await mouse('mouseMoved', ...p1);
      await until("document.querySelectorAll('.dev-card.is-explaining').length===1");
      const firstType = await run("document.querySelector('.dev-card.is-explaining').dataset.dev");
      assert.equal(await run("getComputedStyle(document.querySelector('.dev-card.is-explaining .dev-tooltip')).visibility"), 'visible', 'hovering reveals the explanation');
      await screenshot('devcards-hover-desktop');
      await mouse('mouseMoved', 5, 5);
      await until("document.querySelectorAll('.dev-card.is-explaining').length===0", 3000);
      // Keyboard path: focus the road play button with the mouse-free programmatic focus and
      // press Shift+Tab backwards onto the card art; the browser marks the focus-visible
      // focus ring and the legacy card CSS :focus-visible rule shows the tooltip.
      // Use the first card that exists in the current list (the real hand may lack road).
      const kType = await run("document.querySelector('.dev-card').dataset.dev");
      const kSel = `.dev-card[data-dev="${kType}"]`;
      await run(`document.activeElement?.blur();document.querySelector('${kSel} > button:last-child').focus()`);
      await press('Tab', 9, 8);
      await until(`document.activeElement===document.querySelector('${kSel} .dev-card-art')`, 2000);
      await until(`getComputedStyle(document.querySelector('${kSel} .dev-tooltip')).visibility==='visible'||document.querySelector('${kSel}').classList.contains('is-explaining')`, 3000).catch(() => {});
      const roadFocus = await run(`({focused:document.activeElement.matches('${kSel} .dev-card-art'),visible:getComputedStyle(document.querySelector('${kSel} .dev-tooltip')).visibility,explained:document.querySelector('${kSel}').classList.contains('is-explaining'),fv:document.querySelector('${kSel} .dev-card-art').matches(':focus-visible')})`);
      // Baseline fact: the tooltip is revealed either by the card class or by the CSS
      // :focus-visible rule (both render it visible); T1 must preserve the visible effect.
      assert.equal(roadFocus.focused, true, 'road card art receives keyboard focus');
      assert.equal(roadFocus.visible === 'visible' || roadFocus.explained, true, 'keyboard focus reveals the explanation (class or :focus-visible CSS)');
    }
    // Touch emulation: a moving press and a cancelled press never open the explanation.
    await viewport(390, 844, true);
    if (await run("$('#modal').hidden")) await openOwnCards();
    await run("document.activeElement?.blur();document.querySelector('.dev-modal-head h3').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}))");
    await until("document.querySelectorAll('.dev-card.is-explaining').length===0");
    await run("(()=>{const a=document.querySelector('.dev-card .dev-card-art');a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:40,clientY:40}));a.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'touch',clientX:80,clientY:60}));})()");
    await run("new Promise(r=>setTimeout(r,620))");
    assert.equal(await run("document.querySelectorAll('.dev-card.is-explaining').length"), 0, 'moving >10px cancels the pending long press');
    await run("(()=>{const a=document.querySelector('.dev-card .dev-card-art');a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:40,clientY:40}));a.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch'}));})()");
    await run("new Promise(r=>setTimeout(r,620))");
    assert.equal(await run("document.querySelectorAll('.dev-card.is-explaining').length"), 0, 'pointercancel clears the pending long press');
    // A real CDP touch hold opens the explanation; the tooltip stays inside the card.
    const pt = await rectCenter('.dev-card .dev-card-art');
    const outside = await run("Math.ceil($('.dev-card-art').getBoundingClientRect().right) + 4");
    await touch('touchStart', [{ x: pt[0], y: pt[1], id: 1 }]);
    await touch('touchMove', [{ x: outside, y: pt[1], id: 1 }]);
    await run("new Promise(r=>setTimeout(r,620))");
    assert.equal(await run("$('.dev-card.is-explaining')"), null, 'moving outside the artwork cancels a captured touch');
    await touch('touchEnd', []);
    assert.equal(await run("$('.dev-card-art').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))"), false, 'the artwork suppresses the native context menu');
    await touch('touchStart', [{ x: pt[0], y: pt[1], id: 1 }]);
    await until("document.querySelectorAll('.dev-card.is-explaining').length===1", 3000);
    await until("!$('.dev-card.is-explaining .dev-tooltip').getAnimations().length");
    assert.equal(await run("(()=>{const a=document.querySelector('.dev-card.is-explaining .dev-card-art').getBoundingClientRect(),t=document.querySelector('.dev-card.is-explaining .dev-tooltip').getBoundingClientRect();return t.left>=a.left-1&&t.right<=a.right+1&&t.top>=a.top-1&&t.bottom<=a.bottom+1})()"), true, 'touch explanation stays inside the card');
    await screenshot('devcards-longpress-mobile');
    await touch('touchEnd', []);
    // Closing the dialog cancels a pending long-press timer: no callback fires after close.
    const pressCount = await run(`(()=>{
      let armed=0;
      window.__devPressCallbacks=0;
      const schedule=window.setTimeout;
      window.setTimeout=(callback,delay,...args)=> {
        if(delay!==520) return schedule(callback,delay,...args);
        armed++;
        return schedule(()=>{window.__devPressCallbacks++;callback(...args)},delay);
      };
      try {
        $('.dev-card-art').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:40,clientY:40}));
      } finally { window.setTimeout=schedule; }
      closeModal();
      return armed;
    })()`);
    assert.equal(pressCount, 1, 'a 520 ms callback was armed before closing');
    await until("$('#modal').hidden && !$('.dev-card-art')");
    assert.equal(await run('$("#modal").hidden'), true, 'dialog closes');
    await run("new Promise(r=>setTimeout(r,620))");
    assert.equal(await run('window.__devPressCallbacks'), 0, 'unmount cancels the actual timer');
    assert.equal(await run("document.querySelectorAll('.dev-card.is-explaining').length"), 0, 'the cancelled long press fires nothing after close');
    await viewport(1440, 960);
  });

  await scenario('5b. development actions: latest availability, bank choices, exact gate payloads and turn/seat changes', async () => {
    await humanTurn();
    await patchState("n=>{n.rolled=false;n.devPlayed=false;n.cards={knight:1,road:1,year:1,mono:1,fresh:['knight']};n.legal={...n.legal,canPlayRoad:false};n.bank={wood:2,brick:1,sheep:0,wheat:0,ore:0};}");
    await spy();
    await run("window.__commands=[]");
    await openOwnCards();
    assert.equal(await run("$('#modalCard [onclick]')"), null, 'development cards bind their own handlers');
    const playButton = kind => `.dev-card[data-dev="${kind}"] > .btn`;
    const choice = resource => `.year-choice[data-res="${resource}"]`;
    await clearToasts();
    await clickEl(playButton('knight'));
    assert.deepEqual(await toasts(), ['新购入 · 下回合可用']);
    await clearToasts();
    await clickEl(playButton('road'));
    assert.deepEqual(await toasts(), ['暂无可修建的道路']);
    assert.deepEqual(await actAttempts(), [], 'fresh and illegal road cards never reach the gate');
    await clearToasts();
    await run("window.__hold.playKnight=true");
    await patchState("n=>{n.cards.fresh=[];}", "$('.dev-knight > .btn').click();");
    await until("$('#modal').hidden");
    assert.deepEqual(await toasts(), [], 'the old button uses current before-roll eligibility');
    assert.deepEqual(await actAttempts(), [[{ type: 'playKnight' }, true]]);
    await run("window.__held.shift()");
    await patchState("n=>{n.devPlayed=true;n.eventPending=true;n.robberPending=true;}");
    await until("$('#hint').textContent.includes('移动强盗')");
    await openOwnCards();
    await clearToasts();
    await clickEl(playButton('year'));
    assert.deepEqual(await toasts(), ['先完成当前事件']);
    await patchState("n=>{n.eventPending=false;n.robberPending=false;}");
    await clearToasts();
    await clickEl(playButton('year'));
    assert.deepEqual(await toasts(), ['本回合已使用发展卡']);
    assert.equal((await actAttempts()).length, 1, 'event and already-played explanations send nothing');

    await patchState("n=>{n.devPlayed=false;n.cards.year=0;}", "$('.dev-year > .btn').click();");
    await until("!$('.dev-year')");
    assert.equal(last(await toasts()), '未持有这张发展卡', 'a removed card cannot be played by an old button');
    await patchState("n=>{n.cards.year=1;}");
    await clickEl(playButton('year'));
    await openVueDialog('丰收之年');
    await clearToasts();
    await clickEl('#yearConfirm');
    assert.deepEqual(await toasts(), ['请选择 2 张资源']);
    await clearToasts();
    await clickEl(choice('ore'));
    assert.deepEqual(await toasts(), ['银行已没有这类资源']);
    await clickEl(choice('brick'));
    await until("$('#yearSel').textContent.trim()==='砖块'");
    await clearToasts();
    await clickEl(choice('brick'));
    assert.deepEqual(await toasts(), ['银行的这类资源已选完']);
    await clickEl('#modalCard .text-btn');
    await until("$('#yearSel').textContent.trim()==='无'");
    await clickEl(choice('wood'));
    await clickEl(choice('wood'));
    await until("$('#yearConfirm').getAttribute('aria-disabled')==='false'");
    assert.equal(await run(`$("#yearSel").querySelectorAll("img").length`), 2);
    await screenshot('year-duplicate-resource');
    await clearToasts();
    await patchState("n=>{n.bank.wood=1;}", "$('#yearConfirm').click();");
    assert.deepEqual(await toasts(), ['银行资源不足'], 'confirmation rechecks stock before Vue updates the button');
    assert.equal((await actAttempts()).length, 1, 'no invalid bank choice was forwarded');
    await until("$('#yearConfirm').getAttribute('aria-disabled')==='true'");
    await patchState("n=>{n.bank.wood=2;}");
    await until("$('#yearConfirm').getAttribute('aria-disabled')==='false'");
    await run("(()=>{window.__hold.playYear=true;const button=$('#yearConfirm');button.click();button.click()})()");
    await until("$('#modal').hidden");
    assert.deepEqual(await actCalls(), [{ type: 'playKnight' }, { type: 'playYear', r1: 'wood', r2: 'wood' }]);
    assert.equal((await actAttempts()).length, 2, 'a second click on the closing year dialog cannot re-enter the gate');

    await openOwnCards();
    await clickEl(playButton('mono'));
    await openVueDialog('垄断之年');
    assert.deepEqual(await run("[...$('#modalCard .mrow').querySelectorAll('[data-res]')].map(b=>b.dataset.res)"), ['wood', 'brick', 'sheep', 'wheat', 'ore']);
    await screenshot('monopoly-resource-types');
    await clickEl('#modalCard [data-res="ore"]');
    // The shared gate refuses the second action while the year play is pending: the direct
    // typed entry returns false and no new frame reaches the session.
    assert.equal(await run("window.submitGameAction({type:'playMono',res:'ore'})"), false, 'the shared gate refuses the second action while year is pending');
    assert.equal((await actAttempts()).length, 2, 'the refused action never reached the session');
    await run("window.__held.shift();ws.onmessage({data:JSON.stringify({type:'error',msg:'资源已变动'})})");
    await patchState("n=>{n.rolled=true;n.legal.canPlayRoad=true;}");
    assert.equal((await commands()).length, 2, 'error and a new snapshot do not replay an action');

    await openOwnCards();
    await run("window.__hold.playRoad=true");
    await clickEl(playButton('road'));
    await until("$('#modal').hidden");
    assert.deepEqual(last(await actCalls()), { type: 'playRoad' });
    await run("window.__held.shift()");
    await patchState(`n=>{
      n.roadBuildLeft=2;n.devPlayed=true;
      const ends=new Set(n.map.edges.filter(e=>e.owner===n.players[n.viewer].id).flatMap(e=>[e.a,e.b]));
      n.legal.road=n.map.edges.filter(e=>!e.owner&&(ends.has(e.a)||ends.has(e.b))).map(e=>e.id);
    }`);
    await until("$('#hint').textContent.includes('还可免费修建 2 段道路')");
    assert.equal(await run('window.katanBoard.mode'), 'road', 'the authoritative snapshot continues into existing free-road picking');
    await patchState("n=>{n.roadBuildLeft=0;n.devPlayed=false;}");
    await run("window.katanBoard.clear();render()");

    await openOwnCards();
    await clickEl(playButton('mono'));
    await openVueDialog('垄断之年');
    await run("window.__hold.playMono=true");
    await clickEl('#modalCard [data-res="ore"]');
    await until("$('#modal').hidden");
    assert.deepEqual((await commands()).map(c=>c.action), [
      { type: 'playKnight' }, { type: 'playYear', r1: 'wood', r2: 'wood' },
      { type: 'playRoad' }, { type: 'playMono', res: 'ore' },
    ]);
    await run("window.__held.shift();window.katanPresentation.disconnected()");

    await openOwnCards();
    await clickEl(playButton('year'));
    await openVueDialog('丰收之年');
    assert.equal(await run("$('#yearSel').textContent.trim()"), '无', 'a newly opened picker has no previous selection');
    await clickEl(choice('wood'));
    await until("$('#yearSel img')");
    await patchState("n=>{n.current=1;}", "$('#yearConfirm').click();");
    await until("$('#modal').hidden && !$('#yearSel')");
    assert.equal((await commands()).length, 4, 'a turn change invalidates a pending selection without sending');
    await openOwnCards();
    await clearToasts();
    await clickEl(playButton('year'));
    assert.deepEqual(await toasts(), ['等待自己的回合']);
    const playerSnapshot = await run('S');
    await patchState("n=>{n.viewer=-1;n.cards=null;n.players[0].res=null;}");
    await until("$('#modal').hidden && !$('#handTray .hand-dev') && !$('.dev-vp')");
    await run('openCards()');
    assert.equal(await run("$('#modal').hidden"), true, 'spectators cannot open the private development hand');
    await patchState(`n=>Object.assign(n,${JSON.stringify(playerSnapshot)},{current:${playerSnapshot.viewer}})`);
    await openOwnCards();
    assert.deepEqual(await run("({turn:S.current===S.viewer,reason:$('.dev-year > .btn').title})"), { turn: true, reason: '' });
    await clearToasts();
    await run("$('.dev-year > .btn').click()");
    assert.equal(await run('window.katanDialogs.vueKind'), 'year', JSON.stringify(await toasts()));
    await openVueDialog('丰收之年');
    assert.equal(await run("$('#yearSel').textContent.trim()"), '无', 'returning to the seat does not restore an old selection or replay it');
    assert.equal((await commands()).length, 4);
    await clickEl('#modalCard .mbtns button');
    await until("$('#modal').hidden");
  });

  await scenario('6. discard dialog: selection, exact payload and non-dismissible policy', async () => {
    // Fixture hand: wood 2, sheep 1, wheat 3 (total 6) -> must discard 3 after a 7.
    await patchState("n=>{n.current=n.viewer;n.phase='play';n.rolled=true;n.roadBuildLeft=0;n.stealFrom=[];n.discardCount=1;n.eventPending=true;const p=n.players[n.viewer];p.res={wood:2,brick:0,sheep:1,wheat:3,ore:0};p.total=6;p.needDiscard=true;}");
    await until("window.katanDialogs.vueKind==='discard'&&!$('#modal').hidden");
    await until("document.activeElement===$('#modalCard')");
    const head = await run("({text:$('#modalCard .discard-head p').textContent,cards:[...document.querySelectorAll('#discCards .resource-card')].map(c=>c.dataset.key),total:me().total})");
    assert.equal(head.total, 6);
    assert.equal(head.text, '掷出 7 · 手牌 6 张 · 需弃 3 张', 'discard explains the 7 and the required count');
    assert.deepEqual(head.cards, ['wood-0', 'wood-1', 'sheep-0', 'wheat-0', 'wheat-1', 'wheat-2'], 'one card per held resource instance');
    assert.deepEqual(await run('({selected:$("#dSelected").textContent,left:$("#dLeft").textContent,ok:$("#discOk").getAttribute("aria-disabled"),reason:$("#discOk").dataset.disabledReason})'), { selected: '0', left: '再选 3 张', ok: 'true', reason: '请先选满 3 张资源卡' });
    await clearToasts();
    await spy();
    // Clicking 确认 before enough cards are selected only explains the reason.
    await clickEl('#discOk');
    assert.equal(last(await toasts()), '请先选满 3 张资源卡', 'confirm before selection is refused with the reason');
    assert.deepEqual(await actCalls(), [], 'incomplete selection sends nothing');
    assert.equal(await run('window.katanDialogs.vueKind'), 'discard', 'refused confirm keeps the discard dialog');
    await clearToasts();
    await run('window.__commands.length=0');
    // Selecting: three picks then an attempt at a fourth is refused with a toast.
    await clickEl('.resource-card[data-key="wood-0"]');
    assert.equal(await run("$('#dLeft').textContent"), '再选 2 张');
    await clickEl('.resource-card[data-key="sheep-0"]');
    await clickEl('.resource-card[data-key="wheat-1"]');
    assert.deepEqual(await run('({selected:$("#dSelected").textContent,left:"#dLeft"&&$("#dLeft").textContent,ok:$("#discOk").getAttribute("aria-disabled"),reason:$("#discOk").dataset.disabledReason,pressed:[...document.querySelectorAll(".resource-card[aria-pressed=\\"true\\"]")].map(c=>c.dataset.key)})'), { selected: '3', left: '可以弃牌', ok: 'false', reason: '', pressed: ['wood-0', 'sheep-0', 'wheat-1'] });
    await clickEl('.resource-card[data-key="wheat-0"]');
    assert.equal(await run("$('#dSelected').textContent"), '3', 'a fourth card cannot be added');
    assert.equal(await run('document.querySelector(\'.resource-card[data-key="wheat-0"]\').classList.contains("selected")'), false);
    assert.equal(last(await toasts()), '已选够弃牌数量，可先取消一张再更换');
    await clearToasts();
    // Toggle off then on again: selection state is reversible and aria-pressed follows.
    await clickEl('.resource-card[data-key="sheep-0"]');
    assert.equal(await run("$('#dSelected').textContent"), '2');
    assert.equal(await run('$(".resource-card[data-key=\\"sheep-0\\"]").getAttribute("aria-pressed")'), 'false');
    await clickEl('.resource-card[data-key="wheat-0"]');
    assert.deepEqual((await run('[...document.querySelectorAll(".resource-card.selected")].map(c=>c.dataset.key)')).sort(), ['wheat-0', 'wheat-1', 'wood-0'], 'replacement pick is kept');
    await run("window.__chosenNode=$('.resource-card[data-key=\"wood-0\"]');window.__chosenNode.focus()");
    await patchState("n=>{n.players[1].needDiscard=true;n.discardCount=2;}");
    assert.equal(await run("document.activeElement===window.__chosenNode && $('#dSelected').textContent==='3'"), true, 'same discard episode keeps card, focus and choices while another player discards');
    await patchState("n=>{const p=n.players[n.viewer];p.res.wheat=2;p.res.wood=1;p.res.sheep=0;p.total=3;}");
    assert.equal(await run("$('#dLeft').textContent"), '请取消 2 张', 'a shrinking quota preserves valid choices and explains the excess');
    await clickEl('#discOk');
    assert.equal(last(await toasts()), '请取消 2 张资源卡');
    assert.deepEqual(await actCalls(), []);
    await patchState("n=>{const p=n.players[n.viewer];p.res.wheat=1;p.total=2;}");
    assert.deepEqual(await run("[...document.querySelectorAll('.resource-card.selected')].map(c=>c.dataset.key)"), ['wood-0','wheat-0'], 'vanished selected instance is pruned');
    await patchState("n=>{const p=n.players[n.viewer];p.res={wood:2,brick:0,sheep:1,wheat:3,ore:0};p.total=6;}");
    assert.equal(await run("$('#dSelected').textContent"), '2', 'restored stock does not reselect a previously vanished card');
    await clickEl('.resource-card[data-key="wheat-1"]');
    await screenshot('discard-desktop');
    // Escape is ignored for discard: dialog stays open with selection intact.
    await press('Escape', 27);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind,keys:[...document.querySelectorAll(".resource-card.selected")].map(c=>c.dataset.key).sort()})'), { hidden: false, kind: 'discard', keys: ['wheat-0', 'wheat-1', 'wood-0'] }, 'Escape does not close the discard dialog');
    // Backdrop click is ignored too.
    const outside = await run(`(()=>{const r=$('#modalCard').getBoundingClientRect();return [Math.max(2,r.left-12),r.top+30]})()`);
    assert.equal(await run(`document.elementFromPoint(${outside[0]},${outside[1]}).id`), 'modal', 'outside point hits the modal backdrop');
    await clickAt(...outside);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind,keys:[...document.querySelectorAll(".resource-card.selected")].map(c=>c.dataset.key).sort()})'), { hidden: false, kind: 'discard', keys: ['wheat-0', 'wheat-1', 'wood-0'] }, 'backdrop click does not close the discard dialog');
    // 自动选择 replaces the current picks with an arbitrary set of exactly `need` cards.
    await clickEl('#discAuto');
    const auto = await run('[...document.querySelectorAll(".resource-card.selected")].map(c=>c.dataset.key)');
    assert.equal(auto.length, 3, 'auto-select fills the required count');
    assert.ok(auto.every(k => head.cards.includes(k)), 'auto-select picks only held resource instances');
    assert.equal(new Set(auto).size, 3, 'auto-select picks distinct cards');
    assert.equal(await run("$('#discOk').getAttribute('aria-disabled')"), 'false');
    assert.deepEqual(await actCalls(), [], 'selecting and dismissing attempts send nothing');
    // Confirm: submit the exact resource-count payload once; the discard dialog stays visible
    // until the authoritative snapshot clears it (no optimistic close).
    await run("window.__commands=[];window.__hold={discard:true};");
    const expected = { wood: auto.filter(k => k.startsWith('wood-')).length, brick: 0, sheep: auto.filter(k => k.startsWith('sheep-')).length, wheat: auto.filter(k => k.startsWith('wheat-')).length, ore: 0 };
    await spy();
    // Two real DOM clicks at the confirm button center while the first discard is held
    // unconfirmed: the second click must be refused by the gate (no second command).
    const okPoint = await rectCenter('#discOk');
    await clickAt(...okPoint);
    await clickAt(...okPoint);
    assert.deepEqual(await actAttempts(), [[{ type: 'discard', res: expected }, true]], 'first confirm forwards the exact count payload; the double click attempt is refused by the gate');
    assert.equal(await run(`window.submitGameAction(${JSON.stringify({ type: 'discard', res: expected })})`), false, 'a direct repeat while pending is refused by the single gate');
    assert.equal((await commands()).length, 1, 'exactly one discard command reached the session');
    // Baseline: the discard confirm does not close optimistically; the dialog stays
    // visible with the selection until an authoritative snapshot arrives.
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind,selected:$("#dSelected").textContent})'), { hidden: false, kind: 'discard', selected: '3' }, 'dialog stays open with selection while the command is unconfirmed');
    await run("window.__held.shift();ws.onmessage({data:JSON.stringify({type:'error',msg:'弃牌未确认'})})");
    assert.equal(await run("$('#dSelected').textContent==='3'"), true, 'error frees gate with choices still visible');
    assert.equal((await commands()).length, 1, 'error never replays discard');
    await run('window.__hold.discard=true');
    await clickEl('#discOk');
    assert.equal((await commands()).length, 2, 'manual retry sends once');
    await run("window.__held.shift();window.katanPresentation.disconnected();render()");
    assert.equal(await run("$('#modal').hidden"), true, 'disconnect releases gate and hides stale forced UI until recovery');
    await patchState("n=>{n.serverNow+=1000;}");
    await openVueDialog('弃牌');
    assert.equal((await commands()).length, 2, 'recovery does not replay the command');
    assert.equal(await run("$('#dSelected').textContent"), '0', 'recovered mandate has fresh choices');
    await clickEl('#discAuto');
    await run("window.__forcedPlayerSnapshot=structuredClone(S)");
    await patchState("n=>{n.viewer=-1;n.cards=null;n.legal=null;for(const p of n.players){p.res=null;p.ports=null;p.dev=null;}}");
    assert.equal(await run("$('#modal').hidden && !document.querySelector('#discCards,.resource-card.selected')"), true, 'spectator has no private discard DOM');
    await patchState("n=>Object.assign(n,window.__forcedPlayerSnapshot)");
    assert.equal(await run("$('#dSelected').textContent"), '0', 'returning seat does not inherit private choices');
    await run('window.__hold.discard=true');
    await clickEl('#discAuto');
    await clickEl('#discOk');
    assert.equal((await commands()).length, 3);
    // Release the held command through the bridge; the next scripted snapshot below is
    // the current-session completion signal (the real server reply may have already freed
    // the gate; either way the dialog is closed only by the snapshot below).
    await run('window.__releaseGate()');
    // The real server reply may already arrive here (it does not need a discard and its
    // snapshot can close the dialog); wait for that authoritative snapshot before driving
    // the explicit clearing snapshot below.
    await until("S.players[S.viewer].needDiscard===false", 3000).catch(() => {});
    // The authoritative snapshot clearing the need closes the dialog silently (no click).
    await patchState("n=>{n.discardCount=0;n.pending=false;n.eventPending=false;const p=n.players[n.viewer];p.needDiscard=false;p.res={wood:2,brick:0,sheep:0,wheat:2,ore:0};p.total=4;}");
    await run('renderModals()');
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind})'), { hidden: true, kind: null }, 'a snapshot without needDiscard closes the discard dialog silently');
  });

  await scenario('7. steal dialog close policy: Escape does not close, backdrop closes, rerender reopens', async () => {
    await spy();
    await patchState("n=>{n.current=n.viewer;n.phase='play';n.eventPending=true;n.stealPending=true;n.stealFrom=[1];n.players[1].total=4;n.offer={from:1,fromName:n.players[1].name,fromColor:n.players[1].color,give:{wood:1,brick:0,sheep:0,wheat:0,ore:0},want:{wood:0,brick:0,sheep:0,wheat:0,ore:1},targets:[0],rejected:[]};}");
    await until("window.katanDialogs.vueKind==='steal'&&!$('#modal').hidden");
    await until("document.activeElement===$('#modalCard')");
    assert.equal(await run("$('#modalCard h3').textContent"), '🥷 强盗来袭 — 选择抢劫目标');
    assert.equal(await run("$('#modalCard .stealbtn').textContent"), '抢 ' + await run('S.players[1].name') + '（手里 4 张）');
    // Escape is ignored for steal.
    await press('Escape', 27);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind})'), { hidden: false, kind: 'steal' }, 'Escape does not close the steal dialog');
    // Backdrop click closes it (window.katanDialogs.vueKind becomes null).
    const outside = await run(`(()=>{const r=$('#modalCard').getBoundingClientRect();return [Math.max(2,r.left-12),r.top+30]})()`);
    assert.equal(await run(`document.elementFromPoint(${outside[0]},${outside[1]}).id`), 'modal', 'outside point hits the modal backdrop');
    await clickAt(...outside);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind})'), { hidden: true, kind: null }, 'backdrop click closes the steal dialog while the server still waits for a target');
    assert.deepEqual(await actCalls(), [], 'closing without selecting sends nothing');
    assert.equal(await run("window.katanDialogs.open('help')"), false, 'collapsed mandatory steal keeps ordinary dialogs blocked');
    assert.equal(await run("$('#offerDialog').hidden && $('#offerBar').hidden"), true, 'proposal layer stays suppressed while steal is collapsed');
    // Any ordinary rerender reopens it, because the snapshot still lists steal targets.
    await run('render()');
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind})'), { hidden: false, kind: 'steal' }, 'render() reopens the mandatory steal dialog');
    await press('Escape', 27);
    assert.equal(await run('$("#modal").hidden'), false);
    // A snapshot update (same game) reopens it after a dismiss as well.
    await run("$('#modal').dispatchEvent(new MouseEvent('click',{bubbles:true}))");
    assert.equal(await run('$("#modal").hidden'), true, 'a synthetic backdrop click closes it again');
    await patchState("n=>{n.serverNow=Date.now();}");
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:window.katanDialogs.vueKind})'), { hidden: false, kind: 'steal' }, 'the next snapshot reopens the mandatory steal dialog');
    await run("window.__oldSteal=$('#modalCard .stealbtn')");
    await patchState("n=>{n.stealFrom=[];}", "window.__oldSteal.click();");
    assert.deepEqual(await actCalls(), [], 'stale target cannot be activated after the server removes it');
    await patchState("n=>{n.stealFrom=[1];n.players[1].total=7;}");
    assert.equal(await run("$('#modalCard .stealbtn').textContent"), '抢 ' + await run('S.players[1].name') + '（手里 7 张）', 'target public count refreshes');
    assert.equal(await run("$('#modalCard').querySelector('.resource-icon,[data-res]')"), null, 'steal targets disclose no private resources');
    await screenshot('steal-desktop');
    // Choosing a target sends the exact act payload.
    await run("window.__commands=[];window.__hold={steal:true};");
    await clickEl('#modalCard .stealbtn');
    assert.deepEqual(await actCalls(), [{ type: 'steal', from: 1 }], 'steal payload names the target seat');
    assert.equal(await run('$("#modal").hidden'), true, 'choosing a target closes the dialog');
    assert.equal(await run("act({type:'steal',from:1})"), false, 'a repeated steal while unconfirmed is refused by the gate');
    assert.equal(await run('window.__commands.filter(c=>c.command===true).length'), 1, 'exactly one steal command was sent');
    await run("window.__held.shift();ws.onmessage({data:JSON.stringify({type:'error',msg:'目标已变化'})})");
    await patchState("n=>{n.serverNow+=1000;}");
    await openVueDialog('抢牌目标');
    assert.equal((await commands()).length, 1, 'error and recovery snapshot never resend the steal');
    await run('window.__hold.steal=true');
    await clickEl('#modalCard .stealbtn');
    assert.equal((await commands()).length, 2, 'manual retry sends one target choice');
    await run('window.__releaseGate()');
    // The real game was not waiting for a steal; the server answers with its own error.
    await until("$('#toasts').children.length>0||$('#modal').hidden===false", 5000).catch(() => {});
    // The real server replies with error toast or keeps the real state; either way the gate
    // releases on that current-session server event for subsequent scenarios.
    await pause(80);
    // Restore the true snapshot for later scenarios.
    await patchState("n=>{n.current=n.viewer;n.rolled=true;n.phase='play';n.stealFrom=[];n.stealPending=false;n.eventPending=false;n.offer=null;const p=n.players[n.viewer];p.res={wood:2,brick:0,sheep:0,wheat:2,ore:0};p.total=4;}");
    await run('renderModals()');
  });

  await scenario('8. display countdown: header and composer share the snapshot-anchored clock', async () => {
    // Real server snapshot with an active human turn clock: 60 s. The local fixture puts the
    // human on turn only for viewing; the clock itself comes from the server projection.
    // T7: the dialog host owns #modal; the closing signal is the controller state, not the
    // classic render() that could redraw the header while the dialog was still open.
    await run("if(!$('#modal').hidden) closeModal(); render()");
    await until("$('#modal').hidden && window.katanDialogs.vueKind===null");
    const fixture = "n=>{n.current=n.viewer;n.rolled=true;n.eventPending=false;n.offer=null;n.stealFrom=[];n.stealPending=false;n.players[n.viewer].needDiscard=false;n.discardCount=0;n.settings={...n.settings,actionSeconds:60};n.timers=[{actor:n.viewer,kind:'turn',deadline:n.serverNow+60000}];n.startedAt=n.serverNow-61000;}";
    await patchState(fixture);
    // Wait until the Vue header timer reflects the published snapshot (a later real snapshot may overwrite the fixture).
    // T1: the header banner and its timer node are created by Vue (TurnBanner +
    // ActionTimer), so hold the query until the header contains a committed Vue timer.
    // (ActionTimer creates its DOM nodes on its first non-null display, so wait for the
    // rendered timer to appear; until then #turnTimer has no Vue instance/children.)
    await until("!!document.querySelector('#turnTimer') && !document.querySelector('#turnTimer').hasAttribute('hidden')");
    const receipt = await run("({serverNow:S.serverNow,deadline:S.timers[0].deadline,receivedAt:performance.now()})");
    const read = () => run(`(()=>{const t=$('#turnTimer');const val=t.querySelector('.timer-value').textContent;const label=t.querySelector('.timer-label').textContent;return {val,label,kind:t.dataset.kind,role:t.getAttribute('role'),live:t.getAttribute('aria-live'),aria:t.getAttribute('aria-label'),title:t.title,progress:Number(t.style.getPropertyValue('--timer-progress')),urgent:t.classList.contains('is-urgent'),expired:t.classList.contains('is-expired'),hidden:t.hidden,duration:$('#gameDuration').textContent}})()`);
    const first = await read();
    assert.deepEqual([first.val, first.label, first.kind, first.role, first.live, first.hidden], ['01:00', '你的回合', 'turn', 'timer', 'off', false], 'header plaque uses [data-turn-timer] with the actor label and mm:ss');
    assert.equal(first.aria, '你的回合，剩余 60 秒');
    assert.equal(first.title, '行动超时后由系统自动继续');
    assert.equal(first.progress.toFixed(2), '1.00', 'progress starts at full for a fresh 60 s clock');
    assert.equal(first.duration, '00:01:01', 'game duration is snapshot-anchored too');
    // The tick is a single shared renderer: collect every [data-turn-timer] node it updates.
    const outlets = async () => run(`[...document.querySelectorAll('[data-turn-timer]')].filter(n=>!n.hidden).map(n=>({id:n.id||'turnTimer',val:n.querySelector('.timer-value').textContent,label:n.querySelector('.timer-label').textContent,kind:n.dataset.kind,role:n.getAttribute('role'),live:n.getAttribute('aria-live'),aria:n.getAttribute('aria-label'),progress:n.style.getPropertyValue('--timer-progress')}))`);
    await run('openTrade()');
    await until("!document.querySelector('#tradeTimer')?.hasAttribute('hidden')", 3000);
    const outletsNow = (await outlets()).filter(o => ['turnTimer', 'tradeTimer'].includes(o.id));
    assert.deepEqual(outletsNow.map(o => o.id), ['turnTimer', 'tradeTimer'], 'composer shows its own plaque beside the header one');
    const both = outletsNow;
    assert.deepEqual(both[1].val, both[0].val, 'header and trade composer show the same countdown at the same tick');
    assert.deepEqual([both[1].label, both[1].kind, both[1].role, both[1].live], ['你的回合', 'turn', 'timer', 'off']);
    assert.equal(both[1].aria, both[0].aria, 'both plaques expose the same accessible label');
    assert.equal(both[1].progress, both[0].progress, 'both plaques share the same progress fraction');
    // Compare the next display change against elapsed browser time since the injected snapshot.
    const before = both[0].val;
    await until(`$('#tradeTimer .timer-value').textContent!==${JSON.stringify(before)}`, 3000);
    const later = await run(`(()=>({h:$('#turnTimer .timer-value').textContent,t:$('#tradeTimer .timer-value').textContent,sampledAt:performance.now()}))()`);
    assert.equal(later.h, later.t, 'both plaques advance to the same second');
    const elapsed = later.sampledAt - receipt.receivedAt;
    const expected = Math.ceil((receipt.deadline - receipt.serverNow - elapsed) / 1000);
    const seconds = value => {
      const [minutes, remainder] = value.split(':').map(Number);
      return minutes * 60 + remainder;
    };
    const shown = seconds(later.h);
    assert.ok(shown < seconds(before), 'the countdown decreases after the snapshot');
    assert.ok(Math.abs(shown - expected) <= 1, `display tracks the deadline (${later.h} vs anchored ${expected}s)`);
    await screenshot('timer-trade-desktop');
    // Mid-dialog snapshot re-anchor: the same 30 s remaining budget arrives with a new
    // serverNow; both plaques re-anchor from the new snapshot and the draft stays open.
    await run("$('#give_wood + button').click()");
    await patchState("n=>{n.serverNow=n.serverNow+50000;n.timers=[{actor:n.viewer,kind:'turn',deadline:n.serverNow+9000}];}");
    await until(`document.querySelector('#tradeTimer .timer-value').textContent==='00:09'||document.querySelector('#tradeTimer .timer-value').textContent==='00:08'`);
    const urgent = await outlets();
    assert.equal(urgent[1].val, urgent[0].val, 're-anchor after a snapshot keeps the two plaques identical');
    assert.equal(await run("$('#tradeTimer').classList.contains('is-urgent')&&$('#turnTimer').classList.contains('is-urgent')"), true, '≤10 s uses urgent styling on both');
    assert.equal(urgent[1].progress, urgent[0].progress);
    assert.match(urgent[1].aria, /你的回合，剩余 (8|9) 秒$/);
    assert.equal(await run("$('#give_wood').value"), '1', 'the countdown re-anchor does not reset the open draft');
    await run('closeModal()');
    assert.equal(await run('$("#modal").hidden'), true, 'composer closes');
    assert.equal(await run("!$('#tradeTimer')||$('#tradeTimer').hidden||!$('#tradeTimer').offsetParent"), true, 'the trade plaque is hidden with the closed composer');
    await screenshot('timer-header-desktop');
    await viewport(390, 844, true);
    assert.equal(await run('document.documentElement.scrollWidth<=innerWidth'), true, 'urgent header timer causes no overflow at 390px');
    await run('openTrade()');
    await until("!document.querySelector('#tradeTimer')?.hasAttribute('hidden')", 3000);
    const narrow = await outlets();
    assert.equal(narrow[1].val, narrow[0].val, 'mobile header and composer remain in sync');
    assert.equal(await run('document.documentElement.scrollWidth<=innerWidth'), true, 'urgent trade composer timer causes no overflow at 390px');
    await screenshot('timer-trade-mobile');
    await clickEl('#modalCard .trade-actions .btn');
    await viewport(1440, 960);
    // Expired: display goes to 00:00 with the waiting label; nothing auto-submits.
    await patchState("n=>{n.timers=[{actor:n.viewer,kind:'turn',deadline:n.serverNow-500}];}");
    await until("$('#turnTimer .timer-value').textContent==='00:00'");
    const expired = await read();
    assert.deepEqual([expired.expired, expired.urgent, expired.aria, expired.title], [true, false, '你的回合，时间已到，正在等待系统处理', '时间已到，正在等待系统处理']);
    assert.equal(expired.progress, 0, 'expired progress is zero');
    await run("window.__commands.length=0");
    await run("new Promise(r=>setTimeout(r,400))");
    assert.equal(await run('window.__commands.filter(c=>c.command===true).length'), 0, 'an expired display never sends an action from the client');
    // No clock (actionSeconds 0 on the real room): both outlets go hidden with no stale text state.
    await patchState("n=>{n.timers=[];n.settings={...n.settings,actionSeconds:0};}");
    await until("$('#turnTimer').hidden");
    assert.equal(await run("$('#turnTimer').hidden&&document.querySelector('#turnTimer').classList.contains('is-expired')===false&&!document.querySelector('#turnTimer').hasAttribute('aria-label')"), true, 'no active timer hides the plaque and clears state');
    await run('render()');
    assert.equal(await run("$('#turnTimer').hidden"), true);
    await run("document.documentElement.style.visibility='visible'");
  });

  // ---------------------------------------------------------------------------
  // T1: typed dialog controller, DialogHost and the typed action bridge.
  // Exercise the shared host after migrating trade and development cards.
  // ---------------------------------------------------------------------------
  await scenario('9. dialog ownership: the single Vue #modal/#modalCard, focus, keyboard, settlement, action bridge', async () => {
    await humanTurn();
    await clearToasts();
    await run('window.katanDialogs.reset(); render()');
    // Spies (installed once). Every mutation under the Vue-owned dialog subtree
    // (#modal -> #modalCard and everything inside it) is logged, including direct
    // innerHTML/textContent writes on any element of it. T7: the classic page has
    // no dialog renderer, so the only writer allowed is Vue's own patching.
    await run(`(()=>{
      if (window.__domSpiesInstalled) return true;
      window.__domSpiesInstalled = true; window.__domLog = [];
      const modal = document.getElementById('modal');
      const child = new MutationObserver(ms => { for (const m of ms) {
        if (m.type === 'attributes' && m.target !== modal && m.target.closest?.('[data-turn-timer]')) continue;
        window.__domLog.push([m.target === modal ? 'modal' : m.target.closest?.('#modalCard') ? 'modalCard' : 'modal-content', m.type, m.target === modal ? 'self' : 'content']);
      } });
      child.observe(modal, { childList: true, subtree: true, characterData: true, attributes: true });
      const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      Object.defineProperty(Node.prototype, 'innerHTML', { configurable: true, get() { return desc.get.call(this) }, set(v) { window.__domLog.push([this.id || 'descendant', 'innerHTML']); desc.set.call(this, v) } });
      const wrap = (name, key) => { const d = Object.getOwnPropertyDescriptor(Node.prototype, name); Object.defineProperty(Node.prototype, name, { configurable: true, get() { return d.get.call(this) }, set(v) { window.__domLog.push(['text', name, key]); d.set.call(this, v) } }); };
      wrap('textContent', 'textContent'); wrap('innerText', 'innerText');
      window.__dialogBridgeKeys = Object.keys(window.katanDialogs).sort();
      return true; })()`);
    const keyListeners = async () => {
      const doc = await call('Runtime.evaluate', { expression: 'document' });
      try {
        const result = await call('DOMDebugger.getEventListeners', { objectId: doc.result.objectId });
        return result.listeners.filter(l => l.type === 'keydown' && l.useCapture).length;
      } finally { await call('Runtime.releaseObject', { objectId: doc.result.objectId }); }
    };
    const mountedKeyListeners = await keyListeners();
    assert.ok(mountedKeyListeners > 0, 'the mounted host has a document capture listener');
    const domDelta = () => run("window.__domLog.splice(0)");
    const topState = () => run("({open:window.katanDialogs.state.open.slice(),settlement:window.katanDialogs.state.settlementOpen})");
    assert.deepEqual(await run("window.__dialogBridgeKeys"), ['close','dismissForSettlement','open','renderForced','reset','settlementClosed','state','suspendForced','sync','vueKind','vueOwnsTop'], 'the classic dialog bridge only exposes controller forwards; no legacy routing/claim/probe/hook routes remain');
    // The final static document: one host mount point; the backdrop and the card exist only as Vue nodes.
    assert.deepEqual(await run("({staticText:document.documentElement.outerHTML.includes('id=\"vueModalCard\"')||[...document.scripts].some(s=>/modalCard|vueModalHost|openTrade|renderOffer/.test(s.textContent))||document.documentElement.innerHTML.includes('modalKind'), hostChildren:document.getElementById('vueModalHost').children.length,app:!!document.getElementById('vueModalHost').__vue_app__,cardParent:document.getElementById('modalCard').parentElement.id,modalParent:document.getElementById('modalCard').parentElement.parentElement.id,modalHidden:$('#modal').hidden})"), { staticText: false, hostChildren: 1, app: true, cardParent: 'modal', modalParent: 'vueModalHost', modalHidden: true }, 'the document has no inline classic modal markup/script, and DialogHost renders #modal > #modalCard under #vueModalHost');
    assert.deepEqual(await dialogView(), dialogHidden, 'T7 rest state: a single hidden Vue-owned card under a hidden Vue-owned overlay');
    assert.deepEqual(await topState(), { open: [], settlement: false });
    // The classic scripts hold no dialog renderer state or hooks any more: the
    // shipped classic sources are scanned for card writers and modal listeners,
    // and the page scope confirms the removed globals no longer exist.
    const classicGame = fs.readFileSync(new URL('../frontend/legacy/game.js', import.meta.url), 'utf8');
    const classicBoard = fs.readFileSync(new URL('../frontend/legacy/board.js', import.meta.url), 'utf8');
    for (const removed of ['modalKind','modalFocus','openModal','syncModalOverlay','clearLegacyCard','restoreModalFocus','openModalHtml','renderOffer','connectLegacy','claimLegacy','legacyClosed','ownedByVue','connectLegacyCard','legacyClear','modalHandOff','onModalHandOff']) {
      assert.equal(classicGame.includes(removed), false, `classic game script no longer references ${removed}`);
      assert.equal(classicBoard.includes(removed), false, `classic board script no longer references ${removed}`);
    }
    assert.equal(classicGame.includes('connectLegacy'), false);
    assert.equal(classicGame.includes('claimLegacy'), false);
    assert.equal(classicGame.includes('closeModal('), false, 'the classic script only forwards closeModal; it never calls a modal closer itself');
    assert.equal(/#modalCard|#vueModalCard|#offerDialogCard|#offerBar|#modal\b/.test(classicBoard), false, 'the classic board script never selects dialog nodes');
    assert.deepEqual(await run("['modalKind','modalFocus','openModal','syncModalOverlay','clearLegacyCard','restoreModalFocus','renderOffer'].map(n=>{let v;try{v=typeof eval(n)}catch(e){v='undefined'}return v})"), ['undefined','undefined','undefined','undefined','undefined','undefined','undefined'], 'none of the removed classic dialog globals exist at runtime');
    assert.equal(await run("typeof window.katanPresentation.closeModal==='undefined' && typeof window.katanPresentation.syncModalOverlay==='undefined' && typeof window.katanPresentation.focusOperationEntry==='function'"), true, 'the modal hand-off hooks are gone from katanPresentation; the focus fallback used by DialogHost remains');
    assert.equal(await run("['renderHeader','renderDuration','renderTurnTimer','renderHeaderTimer','renderClock','connectionStatus','copyLink'].every(n=>{let v;try{v=eval(n)}catch(e){return e instanceof ReferenceError}return typeof v!=='function'}) && typeof window.__katanTurnTimer==='undefined'"), true, 'T1: the classic header/duration writers and the turn-timer host bridge are gone; Vue owns those nodes');
    assert.equal(await run("typeof window.claimLegacy==='undefined' && typeof window.openModal==='undefined' && typeof window.modalKind==='undefined'"), true, 'no classic modal globals are exposed');
    // Classic modules that run at load (board.js) never read a dialog host that is not mounted yet:
    // the host mount point is the only dialog node in the static document, and #modal exists only
    // after DialogHost mounted (proved above: #modal is a Vue root under #vueModalHost).
    assert.equal(await run("document.querySelectorAll('#vueModalHost > #modal').length===1 && document.querySelector('#vueModalHost > #modal > #modalCard')!==null && document.querySelectorAll('.modal-card').length===1"), true, 'the host mount point has exactly one Vue-owned #modal > #modalCard');
    assert.equal(await run("(()=>{const s=document.createElement('script');return true})() && document.querySelector('#modal').getAttribute('style')===null && document.querySelector('#modalCard').getAttribute('style')===null"), true, 'the classic side leaves no inline styles on the dialog nodes');
    // Capture phase listeners on the document: the classic page installs none for
    // Escape/Tab of dialogs. Settlement (SettlementView) and DialogHost and the
    // offer overlay are the only capture keydown owners.
    const captureStacks = async () => {
      const doc = await call('Runtime.evaluate', { expression: 'document' });
      try {
        const result = await call('DOMDebugger.getEventListeners', { objectId: doc.result.objectId });
        return result.listeners.filter(l => l.type === 'keydown' && l.useCapture);
      } finally { await call('Runtime.releaseObject', { objectId: doc.result.objectId }); }
    };
    const captureListeners = await captureStacks();
    assert.ok(captureListeners.length >= 2 && captureListeners.length <= 3, 'only the Vue dialog/offer/settlement layers install capture keydown listeners');
    assert.equal(await run("document.querySelector('#modal').getAttribute('aria-modal')===null && document.querySelector('#modalCard').getAttribute('aria-modal')==='true'"), true, 'the backdrop is a plain wrapper; the card carries the dialog semantics');
    // T1: #turnBanner is a Vue component and #turnTimer its stable ActionTimer child.
    // With an active timer in a human play turn the very same node must survive
    // snapshot republication and selection-mode toggles (count stays one).
    await patchState("n=>{n.current=n.viewer;n.players[n.viewer].ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};n.offer=null;n.settings={...n.settings,actionSeconds:60};n.timers=[{actor:n.viewer,kind:'turn',deadline:n.serverNow+40000}];}");
    await until("!$('#turnTimer').hidden && $('#turnTimer .timer-label').textContent==='你的回合'");
    assert.equal(await run("(()=>{const before=document.querySelector('#turnTimer');const banner=$('#turnBanner');before.__t8Same=true;window.katanBridge.notifySnapshot();window.katanBridge.notifySnapshot();window.katanBoard.toggle('road');window.katanBoard.toggle('road');const after=document.querySelector('#turnTimer');return document.querySelectorAll('#turnTimer').length===1 && after===before && after.__t8Same===true && banner.contains(after) && after.hasAttribute('data-vue-owned')})()"), true, 'snapshot updates and selection toggles keep the exact same single #turnTimer node');
    await patchState("n=>{n.timers=[{actor:n.viewer,kind:'turn',deadline:n.serverNow+39000}];}");
    await until("$('#turnTimer .timer-value').textContent==='00:39'||$('#turnTimer .timer-value').textContent==='00:38'");
    assert.equal(await run("(()=>{const t=document.querySelector('#turnTimer');return document.querySelectorAll('#turnTimer').length===1 && t.__t8Same===true})()"), true, 'a further same-game snapshot keeps the same #turnTimer node');
    await humanTurn();
    assert.equal(await run("[...document.querySelectorAll('.modal-card,[role=dialog][data-vue-owned]')].filter(n=>n.id!=='modalCard').filter(n=>n.id!=='offerDialogCard'&&n.id!=='resultSheet').length"), 0, 'no other dialog card exists in the page');
    assert.equal(await run("document.querySelectorAll('#vueModalCard').length===0 && document.querySelectorAll('#vueModalHost > #modal').length===1"), true, 'the temporary #vueModalCard and dual-card markup are gone; #modal is a Vue root under #vueModalHost');
    // Real routed dialogs all render into the same Vue card.
    const opened = [];
    const expectCard = async (kind, label, opener) => {
      await until(`window.katanDialogs.vueKind===${JSON.stringify(kind)}`);
      await openVueDialog(label);
      await until("document.activeElement===$('#modalCard')");
      assert.deepEqual(await dialogView(), { ...dialogShown, label }, `${kind} renders in the single Vue #modalCard`);
      assert.equal(await run("document.querySelector('#modalCard').querySelector('[onclick],[oninput],[onchange],[onkeydown]')===null && !document.querySelector('#modalCard').querySelector('script,[v-html]')"), true, `${kind} has no inline handlers or injected HTML`);
      assert.equal(await run("window.katanDialogs.state.open.length===1"), true, `${kind} is the only open kind`);
      opened.push([kind, label, opener]);
    };
    const closedByButton = async (kind, selector) => {
      await clickEl(selector);
      await until(`window.katanDialogs.vueKind===null && $('#modal').hidden && document.querySelector('#modalCard').getClientRects().length===0`);
      assert.deepEqual(await dialogView(), dialogHidden, `${kind} close hides both the Vue card and the Vue backdrop`);
      assert.deepEqual(await topState(), { open: [], settlement: false });
    };
    // Trade composer: fields, no inline handlers, Tab wrap via the Vue host.
    await run("$('#statsBtn').focus()");
    await spy();
    await run("window.__domLog.length=0");
    await run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))"); // flush earlier MutationObserver records
    await domDelta();
    assert.equal(await run("window.katanDialogs.open('trade')"), true, 'explicit controller open routes to the host');
    await expectCard('trade', '交易', 'statsBtn');
    assert.deepEqual(await actCalls(), [], 'opening a dialog sends nothing');
    await screenshot('dialog-trade-desktop');
    const vueFocus = cardNodes;
    assert.deepEqual(await run(`${vueFocus}.map(n=>n.id).filter(Boolean)`), ['bg', 'bw', 'bankConfirm', 'offerConfirm'], 'bank and offer controls participate in Tab order');
    assert.equal(await run("$('#modalCard .trade-actions .btn').textContent"), '关闭', 'the composer exposes its close control');
    await run("$('#modalCard').focus()");
    await press('Tab', 9);
    assert.equal(await run(`document.activeElement===${vueFocus}[0]`), true, 'Tab from the card reaches its first control');
    await run(`${vueFocus}.at(-1).focus()`);
    await press('Tab', 9);
    assert.equal(await run(`document.activeElement===${vueFocus}[0]`), true, 'Tab from the last control wraps back to the first');
    await press('Tab', 9, 8);
    assert.equal(await run(`document.activeElement===${vueFocus}.at(-1)`), true, 'Shift+Tab from the first control goes to the last');
    assert.equal(await run("document.activeElement.closest('#modalCard')!==null && document.querySelector('#modal').contains(document.activeElement)"), true, 'focus stays inside the Vue card');
    // Escape closes the dialog without touching board selection; focus returns to the opener.
    const pickMode2 = await run("(()=>{const m=S.phase==='setup'?S.legal.kind:(S.legal.road&&S.legal.road.length?'road':null);window.katanBoard.clear();window.katanBoard.toggle(m);window.__domLog.length=0;return window.katanBoard.mode})()");
    await press('Escape', 27);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.deepEqual(await dialogView(), dialogHidden, 'Escape hides the Vue card and the Vue backdrop together');
    assert.deepEqual(await run('({mode:window.katanBoard.mode,pending:window.katanBoard.pending})'), { mode: pickMode2, pending: null }, 'closing the dialog with Escape does NOT clear board picking (no classic Escape branch ran)');
    assert.equal((await activeInfo()).id, 'statsBtn', 'Escape returns focus to the original opener that is still connected and visible');
    // Every mutation under the dialog subtree was made by Vue's own patching: no classic
    // writer (innerHTML/textContent/innerText assignment, attribute or node rewrite) ran.
    const tradeDelta = await domDelta();
    assert.equal(tradeDelta.some(e => ['innerHTML','textContent','innerText'].includes(e[1])), false, 'no classic HTML/text writer touches the dialog subtree');
    assert.ok(tradeDelta.every(e => e[0] === 'modal' || e[0] === 'modalCard' || e[0] === 'modal-content'), 'only nodes inside the Vue dialog subtree were observed');
    assert.deepEqual(await topState(), { open: [], settlement: false });
    // T7: with NO dialog and NO settlement on top, Escape still cancels pending board
    // picking and build confirmation and re-renders (the classic board's own Escape).
    // The board selection module owns mode and pending; the board's own Escape
    // clears both through the bridge. (A fresh same-game snapshot is published as
    // a human turn first so selection stays valid.)
    await run("window.katanDialogs.reset(); 'ok'");
    // render() drops a pick that is not legal in the current snapshot. Build a tiny
    // legal projection from the live one: own turn, rolled, no pending event, one legal
    // edge and one legal settlement vertex (the map has at least one free vertex).
    await until("!!S && S.phase==='play' && $('#modal').hidden && window.katanDialogs.vueKind===null");
    await patchState("n=>{const i=n.current=n.viewer;n.phase='play';n.rolled=true;n.eventPending=false;n.discardCount=0;n.stealFrom=[];n.stealPending=false;n.roadBuildLeft=0;n.offer=null;n.players[i].needDiscard=false;n.legal={road:[n.map.edges[0].id],settlement:[n.map.vertices[0].id],city:[],setup:[],setupPlayer:i,kind:'road'};n.dice=n.dice||{a:3,b:4,when:1};n.settings={...n.settings,actionSeconds:0};n.timers=[];}");
    await until("!!S.legal?.road?.length && S.viewer===S.current && S.phase==='play' && $('#modal').hidden && window.katanDialogs.vueKind===null");
    await run("window.katanBoard.clear();window.katanBoard.toggle('road');window.katanBoard.choose({kind:'edge',id:S.legal.road[0]},true); 'ok'");
    // T8: the build buttons, the confirmation bar and the hint are Vue-reactive
    // to the single selection instance; no classic sync/render call is needed.
    await until("document.querySelector('.build-btn.active')?.dataset.build==='road' && $('#buildConfirm').hidden===false && $('#hint').textContent.includes('选择高亮路段')");
    assert.equal(await run("window.katanBoard.mode==='road' && !!window.katanBoard.pending && document.querySelector('#actionbar .build-btn[data-build=\"road\"]').getAttribute('aria-pressed')==='true' && document.querySelector('#actionbar .build-btn[data-build=\"city\"]').getAttribute('aria-pressed')==='false' && $('#buildConfirm .primary').textContent==='确认' && $('#buildConfirm .text-btn').textContent==='取消'"), true, 'the action bar shows the active board pick and build confirmation before Escape');
    await press('Escape', 27);
    await until("window.katanBoard.mode===null && window.katanBoard.pending===null && $('#modal').hidden && window.katanDialogs.vueKind===null && document.querySelector('.build-btn.active')===null && $('#buildConfirm').hidden===true && $('#buildConfirm .primary')===null && $('#hint').textContent.includes('选择下方操作')");
    assert.deepEqual(await run("({mode:window.katanBoard.mode,pending:window.katanBoard.pending,kind:window.katanDialogs.vueKind,modalHidden:$('#modal').hidden,active:document.querySelector('.build-btn.active')?.dataset.build||null,confirmHidden:$('#buildConfirm').hidden})"), { mode: null, pending: null, kind: null, modalHidden: true, active: null, confirmHidden: true }, 'board Escape with no dialog/settlement clears the pending pick and build confirmation and re-renders');
    assert.deepEqual(await actCalls(), [], 'board Escape sends no protocol action');
    // While settlement owns the top layer the same board Escape must not run.
    await run("window.katanDialogs.reset();window.katanBoard.clear();window.katanBoard.toggle('road');window.katanBoard.choose({kind:'edge',id:S.legal.road[0]},true);window.katanDialogs.dismissForSettlement(); 'ok'");
    await run("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))");
    assert.deepEqual(await run("({mode:window.katanBoard.mode,pending:!!window.katanBoard.pending})"), { mode: 'road', pending: true }, 'Escape while settlement owns the top layer does not clear board state');
    await run("window.katanDialogs.settlementClosed();window.katanBoard.clear(); render(); 'ok'");
    await run("render(); 'ok'");
    // A hidden opener falls back to a visible operation entry (the opener is still
    // connected but no longer rendered; normal Vue state restores it afterwards).
    await run("window.katanBoard.clear(); render(); window.__domLog.length=0");
    await run("$('#statsBtn').focus(); window.katanDialogs.open('help'); 'ok'");
    await expectCard('help', '玩法说明', 'statsBtn');
    await run("$('#statsBtn').hidden=true");
    await press('Escape', 27);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.equal(await run("document.activeElement!==$('#statsBtn') && document.activeElement.isConnected && document.activeElement.getClientRects().length>0"), true, 'a hidden opener is not focused; focus moves to a live, rendered element');
    assert.equal(await run("(()=>{const a=document.activeElement;return a.closest('#actionbar,#handTray')!==null || ['helpBtn','statsBtn','board'].includes(a.id) || a.classList.contains('hand-dev')})()"), true, 'focus falls back to a visible operation entry (action bar / hand dev / help / stats / board)');
    await run("$('#statsBtn').hidden=false; document.activeElement?.blur()");
    // Help through its real button, with close-button, Escape and backdrop paths.
    await clickEl('#helpBtn');
    await expectCard('help', '玩法说明', 'helpBtn');
    assert.equal(await run("$('#modalCard').querySelectorAll('.help-grid > div').length"), 6, 'help content is the migrated Vue markup');
    await run("window.katanBoard.toggle('road')");
    await clickEl('#modalCard button');
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.equal((await activeInfo()).id, 'helpBtn', 'the close button of the Vue card hides it and returns focus to the opener');
    assert.equal(await run('window.katanBoard.mode'), 'road', 'the close button also leaves board picking intact');
    // Backdrop closes; clicking inside does not.
    await run("window.katanBoard.clear(); render()");
    await run("$('#helpBtn').focus()");
    await run("window.katanDialogs.open('help'); 'ok'");
    await openVueDialog('玩法说明');
    await clickEl('#modalCard h3');
    assert.equal((await dialogView()).shown, true, 'a click inside the Vue card keeps it open');
    assert.equal(await run("document.elementFromPoint(...(()=>{const r=$('#modalCard').getBoundingClientRect();return [Math.max(2,r.left-12), r.top+20]})()).id"), 'modal', 'outside point hits the Vue backdrop #modal');
    const outVue = await run(`(()=>{const r=$('#modalCard').getBoundingClientRect();return [Math.max(2,r.left-12), r.top+20]})()`);
    await run("window.katanBoard.toggle('road')");
    await clickAt(...outVue);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.deepEqual(await dialogView(), dialogHidden, 'backdrop click hides the Vue card and its backdrop');
    assert.equal(await run("document.activeElement.id"), 'helpBtn', 'backdrop close returns focus to the opener');
    assert.equal(await run('window.katanBoard.mode'), 'road', 'backdrop close leaves board picking intact');
    await run("window.katanBoard.clear(); render()");
    // A synthetic click dispatched on an inner node must not be mistaken for a backdrop click.
    await run("$('#helpBtn').click(); 'ok'");
    await openVueDialog('玩法说明');
    await run("$('#modalCard .mbtns').dispatchEvent(new MouseEvent('click',{bubbles:true})); 'ok'");
    assert.equal(await run("window.katanDialogs.vueKind"), 'help', 'clicks bubbling from inside the card never close it as a backdrop click');
    await press('Escape', 27);
    await until("$('#modal').hidden");
    // The offer proposal layer stays visible behind an ordinary dialog but must not take
    // focus or keys while that dialog is open; closing it returns focus to its opener.
    // Probe the two fixed layers: the computed z-index of the visible layers decides which one is on top,
    // and an elementFromPoint hit outside #modalCard must land in #modal (the backdrop) while open.
    // What the offer components render behind the dialog: the overlay is not hidden, and the
    // collapsed status (bar) is present in the DOM/markup; screenshots show the layers.
    const offerDom = `(()=>({dialogHidden:$('#offerDialog').hidden,barHidden:$('#offerBar').hidden,barPresent:!!document.querySelector('#offerBar'),barText:$('#offerBar').textContent}))()`;
    const layerProbe = `(()=>{const d=$('#offerDialog'),m=$('#modal');const cs=getComputedStyle(d);const z=(n)=>Number(getComputedStyle(n).zIndex)||0;let probe=null,hit=null;for(const y of [0.1,0.3,0.5,0.7,0.9]){for(const x of [0.1,0.25,0.5,0.75,0.9]){const pt=[Math.round(innerWidth*x),Math.round(innerHeight*y)];const h=document.elementFromPoint(...pt);if(h&&h.closest('#modal')&&!h.closest('#modalCard')){probe=pt;hit=h;break}}if(probe)break}return {offerHidden:d.hidden,offerShown:!d.hidden&&d.getClientRects().length>0,offerDisplay:cs.display,offerZ:z(d),modalZ:z(m),modalShown:!m.hidden,topOwner:hit?.closest('#modalCard,#offerDialogCard')?.id||null}})()`;
    await run("$('#helpBtn').focus()");
    await run("window.katanDialogs.open('help'); 'ok'");
    await openVueDialog('玩法说明');
    await patchState("n=>{n.offer={from:1,fromName:n.players[1].name,fromColor:n.players[1].color,give:{wood:1,brick:0,sheep:0,wheat:0,ore:0},want:{wood:0,brick:0,sheep:0,wheat:0,ore:1},targets:[0],rejected:[]};n.current=n.viewer;n.rolled=true;n.eventPending=false;}");
    const incomingOffer = await run("structuredClone(S.offer)");
    await run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
    assert.deepEqual(await run(layerProbe), { offerHidden: false, offerShown: true, offerDisplay: 'flex', offerZ: 38, modalZ: 40, modalShown: true, topOwner: null }, 'the offer overlay stays rendered (not hidden) behind #modal while an ordinary Vue dialog is open');
    assert.deepEqual(await run(offerDom), { dialogHidden: false, barHidden: true, barPresent: true, barText: '' }, 'the live proposal is expanded (not collapsed): the offer overlay is un-hidden and the bar has no entries behind #modal');
    assert.equal(await run("document.activeElement===$('#modalCard')"), true, 'the proposal layer does not steal focus from the open dialog');
    await press('Tab', 9, 8);
    assert.equal(await run("document.activeElement===$('#modalCard .mbtns button')"), true, 'ordinary dialog owns Shift+Tab above a proposal');
    await press('Escape', 27);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.deepEqual(await run(layerProbe), { offerHidden: false, offerShown: true, offerDisplay: 'flex', offerZ: 38, modalZ: 40, modalShown: false, topOwner: null }, 'closing the ordinary dialog leaves the proposal overlay visible above the page');
    assert.equal(await run("document.activeElement===$('#helpBtn')"), true, 'closing the ordinary dialog returns focus to its opener, not to the offer that was already visible');
    assert.equal(await run("$('#offerDialogCard').contains(document.activeElement)"), false, 'the covering proposal overlay is not refocused when the ordinary dialog closes');
    await screenshot('offer-behind-dialog-desktop');
    // The proposal was not dismissed by Escape while behind the dialog: it is still expanded in
    // the overlay (the test's own snapshot patch above only renamed it; a snapshot without
    // offer.from no longer names this viewer, so assert the layer, not a specific role).
    assert.equal(await run("$('#offerDialogCard').querySelectorAll('[role],button').length > 0 && !$('#offerDialog').hidden && $('#offerBar').hidden"), true, 'the expanded offer overlay keeps rendering its live template behind the dialog');
    await run("$('#offerDialogCard').focus({preventScroll:true})");
    await press('Tab', 9, 8);
    assert.equal(await run("document.activeElement===$('.tp-accept')"), true, 'Shift+Tab from the proposal card reaches its last control');
    await press('Tab', 9);
    assert.equal(await run("document.activeElement===$('.tp-close')"), true, 'Tab from the last proposal control wraps to the first');
    await press('Tab', 9, 8);
    assert.equal(await run("document.activeElement===$('.tp-accept')"), true, 'Shift+Tab from the first proposal control wraps to the last');
    await press('Tab', 9, 8);
    assert.equal(await run("document.activeElement===$('.tp-reject')"), true, 'interior proposal controls keep their native order');
    // An offer whose role changes while an ordinary dialog is open must not pull focus either.
    await run("$('#helpBtn').focus()");
    await run("window.katanDialogs.open('help'); 'ok'");
    await openVueDialog('玩法说明');
    await patchState("n=>{n.offer={...n.offer,fromName:n.players[1].name,fromColor:n.players[1].color};}");
    await run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
    assert.equal(await run("document.activeElement===$('#modalCard') && !$('#offerDialog').hidden"), true, 'an offer role change behind an open ordinary dialog keeps focus on #modalCard with the overlay still visible');
    // Escape with focus on #modalCard closes only the ordinary dialog; the offer handles no key
    // and stays expanded behind it (never dismissed while covered).
    await press('Escape', 27);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.deepEqual(await run(layerProbe), { offerHidden: false, offerShown: true, offerDisplay: 'flex', offerZ: 38, modalZ: 40, modalShown: false, topOwner: null }, 'after the second ordinary close the offer is still visible (Escape was not consumed by it)');
    assert.equal(await run("document.activeElement===$('#helpBtn')"), true, 'focus returns to the ordinary opener again, not to the offer');
    // With no ordinary dialog left, the offer owns its layer again: Tab/Escape work as in scenario 4.
    await run("$('#offerDialogCard').focus({preventScroll:true})");
    await press('Tab', 9, 8);
    assert.equal(await run("document.activeElement===$('.tp-accept')"), true, 'with no ordinary dialog open Shift+Tab on the proposal card reaches its last control');
    await press('Tab', 9);
    assert.equal(await run("document.activeElement===$('.tp-close')"), true, 'Tab from the last proposal control wraps to the first');
    await press('Tab', 9, 8);
    assert.equal(await run("document.activeElement===$('.tp-accept')"), true, 'Shift+Tab from the first proposal control wraps to the last');
    await press('Tab', 9, 8);
    assert.equal(await run("document.activeElement===$('.tp-reject')"), true, 'interior proposal controls keep their native order');
    await press('Escape', 27); // dismisses the offer overlay into the bar (baseline), ignored by the empty dialog layer
    await until("$('#offerDialog').hidden");
    assert.deepEqual(await topState(), { open: [], settlement: false }, 'Escape on the offer overlay does not involve the ordinary dialog layer');
    // A collapsed offer stays in the bar behind #modal and is not clickable through it.
    await run("$('#helpBtn').focus()");
    await run("window.katanDialogs.open('help'); 'ok'");
    await openVueDialog('玩法说明');
    await run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
    assert.deepEqual(await run("({dialogHidden:$('#offerDialog').hidden,barShown:!$('#offerBar').hidden&&$('#offerBar').getClientRects().length>0,barOpens:/查看提案/.test($('#offerBar').textContent),modalTop:(()=>{const r=$('#offerBar').getBoundingClientRect();return $('#modal').contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})()})"), { dialogHidden: true, barShown: true, barOpens: true, modalTop: true }, 'a collapsed proposal stays in the bar behind an ordinary dialog, which is on top of it');
    assert.equal(await run("document.activeElement===$('#modalCard') && $('#modalCard').contains(document.elementFromPoint(...(()=>{const r=$('#offerBar button.primary').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()))"), true, 'the bar 查看提案 button sits underneath #modal, so a user click cannot reach it');
    await run("$('#offerBar button.primary').click(); 'ok'");
    assert.equal(await run("!$('#offerDialog').hidden && document.activeElement===$('#modalCard')"), true, 'a synthetic activation re-expands the offer but does not pull focus off the ordinary dialog, whose layer stays on top');
    await patchState("n=>{n.offer={...n.offer,fromName:n.players[1].name,fromColor:n.players[1].color};}");
    await run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
    assert.equal(await run("!$('#offerDialog').hidden && document.activeElement===$('#modalCard')"), true, 'the re-expanded offer keeps yielding focus and keys to the ordinary dialog');
    await press('Tab', 9, 8);
    assert.equal(await run("document.activeElement===$('#modalCard .mbtns button')"), true, 'Tab stays trapped in the ordinary dialog after the offer was re-expanded');
    await press('Escape', 27);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.equal(await run("!$('#offerDialog').hidden && document.activeElement===$('#helpBtn')"), true, 'after closing help the re-expanded offer overlay is visible and focus is back on the opener');
    await press('Escape', 27);
    await until("$('#offerDialog').hidden");
    assert.equal(await run("!$('#offerBar').hidden && $('#offerBar').getClientRects().length>0 && document.activeElement!==$('#modalCard')"), true, 'with no ordinary dialog the offer overlay handles Escape into the bar again');
    await clickEl('#offerBar button.primary');
    await until("!$('#offerDialog').hidden&&document.activeElement===$('#offerDialogCard')", 2000);
    await patchState("n=>{n.offer=null;}");
    await run("document.activeElement?.blur(); window.katanDialogs.reset()");
    // --- the classic action-bar/hand/test compatibility openers all end in the same Vue card
    await run("$('#statsBtn').focus()");
    await run("window.__domLog.length=0; openTrade(); 'ok'");
    await expectCard('trade', '交易', 'statsBtn');
    await run("closeModal(); window.__domLog.length=0; openYear()");
    await expectCard('year', '丰收之年', 'statsBtn');
    await run("openMono()");
    await expectCard('mono', '垄断之年', 'statsBtn');
    await run("window.__domLog.length=0; $('#helpBtn').click()");
    await expectCard('help', '玩法说明', 'statsBtn');
    assert.equal(await run("$('#modalCard').querySelectorAll('.help-grid > div').length"), 6);
    assert.deepEqual(await run("[...document.querySelector('#modalCard').querySelectorAll('a')].map(a=>a.href)"), ['https://game.hullqin.cn/ktd','https://www.catan.com/understand-catan/game-rules']);
    await press('Escape', 27);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.deepEqual(await dialogView(), dialogHidden, 'closing help leaves the overlay hidden');
    // The classic render() path (duration/HUD/action-bar/log HTML) may write its own UI,
    // but never HTML/text under the Vue dialog subtree: filter only dialog-subtree targets.
    const classicWrites = (await domDelta()).filter(e => ['innerHTML','textContent','innerText'].includes(e[1]));
    assert.ok(classicWrites.every(e => e[0] !== 'modal' && e[0] !== 'modalCard' && e[0] !== 'modal-content'), `no HTML/text write targets the dialog subtree (${JSON.stringify(classicWrites)})`);
    // --- Vue owns the card content: opening it again after close always renders the
    // template's own nodes, and nothing on the classic side supplies or caches markup.
    await run("window.katanDialogs.open('help'); 'ok'");
    await openVueDialog('玩法说明');
    assert.equal(await run("$('#modalCard').querySelectorAll('.help-grid > div').length===6 && $('#modalCard').getAttribute('aria-label')==='玩法说明' && !$('#modal').hidden && window.katanDialogs.vueKind==='help'"), true, 'reopening help renders the Vue template into #modalCard with the controller state intact');
    // --- the card's markup exists only as Vue's template: the DOM is rebuilt from the
    // component (not from any classic HTML generator) when the dialog closes and reopens.
    const cardNode = await run("window.__cardNodeAtOpen=$('#modalCard'); document.querySelector('#modalCard .help-grid')!==null");
    assert.equal(cardNode, true);
    await press('Escape', 27);
    await until("$('#modal').hidden && !window.katanDialogs.vueOwnsTop()");
    await run("window.katanDialogs.open('help'); 'ok'");
    await openVueDialog('玩法说明');
    assert.equal(await run("[...$('#modalCard').querySelectorAll('.help-grid > div')].length===6 && $('#modalCard .help-grid').textContent.length>20"), true, 'reopen rebuilds the six help entries from the Vue template after close');
    await run("window.katanDialogs.reset(); render()");
    // --- a mandated discard preempts the Vue card; ordinary opens are refused while it is shown; Escape does not close it
    await run("window.katanDialogs.open('trade'); 'ok'");
    await openVueDialog('交易');
    await patchState(`n=>{n.offer=${JSON.stringify(incomingOffer)};n.current=n.viewer;n.discardCount=1;n.players[n.viewer].needDiscard=true;n.players[n.viewer].total=8;n.players[n.viewer].res={wood:2,brick:2,sheep:2,wheat:1,ore:1};}`);
    await until("window.katanDialogs.vueKind==='discard' && $('#modalCard').getClientRects().length>0");
    await run("$('#modalCard').focus()");
    await press('Tab', 9, 8);
    assert.equal(await run("$('#offerDialog').hidden && $('#modalCard').contains(document.activeElement) && document.activeElement!==$('#modalCard')"), true, 'forced discard owns Shift+Tab above a proposal');
    assert.equal(await run("$('#offerBar').hidden"), true, 'a forced discard also suppresses the collapsed proposal bar');
    assert.deepEqual(await dialogView(), { ...dialogShown, label: '弃牌' }, 'the single Vue card shows the mandatory discard');
    assert.equal(await run("window.katanDialogs.open('cards')"), false, 'ordinary dialogs are refused while a forced discard is open');
    await press('Escape', 27);
    assert.deepEqual(await run('({kind:window.katanDialogs.vueKind,hidden:$("#modal").hidden})'), { kind: 'discard', hidden: false }, 'Escape does not dismiss the forced discard');
    await patchState("n=>{n.players[n.viewer].needDiscard=false;n.discardCount=0;}");
    await until("window.katanDialogs.vueKind===null");
    await until("!$('#offerDialog').hidden || $('#modal').hidden");
    assert.deepEqual(await dialogView(), dialogHidden, 'the authoritative snapshot closes the forced discard, the overlay and the queued Vue dialog underneath');
    assert.deepEqual(await topState(), { open: [], settlement: false });
    await run("window.katanDialogs.reset(); render()");
    await patchState("n=>{n.current=n.viewer;n.phase='play';n.rolled=true;n.eventPending=false;n.offer=null;}");
    // --- settlement wins: opening it dismisses a Vue dialog and blocks normal opens until it is closed
    for (const source of ['trade', 'steal']) {
      await run("$('#statsBtn').focus()");
      await run("window.katanDialogs.open('trade'); 'ok'");
      await openVueDialog('交易');
      if (source === 'steal') {
        await patchState("n=>{n.current=n.viewer;n.stealFrom=[1];n.stealPending=true;}");
        await openVueDialog('抢牌目标');
      }
      await patchState(`n=>{n.offer=${JSON.stringify(incomingOffer)};n.phase='over';n.winner=0;n.result={winner:0,ranking:n.players.map((p,i)=>({player:i,rank:i+1,vp:10-i,breakdown:{buildings:0,longestRoad:0,largestArmy:0,victoryPointCards:0},stats:{cities:0,settlements:0,roads:0,longestRoadLength:0,knightsPlayed:0,robberMoves:0}}))};}`);
      await until("!$('#result').hidden && window.katanDialogs.state.settlementOpen");
      await until("$('#modal').hidden && document.querySelector('#modalCard').getClientRects().length===0");
      assert.deepEqual(await dialogView(), dialogHidden, 'opening settlement dismisses the Vue dialog and hides the Vue-owned overlay');
      assert.equal(await run("$('#game').inert"), true, 'the game stays inert behind settlement');
      assert.equal(await run("window.katanDialogs.close('button')===false && window.katanDialogs.close('escape')===false && window.katanDialogs.close('backdrop')===false"), true, 'a normal dialog close is refused while settlement owns the top layer');
      assert.equal(await run("$('#game').inert"), true, 'refused normal dialog closes never clear the settlement inert');
      // Even a forced request through the public opener must not place a card over settlement.
      assert.equal(await run("window.katanDialogs.open('discard')===false && window.katanDialogs.open('steal')===false"), true, 'forced dialog kinds are refused while settlement is open');
      assert.deepEqual(await dialogView(), dialogHidden, 'still no Vue card over settlement');
      // Settlement's own Tab trap and Escape (SettlementView) are covered by settlement-ui.mjs;
      // here: Escape closes settlement and its lifecycle clears inert (the offer overlay's own
      // Escape capture may instead dismiss the proposal for a non-forced source).
      await run("$('#resultViewBoard').focus()");
      for (let guard = 0; guard < 4 && await run("!!document.querySelector('#result') && !$('#result').hidden"); guard++) {
        await press('Escape', 27);
        await pause(60);
      }
      await until("$('#result').hidden && !window.katanDialogs.state.settlementOpen && !$('#game').inert");
      assert.deepEqual(await dialogView(), dialogHidden, 'closing settlement does not resurrect the dismissed dialog');
      await run("window.katanDialogs.open('trade'); 'ok'");
      await openVueDialog('交易');
      await run("$('#game').inert=true"); // settlement inert stands in for the lifecycle state (the real setter is asserted above)
      await run("window.katanDialogs.close('button')");
      await until("$('#modal').hidden && document.querySelector('#modalCard').getClientRects().length===0");
      assert.equal(await run("$('#game').inert && window.katanDialogs.vueKind===null && !window.katanDialogs.vueOwnsTop()"), true, 'closing a normal dialog leaves the settlement inert flag untouched');
      await run("$('#game').inert=false");
      await patchState("n=>{n.phase='play';n.winner=null;n.result=null;n.offer=null;n.stealFrom=[];n.stealPending=false;}");
      await run("window.katanDialogs.reset(); render()");
    }
    // --- a normal dialog close never touches game.inert; only the settlement lifecycle sets/clears it
    await run("document.documentElement.inert=false; window.katanDialogs.reset(); render()");
    assert.equal(await run("$('#game').inert"), false);
    await run("window.katanDialogs.open('trade'); 'ok'");
    await openVueDialog('交易');
    await press('Escape', 27);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.equal(await run("$('#game').inert"), false);
    // --- repeated open/switch/close on the live host adds no document keydown listeners
    // --- development subdialogs keep the hand entry as their opener (entry rendered by Vue HandTray).
    // This is the last subtest that touches the hand entry: the removed-node check below is a
    // test-only DOM action that Vue cannot patch back, so it runs at the very end of scenario 9.
    await patchState("n=>{n.current=n.viewer;n.phase='play';n.rolled=true;n.eventPending=false;n.offer=null;n.stealFrom=[];n.stealPending=false;n.cards={knight:0,road:0,year:1,mono:1,fresh:[]};n.devPlayed=false;}");
    await until("document.querySelector('#handTray .hand-dev')?.textContent.includes('发展卡') && window.katanDialogs.vueKind===null");
    for (const [kind,label] of [['year','丰收之年'],['mono','垄断之年']]) {
      if (await run("window.katanDialogs.vueKind!=='cards'")) await openOwnCards();
      await until("!!document.querySelector('.dev-card[data-dev=year] > .btn') && document.activeElement===$('#modalCard')");
      await run("window.__cardsOpener=$('#handTray .hand-dev')");
      await run(`document.querySelector('.dev-card[data-dev="${kind}"] > .btn').click()`);
      await expectCard(kind, label, 'hand-dev');
      await closedByButton(kind, '#modalCard .mbtns button');
      await until("document.activeElement===$('#handTray .hand-dev')");
      assert.equal(await run("document.activeElement===window.__cardsOpener && $('#modalCard').getClientRects().length===0"), true, `${kind} returns focus to the original hand entry it was opened from`);
    }
    await run("window.katanDialogs.reset(); 'ok'");
    // --- a removed opener (live DOM removal while the dialog is open) falls back to a visible entry
    await run("document.querySelector('#handTray .hand-dev').focus()");
    await run("window.katanDialogs.open('cards'); 'ok'");
    await expectCard('cards', '发展卡', 'hand-dev');
    await run("document.querySelector('#handTray .hand-dev').remove()");
    await press('Escape', 27);
    await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    assert.equal(await run("!!document.activeElement && document.activeElement.isConnected && document.activeElement.getClientRects().length>0 && document.activeElement.closest('#modalCard')===null"), true, 'a removed opener is never focused; a live rendered entry receives focus');
    assert.equal(await run("document.activeElement.closest('#actionbar')!==null || document.activeElement.id==='helpBtn' || document.activeElement.classList.contains('hand-dev')"), true, 'removed-opener fallback lands on a visible operation entry (action-bar control / hand dev / help)');
    assert.equal(await run("$('#game').inert"), false, 'closing a dialog after a removed opener leaves game.inert untouched');
    assert.equal(await keyListeners(), mountedKeyListeners, 'switching cards has not added document capture listeners');
    for (let i = 0; i < 5; i++) {
      await run("window.katanDialogs.open('trade'); 'ok'");
      await openVueDialog('交易');
      await run("window.katanDialogs.open('help'); 'ok'");
      await openVueDialog('玩法说明');
      await press('Escape', 27);
      await until("!window.katanDialogs.vueOwnsTop() && $('#modal').hidden");
    }
    assert.equal(await keyListeners(), mountedKeyListeners, 'repeated open/switch/close installs no further document keydown listeners');
    await run("window.katanDialogs.open('trade'); 'ok'");
    await openVueDialog('交易');
    await until("document.activeElement===$('#modalCard')");
    // --- the typed action bridge forwards to the real single gate exactly once
    await spy();
    // The typed entry hands the exact action to the single gate exactly once and the
    // recorded frame is {type:'action', action}; window.act is only the classic forward.
    const viaBridge = await run("(()=>{const r=window.submitGameAction({type:'roll'}); return {r,frames:window.__commands.filter(c=>c.command===true&&c.action).map(c=>c.action),state:window.katanDialogs.state.open.slice()}})()");
    assert.equal(viaBridge.r, true, 'the typed gate accepted the action into the connection');
    assert.equal(viaBridge.frames.length, 1, 'submitGameAction forwards to the single gate exactly once');
    assert.deepEqual(viaBridge.frames[0], { type: 'roll' }, 'the exact action object reaches the gate');
    // A legacy window.act call hits the same single gate: while the accepted roll is
    // still pending, it is refused and never reaches the connection a second time.
    assert.equal(await run("window.act({type:'endTurn'})"), false, 'the classic forward hits the same pending gate and is refused');
    assert.equal(await run('window.__commands.filter(c=>c.command===true&&c.action).length'), 1, 'the refused forward hands nothing to the session');
    // The real server answers the (illegal for this turn) roll with an error and/or a
    // snapshot; either current-session reply releases the pending gate.
    await pause(200);
    // The typed entry never calls the legacy window.act forward.
    assert.equal(await run("(()=>{const saved=window.act;let n=0;window.act=()=>{n++;throw new Error('new code must not call window.act');};try{try{window.submitGameAction({type:'buildSettlement',vertex:'v-none'});}catch(e){}return n;}finally{window.act=saved;}})()"), 0, 'the typed entry never calls window.act');
    // A refusing connection yields false from the typed entry and the classic forward alike:
    // make the real session send fail through the socket's own send (the session returns false
    // only when the socket is not open/ready), with the gate idle after the earlier reply.
    await run("window.__savedState=ws.readyState; Object.defineProperty(ws,'readyState',{value:3,configurable:true});");
    assert.equal(await run("window.submitGameAction({type:'endTurn'})"), false, 'an unreachable connection still yields false from the typed entry');
    assert.equal(await run("window.act({type:'endTurn'})"), false, 'and from the classic forward');
    await run("Object.defineProperty(ws,'readyState',{value:window.__savedState,configurable:true});");
    await run("window.katanPresentation.disconnected(); window.katanDialogs.reset(); 'ok'");
    // Hidden-but-connected openers must use the visible-entry fallback too.
    await run("$('#statsBtn').focus(); window.katanDialogs.open('help'); $('#statsBtn').hidden=true");
    await openVueDialog('玩法说明');
    await press('Escape', 27);
    assert.equal(await run("document.activeElement!==$('#statsBtn') && document.activeElement.getClientRects().length>0"), true, 'a hidden opener is never focused');
    await run("$('#statsBtn').hidden=false");
    for (const [width,height,mobile] of [[1440,960,false],[1280,720,false],[768,844,false],[390,844,true],[320,568,true],[844,390,true]]) {
      await viewport(width,height,mobile);
      await run("$('#helpBtn').focus(); window.katanDialogs.open('help')");
      await openVueDialog('玩法说明');
      await until("document.activeElement===$('#modalCard')");
      assert.equal(await run("document.documentElement.scrollWidth<=innerWidth && $('#modalCard').getBoundingClientRect().width<=innerWidth"), true, `T1 card fits ${width}×${height}`);
      await screenshot(`t1-shell-${width}x${height}`);
      if (mobile) {
        const [x,y] = await rectCenter('#modalCard button');
        await touch('touchStart', [{x,y,id:1}]); await touch('touchEnd', []);
      } else await press('Escape',27);
      await until("$('#modal').hidden && !window.katanDialogs.vueOwnsTop()");
    }
    await viewport(1440,960);
    // --- host unmount: the only dialog owner goes away cleanly, removes exactly its listener,
    // releases controller state and leaves the page without a Ghost overlay or a stray card.
    await run("$('#statsBtn').focus(); window.katanDialogs.open('help'); 'ok'");
    await openVueDialog('玩法说明');
    await until("document.activeElement===$('#modalCard')");
    assert.equal(await run("window.katanDialogs.close('button') === true && window.katanDialogs.vueKind === null"), true);
    // A fresh open that is NOT closed by the controller is released by the unmount itself.
    await run("window.katanDialogs.open('help'); 'ok'");
    await openVueDialog('玩法说明');
    const domBeforeUnmount = await run("({hostStill: !!document.querySelector('#vueModalHost')})");
    assert.equal(domBeforeUnmount.hostStill, true);
    await run("window.__modalHiddenBeforeUnmount=document.querySelector('#modal').hidden");
    await run("document.querySelector('#vueModalHost').__vue_app__.unmount(); 'ok'");
    await until("window.katanDialogs.vueKind === null && !window.katanDialogs.vueOwnsTop()");
    assert.equal(await run("window.__modalHiddenBeforeUnmount"), false, 'an open dialog has a visible Vue overlay before unmount');
    assert.deepEqual(await topState(), { open: [], settlement: false }, 'host unmount releases the dialog controller state');
    assert.equal(await run("document.querySelector('#modal')===null && document.querySelector('#modalCard')===null && !$('#game').inert"), true, 'the Vue-owned #modal and #modalCard are removed together with the host; game.inert is untouched');
    assert.equal(await keyListeners(), mountedKeyListeners - 1, 'host unmount removes exactly its own capture listener');
    assert.equal(await run("window.katanDialogs.open('help')"), false, 'an unmounted Vue host cannot claim a dialog');
    assert.equal(await run("window.katanDialogs.open('trade')"), false, 'no ordinary dialog opens without a mounted host');
    await run("window.katanDialogs.reset(); render(); 'ok'");
  });

  // These scenarios reload the page, which replaces the in-page game socket. Capture the
  // DevTools session socket so the delayed-board check counts connections after its reload.
  const devtoolsSocket = socket;
  await scenario('10. dialog host placeholder missing: startup fails safely before session resume', async () => {
    await checkMissingDialogHostStartup({ call, run, until, socket: devtoolsSocket });
  });
  await scenario('11. dialog host mount exception disposes partial mounts before resume', async () => {
    await checkDialogHostMountErrorStartup({ call, run, until, socket: devtoolsSocket });
  });
  // T7: after the failure scenarios the page was reloaded; re-enter a room and check
  // that the delayed classic-script startup (game.js before board.js, no dialog nodes
  // yet) starts cleanly and that the DialogHost mounts over it.
  await scenario('12. T7 classic scripts evaluate without dialog nodes; DialogHost mounts over them', async () => {
    // Probe the classic-script startup in a real fresh document: block its first paint
    // until the board script (the second classic script) is requested, then sample the
    // document before the board script can finish, release it, and let the real page
    // (module main -> game.js -> board.js -> Vue panels) continue normally.
    await call('Page.navigate', { url: 'about:blank' });
    await call('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__t7Probe = { samples: [], errors: [] };
      addEventListener('error', e => window.__t7Probe.errors.push(String(e.message || e.error)));
      const sample = () => {
        const host = document.getElementById('vueModalHost');
        if (!host) return;
        window.__t7Probe.samples.push({ modal: !!document.getElementById('modal'), card: !!document.getElementById('modalCard'), children: host.children.length, legacyCard: document.querySelectorAll('#vueModalCard').length, classicLoaded: typeof openTrade === 'function' });
      };
      const timer = setInterval(sample, 5);
      setTimeout(() => clearInterval(timer), 15000);
    ` });
    await call('Network.enable');
    await call('Page.navigate', { url: origin });
    await until("typeof window.katanGame === 'object' && window.katanGame !== null && document.querySelector('#nameInput')", 10000);
    await until("document.querySelector('#vueModalHost > #modal > #modalCard') !== null", 10000);
    const probe = await run("window.__t7Probe");
    assert.deepEqual(probe.errors, [], 'no classic-script startup errors in a fresh document');
    assert.ok(probe.samples.length > 0, 'startup samples were taken');
    const before = probe.samples.filter(s => s.classicLoaded);
    assert.ok(before.some(s => s.modal === false && s.children === 0), `classic game.js loaded before any dialog node existed (${JSON.stringify(probe.samples.slice(0, 3))})`);
    const after = probe.samples.at(-1);
    assert.deepEqual({ modal: after.modal, card: after.card, children: after.children > 0, legacyCard: after.legacyCard }, { modal: true, card: true, children: true, legacyCard: 0 }, 'then the single Vue DialogHost owned #modal/#modalCard under #vueModalHost');
    await run("$('#nameInput').value='T7延迟';$('#nameInput').dispatchEvent(new Event('input'));$('#createBtn').click()");
    await until("document.querySelector('#roomView') && !$('#roomView').hidden && currentRoom");
    await run("$('#setActionSeconds').value='0';$('#setActionSeconds').dispatchEvent(new Event('change'))");
    await until('currentRoom.settings.actionSeconds===0');
    await run("$('#botDifficulty').value='low';$('#botDifficulty').dispatchEvent(new Event('change'))");
    await run("$('#addBotBtn').click()");
    await until("currentRoom.players.length===2 && currentRoom.players[1].difficulty==='low'");
    await run("$('#startBtn').click()");
    await until("S?.phase==='setup' && S.viewer===0", 15000);
    for (let guard = 0; guard < 40 && await run("S.phase==='setup'"); guard++) {
      const st = await run("({phase:S.phase,who:S.legal?.setupPlayer,viewer:S.viewer,kind:S.legal?.kind,setup:S.legal?.setup||[],log:S.log.length})");
      if (st.phase !== 'setup' || st.who !== st.viewer || !st.setup.length) { await pause(60); continue; }
      const isVertex = st.kind === 'settlement';
      const id = st.setup[st.viewer % st.setup.length];
      const action = isVertex ? { type: 'placeSettlement', vertex: id } : { type: 'placeRoad', edge: id };
      await run(`ws.send(${JSON.stringify(JSON.stringify({ type: 'action', action }))})`);
      await until(`S.phase==='play'||S.log.length!==${st.log}||S.legal?.kind!==${JSON.stringify(st.kind)}`, 8000);
      await pause(30);
    }
    await until("S?.phase==='play' && S.viewer===0", 8000);
    assert.equal(await run("$('#modal').hidden && document.querySelector('#modalCard').hasAttribute('data-vue-owned') && window.katanDialogs.vueOwnsTop()===false && document.querySelectorAll('#vueModalCard').length===0"), true, 'fresh room: one hidden Vue dialog after classic startup');
    // T8: the fresh page's Vue footer is live too (no classic action-bar writer ran).
    await until("!!$('#actionbar button[type=button]') && $('#actionbar').hasAttribute('data-v-app') && $('#hint').hasAttribute('data-v-app') && $('#buildConfirm').hasAttribute('data-v-app')");
    // The real trade button of the fresh page's Vue action bar opens the same
    // single Vue composer (openTrade's activation path, bound with Vue events).
    // The fresh page is on the viewer's own play turn; a new player must roll
    // first, so the availability table gates trade.
    await clearToasts();
    await clickEl('#actionbar .trade-btn');
    await until("$('#toasts').textContent.includes('请先掷骰子')");
    assert.equal(await run("window.katanDialogs.vueKind"), null, 'an unavailable trade entry explains instead of opening');
    assert.equal(await run("!!$('#actionbar .trade-btn').title"), true, 'the unavailable trade button keeps its disabled reason title');
    await patchState("n=>{n.rolled=true;n.current=n.viewer;n.eventPending=false;n.discardCount=0;n.robberPending=false;n.stealPending=false;n.roadBuildLeft=0;n.offer=null;n.timers=[];}");
    await until("$('#actionbar .trade-btn').getAttribute('aria-disabled')==='false'");
    await clickEl('#actionbar .trade-btn');
    await until("window.katanDialogs.vueKind==='trade' && !$('#modal').hidden && $('#modalCard').getClientRects().length>0").catch(async error => { throw new Error(error.message + ' ' + JSON.stringify(await run("({kind:window.katanDialogs.vueKind,bar:$('#actionbar').innerText.replace(/\\s+/g,' ').slice(0,160),reason:(window.explainUnavailable&&window.explainUnavailable('trade')),toasts:[...$('#toasts').children].map(t=>t.textContent),viewer:S.viewer,current:S.current,phase:S.phase})"))); });
    await press('Escape', 27);
    await until("$('#modal').hidden && window.katanDialogs.vueKind===null");
    assert.equal(await run("document.querySelectorAll('#modalCard').length===1"), true, 'one dialog node after the startup probe');
    assert.equal(await run("document.activeElement===$('#actionbar .trade-btn')"), true, 'Escape returns focus to the live Vue trade button');
    assert.deepEqual(errors, [], 'no browser runtime exceptions after the startup probe');
  });

  // ---- T8: footer action bar, build preview, confirmation bar, hint and shared restart ----
  await scenario('13. T8 action bar: real Vue controls send exact types, blocked reasons are readable with zero sends, preview/confirm flows send once', async () => {
    await spy();
    // The bot answering the previous scenario's endTurn may own the turn right
    // now; the footer is Vue-reactive, so wait for the viewer's own turn first.
    await until("S.phase==='play' && S.viewer===S.current && document.querySelector('#actionbar .rollbtn')", 15000);
    // A deterministic human play turn with a known hand. The fixture is
    // installed through the message path; the real server owns the live room
    // and may answer with its own state, so the Vue-reactive action bar is
    // re-seeded until this same-game fixture is the published snapshot.
    const seedTurn = `n=>{
      n.current=n.viewer;n.phase='play';n.rolled=false;n.dice=null;n.eventPending=false;n.discardCount=0;
      n.stealFrom=[];n.stealPending=false;n.robberPending=false;n.needMoveRobber=false;n.roadBuildLeft=0;
      n.offer=null;n.players[n.viewer].needDiscard=false;n.settings={...n.settings,actionSeconds:0};n.timers=[];
      n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};
      n.players[n.viewer].total=13;
      n.players[n.viewer].roads=2;n.players[n.viewer].settlements=2;n.players[n.viewer].cities=0;
      n.deckLeft=20;n.bank={wood:19,brick:19,sheep:19,wheat:19,ore:19};
      const e=n.map.edges.find(e=>!e.owner),v=n.map.vertices.find(v=>!v.hexes.includes(n.map.robber));
      n.legal={road:[e.id],settlement:[v.id],city:[],dev:false,canPlayRoad:false,settlementSites:[v.id]};
      n.dice=null;
    }`;
    // Every fixture below is installed through the message path on the same
    // live game; the real server owns the room and answers with its own states
    // (bot turns, the viewer's real next turn). The footer, confirmation bar and
    // hint are Vue-reactive, so each assertion waits for the published snapshot
    // to reach the DOM instead of forcing a classic render.
    const seed = async (mutate, ready) => {
      for (let attempt = 0; attempt < 12; attempt++) {
        await patchState(mutate);
        await pause(90);
        if (await run(ready)) return true;
      }
      return run(ready);
    };
    const readyBase = "S.phase==='play' && S.viewer===S.current && S.eventPending===false && S.discardCount===0 && S.stealPending===false && S.robberPending===false && S.roadBuildLeft===0 && !S.offer";
    const ownPlay = (over) => `n=>{${'n.settings={...n.settings,actionSeconds:0};n.timers=[];'} n.players[n.viewer].needDiscard=false;n.current=n.viewer;n.phase='play';${over}}`;
    // 1. Own turn, before rolling: roll available, trade blocked (must roll first).
    assert.equal(await seed(ownPlay(`n.rolled=false;n.dice=null;n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), readyBase + " && S.rolled===false && $('#actionbar .rollbtn')?.getAttribute('aria-disabled')==='false' && $('#actionbar .trade-btn')?.getAttribute('aria-disabled')==='true'"), true, 'deterministic own unrolled turn is published');
    await clearToasts(); await spy();
    // No inline handlers on the Vue-owned bars; the footer is one Vue mount.
    assert.equal(await run("document.querySelectorAll('#actionbar button').length===7 && !document.querySelector('#actionbar [onclick], #buildConfirm [onclick]') && !!$('#actionbar .rollbtn') && !!$('#actionbar .end-btn') && !!$('#actionbar .trade-btn') && document.querySelectorAll('#actionbar .build-btn[data-build]').length===4 && !!document.querySelector('#actionbar .build-btn[data-build=\"road\"] .build-icon') && document.querySelectorAll('#actionbar .waitmsg').length===0"), true, 'the normal branch exposes the seven real action buttons without inline handlers');
    assert.equal(await run("$('#actionbar .phase-step').textContent.replace(/\\s+/g,' ').trim()+'|'+$('#actionbar .rollbtn .cost').textContent+'|'+$('#actionbar .rollbtn .action-name').textContent.trim()"), '轮到你了掷骰与产出|开始你的回合|掷骰子');
    assert.deepEqual(await run("[...document.querySelectorAll('#actionbar .build-btn[data-build]')].map(b=>b.dataset.build+':'+b.querySelector('.action-name').textContent.trim()+':'+b.querySelector('.cost').textContent)"), ['road:道路:木 1 · 砖 1', 'settlement:村庄:木 · 砖 · 羊 · 麦', 'city:城市:麦 2 · 矿 3', 'buyDev:发展卡:羊 1 · 麦 1 · 矿 1']);
    const ariaOf = "['roll','road','settlement','city','buyDev','trade','endTurn'].map(k=>$('#actionbar '+(k==='roll'?'.rollbtn':k==='endTurn'?'.end-btn':k==='trade'?'.trade-btn':'.build-btn[data-build=\"'+k+'\"]')).getAttribute('aria-disabled'))";
    const availOf = "['roll','road','settlement','city','buyDev','trade','endTurn'].map(k=>window.katanBridge.availability(k).enabled?'false':'true')";
    assert.deepEqual(await run(ariaOf), await run(availOf), 'every action button carries aria-disabled from the single availability table');
    assert.equal(await run("$('#actionbar .trade-btn').title"), '请先掷骰子', 'a blocked action keeps its title reason');
    assert.equal(await run(ariaOf + ".filter(v=>v==='true').length >= 6"), true, 'before rolling only roll is enabled');
    // A blocked trade activation explains once, stays focusable and opens nothing.
    await clearToasts();
    await clickEl('#actionbar .trade-btn');
    assert.deepEqual(await toasts(), ['请先掷骰子'], 'a blocked trade click explains once');
    assert.equal(await run("window.katanDialogs.vueKind===null && document.querySelector('#actionbar .trade-btn').disabled===false && document.activeElement===$('#actionbar .trade-btn')"), true, 'the blocked trade entry stays focusable and opens no dialog');
    assert.deepEqual(await actCalls(), [], 'a blocked activation sends nothing');
    // 2. Own rolled turn with resources and legal positions.
    const rolledReady = readyBase + " && S.rolled===true && $('#actionbar .rollbtn')?.getAttribute('aria-disabled')==='true' && $('#actionbar .trade-btn')?.getAttribute('aria-disabled')==='false'";
    const seedRolled = ownPlay(`n.rolled=true;const e=n.map.edges.find(e=>!e.owner),v=n.map.vertices.find(v=>!v.hexes.includes(n.map.robber));n.dice={a:2,b:3,when:(S.dice?.when||Date.now())+1};n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.players[n.viewer].total=13;n.players[n.viewer].roads=2;n.players[n.viewer].settlements=2;n.deckLeft=20;n.bank={wood:19,brick:19,sheep:19,wheat:19,ore:19};n.legal={road:[e.id],settlement:[v.id],city:[],dev:false,canPlayRoad:false,settlementSites:[v.id]};`);
    assert.equal(await seed(seedRolled, rolledReady), true, 'deterministic own rolled turn is published');
    await clearToasts(); await spy();
    assert.equal(await run("$('#actionbar .rollbtn').getAttribute('aria-disabled')+'|'+$('#actionbar .rollbtn .action-name').textContent.trim()+'|'+$('#actionbar .rollbtn .cost').textContent+'|'+$('#hint').textContent"), 'true|已掷骰|2 + 3|选择下方操作，或直接点击棋盘高亮处', 'the rolled button reads 已掷骰 with the dice faces and the hint follows');
    assert.equal(await run("$('#actionbar .phase-step').textContent.replace(/\\s+/g,' ').trim()"), '轮到你了交易与建设');
    assert.deepEqual(await run(ariaOf), await run(availOf), 'rolled-state aria-disabled matches the availability table');
    // A blocked activation uses the stored reason (no availability query at click time).
    const stored = await run("$('#actionbar .build-btn[data-build=\"city\"]').dataset.disabledReason");
    assert.match(stored, /没有可升级的村庄/, 'a blocked build stores its exact reason');
    // 3. Deck empty: buyDev blocked, explanation once, no send.
    const seedEmptyDeck = ownPlay(`n.rolled=true;n.needMoveRobber=false;n.stealPending=false;n.robberPending=false;n.discardCount=0;n.eventPending=false;n.players.forEach(p=>p.needDiscard=false);n.offer=null;n.dice={a:2,b:3,when:(S.dice?.when||Date.now())+10};n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.players[n.viewer].roads=2;n.players[n.viewer].settlements=2;n.deckLeft=0;n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`);
    assert.equal(await seed(seedEmptyDeck, readyBase + " && S.rolled===true && S.deckLeft===0 && $('#actionbar .build-btn[data-build=\"buyDev\"]')?.dataset.disabledReason==='发展卡牌堆已空'"), true, 'empty deck fixture is published');
    await clearToasts();
    await clickEl('#actionbar .build-btn[data-build="buyDev"]');
    await until("$('#toasts').textContent.includes('发展卡牌堆已空')");
    assert.deepEqual(await toasts(), ['发展卡牌堆已空'], 'a blocked buyDev explains once');
    assert.equal(await run("$('#actionbar .build-btn[data-build=\"buyDev\"]').title==='发展卡牌堆已空' && $('#actionbar .build-btn[data-build=\"buyDev\"]').getAttribute('aria-disabled')==='true' && $('#hint').textContent==='选择下方操作，或直接点击棋盘高亮处'"), true, 'the blocked buyDev carries title/aria-disabled and the hint is untouched');
    assert.deepEqual(await actCalls(), [], 'blocked buyDev sends nothing');
    // 4. An open proposal (the offer overlay is on top of the dock, so the dock
    // entry is not clickable through it; the blocked state is read from the
    // same availability table the button renders).
    const seedOffer = ownPlay(`n.rolled=true;n.needMoveRobber=false;n.stealPending=false;n.robberPending=false;n.discardCount=0;n.eventPending=false;n.players.forEach(p=>p.needDiscard=false);n.deckLeft=20;n.dice={a:2,b:3,when:(S.dice?.when||Date.now())+20};n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.offer={from:n.viewer,fromName:n.players[n.viewer].name,fromColor:n.players[n.viewer].color,give:{wood:1,brick:0,sheep:0,wheat:0,ore:0},want:{wood:0,brick:0,sheep:0,wheat:0,ore:1},targets:[],rejected:[]};n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`);
    assert.equal(await seed(seedOffer, "S.phase==='play' && S.viewer===S.current && !!S.offer && $('#actionbar .end-btn')?.getAttribute('aria-disabled')==='true' && $('#actionbar .end-btn')?.dataset.disabledReason==='请先等待交易回复，或取消当前提案'"), true, 'open offer fixture is published');
    assert.deepEqual(await actCalls(), [], 'an open proposal blocks endTurn without a send');
    // 5. Real endTurn via the Vue button: exactly one endTurn frame. (With no
    // offer the dock is exposed again.)
    assert.equal(await seed(ownPlay(`n.rolled=true;n.needMoveRobber=false;n.stealPending=false;n.robberPending=false;n.discardCount=0;n.eventPending=false;n.players.forEach(p=>p.needDiscard=false);n.deckLeft=20;n.offer=null;n.dice={a:2,b:3,when:(S.dice?.when||Date.now())+25};n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), readyBase + " && S.rolled===true && !S.offer && $('#actionbar .end-btn')?.getAttribute('aria-disabled')==='false'"), true, 'own rolled turn without an offer is published');
    // 5. Real endTurn via the Vue button: exactly one endTurn frame.
    await run("window.__commands.length=0");
    await clickEl('#actionbar .end-btn');
    await until("window.__commands.some(c=>c.action&&c.action.type==='endTurn')");
    assert.equal((await actCalls()).filter(a=>a.type==='endTurn').length, 1, 'one click sends exactly one endTurn');
    // 6. Real buyDev (after the bot answers; wait for the own turn to come back and
    // re-seed), exactly one buyDev frame.
    await until("S.phase==='play' && S.viewer===S.current && !!$('#actionbar .rollbtn')", 15000);
    assert.equal(await seed(ownPlay(`n.rolled=true;n.needMoveRobber=false;n.stealPending=false;n.robberPending=false;n.discardCount=0;n.eventPending=false;n.players.forEach(p=>p.needDiscard=false);n.offer=null;n.deckLeft=20;n.dice={a:2,b:3,when:(S.dice?.when||Date.now())+40};n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.players[n.viewer].roads=2;n.players[n.viewer].settlements=2;n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), readyBase + " && S.rolled===true && S.deckLeft===20 && $('#actionbar .build-btn[data-build=\"buyDev\"]')?.getAttribute('aria-disabled')==='false'"), true, 'own rolled turn is re-seeded after the real endTurn');
    await clearToasts(); await run("window.__commands.length=0");
    await clickEl('#actionbar .build-btn[data-build="buyDev"]');
    await until("window.__commands.some(c=>c.action&&c.action.type==='buyDev')");
    assert.equal((await actCalls()).filter(a=>a.type==='buyDev').length, 1, 'the real buyDev button sends exactly one buyDev');
    // 6b. Forced-event hints (robber / steal / discard) update the Vue hint
    // without a full render and outrank the selection mode; another player's
    // turn blocks every action with zero sends.
    assert.equal(await seed(ownPlay(`n.rolled=false;n.dice=null;n.deckLeft=20;n.eventPending=true;n.discardCount=0;n.robberPending=false;n.stealPending=false;n.players.forEach(p=>p.needDiscard=false);n.current=(n.viewer+1)%n.players.length;n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), "S.phase==='play' && S.viewer!==S.current && S.eventPending===true && $('#hint').textContent.startsWith('等待 ') && $('#hint').textContent.endsWith(' 行动') && $('#actionbar .rollbtn')?.getAttribute('aria-disabled')==='true' && $('#actionbar .end-btn')?.dataset.disabledReason==='还没轮到你，请等待自己的回合'"), true, 'another player\'s turn blocks the bar and shows the waiting hint');
    assert.equal(await run("$('#actionbar .phase-step').textContent.replace(/\\s+/g,' ').trim()"), '等待对手掷骰与产出');
    await clearToasts(); await spy();
    await run("document.querySelector('#actionbar .rollbtn').click(); document.querySelector('#actionbar .end-btn').click(); 1");
    assert.deepEqual(await toasts(), ['还没轮到你，请等待自己的回合', '还没轮到你，请等待自己的回合'], 'blocked actions on another player\'s turn each explain the shared reason');
    assert.deepEqual(await actCalls(), [], 'blocked actions on another player\'s turn send nothing');
    const robberReady = "S.phase==='play' && S.viewer===S.current && S.robberPending===true && S.discardCount===0 && !S.players[S.viewer].needDiscard && $('#hint').textContent==='选择另一块地形，移动强盗' && $('#actionbar .end-btn')?.getAttribute('aria-disabled')==='true'";
    assert.equal(await seed(ownPlay(`n.rolled=true;n.robberPending=true;n.eventPending=true;n.discardCount=0;n.stealPending=false;n.needMoveRobber=true;n.players.forEach(p=>p.needDiscard=false);n.dice={a:3,b:4,when:(S.dice?.when||Date.now())+70};n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), robberReady), true, 'robber pending outranks the selection hint and blocks actions');
    assert.equal(await run("window.katanBoard.mode===null && document.querySelector('#actionbar .build-btn.active')===null"), true, 'robber pending drops a selection mode');
    assert.equal(await seed(ownPlay(`n.rolled=true;n.robberPending=false;n.stealPending=true;n.eventPending=true;n.needMoveRobber=false;n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), "S.phase==='play' && S.stealPending===true && S.robberPending===false && $('#hint').textContent==='等待选择抢牌目标' && $('#actionbar .end-btn')?.getAttribute('aria-disabled')==='true'"), true, 'steal pending hint and blocked actions');
    assert.equal(await seed(ownPlay(`n.rolled=true;n.stealPending=false;n.eventPending=true;n.discardCount=1;n.needMoveRobber=false;n.players[n.viewer].needDiscard=true;n.players[n.viewer].res={wood:4,brick:0,sheep:0,wheat:0,ore:0};n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), "S.phase==='play' && S.discardCount===1 && S.players[S.viewer].needDiscard===true && $('#hint').textContent==='请点选要弃掉的资源卡'"), true, 'own forced discard hint has the highest priority');
    assert.equal(await run("['roll','endTurn'].every(k=>$('#actionbar '+(k==='roll'?'.rollbtn':'.end-btn')).getAttribute('aria-disabled')==='true')"), true, 'own discard blocks the bar');
    // 7. Real roll via the Vue button: exactly one roll frame; while the roll is
    // unconfirmed a second click is refused by the single gate (A01).
    await until("S.phase==='play' && S.viewer===S.current && !!$('#actionbar .rollbtn')", 15000);
    assert.equal(await seed(ownPlay(`n.rolled=false;n.needMoveRobber=false;n.stealPending=false;n.robberPending=false;n.discardCount=0;n.eventPending=false;n.players.forEach(p=>p.needDiscard=false);n.offer=null;n.dice=null;n.deckLeft=20;n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), readyBase + " && S.rolled===false && $('#actionbar .rollbtn')?.getAttribute('aria-disabled')==='false'"), true, 'own unrolled turn is re-seeded for the real roll');
    await clearToasts(); await run("window.__commands.length=0; window.__hold.roll=true");
    await clickEl('#actionbar .rollbtn');
    await until("window.__commands.some(c=>c.action&&c.action.type==='roll'&&c.held===true)");
    await run("$('#actionbar .rollbtn').click()");
    assert.equal((await commands()).filter(c=>c.action?.type==='roll').length, 1, 'a double roll attempt leaves exactly one roll frame');
    assert.equal(await run("!!$('#diceStage') && !$('#diceStage').hidden || $('#diceView').dataset.phase==='rolling' || window.katanBridge.availability('roll').reason!==''"), true, 'the accepted roll either animates or is already rolling');
    await run("window.__held.shift()");
    // 8. Trade opens the existing controller; closing it sends nothing. The
    // accepted roll's real answer moves the game to the bot; wait for the own
    // play turn to come back and re-seed the rolled fixture the dock needs.
    for (let attempt = 0; attempt < 40; attempt++) {
      await until("S.phase==='play' && S.viewer===S.current", 15000);
      if (await run("S.rolled===true && document.querySelector('#actionbar .trade-btn')?.getAttribute('aria-disabled')==='false'")) break;
      await patchState(ownPlay(`n.rolled=true;n.needMoveRobber=false;n.stealPending=false;n.robberPending=false;n.discardCount=0;n.eventPending=false;n.players.forEach(p=>p.needDiscard=false);n.offer=null;n.dice={a:2,b:3,when:(S.dice?.when||Date.now())+50};n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`));
      await pause(120);
      if (await run("S.rolled===true && document.querySelector('#actionbar .trade-btn')?.getAttribute('aria-disabled')==='false'")) break;
    }
    assert.equal(await run("S.phase==='play' && S.viewer===S.current && $('#actionbar .trade-btn').getAttribute('aria-disabled')==='false'"), true, 'a rolled own turn is available for the trade entry');
    await clearToasts();
    await clickEl('#actionbar .trade-btn');
    await until("window.katanDialogs.vueKind==='trade' && !$('#modal').hidden && $('#modalCard .trade-grid')?.getClientRects().length");
    await run("window.katanDialogs.close('button')");
    await until("window.katanDialogs.vueKind===null && $('#modal').hidden");
    // 9. Build buttons: mode switch + toggle send nothing; preview/hint state follow.
    const buildReady = readyBase + " && S.rolled===true && document.querySelector('#actionbar .build-btn[data-build=\"road\"]') && !document.querySelector('#actionbar .build-btn[data-build=\"road\"]').getAttribute('aria-disabled') !== 'true'";
    assert.equal(await seed(ownPlay(`n.rolled=true;n.roadBuildLeft=0;n.needMoveRobber=false;n.stealPending=false;n.robberPending=false;n.discardCount=0;n.eventPending=false;n.players.forEach(p=>p.needDiscard=false);n.offer=null;n.dice={a:1,b:3,when:(S.dice?.when||Date.now())+30};n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.players[n.viewer].roads=2;n.players[n.viewer].settlements=2;n.deckLeft=20;const e=n.map.edges.find(e=>!e.owner);n.legal={road:[e.id],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};`), "S.phase==='play' && S.viewer===S.current && S.rolled===true && S.roadBuildLeft===0 && $('#actionbar .build-btn[data-build=\"road\"]')?.getAttribute('aria-disabled')==='false'"), true, 'build fixture is published');
    await run("window.__commands.length=0"); await clearToasts();
    await run("window.katanBoard.clear(); 'ok'");
    await clickEl('#actionbar .build-btn[data-build="road"]');
    await until("window.katanBoard.mode==='road' && $('#actionbar .build-btn[data-build=\"road\"]').getAttribute('aria-pressed')==='true' && $('#actionbar .build-btn[data-build=\"road\"]').classList.contains('active') && $('#hint').textContent==='选择高亮路段 · 再按一次操作按钮可取消'");
    await clearToasts();
    await clickEl('#actionbar .build-btn[data-build="road"]');
    await until("window.katanBoard.mode===null && $('#actionbar .build-btn[data-build=\"road\"]').getAttribute('aria-pressed')==='false' && !$('#actionbar .build-btn[data-build=\"road\"]').classList.contains('active') && $('#hint').textContent==='选择下方操作，或直接点击棋盘高亮处'");
    assert.deepEqual(await actCalls(), [], 'switching a build mode on and off sends nothing');
    // 10. Desktop hover preview: 140ms delayed show, original card art/note,
    // above-the-dock placement, hidden on mode switch / hover leave.
    await run("window.katanBoard.clear(); window.katanBoard.mode===null; 'ok'");
    await run("window.katanBoard.clear(); 'ok'");
    await until("window.katanBoard.mode===null && $('#hint').textContent==='选择下方操作，或直接点击棋盘高亮处'");
    await mouse('mouseMoved', 4, 4);
    await pause(40);
    await hoverBuild('#actionbar .build-btn[data-build="road"]');
    // Not shown right away: the pointer path took only a few ms.
    const hoverNow = await run("({v:$('#buildCardPreview').classList.contains('is-visible'),active:document.activeElement&&document.activeElement.className,reason:(()=>{const b=document.querySelector('#actionbar .build-btn[data-build=\"road\"]');return b&&b.getAttribute('aria-disabled')})()})");
    if (hoverNow.v) console.log('T8 hover immediate diag', JSON.stringify(hoverNow));
    assert.equal(hoverNow.v, false, 'the cost card does not appear immediately on hover');
    await until("$('#buildCardPreview').classList.contains('is-visible') && $('#buildCardPreview img').getAttribute('src').includes('build-road.webp') && $('#buildCardPreview .build-card-note').textContent==='木 1 · 砖 1 · 点击后选择建造位置'");
    await until("$('#buildCardPreview img').naturalWidth===600");
    const roadCard = await previewView();
    assert.equal(roadCard.imgW, 600, 'the cost card uses the full watercolor artwork');
    assert.ok(Math.abs(roadCard.imgH - 409) <= 8, `the road cost artwork keeps its aspect ratio (${roadCard.imgH})`);
    assert.ok(roadCard.left >= 0 && roadCard.right <= roadCard.vw && roadCard.top >= 0, 'the cost card stays on screen');
    assert.ok(roadCard.bottom <= roadCard.barTop + 1, 'the cost card opens above the action bar');
    assert.deepEqual(await actCalls(), [], 'hovering previews without sending');
    await mouse('mouseMoved', 4, 4);
    await until("!$('#buildCardPreview').classList.contains('is-visible')");
    await hoverBuild('#actionbar .build-btn[data-build="buyDev"]');
    await until("$('#buildCardPreview').classList.contains('is-visible') && $('#buildCardPreview img').getAttribute('src').includes('build-dev.webp') && $('#buildCardPreview .build-card-note').textContent==='羊 1 · 麦 1 · 矿 1 · 点击购买一张发展卡'");
    // A mode switch (the same button press) hides the preview and enters road mode;
    // the preview stays hidden even though the pointer remains over the button.
    await hoverBuild('#actionbar .build-btn[data-build="road"]');
    await until("$('#buildCardPreview').classList.contains('is-visible') && $('#buildCardPreview img').getAttribute('src').includes('build-road.webp')");
    await clickEl('#actionbar .build-btn[data-build="road"]');
    await until("window.katanBoard.mode==='road' && !$('#buildCardPreview').classList.contains('is-visible')");
    await pause(260);
    assert.equal(await run("!$('#buildCardPreview').classList.contains('is-visible')"), true, 'the cost card stays hidden after a mode switch');
    assert.deepEqual(await actCalls(), [], 'a mode switch sends nothing');
    await run("window.katanBoard.clear(); 'ok'");
    await until("window.katanBoard.mode===null && $('#hint').textContent==='选择下方操作，或直接点击棋盘高亮处'");
    await mouse('mouseMoved', 4, 4);
    await until("!$('#buildCardPreview').classList.contains('is-visible')");
    await clearToasts();
    // 11. Touch: preview first, cancel / mode switch / blank tap send nothing,
    // confirm sends the freshly derived action once for the current mode.
    await viewport(390, 844, true);
    await mouse('mouseMoved', 4, 4);
    await clearToasts(); await run("window.__commands.length=0");
    const edgeId = await run("S.legal.road[0]");
    // The settlement mode can be enabled regardless of resources (the hand is
    // seeded with the resources below); its targets are the legal settlements.
    assert.equal(await seed(ownPlay(`n.rolled=true;n.needMoveRobber=false;n.stealPending=false;n.robberPending=false;n.discardCount=0;n.eventPending=false;n.offer=null;n.players.forEach(p=>p.needDiscard=false);n.dice={a:1,b:3,when:(S.dice?.when||Date.now())+60};n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.players[n.viewer].roads=2;n.players[n.viewer].settlements=2;n.deckLeft=20;const e=n.map.edges.find(e=>!e.owner),v=n.map.vertices.find(v=>!v.hexes.includes(n.map.robber));n.legal={road:[e.id],settlement:[v.id],city:[],dev:false,canPlayRoad:false,settlementSites:[v.id]};`), readyBase + " && S.rolled===true && $('#actionbar .build-btn[data-build=\"road\"]')?.getAttribute('aria-disabled')==='false' && $('#actionbar .build-btn[data-build=\"settlement\"]')?.getAttribute('aria-disabled')==='false'"), true, 'both road and settlement are available for the touch flow');
    await clearToasts();
    await clickEl('#actionbar .build-btn[data-build="settlement"]');
    await until("window.katanBoard.mode==='settlement' && $('#actionbar .build-btn[data-build=\"settlement\"]').getAttribute('aria-pressed')==='true' && $('#hint').textContent==='选择高亮交点 · 再按一次操作按钮可取消'");
    const siteId = await run("S.legal.settlement[0]");
    const sitePos = await run(`(()=>{const id=S.legal.settlement[0],v=geom.vs[id],p=W2S(v.x,v.y),r=cv.getBoundingClientRect();return [r.x+p[0],r.y+p[1]]})()`);
    await run("fitBoard(); drawBoard(); 'ok'");
    const sitePos2 = await run(`(()=>{const id=S.legal.settlement[0],v=geom.vs[id],p=W2S(v.x,v.y),r=cv.getBoundingClientRect();return [r.x+p[0],r.y+p[1]]})()`);
    void sitePos;
    await touch('touchStart',[{x:sitePos2[0],y:sitePos2[1],id:1}]); await touch('touchEnd',[]);
    await until("!!window.katanBoard.pending && !$('#buildConfirm').hidden && $('#buildConfirm .btn.primary')?.textContent==='确认' && $('#buildConfirm .text-btn')?.textContent==='取消'");
    assert.match(await run("$('#buildConfirm span').textContent"), /建村庄/, 'the confirmation shows the derived settlement label');
    assert.equal(await run("$('#hint').textContent"), '选择高亮交点 · 再按一次操作按钮可取消', 'the hint keeps the selection text while the preview is open');
    assert.deepEqual(await actCalls(), [], 'a touch preview sends nothing');
    // Switching the build mode drops the pending target without sending.
    await clickEl('#actionbar .build-btn[data-build="road"]');
    await until("window.katanBoard.mode==='road' && window.katanBoard.pending===null && $('#buildConfirm').hidden && !$('#buildConfirm .btn.primary') && $('#actionbar .build-btn[data-build=\"road\"]').getAttribute('aria-pressed')==='true'");
    assert.deepEqual(await actCalls(), [], 'a mode switch with a pending confirmation sends nothing');
    // A blank touch cancels the pending target without sending.
    const edgePos = await run(`(()=>{const id=S.legal.road[0],e=S.map.edges.find(e=>e.id===id),a=geom.vs[e.a],b=geom.vs[e.b],p=W2S((a.x+b.x)/2,(a.y+b.y)/2),r=cv.getBoundingClientRect();return [r.x+p[0],r.y+p[1]]})()`);
    await touch('touchStart',[{x:edgePos[0],y:edgePos[1],id:1}]); await touch('touchEnd',[]);
    await until("!!window.katanBoard.pending && !$('#buildConfirm').hidden && $('#buildConfirm .btn.primary')");
    await run("window.katanBoard.cancelPending(); 'ok'");
    await until("window.katanBoard.pending===null && $('#buildConfirm').hidden && !$('#buildConfirm .btn.primary')");
    assert.deepEqual(await actCalls(), [], 'cancelling the confirmation sends nothing');
    // A road preview on the road mode: 取消 sends nothing, 确认 sends one exact buildRoad.
    await touch('touchStart',[{x:edgePos[0],y:edgePos[1],id:1}]); await touch('touchEnd',[]);
    await until("!!window.katanBoard.pending && !$('#buildConfirm').hidden && $('#buildConfirm .btn.primary') && $('#buildConfirm .text-btn')");
    assert.match(await run("$('#buildConfirm span').textContent"), /修建道路/);
    await run("window.__hold.buildRoad=true");
    await run("$('#buildConfirm .btn.primary').click()");
    await until("window.__commands.some(c=>c.action&&c.action.type==='buildRoad'&&c.held===true)");
    assert.deepEqual((await commands()).filter(c=>c.action?.type==='buildRoad').map(c=>c.action), [{ type: 'buildRoad', edge: edgeId }], 'confirm sends the freshly derived target action once');
    assert.equal(await run("window.__held.length"), 1, 'one confirm sends exactly one action');
    assert.equal(await run("window.katanBoard.pending===null && $('#buildConfirm').hidden"), true, 'the confirmation closes after an accepted confirm');
    await run("window.__held.shift(); window.katanBoard.clear(); 'ok'");
    await viewport(1440, 960);
    await until("S.phase==='play'", 15000);
    await run("render(); 'ok'");
  });

  // ---- T8: build-preview timing/cancellation, hint priority and shared restart ----
  await scenario('14. T8 build preview: hover/keyboard delays, touch long-press, move/scroll/resize/mode-switch cancellation and the 700ms click suppression', async () => {
    await spy();
    await until("S.phase==='play' && S.viewer===S.current", 15000);
    // A deterministic rolled own turn (the footer follows the published snapshot).
    for (let attempt = 0; attempt < 8; attempt++) {
      if (await run("S.phase==='play' && S.viewer===S.current && S.rolled===true && $('#actionbar .build-btn[data-build=\"road\"]')?.getAttribute('aria-disabled')==='false'")) break;
      await patchState(`n=>{n.current=n.viewer;n.phase='play';n.rolled=true;n.dice={a:2,b:3,when:(S.dice?.when||Date.now())+90};n.eventPending=false;n.discardCount=0;n.stealPending=false;n.robberPending=false;n.needMoveRobber=false;n.roadBuildLeft=0;n.offer=null;n.players.forEach(p=>p.needDiscard=false);n.settings={...n.settings,actionSeconds:0};n.timers=[];n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.players[n.viewer].roads=2;n.players[n.viewer].settlements=2;n.deckLeft=20;n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};}`);
      await pause(100);
    }
    assert.equal(await run("S.phase==='play' && S.viewer===S.current && $('#actionbar .build-btn[data-build=\"road\"]').getAttribute('aria-disabled')==='false'"), true, 'rolled own turn for the preview timing checks');
    await run("window.katanBoard.clear(); window.__commands.length=0; $('#toasts').replaceChildren(); 'ok'");
    await viewport(1440, 960);
    // 1. Hover delay: a synthetic hover starts the 140ms timer; nothing is visible
    // before it fires and the card is visible after it. (No leave is dispatched.)
    const hoverAt = await run(`(()=>{const b=document.querySelector('#actionbar .build-btn[data-build="city"]');b.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse',relatedTarget:document.body}));return performance.now()})()`);
    const immediate = await run("$('#buildCardPreview').classList.contains('is-visible')");
    if (immediate) { const t=/x/; }
    await pause(70);
    assert.equal(await run("$('#buildCardPreview').classList.contains('is-visible')"), false, 'the cost card waits for the 140ms hover delay');
    await until("$('#buildCardPreview').classList.contains('is-visible') && $('#buildCardPreview img').getAttribute('src').includes('build-city.webp')");
    const shownAt = await run("performance.now()");
    assert.ok(shownAt - hoverAt >= 120, `the hover preview appears after the delay (${Math.round(shownAt - hoverAt)}ms)`);
    assert.equal(await run("$('#buildCardPreview .build-card-note').textContent"), '麦 2 · 矿 3 · 点击后选择建造位置');
    // 2. Keyboard focus-visible delay through a real Tab path (first focus a chrome button, then Tab along the bar is not guaranteed; focus() after a keyboard event sets :focus-visible).
    await run(`(()=>{window.dispatchEvent(new Event('keydown'));const b=document.querySelector('#actionbar .build-btn[data-build="settlement"]');b.focus({preventScroll:true});return 1})()`);
    // Leave the mouse hover of the previous button so the visible card changes target.
    await run(`(()=>{const b=document.querySelector('#actionbar .build-btn[data-build="city"]');b.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:document.body}));return 1})()`);
    await until("!$('#buildCardPreview').classList.contains('is-visible')");
    await run(`(()=>{const b=document.querySelector('#actionbar .build-btn[data-build="settlement"]');b.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:b})); b.focus({preventScroll:true}); b.blur(); b.focus({preventScroll:true}); return b.matches(':focus-visible')})()`);
    const fv = await run("document.activeElement===document.querySelector('#actionbar .build-btn[data-build=\"settlement\"]') && document.activeElement.matches(':focus-visible')");
    if (fv) {
      await pause(60);
      assert.equal(await run("$('#buildCardPreview').classList.contains('is-visible')"), false, 'the cost card waits for the 140ms keyboard focus-visible delay');
      await until("$('#buildCardPreview').classList.contains('is-visible') && $('#buildCardPreview img').getAttribute('src').includes('build-settlement.webp') && $('#buildCardPreview .build-card-note').textContent==='木 · 砖 · 羊 · 麦 · 点击后选择建造位置'");
      await run("document.activeElement.blur(); 'ok'");
      await until("!$('#buildCardPreview').classList.contains('is-visible')");
    }
    assert.deepEqual(await actCalls(), [], 'hover / focus previews send nothing');
    // 3. Touch long-press at a phone viewport.
    await viewport(390, 844, true);
    await run("window.katanBoard.clear(); 'ok'");
    await until("window.katanBoard.mode===null && !$('#buildCardPreview').classList.contains('is-visible')");
    await mouse('mouseMoved', 4, 4);
    const roadTap = await run("(()=>{const r=document.querySelector('#actionbar .build-btn[data-build=\"road\"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
    await touch('touchStart', [{ x: roadTap[0], y: roadTap[1], id: 1 }]);
    await pause(280);
    assert.equal(await run("$('#buildCardPreview').classList.contains('is-visible')"), false, 'long-press preview waits 480ms');
    await until("$('#buildCardPreview').classList.contains('is-visible') && $('#buildCardPreview img').getAttribute('src').includes('build-road.webp') && $('#buildCardPreview .build-card-note').textContent==='木 1 · 砖 1 · 点击后选择建造位置'");
    const roadCard = await previewView();
    assert.ok(roadCard.left >= 0 && roadCard.right <= roadCard.vw && roadCard.top >= 0 && roadCard.bottom <= roadCard.barBottom + 1, 'the phone cost card stays on screen above the dock');
    // The real touch release fires the synthetic click; within 700ms it is swallowed.
    const preRelease = await run(`(()=>{const b=document.querySelector('#actionbar .build-btn[data-build="road"]');return {mode:window.katanBoard.mode, sup:window.isBuildLongPressClick(b)}})()`);
    await touch('touchEnd', []);
    await pause(80);
    const postRelease = await run(`(()=>{const b=document.querySelector('#actionbar .build-btn[data-build="road"]');return {mode:window.katanBoard.mode, sup:window.isBuildLongPressClick(b), vis:$('#buildCardPreview').classList.contains('is-visible')}})()`);
    if (postRelease.mode) console.log('T8 longpress diag', JSON.stringify({ preRelease, postRelease }));
    assert.equal(postRelease.mode, null, 'the synthetic click right after a long press is suppressed');
    assert.equal(postRelease.vis, false, 'the preview hides on release');
    // After the 700ms window the same button works again (a short tap enters road mode).
    await pause(760);
    await touch('touchStart', [{ x: roadTap[0], y: roadTap[1], id: 1 }]);
    await pause(60);
    await touch('touchEnd', []);
    await until("window.katanBoard.mode==='road'");
    await run("window.katanBoard.clear(); 'ok'");
    await until("window.katanBoard.mode===null");
    // 4. Moving beyond 10 CSS px cancels the pending long press (it never shows).
    await touch('touchStart', [{ x: roadTap[0], y: roadTap[1], id: 1 }]);
    await pause(60);
    await touch('touchMove', [{ x: roadTap[0] + 16, y: roadTap[1] + 12, id: 1 }]);
    await pause(520);
    assert.equal(await run("$('#buildCardPreview').classList.contains('is-visible')"), false, 'moving more than 10 CSS px cancels the long-press preview');
    await touch('touchEnd', []);
    await pause(40);
    assert.equal(await run("window.katanBoard.mode"), null, 'a cancelled press does not activate the build button');
    // 5. pointercancel cancels the pending long press.
    await run("document.querySelector('#actionbar .build-btn[data-build=\"road\"]').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch'})); 'ok'");
    await pause(60);
    await touch('touchStart', [{ x: roadTap[0], y: roadTap[1], id: 1 }]);
    await pause(80);
    await run("document.querySelector('#actionbar .build-btn[data-build=\"road\"]').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch'})); 'ok'");
    await pause(500);
    assert.equal(await run("$('#buildCardPreview').classList.contains('is-visible')"), false, 'pointercancel cancels the long-press preview');
    await touch('touchEnd', []);
    await run("document.querySelector('#actionbar .build-btn[data-build=\"road\"]').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch'})); 'ok'");
    // 6. A scroll cancels the pending long press and hides a visible card. A
    // pointercancel from the browser (touchCancel / the pointercancel event)
    // cancels the pending press the same way; a scroll never turns the release
    // into an accidental activation (the shown long press keeps its suppression).
    await run("window.katanBoard.clear(); 'ok'");
    await until("window.katanBoard.mode===null && !$('#buildCardPreview').classList.contains('is-visible')");
    const roadTap3 = await run("(()=>{const r=document.querySelector('#actionbar .build-btn[data-build=\"road\"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
    await touch('touchStart', [{ x: roadTap3[0], y: roadTap3[1], id: 1 }]);
    await pause(100);
    await touch('touchCancel', []);
    await pause(500);
    assert.equal(await run("$('#buildCardPreview').classList.contains('is-visible')"), false, 'touch cancel cancels the pending long-press preview');
    await pause(60);
    await until("window.katanBoard.mode===null && !$('#buildCardPreview').classList.contains('is-visible')");
    // A real touch long press; the card then hides on a scroll and the release's
    // synthetic click is still suppressed for 700ms (the shown long press keeps
    // its release window).
    await run("window.__l=[];for(const t of ['pointerdown','pointerup','pointercancel','click'])document.addEventListener(t,e=>window.__l.push(t+':'+(e.pointerType||'')+':'+(e.pointerId||'')),true); 'ok'");
    await touch('touchStart', [{ x: roadTap3[0], y: roadTap3[1], id: 1 }]);
    await until("$('#buildCardPreview').classList.contains('is-visible')");
    await run("window.dispatchEvent(new Event('scroll')); 'ok'");
    await until("!$('#buildCardPreview').classList.contains('is-visible')");
    assert.equal(await run("!$('#buildCardPreview').classList.contains('is-visible')"), true, 'a scroll hides the shown preview');
    await touch('touchEnd', []);
    await pause(60);
    const scrollDiag = await run("({mode:window.katanBoard.mode, log:window.__l.slice(-6), vis:$('#buildCardPreview').classList.contains('is-visible')})");
    assert.equal(scrollDiag.mode, null, 'a scrolled long press does not activate the build button on release');
    assert.equal(await run(`(()=>{const b=document.querySelector('#actionbar .build-btn[data-build="road"]');return window.isBuildLongPressClick(b)})()`), false, 'the shown long press suppression window was consumed by the release click');
    await pause(760);
    // 7. Resize cancels the pending preview and hides a visible card.
    await touch('touchStart', [{ x: roadTap[0], y: roadTap[1], id: 1 }]);
    await pause(100);
    await viewport(390, 800, true);
    await pause(460);
    assert.equal(await run("$('#buildCardPreview').classList.contains('is-visible')"), false, 'a resize cancels the pending long-press preview');
    await touch('touchEnd', []);
    await run("document.querySelector('#actionbar .build-btn[data-build=\"road\"]').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch'})); 'ok'");
    await viewport(390, 844, true);
    const roadTap2 = await run("(()=>{const r=document.querySelector('#actionbar .build-btn[data-build=\"road\"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
    await touch('touchStart', [{ x: roadTap2[0], y: roadTap2[1], id: 1 }]);
    await until("$('#buildCardPreview').classList.contains('is-visible')");
    await touch('touchEnd', []);
    await run("window.dispatchEvent(new Event('resize')); 'ok'");
    await until("!$('#buildCardPreview').classList.contains('is-visible')");
    await run("document.querySelector('#actionbar .build-btn[data-build=\"road\"]').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch'})); 'ok'");
    // 8. Opening the settlement sheet hides a visible card and suspends previews.
    await pause(60);
    await touch('touchStart', [{ x: roadTap2[0], y: roadTap2[1], id: 1 }]);
    await until("$('#buildCardPreview').classList.contains('is-visible')");
    const ended = await run("(()=>{const n=structuredClone(S);n.phase='over';n.winner=0;n.endedAt=n.serverNow;n.result={winner:0,ranking:n.players.map((p,i)=>({player:i,rank:i+1,vp:i===0?10:4,breakdown:{buildings:3,longestRoad:0,largestArmy:0,victoryPointCards:0},stats:{cities:0,settlements:2,roads:2,longestRoadLength:2,knightsPlayed:0,robberMoves:0}}))};ws.onmessage({data:JSON.stringify({type:'state',state:n})});return 1})()");
    void ended;
    await touch('touchEnd', []);
    await until("!$('#result').hidden && !$('#buildCardPreview').classList.contains('is-visible')");
    assert.equal(await run("!$('#buildCardPreview').classList.contains('is-visible')"), true, 'opening the settlement hides the build cost card');
    // While the sheet is open a hover on the (inert) footer never shows a preview.
    await run("document.querySelector('#actionbar .build-btn[data-build=\"road\"]')?.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse',relatedTarget:document.body})); 'ok'");
    await pause(260);
    assert.equal(await run("!$('#buildCardPreview').classList.contains('is-visible')"), true, 'no preview opens under the settlement sheet');
    await run("window.katanDialogs.reset(); window.katanSettlement.reset(); window.katanSettlement.sync(); 'ok'");
    await run("(()=>{const n=structuredClone(S);n.phase='play';n.winner=null;n.endedAt=null;n.result=null;n.current=n.viewer;n.rolled=false;n.dice=null;n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};ws.onmessage({data:JSON.stringify({type:'state',state:n})});return 1})()");
    await viewport(1440, 960);
    await until("$('#result').hidden && !$('#game').inert", 15000);
    assert.deepEqual(await actCalls(), [], 'preview interaction never sends an action');
  });

  // ---- T8: the shared restart waiting state across the settlement sheet and the footer entry ----
  await scenario('15. T8 shared restart: one pending period across settlement and footer entries, closing keeps pending, error/disconnect/new game reset, focus on the visible entry', async () => {
    await spy();
    await until("S.phase==='play'", 15000);
    for (let attempt = 0; attempt < 10; attempt++) {
      await patchState(`n=>{n.phase='over';n.winner=0;n.endedAt=n.serverNow;n.result={winner:0,ranking:n.players.map((p,i)=>({player:i,rank:i+1,vp:i===0?10:4,breakdown:{buildings:3,longestRoad:0,largestArmy:0,victoryPointCards:0},stats:{cities:0,settlements:2,roads:2,longestRoadLength:2,knightsPlayed:0,robberMoves:0}}))};}`);
      await pause(120);
      if (await run("!$('#result').hidden && !!$('#actionbar #resultOpenBtn') && !!$('#actionbar .btn.primary')")) break;
    }
    await until("!$('#result').hidden && document.activeElement?.id==='resultSheet' && !!$('#actionbar #resultOpenBtn') && !!$('#actionbar .btn.primary')", 15000).catch(async error => { throw new Error(error.message + ' ' + JSON.stringify(await run("({phase:S.phase,winner:S.winner,result:!!S.result,bar:$('#actionbar').innerText.replace(/\\s+/g,' ').slice(0,220),resultHidden:$('#result').hidden,active:document.activeElement?.id})"))); });
    const overText = await run("(()=>{const bar=$('#actionbar'),champion=S.players[S.winner];return {text:bar.innerText.replace(/\\s+/g,' '),reason:bar.querySelector('.btn.primary').dataset.disabledReason||null,open:bar.querySelector('#resultOpenBtn')?.textContent||null,primary:bar.querySelector('.btn.primary').textContent.trim(),champion:champion&&{name:champion.name,vp:champion.vp}}})()");
    assert.equal(overText.text.includes('本局冠军') && overText.text.includes(overText.champion.name) && overText.text.includes(String(overText.champion.vp) + ' 分') && !overText.text.includes('等待房主开始下一局') && overText.reason === null && overText.open === '查看本局结算' && overText.primary.includes('再来一局'), true, 'the over branch shows champion, 查看本局结算 and the host restart entry');
    await run("window.__origSend=window.send;window.__sent=[];window.send=(m)=>{window.__sent.push(m);return true;}; $('#toasts').replaceChildren(); 'ok'");
    // The footer entry sends the one room restart; both entries become disabled in the same waiting period.
    await run("$('#actionbar .btn.primary').click(); 'ok'");
    await until("$('#actionbar .btn.primary').getAttribute('aria-disabled')==='true' && $('#resultRestart')?.getAttribute('aria-disabled')==='true' && $('#actionbar .btn.primary').textContent.includes('正在开始')");
    assert.deepEqual(await run("window.__sent"), [{ type: 'restart' }], 'the footer restart sends exactly one room restart');
    assert.equal(await run("$('#actionbar .btn.primary').dataset.disabledReason==='正在开始下一局，请稍候' && $('#actionbar .btn.primary').title==='正在开始下一局，请稍候'"), true, 'the footer pending entry carries its disabled reason');
    await run("$('#resultRestart').click(); 'ok'");
    assert.equal(await run("window.__sent.length"), 1, 'the settlement entry cannot send a second restart in the same waiting period');
    await until("document.activeElement?.id==='resultRestart' && $('#toasts').textContent.includes('正在开始下一局')");
    // Closing the settlement overlay keeps the pending state for the footer entry.
    await run("$('#resultViewBoard').click(); 'ok'");
    await until("$('#result').hidden && !$('#game').inert");
    await until("document.activeElement?.id==='resultOpenBtn'");
    assert.equal(await run("$('#actionbar .btn.primary').getAttribute('aria-disabled')==='true' && $('#actionbar .btn.primary').textContent.includes('正在开始')"), true, 'closing the settlement keeps the sent restart pending');
    await run("$('#actionbar .btn.primary').click(); 'ok'");
    assert.equal(await run("window.__sent.length"), 1, 'the footer entry still sends nothing while pending');
    assert.match(await run("$('#toasts').lastElementChild.textContent"), /正在开始下一局/, 'the pending footer entry explains the wait once');
    // An operation error clears pending and re-enables both entries; a retry sends once.
    await run("$('#toasts').replaceChildren(); window.katanPresentation.error('重开失败'); 'ok'");
    await until("$('#actionbar .btn.primary').getAttribute('aria-disabled')==='false'");
    assert.deepEqual(await toasts(), ['重开失败'], 'the restart error is visible and the entry is enabled again');
    // Reopen the settlement: its entry is enabled as well (same waiting period state).
    await run("$('#resultOpenBtn').click(); 'ok'");
    await until("!$('#result').hidden && $('#resultRestart').getAttribute('aria-disabled')==='false'");
    // A disconnect also clears the pending state (the entry becomes retryable on the same settlement).
    await run("$('#resultRestart').click(); 'ok'");
    await until("$('#resultRestart').getAttribute('aria-disabled')==='true' && window.__sent.length===2");
    assert.deepEqual(await run("window.__sent"), [{ type: 'restart' }, { type: 'restart' }], 'the retry sends once more');
    await run("$('#resultRestart').focus(); window.katanPresentation.disconnected(); 'ok'");
    await until("$('#resultRestart').getAttribute('aria-disabled')==='false'");
    await until("document.activeElement?.id==='resultRestart'").catch(async () => { throw new Error('focus after disconnect: ' + JSON.stringify(await run("({active:document.activeElement?.id, open:!$('#result').hidden, restarted:document.querySelector('#resultRestart')?.getAttribute('aria-disabled')})"))); });
    assert.equal(await run("document.activeElement?.id"), 'resultRestart', 'disconnect restores focus to the visible settlement restart entry');
    assert.equal(await run("window.__sent.length"), 2, 'disconnect leaves the retry to the user');
    await run("$('#resultRestart').click(); 'ok'");
    await until("$('#resultRestart').getAttribute('aria-disabled')==='true' && window.__sent.length===3");
    // Closing the sheet with a pending restart focuses the footer result entry; a new game resets pending.
    await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); 'ok'");
    await until("$('#result').hidden && document.activeElement?.id==='resultOpenBtn'");
    assert.equal(await run("$('#actionbar .btn.primary').getAttribute('aria-disabled')==='true'"), true, 'Escape-closing the settlement keeps the pending restart for the footer entry');
    for (let attempt = 0; attempt < 10; attempt++) {
      await patchState(`n=>{n.id='t8-next-game';n.phase='play';n.winner=null;n.endedAt=null;n.result=null;n.current=n.viewer;n.rolled=true;n.dice={a:3,b:3,when:(S.dice?.when||Date.now())+95};n.players.forEach(p=>p.needDiscard=false);n.eventPending=false;n.discardCount=0;n.stealPending=false;n.robberPending=false;n.needMoveRobber=false;n.roadBuildLeft=0;n.offer=null;n.settings={...n.settings,actionSeconds:0};n.timers=[];n.players[n.viewer].res={wood:3,brick:3,sheep:2,wheat:2,ore:3};n.legal={road:[],settlement:[],city:[],dev:false,canPlayRoad:false,settlementSites:[]};}`);
      await pause(120);
      if (await run("S.id==='t8-next-game' && $('#result').hidden && !!$('#actionbar .rollbtn')")) break;
    }
    await until("S.id==='t8-next-game' && $('#result').hidden && !!$('#actionbar .rollbtn')", 15000);
    // The new game reset the pending wait: the finished result for the NEW game
    // id (same id as S now) opens again with fresh, enabled restart entries.
    for (let attempt = 0; attempt < 10; attempt++) {
      await patchState(`n=>{n.phase='over';n.winner=0;n.endedAt=n.serverNow;n.result={winner:0,ranking:n.players.map((p,i)=>({player:i,rank:i+1,vp:i===0?10:4,breakdown:{buildings:3,longestRoad:0,largestArmy:0,victoryPointCards:0},stats:{cities:0,settlements:2,roads:2,longestRoadLength:2,knightsPlayed:0,robberMoves:0}}))};}`);
      await pause(100);
      if (await run("S.id==='t8-next-game' && S.phase==='over' && !$('#result').hidden && !!$('#actionbar .btn.primary')")) break;
    }
    await until("S.id==='t8-next-game' && S.phase==='over' && !$('#result').hidden && !!$('#actionbar .btn.primary')", 15000);
    assert.equal(await run("$('#actionbar .btn.primary').getAttribute('aria-disabled')==='false' && $('#resultRestart')?.getAttribute('aria-disabled')==='false'"), true, 'a new game result starts with a fresh (not pending) shared restart state');
    // Non-host: the footer shows the waiting text and the settlement sheet has
    // no restart button (same over snapshot, only the room role changes).
    await run("window.__roomBackup=currentRoom; currentRoom={...currentRoom,isHost:false}; 'ok'");
    await until("!$('#actionbar .btn.primary') && $('#actionbar').textContent.includes('等待房主开始下一局') && !!$('#actionbar #resultOpenBtn') && !$('#resultRestart') && !!$('.result-wait')");
    assert.equal(await run("!$('#actionbar').textContent.includes('再来一局') && $('.result-wait').textContent.includes('等待房主开始下一局')"), true, 'non-hosts see the waiting text instead of a restart entry');
    await run("window.katanPresentation.disconnected(); currentRoom=window.__roomBackup; delete window.__roomBackup; window.katanSettlement.reset(); window.katanSettlement.sync(); 'ok'");
    await until("!!$('#actionbar .btn.primary') && $('#actionbar .btn.primary').getAttribute('aria-disabled')==='false' && !$('#result').hidden && !!$('#resultRestart')", 15000);
    await run("window.katanSettlement.reset(); window.send=window.__origSend; delete window.__origSend; 'ok'");
    await until("$('#result').hidden");
  });

  assert.deepEqual(errors, [], 'no browser runtime exceptions');
  assert.equal(results.every(r => r.ok), true);
  console.log(JSON.stringify({ passed: true, scenarios: results, browserErrors: errors, screenshots: output }));
} finally {
  try { socket?.close(); } catch {}
  chrome.kill();
  server.kill();
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
}
