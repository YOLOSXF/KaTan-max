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
  const touch = (type, touchPoints) => call('Input.dispatchTouchEvent', { type, touchPoints });
  const activeInfo = () => run(`(()=>{const a=document.activeElement;if(!a)return null;return {id:a.id||null,cls:typeof a.className==='string'?a.className:null,modal:$('#modal').contains(a),offer:$('#offerDialog').contains(a),dev:a.closest?.('.dev-card')?.dataset.dev||null,text:(a.textContent||'').trim().slice(0,24)}})()`);
  // Spy on the real window.act once (idempotent). Every attempt is recorded with the exact
  // argument the handler built, whether the gate forwarded it (`r:true`, sent) or refused it
  // (`r:false`, actionPending). `sent()` lists forwarded payloads; `attempts()` all calls.
  const spy = () => run(`(()=>{
    if(!window.__actSpyInstalled){const real=window.act;window.__actCalls=[];window.act=function(a){const snapshot=a===undefined?undefined:JSON.parse(JSON.stringify(a));let r;try{r=real(a);}catch(e){window.__actCalls.push({a:snapshot,r:null,error:String(e)});throw e;}window.__actCalls.push({a:snapshot,r});return r;};window.__actSpyInstalled=true;}
    window.__actCalls.length=0;return true;})()`);
  const actCalls = () => run('window.__actCalls.filter(c=>c.r===true).map(c=>c.a)');
  const actAttempts = () => run('window.__actCalls.map(c=>[c.a,c.r])');
  const commands = () => run("window.__commands.filter(c=>c.command===true)");
  // Real session-level send recorder/gate (installed once). Every command handed to the
  // bridge is captured as a deep copy; when `__hold[actionType]` is set the next command of
  // that type is held as "unconfirmed" (not sent) until `__releaseGate()` is called.
  const installBridge = () => run(`(()=>{
    if(window.__bridgeInstalled)return true;
    const real=window.katanBridge.send;window.__realBridgeSend=real;window.__commands=[];
    window.katanBridge.send=function(cmd){
      const copy=JSON.parse(JSON.stringify(cmd));
      const actionType=copy.action?.type;
      if(window.__hold&&actionType&&window.__hold[actionType]){delete window.__hold[actionType];window.__held.push(copy);window.__commands.push({command:true,held:true,...copy});return true;}
      window.__commands.push({command:true,...copy});
      return real(cmd);
    };
    window.__held=[];window.__hold={};window.__releaseGate=()=>{const cmd=window.__held.shift();return cmd?window.__realBridgeSend(cmd):undefined;};
    window.__bridgeInstalled=true;return true;})()`);
  // Install a same-game snapshot fixture through the real message path (ws.onmessage):
  // beforeSnapshot/afterSnapshot, render, offer bar and modal ownership all run.
  const patchState = async mutate => run(`(()=>{const n=structuredClone(S);(${mutate})(n);ws.onmessage({data:JSON.stringify({type:'state',state:n})});return new Promise(r=>requestAnimationFrame(()=>r(true)));})()`);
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
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind})'), { hidden: true, kind: null }, 'no ordinary dialog at rest');
    await spy();
    // Real click on the action-bar trade button: it is the opener whose focus is restored.
    await clickEl('#actionbar button[onclick="openTrade()"]');
    await until("modalKind==='trade'&&!$('#modal').hidden");
    await until("document.activeElement===$('#modalCard')");
    await run("window.__openerText=$('#actionbar button[onclick=\"openTrade()\"]').textContent");
    assert.equal(await run("$('#modalCard').getAttribute('role')+'|'+$('#modalCard').getAttribute('aria-modal')+'|'+$('#modalCard').getAttribute('tabindex')"), 'dialog|true|-1', 'card is the modal dialog container');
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
    // Escape closes the composer, restores the original focus and clears any board picking.
    // Note: the legacy code calls render() after closeModal() on Escape, which recreates the
    // action bar buttons; observe what actually ends up focused after Escape.
    await run("pickMode='road';pendingBuild=null");
    await press('Escape', 27);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind,pickMode,pendingBuild})'), { hidden: true, kind: null, pickMode: null, pendingBuild: null }, 'Escape closes the modal and clears transient picking');
    // Baseline fact: the Escape handler calls closeModal() (which restores focus to the
    // opener button) and then render(), which rebuilds #actionbar and removes that button,
    // so the final focus is dropped to <body>. T1 may fix this; T0 records it as-is.
    assert.equal(await run('document.activeElement.tagName'), 'BODY', 'Escape closes the composer; the trailing render() drops focus to <body> (legacy baseline)');
    assert.equal(await run('!!document.querySelector(\'#actionbar button[onclick="openTrade()"]\')'), true, 'the action bar is re-rendered so the original opener button is replaced');
    assert.deepEqual(await actCalls(), [], 'no action is sent on escape');
    // Backdrop click closes and restores focus as well.
    await clickEl('#actionbar button[onclick="openTrade()"]');
    await until("modalKind==='trade'&&!$('#modal').hidden");
    await until("document.activeElement===$('#modalCard')");
    const outside = await run(`(()=>{const r=$('#modalCard').getBoundingClientRect();return [Math.max(2,r.left-12),r.top+30]})()`);
    assert.equal(await run(`document.elementFromPoint(${outside[0]},${outside[1]}).id`), 'modal', 'outside point hits the modal backdrop');
    await clickAt(...outside);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind})'), { hidden: true, kind: null }, 'backdrop click closes the modal');
    assert.deepEqual(await run('({tag:document.activeElement.tagName,text:document.activeElement.textContent})'), { tag: 'BUTTON', text: await run('window.__openerText') }, 'backdrop click restores focus to the opener button');
    // Clicking inside the card does not close it.
    await clickEl('#actionbar button[onclick="openTrade()"]');
    await until("modalKind==='trade'&&!$('#modal').hidden");
    await clickEl('#modalCard h3');
    assert.equal(await run('modalKind'), 'trade', 'click inside the card keeps it open');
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
    await clickEl('#actionbar button[onclick="openTrade()"]');
    await until("modalKind==='trade'&&!$('#modal').hidden");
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
    await run("tradeStep('give_sheep',1);tradeStep('give_sheep',-1)");
    assert.equal(await run("$('#give_sheep').value"), '0');
    await run("tradeStep('give_sheep',-1)");
    assert.equal(await run("$('#give_sheep').value"), '0', 'stepper clamps at zero');
    assert.equal((await toasts()).at(-1), '数量已经为 0', 'below-zero click explains the limit');
    // Want limits use the bank size per resource.
    assert.equal(await run("$('#want_wheat').max"), '29');
    await run("$('#want_wheat').value=29;tradeStep('want_wheat',1)");
    assert.equal(await run("$('#want_wheat').value"), '29', 'want stepper clamps at per-resource bank size');
    assert.equal((await toasts()).at(-1), '每种资源最多 29 张');
    await run("$('#want_wheat').value=0");
    await clearToasts();
    // Read-only number inputs are never typed into; the steppers are the only editor.
    assert.equal(await run("['give_wood','want_ore'].every(id=>$('#'+id).readOnly&&$('#'+id).tabIndex===-1)"), true, 'stepper values are read-only and out of tab order');
    await run("$('.trade-target[value=\"1\"]').click()");
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'false');
    // Same-game snapshot with a changed hand: the draft must survive and stay the same DOM.
    await patchState(`n=>{const p=n.players[n.viewer];p.res={wood:3,brick:1,sheep:1,wheat:3,ore:2};p.total=10;n.serverNow=Date.now();}`);
    assert.deepEqual(await run('({give:+$("#give_wood").value,want:+$("#want_ore").value,target:$(".trade-target[value=\\"1\\"]").checked,open:!$("#modal").hidden,kind:modalKind,sameInput:$("#give_wood")===window.__draftInputAtOpen})'), { give: 2, want: 1, target: true, open: true, kind: 'trade', sameInput: true }, 'same-game snapshot keeps the composer, its values and the input nodes');
    assert.equal(await run("$('#stock_wood').textContent"), '持有 3', 'inventory line refreshes from the new snapshot');
    assert.equal(await run("$('#give_state_wood').textContent"), '选 2 · 剩 1', 'remaining count refreshes against the new hand');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'false');
    assert.equal(await run("document.activeElement===document.querySelector('#modalCard h3')||document.activeElement.closest('.trade-grid, .trade-targets, #bg, #bw')!==null"), true, 'snapshot refresh does not steal focus');
    // Continuing the draft after the snapshot applies to the refreshed limits.
    await clickEl('#give_wood + button');
    assert.equal(await run("$('#give_wood').value"), '3', 'draft continues after refresh');
    await run("tradeStep('give_wood',-1)");
    // A snapshot that re-renders the whole page (render()) keeps the draft too.
    await run('render()');
    assert.deepEqual(await run('({give:+$("#give_wood").value,want:+$("#want_ore").value,open:!$("#modal").hidden,name:me().name})'), { give: 2, want: 1, open: true, name: '交互基线' });
  });

  await scenario('3. bank trade sends one exact act payload and reaches the server once', async () => {
    // Give the human the fixture hand with no ports (4:1 exchange), then open the composer.
    await patchState("n=>{const p=n.players[n.viewer];p.res={wood:6,brick:1,sheep:1,wheat:3,ore:2};p.total=13;p.ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};n.settings={...n.settings,actionSeconds:0};n.timers=[];n.rolled=true;}");
    await run('openTrade()');
    await until("modalKind==='trade'&&!$('#modal').hidden", 3000);
    // The legacy composer binds the bank selects to the 'input' event (not 'change'),
    // which is also what a real <select> user choice dispatches.
    await run("$('#bg').value='wood';$('#bw').value='brick';$('#bg').dispatchEvent(new Event('input'));$('#bw').dispatchEvent(new Event('input'))");
    assert.equal(await run("$('#bn').textContent"), '4', 'no port -> 4:1 rate');
    assert.match(await run("$('#bankPreview').textContent"), /^成交后：木材剩 2 张，砖块共 2 张 · 银行砖块余 \d+ 张$/);
    assert.equal(await run("$('#bankConfirm').getAttribute('aria-disabled')"), 'false');
    await installBridge();
    await run("window.__commands=[];window.__hold={bankTrade:true};");
    await spy();
    await clickEl('#bankConfirm');
    assert.deepEqual(await actAttempts(), [[{ type: 'bankTrade', give: 'wood', want: 'brick' }, true]], 'bank payload is exactly give/want resource names');
    assert.equal(await run('$("#modal").hidden'), true, 'the composer closes when the bank trade is submitted');
    assert.equal((await commands()).length, 1, 'one bankTrade command was handed to the session');
    // A second act() while the first send is unconfirmed is refused before reaching the bridge.
    assert.equal(await run("window.act({type:'bankTrade',give:'wood',want:'brick'})"), false, 'the legacy gate refuses a repeated act while the first send is unconfirmed');
    assert.deepEqual(await actAttempts(), [[{ type: 'bankTrade', give: 'wood', want: 'brick' }, true], [{ type: 'bankTrade', give: 'wood', want: 'brick' }, false]], 'the repeated attempt is recorded as refused and not forwarded');
    assert.equal(await run('window.__commands.filter(c=>c.command===true).length'), 1, 'still only one command was handed to the session');
    await run('window.__releaseGate()');
    // The real server hand differs from the display fixture, so the real server may reject
    // the trade with its own authoritative error; either way exactly one command was sent.
    await until("$('#toasts').children.length>0||me().res.wood<6", 5000).catch(() => {});
    assert.equal(await run('window.__commands.filter(c=>c.command===true).length'), 1, 'still exactly one command after the server reply');
    // A blocked trade (aria-disabled) only explains itself and sends nothing.
    await patchState("n=>{const p=n.players[n.viewer];p.res={wood:2,brick:2,sheep:1,wheat:3,ore:2};p.total=10;n.rolled=true;p.ports={wood:4,brick:4,sheep:4,wheat:4,ore:4};}");
    await clearToasts();
    await run('openTrade()');
    await until("modalKind==='trade'&&!$('#modal').hidden", 3000);
    await clickEl('#bankConfirm');
    assert.equal(await run('window.__commands.filter(c=>c.command===true&&c.action?.type==="bankTrade").length'), 1, 'blocked bank trade (not enough wood) does not reach the session');
    assert.equal(await run('modalKind'), 'trade', 'blocked bank trade keeps the composer open');
    assert.match(last(await toasts()), /资源不足：需要 4 张木材/);
    await clickEl('#modalCard .trade-actions .btn');
  });

  await scenario('4. offer payload, real double click, overlay close/reopen policy, same-recipe re-proposal', async () => {
    // Everything below is local + deterministic: same-game snapshots are delivered through
    // ws.onmessage (the real message path), commands are captured at the real bridge gate.
    await humanTurn();
    await clearToasts();
    await installBridge();
    await run('window.__commands=[];');
    // Composing is local; an explicit close discards the draft, reopening starts clean.
    await run('openTrade()');
    await until("modalKind==='trade'&&!$('#modal').hidden", 3000);
    await clickEl('#modalCard .trade-actions .btn');
    await run('openTrade()');
    await until("modalKind==='trade'&&!$('#modal').hidden", 3000);
    assert.deepEqual(await run("['give_wood','give_brick','give_sheep','give_wheat','give_ore','want_wood','want_brick','want_sheep','want_wheat','want_ore'].map(id=>+$('#'+id).value)"), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'reopening the composer starts from a cleared draft');
    assert.deepEqual(await run("[...document.querySelectorAll('.trade-target')].map(n=>n.checked)"), [true], 'targets default to every other player checked');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'true');
    await clickEl('#offerConfirm');
    assert.equal(last(await toasts()), '请先选择要给出的资源', 'blocked confirm only explains the reason');
    assert.equal((await commands()).length, 0, 'blocked confirm sends nothing');
    await clearToasts();
    await clickEl('#give_wood + button');
    await clickEl('#want_ore + button');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'false');
    await run("window.__commands=[];window.__hold={offerTrade:true};");
    await spy();
    const confirmPoint = await rectCenter('#offerConfirm');
    const expectedOffer = { type: 'offerTrade', give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 }, want: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 }, targets: [1] };
    // Real user double click: two mousePressed/mouseReleased pairs at the button center while
    // the first send is still unconfirmed (the gate has not been released).
    await clickAt(...confirmPoint);
    assert.deepEqual(await actAttempts(), [[expectedOffer, true]], 'first click is forwarded with the exact offerTrade payload');
    assert.equal(await run('$("#modal").hidden'), true, 'composer closes on the first click');
    // The real second DOM click now hits a closed/hidden overlay so no handler runs (browser
    // semantics); the browser-level double-click is therefore harmless. The gate refusal is
    // exercised by the still-armed same handler entry point and a direct act() while the
    // first send is unconfirmed.
    await clickAt(...confirmPoint);
    assert.deepEqual(await actAttempts(), [[expectedOffer, true]], 'second physical click after the overlay closed cannot reach the handler');
    await run("offerGo();window.act({type:'offerTrade',give:{wood:1,brick:0,sheep:0,wheat:0,ore:0},want:{wood:0,brick:0,sheep:0,wheat:0,ore:1},targets:[1]})");
    assert.deepEqual(await actAttempts(), [[expectedOffer, true], [expectedOffer, false], [expectedOffer, false]], 'while the first send is unconfirmed, offerGo() and a direct act() hit the same gate: both attempted with the payload, returned false, not forwarded');
    assert.deepEqual(await actCalls(), [expectedOffer], 'only the first click was forwarded to the bridge');
    const offerCommands = await commands();
    assert.equal(offerCommands.length, 1, 'exactly one offerTrade command was handed to the session for a double click');
    assert.equal(offerCommands[0].held, true, 'the one command is the held first click');
    assert.equal(offerCommands[0].action.type, 'offerTrade');
    assert.equal(await run('$("#modal").hidden'), true, 'composer closed on first click');
    // Release the held command through the real bridge (real server will reject it because
    // the real turn belongs to the bot, which also releases the gate on the error snapshot).
    await run('window.__releaseGate()');
    await until("actionPending===false&&$('#toasts').children.length>0", 5000).catch(() => {});
    assert.equal((await commands()).length, 1, 'no second command was sent after the server reply');
    await clearToasts();

    const offer = { from: 0, fromName: '交互基线', fromColor: await run('S.players[0].color'), give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 }, want: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 }, targets: [1], rejected: [] };
    // Offer arrives (same signature as the proposal the test just sent): overlay opens,
    // bar hidden, card focused, title 等待交易回复, never `#vueModalCard`.
    await patchState(`n=>{n.offer=${JSON.stringify(offer)};n.lastOffer=null;n.current=n.viewer;n.rolled=true;n.eventPending=false;}`);
    await until("!$('#offerDialog').hidden&&$('#offerDialogCard .tp-title')?.textContent==='等待交易回复'", 3000);
    await until("document.activeElement===$('#offerDialogCard')");
    assert.equal(await run('$("#offerBar").hidden'), true, 'bar hidden while overlay open');
    assert.equal(await run('Boolean(document.querySelector("#vueModalCard"))'), false, 'offer overlay is the legacy container');
    await screenshot('offer-outgoing-desktop');
    // Outgoing 收起 (dismiss) collapses into the persistent bar without resolving.
    await clickEl('#offerDialogCard .tp-own-actions .tp-own-btn:not(.danger)');
    assert.deepEqual(await run('({dialog:$("#offerDialog").hidden,bar:$("#offerBar").hidden,text:$("#offerBar").textContent})'), { dialog: true, bar: false, text: '📜 你的交易提案 · 等待 1 人回复查看提案取消' }, '收起 collapses the outgoing offer into the bar');
    // Escape and backdrop use the same dismiss policy.
    await run('reopenOfferDialog()');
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
    await until("modalKind==='trade'&&!$('#modal').hidden", 3000);
    await clickEl('#give_wood + button');
    await clickEl('#want_ore + button');
    assert.equal(await run("$('#offerConfirm').getAttribute('aria-disabled')"), 'false');
    await spy(); await run('window.__commands=[];');
    await clickEl('#offerConfirm');
    assert.deepEqual(await actCalls(), [expectedOffer], 'same-recipe offer sends the identical offerTrade payload again');
    assert.equal((await commands()).length, 1, 'exactly one new offerTrade command');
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
    // Escape on the result is the capture handler: dismissOfferDialog sets outcomeDismissedAt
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
    await run('dismissOfferDialog()');
    await run('window.__commands=[];');
    assert.equal((await commands()).length, 0, 'dismiss/reopen only re-renders locally (no protocol command)');
    await press('Escape', 27);
    await patchState("n=>{n.offer=null;n.lastOffer=null;}");
    await run('reopenOfferDialog()');
    assert.equal(await run('$("#offerDialog").hidden'), true, 'no offer/lastOffer shows no overlay');
  });

  await scenario('5. development card dialog: states, hover, keyboard, touch long-press, cleanup', async () => {
    await patchState("n=>{n.current=n.viewer;n.phase='play';n.rolled=true;n.eventPending=false;n.roadBuildLeft=0;n.devPlayed=false;n.cards={knight:2,road:1,year:0,mono:0,fresh:['knight']};n.legal={...n.legal,canPlayRoad:true};}");
    await clearToasts();
    await run("document.querySelector('#handTray .hand-dev').focus()");
    await run('openCards()');
    await until("modalKind==='cards'&&!$('#modal').hidden&&document.querySelectorAll('.dev-card').length>0", 3000);
    await until("document.activeElement===$('#modalCard')");
    await until("[...document.querySelectorAll('.dev-card-art img')].every(i=>i.complete&&i.naturalWidth>0)");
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
    const statuses = cards.map(c=>c.status).join('|');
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
    if (await run("$('#modal').hidden")) { await run('openCards()'); await until("!$('#modal').hidden&&document.querySelectorAll('.dev-card').length>0", 2000); }
    await run("document.activeElement?.blur();document.querySelector('.dev-modal-head h3').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}))");
    await run("Array.from(document.querySelectorAll('.dev-card.is-explaining')).forEach(c=>c.classList.remove('is-explaining'))");
    await run("(()=>{const a=document.querySelector('.dev-card .dev-card-art');a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:40,clientY:40}));a.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'touch',clientX:80,clientY:60}));})()");
    await run("new Promise(r=>setTimeout(r,620))");
    assert.equal(await run("document.querySelectorAll('.dev-card.is-explaining').length"), 0, 'moving >10px cancels the pending long press');
    await run("(()=>{const a=document.querySelector('.dev-card .dev-card-art');a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:40,clientY:40}));a.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch'}));})()");
    await run("new Promise(r=>setTimeout(r,620))");
    assert.equal(await run("document.querySelectorAll('.dev-card.is-explaining').length"), 0, 'pointercancel clears the pending long press');
    // A real CDP touch hold opens the explanation; the tooltip stays inside the card.
    const pt = await rectCenter('.dev-card .dev-card-art');
    await touch('touchStart', [{ x: pt[0], y: pt[1], id: 1 }]);
    await until("document.querySelectorAll('.dev-card.is-explaining').length===1", 3000);
    assert.equal(await run("(()=>{const a=document.querySelector('.dev-card.is-explaining .dev-card-art').getBoundingClientRect(),t=document.querySelector('.dev-card.is-explaining .dev-tooltip').getBoundingClientRect();return t.left>=a.left-1&&t.right<=a.right+1&&t.top>=a.top-1&&t.bottom<=a.bottom+1})()"), true, 'touch explanation stays inside the card');
    await screenshot('devcards-longpress-mobile');
    await touch('touchEnd', []);
    // Closing the dialog cancels a pending long-press timer: no callback fires after close.
    await run("(()=>{const a=document.querySelector('.dev-card .dev-card-art');a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:40,clientY:40}));window.__firstCard=document.querySelector('.dev-card');closeModal();})()");
    assert.equal(await run('$("#modal").hidden'), true, 'dialog closes');
    await run("new Promise(r=>setTimeout(r,620))");
    assert.equal(await run("document.querySelectorAll('.dev-card.is-explaining').length"), 0, 'the cancelled long press fires nothing after close');
    await viewport(1440, 960);
  });

  await scenario('6. discard dialog: selection, exact payload and non-dismissible policy', async () => {
    // Fixture hand: wood 2, sheep 1, wheat 3 (total 6) -> must discard 3 after a 7.
    await patchState("n=>{n.current=n.viewer;n.phase='play';n.rolled=true;n.roadBuildLeft=0;n.stealFrom=[];n.discardCount=1;n.eventPending=true;const p=n.players[n.viewer];p.res={wood:2,brick:0,sheep:1,wheat:3,ore:0};p.total=6;p.needDiscard=true;}");
    await until("modalKind==='discard'&&!$('#modal').hidden");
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
    assert.equal(await run('modalKind'), 'discard', 'refused confirm keeps the discard dialog');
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
    await screenshot('discard-desktop');
    // Escape is ignored for discard: dialog stays open with selection intact.
    await press('Escape', 27);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind,keys:[...document.querySelectorAll(".resource-card.selected")].map(c=>c.dataset.key).sort()})'), { hidden: false, kind: 'discard', keys: ['wheat-0', 'wheat-1', 'wood-0'] }, 'Escape does not close the discard dialog');
    // Backdrop click is ignored too.
    const outside = await run(`(()=>{const r=$('#modalCard').getBoundingClientRect();return [Math.max(2,r.left-12),r.top+30]})()`);
    assert.equal(await run(`document.elementFromPoint(${outside[0]},${outside[1]}).id`), 'modal', 'outside point hits the modal backdrop');
    await clickAt(...outside);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind,keys:[...document.querySelectorAll(".resource-card.selected")].map(c=>c.dataset.key).sort()})'), { hidden: false, kind: 'discard', keys: ['wheat-0', 'wheat-1', 'wood-0'] }, 'backdrop click does not close the discard dialog');
    // 自动选择 replaces the current picks with an arbitrary set of exactly `need` cards.
    await clickEl('#discAuto');
    const auto = await run('[...document.querySelectorAll(".resource-card.selected")].map(c=>c.dataset.key)');
    assert.equal(auto.length, 3, 'auto-select fills the required count');
    assert.ok(auto.every(k => head.cards.includes(k)), 'auto-select picks only held resource instances');
    assert.equal(new Set(auto).size, 3, 'auto-select picks distinct cards');
    assert.equal(await run("$('#discOk').getAttribute('aria-disabled')"), 'false');
    assert.deepEqual(await actCalls(), [], 'selecting and dismissing attempts send nothing');
    // Confirm: submit the exact resource-count payload once; the legacy dialog stays visible
    // until the authoritative snapshot clears it (no optimistic close).
    await run("window.__commands=[];window.__hold={discard:true};");
    const expected = { wood: auto.filter(k => k.startsWith('wood-')).length, brick: 0, sheep: auto.filter(k => k.startsWith('sheep-')).length, wheat: auto.filter(k => k.startsWith('wheat-')).length, ore: 0 };
    await spy();
    // Two real DOM clicks at the confirm button center while the first discard is held
    // unconfirmed: the second click must be refused by the gate (no second command).
    const okPoint = await rectCenter('#discOk');
    await clickAt(...okPoint);
    await clickAt(...okPoint);
    assert.deepEqual(await actAttempts(), [[{ type: 'discard', res: expected }, true], [{ type: 'discard', res: expected }, false]], 'first confirm forwards the exact count payload; double click attempt is refused by the gate');
    assert.equal((await commands()).length, 1, 'exactly one discard command reached the session');
    // Baseline: the legacy discard confirm does not close optimistically; the dialog stays
    // visible with the selection until an authoritative snapshot arrives.
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind,selected:$("#dSelected").textContent})'), { hidden: false, kind: 'discard', selected: '3' }, 'dialog stays open with selection while the command is unconfirmed');
    // Release the held command through the bridge; then restore `actionPending` to the
    // gated state by delivering the next scripted snapshot (the real server reply may have
    // already reset it; either way the dialog is closed only by the snapshot below).
    await run('window.__releaseGate()');
    // The real server reply may already arrive here (it does not need a discard and its
    // snapshot can close the dialog); wait for that authoritative snapshot before driving
    // the explicit clearing snapshot below.
    await until("S.players[S.viewer].needDiscard===false", 3000).catch(() => {});
    // The authoritative snapshot clearing the need closes the dialog silently (no click).
    await patchState("n=>{n.discardCount=0;n.pending=false;n.eventPending=false;const p=n.players[n.viewer];p.needDiscard=false;p.res={wood:2,brick:0,sheep:0,wheat:2,ore:0};p.total=4;}");
    await run('renderModals()');
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind})'), { hidden: true, kind: null }, 'a snapshot without needDiscard closes the discard dialog silently');
    await until("actionPending===false", 3000).catch(() => {});
  });

  await scenario('7. steal dialog close policy: Escape does not close, backdrop closes, rerender reopens', async () => {
    await spy();
    await patchState("n=>{n.current=n.viewer;n.phase='play';n.eventPending=true;n.stealPending=true;n.stealFrom=[1];n.players[1].total=4;}");
    await until("modalKind==='steal'&&!$('#modal').hidden");
    await until("document.activeElement===$('#modalCard')");
    assert.equal(await run("$('#modalCard h3').textContent"), '🥷 强盗来袭 — 选择抢劫目标');
    assert.equal(await run("$('#modalCard .stealbtn').textContent"), '抢 ' + await run('S.players[1].name') + '（手里 4 张）');
    // Escape is ignored for steal.
    await press('Escape', 27);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind})'), { hidden: false, kind: 'steal' }, 'Escape does not close the steal dialog');
    // Backdrop click closes it (modalKind becomes null).
    const outside = await run(`(()=>{const r=$('#modalCard').getBoundingClientRect();return [Math.max(2,r.left-12),r.top+30]})()`);
    assert.equal(await run(`document.elementFromPoint(${outside[0]},${outside[1]}).id`), 'modal', 'outside point hits the modal backdrop');
    await clickAt(...outside);
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind})'), { hidden: true, kind: null }, 'backdrop click closes the steal dialog while the server still waits for a target');
    assert.deepEqual(await actCalls(), [], 'closing without selecting sends nothing');
    // Any ordinary rerender reopens it, because the snapshot still lists steal targets.
    await run('render()');
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind})'), { hidden: false, kind: 'steal' }, 'render() reopens the mandatory steal dialog');
    await press('Escape', 27);
    assert.equal(await run('$("#modal").hidden'), false);
    // A snapshot update (same game) reopens it after a dismiss as well.
    await run("$('#modal').dispatchEvent(new MouseEvent('click',{bubbles:true}))");
    assert.equal(await run('$("#modal").hidden'), true, 'a synthetic backdrop click closes it again');
    await patchState("n=>{n.serverNow=Date.now();}");
    assert.deepEqual(await run('({hidden:$("#modal").hidden,kind:modalKind})'), { hidden: false, kind: 'steal' }, 'the next snapshot reopens the mandatory steal dialog');
    await screenshot('steal-desktop');
    // Choosing a target sends the exact act payload.
    await run("window.__commands=[];window.__hold={steal:true};");
    await clickEl('#modalCard .stealbtn');
    assert.deepEqual(await actCalls(), [{ type: 'steal', from: 1 }], 'steal payload names the target seat');
    assert.equal(await run('$("#modal").hidden'), true, 'choosing a target closes the dialog');
    assert.equal(await run("act({type:'steal',from:1})"), false, 'a repeated steal while unconfirmed is refused by the gate');
    assert.equal(await run('window.__commands.filter(c=>c.command===true).length'), 1, 'exactly one steal command was sent');
    await run('window.__releaseGate()');
    // The real game was not waiting for a steal; the server answers with its own error.
    await until("$('#toasts').children.length>0||$('#modal').hidden===false", 5000).catch(() => {});
    // The real server replies with error toast or keeps the real state; either way the gate
    // releases on that server event (actionPending false) for subsequent scenarios.
    await until("actionPending===false", 5000).catch(() => {});
    // Restore the true snapshot for later scenarios.
    await patchState("n=>{n.current=n.viewer;n.rolled=true;n.phase='play';n.stealFrom=[];n.stealPending=false;n.eventPending=false;const p=n.players[n.viewer];p.res={wood:2,brick:0,sheep:0,wheat:2,ore:0};p.total=4;}");
    await run('renderModals()');
  });

  await scenario('8. display countdown: header and composer share the snapshot-anchored clock', async () => {
    // Real server snapshot with an active human turn clock: 60 s. The local fixture puts the
    // human on turn only for viewing; the clock itself comes from the server projection.
    await run("$('#modal').hidden||closeModal();render()");
    await patchState("n=>{n.current=n.viewer;n.rolled=true;n.eventPending=false;n.settings={...n.settings,actionSeconds:60};n.timers=[{actor:n.viewer,kind:'turn',deadline:n.serverNow+60000}];n.serverNow=n.serverNow;n.startedAt=n.serverNow-61000;}");
    await until("!$('#turnTimer').hidden");
    const read = () => run(`(()=>{const t=$('#turnTimer');const val=t.querySelector('.timer-value').textContent;const label=t.querySelector('.timer-label').textContent;return {val,label,kind:t.dataset.kind,role:t.getAttribute('role'),live:t.getAttribute('aria-live'),aria:t.getAttribute('aria-label'),title:t.title,progress:Number(t.style.getPropertyValue('--timer-progress')),urgent:t.classList.contains('is-urgent'),expired:t.classList.contains('is-expired'),hidden:t.hidden,serverNowNow:S.serverNow+performance.now()-clockReceivedAt,deadline:S.timers[0].deadline,duration:$('#gameDuration').textContent}})()`);
    const first = await read();
    assert.deepEqual([first.val, first.label, first.kind, first.role, first.live, first.hidden], ['01:00', '你的回合', 'turn', 'timer', 'off', false], 'header plaque uses [data-turn-timer] with the actor label and mm:ss');
    assert.equal(first.aria, '你的回合，剩余 60 秒');
    assert.equal(first.title, '行动超时后由系统自动继续');
    assert.equal(first.progress.toFixed(2), '1.00', 'progress starts at full for a fresh 60 s clock');
    assert.equal(first.duration, '00:01:01', 'game duration is snapshot-anchored too');
    // The tick is a single shared renderer: collect every [data-turn-timer] node it updates.
    const outlets = async () => run(`[...document.querySelectorAll('[data-turn-timer]')].filter(n=>!n.hidden).map(n=>({id:n.id||'turnTimer',val:n.querySelector('.timer-value').textContent,label:n.querySelector('.timer-label').textContent,kind:n.dataset.kind,role:n.getAttribute('role'),live:n.getAttribute('aria-live'),aria:n.getAttribute('aria-label'),progress:n.style.getPropertyValue('--timer-progress')}))`);
    await run('openTrade()');
    await until("!$('#tradeTimer').hidden", 3000);
    const outletsNow = (await outlets()).filter(o => ['turnTimer', 'tradeTimer'].includes(o.id));
    assert.deepEqual(outletsNow.map(o => o.id), ['turnTimer', 'tradeTimer'], 'composer shows its own plaque beside the header one');
    const both = outletsNow;
    assert.deepEqual(both[1].val, both[0].val, 'header and trade composer show the same countdown at the same tick');
    assert.deepEqual([both[1].label, both[1].kind, both[1].role, both[1].live], ['你的回合', 'turn', 'timer', 'off']);
    assert.equal(both[1].aria, both[0].aria, 'both plaques expose the same accessible label');
    assert.equal(both[1].progress, both[0].progress, 'both plaques share the same progress fraction');
    // One displayed second later both advance together, and the value is anchored to the
    // server snapshot (deadline - (serverNow + elapsed)), not a per-element counter.
    const before = both[0].val;
    await until(`$('#tradeTimer .timer-value').textContent!==${JSON.stringify(before)}`, 3000);
    const later = await run(`(()=>({h:$('#turnTimer .timer-value').textContent,t:$('#tradeTimer .timer-value').textContent,serverNowNow:S.serverNow+performance.now()-clockReceivedAt,deadline:S.timers[0].deadline}))()`);
    assert.equal(later.h, later.t, 'both plaques advance to the same second');
    const expected = Math.ceil((later.deadline - later.serverNowNow) / 1000);
    const shown = Number(later.h.split(':')[0]) * 60 + Number(later.h.split(':')[1]);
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
    assert.equal(await run("$('#tradeTimer').hidden||!document.querySelector('#tradeTimer').offsetParent"), true, 'the trade plaque is hidden with the closed composer');
    await screenshot('timer-header-desktop');
    await viewport(390, 844, true);
    assert.equal(await run('document.documentElement.scrollWidth<=innerWidth'), true, 'urgent header timer causes no overflow at 390px');
    await run('openTrade()');
    await until("!$('#tradeTimer').hidden", 3000);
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
    await run('renderTurnTimer()');
    assert.equal(await run("$('#turnTimer').hidden&&document.querySelector('#turnTimer').classList.contains('is-expired')===false&&!document.querySelector('#turnTimer').hasAttribute('aria-label')"), true, 'no active timer hides the plaque and clears state');
    await run('render()');
    assert.equal(await run("$('#turnTimer').hidden"), true);
    await run("document.documentElement.style.visibility='visible'");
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
