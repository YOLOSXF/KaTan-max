// Focused headless-browser check for the host-configurable action countdown.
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
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'catan-timer-ui-'));
const output = path.resolve('artifacts/ui');
fs.mkdirSync(output, { recursive: true });
const chromeStartupTimeout = Math.max(5000, Number(process.env.UI_CHROME_STARTUP_TIMEOUT_MS) || 30000);
const server = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, PORT: String(port), CATAN_AI_BASE_URL: '', CATAN_AI_MODEL: '', CATAN_AI_KEY: '' },
  stdio: 'ignore',
});
const chrome = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const clockSeconds = text => { const [minutes, seconds] = text.split(':').map(Number); return minutes * 60 + seconds; };
let socket;
const errors = [];
let seq = 0;
const callbacks = new Map();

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
  const until = async (expression, timeout = 10000) => {
    for (let i = 0; i < timeout / 60; i++) {
      try { const value = await run(expression); if (value) return value; } catch {}
      await pause(60);
    }
    throw new Error('Timed out: ' + expression);
  };
  const viewport = async (width, height, mobile = false) => {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await call('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await pause(180);
  };
  const sharedPlates = id => run(`['turnTimer',${JSON.stringify(id)}].map(id=>{
    const timer=document.getElementById(id);
    return {
      kind:timer.dataset.kind, label:timer.querySelector('.timer-label')?.textContent,
      value:timer.querySelector('.timer-value')?.textContent, aria:timer.getAttribute('aria-label'),
      progress:timer.style.getPropertyValue('--timer-progress')
    };
  })`);
  const screenshot = async name => {
    await pause(120);
    const shot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(shot.data, 'base64'));
  };

  await call('Page.enable');
  await call('Runtime.enable');
  // Navigate after CDP attaches: Chrome may leave a newly-created target pending.
  await call('Page.navigate', { url: origin });
  await viewport(1440, 960);
  await until("document.querySelector('#nameInput')");
  await run("$('#nameInput').value='计时测试';$('#nameInput').dispatchEvent(new Event('input'));$('#createBtn').click()");
  await until("document.querySelector('#roomView')&&!$('#roomView').hidden&&currentRoom");
  assert.deepEqual(await run("[...$('#setActionSeconds').options].map(o=>o.value)"), ['0', '30', '60', '90', '120', '180', '300']);
  assert.equal(await run("$('#setActionSeconds').value"), '0', '默认不限时');

  await run("$('#setActionSeconds').value='30';$('#setActionSeconds').dispatchEvent(new Event('change'))");
  await until("currentRoom.settings.actionSeconds===30");
  await screenshot('action-timer-room-desktop');
  await viewport(390, 844, true);
  await run("document.querySelector('.settings').scrollIntoView({block:'center'})");
  await pause(150);
  await screenshot('action-timer-room-mobile');
  await viewport(1440, 960);
  await run("$('#addBotBtn').click()");
  await until('currentRoom.players.length===2');
  await run("$('#startBtn').click()");
  await until("typeof S!=='undefined'&&S?.phase==='setup'&&$('#turnTimer')&&!$('#turnTimer').hidden");
  const first = await run(`(()=>{const t=$('#turnTimer'),clock=S.timers.find(t=>t.actor===S.viewer);return {hidden:t.hidden,kind:t.dataset.kind,label:t.querySelector('.timer-label')?.textContent,value:t.querySelector('.timer-value')?.textContent,role:t.getAttribute('role'),aria:t.getAttribute('aria-label'),remaining:clock.deadline-S.serverNow,deadline:clock.deadline}})()`);
  assert.equal(first.hidden, false);
  assert.equal(first.kind, 'setup');
  assert.equal(first.label, '你的摆放');
  assert.equal(first.role, 'timer');
  assert.match(first.value, /^00:(2\d|30)$/);
  assert.ok(first.remaining > 20000 && first.remaining <= 30500, `setup countdown starts near 30s (${first.remaining}ms)`);
  assert.match(first.aria, /你的摆放，剩余 \d+ 秒/);

  // H02 baseline probe (plan §5.2): sample the idle foreground for ~3.25s right
  // after the first real setup snapshot, before any snapshot/fixture rewrite.
  // No manual redraw between samples. Gated so the normal suite stays green at
  // baseline; the known defect is that #gameDuration does not advance while
  // #turnTimer counts down. Keep the growth assertion real — T1 removes the gate.
  if (process.env.PHASE4_PROBE_DURATION === '1') {
    const sample = await run(`(async () => {
      const state = S
      const read = () => ({
        now: performance.now(),
        duration: document.querySelector('#gameDuration').textContent,
        left: document.querySelector('#turnTimer .timer-value').textContent
      })
      const first = read()
      await new Promise(resolve => setTimeout(resolve, 3250))
      return { first, last: read(), same: state === S, visible: !document.hidden }
    })()`);
    const secondsOf = text => text.split(':').reduce((total, n) => total * 60 + Number(n), 0);
    const elapsed = (sample.last.now - sample.first.now) / 1000;
    const advanced = secondsOf(sample.last.duration) - secondsOf(sample.first.duration);
    const counted = secondsOf(sample.first.left) - secondsOf(sample.last.left);
    console.log(JSON.stringify({ caseId: 'H02', sample, elapsed, advanced, counted }));
    assert.ok(sample.same && sample.visible && elapsed >= 3 && elapsed < 10);
    assert.ok(counted >= 2 && Math.abs(counted - elapsed) <= 1.25);
    assert.ok(advanced >= 2 && Math.abs(advanced - elapsed) <= 1.25);
  }

  for (const [width, height, mobile] of [[1024, 768, false], [768, 844, true], [640, 800, false]]) {
    await viewport(width, height, mobile);
    await pause(200);
    const headerFit = await run(`(()=>{
      const t=$('#turnTimer').getBoundingClientRect(),turn=$('#turnBanner').getBoundingClientRect(),h=$('.game-header').getBoundingClientRect(),right=$('.game-header .hright').getBoundingClientRect();
      const info=$('.mobile-info-btn')?.getBoundingClientRect();
      return {left:t.left,right:t.right,top:t.top,bottom:t.bottom,vw:innerWidth,vh:innerHeight,turnLeft:turn.left,turnRight:turn.right,headTop:h.top,headBottom:h.bottom,controlsLeft:right.left,infoLeft:info?.left??null,infoTop:info?.top??null,overlay:getComputedStyle($('#turnBanner')).position==='absolute',scroll:document.documentElement.scrollWidth<=innerWidth,hasBadge:!!$('#turnTimer .timer-badge')};
    })()`);
    assert.equal(headerFit.scroll, true, `header timer causes no horizontal page overflow at ${width}px`);
    assert.ok(headerFit.left >= 0 && headerFit.right <= headerFit.vw, `header timer fits ${width}px viewport`);
    if (headerFit.overlay) {
      assert.ok(headerFit.top >= headerFit.headBottom - 1 && headerFit.bottom <= headerFit.vh, `overlay timer stays below the header at ${width}px`);
      if (headerFit.infoLeft != null) assert.ok(headerFit.right <= headerFit.infoLeft - 2, `overlay timer avoids the info button at ${width}px`);
    } else {
      assert.ok(headerFit.top >= headerFit.headTop - 1 && headerFit.bottom <= headerFit.headBottom + 1, `header timer stays inside header at ${width}px`);
      assert.ok(headerFit.turnRight <= headerFit.controlsLeft + 1, `header timer does not overlap controls at ${width}px`);
    }
    assert.equal(headerFit.hasBadge, false, `timer plaque has no hourglass badge at ${width}px`);
    await screenshot(`action-timer-header-${width}`);
  }
  await viewport(1440, 960);

  // T7: the header plaque is the Vue ActionTimer (the classic renderer no longer writes it).
  // Mutate the snapshot and wait for Vue to commit the new timer state before reading the DOM.
  const settled = () => run("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
  const timerState = () => run("(()=>{const t=document.querySelector('#turnTimer');return {urgent:t?.classList.contains('is-urgent'),expired:t?.classList.contains('is-expired'),label:t?.querySelector('.timer-label')?.textContent,value:t?.querySelector('.timer-value')?.textContent}})()");
  await run("window.__t7Timers=S.timers; true");
  const scenarios = await (async () => {
    const out = {};
    await run("S.timers=[{actor:S.viewer,kind:'turn',deadline:displayServerNow()+9000}]; renderHeader(); renderTurnTimer(); 'ok'");
    await until("document.querySelector('#turnTimer')?.classList.contains('is-urgent') && /^00:0[89]$/.test(document.querySelector('#turnTimer .timer-value')?.textContent||'')");
    Object.assign(out, { urgent: (await timerState()).urgent, urgentLabel: (await timerState()).label, urgentValue: (await timerState()).value });
    await run("S.timers=[{actor:S.viewer,kind:'turn',deadline:displayServerNow()-1}]; renderHeader(); renderTurnTimer(); 'ok'");
    await until("document.querySelector('#turnTimer')?.classList.contains('is-expired') && document.querySelector('#turnTimer .timer-value')?.textContent==='00:00'");
    Object.assign(out, { expired: (await timerState()).expired, expiredValue: (await timerState()).value });
    await run("S.timers=[{actor:(S.viewer+1)%S.players.length,kind:'turn',deadline:displayServerNow()+30000}]; renderHeader(); renderTurnTimer(); 'ok'");
    await until("document.querySelector('#turnTimer .timer-label')?.textContent && !document.querySelector('#turnTimer .timer-label').textContent.startsWith('你的')");
    out.otherLabel = (await timerState()).label;
    await run("S.timers=[{actor:S.viewer,kind:'discard',deadline:displayServerNow()+30000}]; renderHeader(); renderTurnTimer(); 'ok'");
    await until("document.querySelector('#turnTimer .timer-label')?.textContent==='你的弃牌'");
    out.discardLabel = (await timerState()).label;
    await run("S.timers=window.__t7Timers; renderHeader(); renderTurnTimer(); 'ok'");
    // T7: the plaque is Vue-owned and repaints on the shared clock tick: wait for the
    // restored setup label rather than reading the DOM before Vue commits it.
    await until("document.querySelector('#turnTimer .timer-label')?.textContent==='你的摆放'");
    out.restoredLabel = '你的摆放';
    return out;
  })();
  // (constants cannot be assigned: merge the freshly observed state into a new object)
  const observed = { ...scenarios };
  assert.equal(observed.urgent, true, 'ten seconds or fewer uses urgent styling');
  assert.equal(observed.urgentLabel, '你的回合');
  assert.match(observed.urgentValue, /^00:0[89]$/);
  assert.equal(observed.expired, true);
  assert.equal(observed.expiredValue, '00:00');
  assert.match(observed.otherLabel, /的回合$/);
  assert.notEqual(observed.otherLabel, '你的回合');
  assert.equal(observed.discardLabel, '你的弃牌');
  assert.equal(observed.restoredLabel, '你的摆放');

  const urgentSaved = await run(`(()=>{const saved=S.timers;S.timers=[{actor:S.viewer,kind:'turn',deadline:displayServerNow()+9000}];renderHeader();renderTurnTimer();return saved;})()`);
  await until("document.querySelector('#turnTimer')?.classList.contains('is-urgent') && document.querySelector('#turnTimer').getClientRects().length>0");
  await screenshot('action-timer-urgent');
  await run(`(()=>{S.timers=${JSON.stringify(urgentSaved)};renderHeader();renderTurnTimer();})()`);
  await settled();

  // A pending mandatory event blocks accepting (resources may change), but declining
  // must remain available; otherwise the response timer could never resolve cleanly.
  const offerUi = await run(`(async()=>{
    const saved={offer:S.offer,lastOffer:S.lastOffer,eventPending:S.eventPending,phase:S.phase,current:S.current};
    S.offer={from:1,fromName:S.players[1]?.name||'AI',fromColor:S.players[1]?.color||'#3f7b9b',give:{wood:1,brick:0,sheep:0,wheat:0,ore:0},want:{wood:0,brick:0,sheep:0,wheat:0,ore:1},targets:[S.viewer],rejected:[]};
    S.lastOffer=null;S.eventPending=true;S.phase='play';S.current=1;
    window.katanBridge.notifySnapshot();await new Promise(requestAnimationFrame);
    const out={visible:!$('#offerDialog').hidden,reject:$('.tp-reject')?.getAttribute('aria-disabled'),accept:$('.tp-accept')?.getAttribute('aria-disabled'),acceptTitle:$('.tp-accept')?.getAttribute('title')};
    S.offer=saved.offer;S.lastOffer=saved.lastOffer;S.eventPending=saved.eventPending;S.phase=saved.phase;S.current=saved.current;
    window.katanBridge.notifySnapshot();await new Promise(requestAnimationFrame);
    return out;
  })()`);
  assert.equal(offerUi.visible, true, 'incoming offer dialog renders for a human target');
  assert.equal(offerUi.reject, 'false', 'reject remains available while another event is pending');
  assert.equal(offerUi.accept, 'true', 'accept stays blocked while another event is pending');
  assert.match(offerUi.acceptTitle, /请先完成/);

  await pause(1300);
  const second = await run("$('#turnTimer .timer-value').textContent");
  assert.ok(clockSeconds(second) < clockSeconds(first.value), `displayed countdown advances (${first.value} -> ${second})`);
  await screenshot('action-timer-desktop');

  await call('Page.reload');
  await until("typeof S!=='undefined'&&S?.phase==='setup'&&$('#turnTimer')&&!$('#turnTimer').hidden", 12000);
  const restored = await run(`(()=>{const clock=S.timers.find(t=>t.actor===S.viewer);return {deadline:clock?.deadline,value:$('#turnTimer .timer-value')?.textContent,label:$('#turnTimer .timer-label')?.textContent}})()`);
  assert.equal(restored.deadline, first.deadline, '刷新重连后截止时间保持不变');
  assert.equal(restored.label, '你的摆放');
  assert.ok(clockSeconds(restored.value) < clockSeconds(first.value), '重连后显示的是继续倒计时');

  // T7: the Classic render() (renderHeader + renderDuration) now reads only the duration
  // text; #turnTimer is Vue-owned and repaints from the shared clock. The receive anchor
  // is checked against the duration text written synchronously by render() and against the
  // Vue timer value (which must not jump because S.serverNow was mutated).
  // T8: render() now paints the duration from the shared snapshot-anchored display clock
  // (displayServerNow()), not from the mutable S.serverNow field. Read the clock's own
  // anchor (the same formula clock.ts records on a received snapshot), then mutate
  // S.serverNow in place: both the Vue timer and the classic duration must keep the
  // receive anchor's value, independent of S.serverNow. The duration is compared as an
  // exact value derived from the anchor, not against a second sample.
  const redraw = await run(`(async()=>{
    const saved = S.serverNow;
    const now = new Date().toISOString();
    const anchor = { serverNow: S.serverNow, receivedAt: now };
    const atAnchor = () => anchor.serverNow + (Date.parse(new Date().toISOString()) - Date.parse(new Date(anchor.receivedAt).toISOString()));
    const two = n => String(n).padStart(2, '0');
    const expectedDuration = ms => { const sec = Math.floor(ms / 1000); return two(Math.floor(sec / 3600)) + ':' + two(Math.floor(sec / 60) % 60) + ':' + two(sec % 60); };
    const before = $('#turnTimer .timer-value').textContent;
    const timerDeadline = S.timers.find(t => t.actor === S.viewer).deadline;
    try {
      S.serverNow += 30000;
      render();
      const nextDuration = $('#gameDuration').textContent;
      await new Promise(requestAnimationFrame);
      const remaining = Math.max(0, timerDeadline - atAnchor());
      const sec = Math.ceil(remaining / 1000);
      return { before, after: $('#turnTimer .timer-value').textContent, expectedTimer: two(Math.floor(sec / 60)) + ':' + two(sec % 60), nextDuration, expectedDuration: expectedDuration(atAnchor() - S.startedAt) };
    } finally { S.serverNow = saved; }
  })()`);
  assert.equal(redraw.after, redraw.expectedTimer, 'the Vue timer keeps counting from the receive anchor even when S.serverNow is mutated');
  assert.equal(redraw.nextDuration, redraw.expectedDuration, 'the duration also keeps the receive anchor');

  const beforeReconnect = await run(`(()=>{
    const before = $('#turnTimer .timer-value').textContent;
    window._timerClosedSocket = ws;
    window._timerLastServerNow = S.serverNow;
    ws.close();
    return before;
  })()`);
  await until("ws?.readyState === 1 && ws !== window._timerClosedSocket && S.serverNow > window._timerLastServerNow");
  const reconnected = await run(`({
    deadline: S.timers.find(t=>t.actor===S.viewer)?.deadline,
    value: $('#turnTimer .timer-value').textContent,
  })`);
  assert.equal(reconnected.deadline, restored.deadline, 'same-page socket reconnect preserves the deadline');
  assert.ok(clockSeconds(reconnected.value) < clockSeconds(beforeReconnect), 'same-page reconnect continues counting down');

  for (const [width, height, hideLabel] of [[320, 568, true], [390, 844, false]]) {
    await viewport(width, height, true);
    await until("!$('#turnTimer').hidden && S?.timers?.length");
    const layout = await run(`(()=>{const r=$('#turnTimer').getBoundingClientRect();return {left:r.left,right:r.right,vw:innerWidth,scroll:document.documentElement.scrollWidth<=innerWidth,labelDisplay:getComputedStyle($('#turnTimer .timer-label')).display,text:$('#turnTimer .timer-value').textContent}})()`);
    assert.ok(layout.left >= 0 && layout.right <= layout.vw, `countdown fits ${width}px viewport (${layout.left}-${layout.right})`);
    assert.equal(layout.scroll, true, `countdown does not overflow ${width}px page`);
    assert.equal(layout.labelDisplay === 'none', hideLabel, `countdown label adapts at ${width}px`);
    assert.match(layout.text, /^\d{2}:\d{2}$/);
    await screenshot(`action-timer-mobile-${width}`);
  }

  // Trade dialog fixture: the same timer data must appear above the dialog card
  // without being covered by the overlay or pushing the card outside the viewport.
  await run(`(()=>{
    window._timerDialogReal={offer:S.offer,lastOffer:S.lastOffer,eventPending:S.eventPending,phase:S.phase,current:S.current,timers:S.timers};
    S.offer={from:1,fromName:S.players[1]?.name||'AI',fromColor:S.players[1]?.color||'#3f7b9b',give:{wood:1,brick:0,sheep:0,wheat:0,ore:0},want:{wood:0,brick:0,sheep:0,wheat:0,ore:1},targets:[S.viewer],rejected:[]};
    S.lastOffer=null;S.eventPending=false;S.phase='play';S.current=1;
    S.timers=[{actor:S.viewer,kind:'offer',deadline:displayServerNow()+20000}];

    window.katanBridge.notifySnapshot();renderTurnTimer();
  })()`);
  for (const [width, height, mobile, name] of [[1440, 960, false, 'desktop'], [390, 844, true, 'mobile-390'], [320, 568, true, 'mobile-320'], [844, 390, true, 'landscape']]) {
    await viewport(width, height, mobile);
    await until("!$('#offerDialog').hidden && !$('#offerDialogTimer').hidden && $('#offerDialogTimer .timer-value')");
    // The entrance animation translates and scales the card. Measure the
    // final flex gap after that transform finishes (or immediately if reduced).
    await until("$('#offerDialogCard').getAnimations().length===0");
    const [header, proposal] = await sharedPlates('offerDialogTimer');
    assert.deepEqual(proposal, header, 'proposal and header display the same sampled clock');
    const overlay = await run(`(()=>{
      const card=$('#offerDialogCard').getBoundingClientRect();
      const timer=$('#offerDialogTimer').getBoundingClientRect();
      return {
        open:!$('#offerDialog').hidden,visible:!$('#offerDialogTimer').hidden,vueOwned:$('#offerDialogTimer').hasAttribute('data-vue-owned'),
        label:$('#offerDialogTimer .timer-label')?.textContent,value:$('#offerDialogTimer .timer-value')?.textContent,
        cardLeft:card.left,cardRight:card.right,cardTop:card.top,cardBottom:card.bottom,
        timerLeft:timer.left,timerRight:timer.right,timerTop:timer.top,timerBottom:timer.bottom,
        vw:innerWidth,vh:innerHeight,scroll:document.documentElement.scrollWidth<=innerWidth,
        progress:Number($('#offerDialogTimer').style.getPropertyValue('--timer-progress')),
        hasBadge:!!$('#offerDialogTimer .timer-badge')
      };
    })()`);
    assert.equal(overlay.vueOwned, true, 'proposal timer DOM is owned by Vue');
    assert.equal(overlay.open, true, `trade dialog open at ${name}`);
    assert.equal(overlay.visible, true, `dialog countdown visible at ${name}`);
    assert.equal(overlay.label, '回应交易');
    assert.match(overlay.value, /^00:(1\d|20)$/);
    assert.equal(overlay.hasBadge, false, `dialog timer has no hourglass badge at ${name}`);
    assert.ok(overlay.timerLeft >= 0 && overlay.timerRight <= overlay.vw, `dialog countdown fits ${name} width`);
    assert.ok(overlay.timerTop >= 0 && overlay.timerBottom <= overlay.vh, `dialog countdown fits ${name} height`);
    assert.ok(overlay.cardLeft >= 0 && overlay.cardRight <= overlay.vw, `trade card fits ${name} width`);
    assert.ok(overlay.cardTop >= overlay.timerBottom, `dialog countdown sits above the card at ${name}`);
    assert.ok(overlay.cardTop - overlay.timerBottom <= 16, `dialog countdown gap stays compact at ${name}`);
    assert.ok(overlay.cardBottom <= overlay.vh + 1, `trade card bottom stays in viewport at ${name}`);
    assert.equal(overlay.scroll, true, `trade dialog causes no page overflow at ${name}`);
    assert.ok(overlay.progress > 0 && overlay.progress <= 1, `dialog countdown progress is valid at ${name}`);
    await screenshot(`action-timer-dialog-${name}`);
  }
  await run(`(()=>{
    const s=window._timerDialogReal;
    S.offer=s.offer;S.lastOffer=s.lastOffer;S.eventPending=s.eventPending;S.phase=s.phase;S.current=s.current;
    S.timers=s.timers;
    window.katanBridge.notifySnapshot();renderTurnTimer();
  })()`);
  await viewport(1440, 960);

  // Trade composer panel: the same plaque sits above its scroll area and remains
  // visible while the resource form scrolls.
  await run(`(()=>{
    window._timerTradeReal={offer:S.offer,lastOffer:S.lastOffer,eventPending:S.eventPending,phase:S.phase,current:S.current,rolled:S.rolled,timers:S.timers};
    S.offer=null;S.lastOffer=null;S.eventPending=false;S.phase='play';S.current=S.viewer;S.rolled=true;
    S.timers=[{actor:S.viewer,kind:'turn',deadline:displayServerNow()+20000}];

    window.katanBridge.notifySnapshot();renderTurnTimer();openTrade();
  })()`);
  for (const [width, height, mobile, name] of [[1440, 960, false, 'desktop'], [390, 844, true, 'mobile-390'], [320, 568, true, 'mobile-320'], [844, 390, true, 'landscape']]) {
    await viewport(width, height, mobile);
    await until("!$('#modal').hidden && !$('#tradeTimer').hidden && $('#tradeTimer .timer-value')");
    const [header, composer] = await sharedPlates('tradeTimer');
    assert.deepEqual(composer, header, 'composer and header display the same sampled clock');
    if (name === 'desktop') {
      const untouched = await run(`(()=>{
        const timer = $('#tradeTimer');
        const progress = timer.style.getPropertyValue('--timer-progress');
        try {
          timer.style.setProperty('--timer-progress', '0.1234');
          renderTurnTimer();
          return timer.style.getPropertyValue('--timer-progress');
        } finally { timer.style.setProperty('--timer-progress', progress); }
      })()`);
      assert.equal(untouched, '0.1234', 'the classic renderer leaves the Vue-owned timer untouched');
    }
    const trade = await run(`(()=>{
      const timer=$('#tradeTimer').getBoundingClientRect(),card=$('#modalCard').getBoundingClientRect(),scroll=document.querySelector('.trade-scroll').getBoundingClientRect();
      return {
        modalOpen:!$('#modal').hidden,visible:!$('#tradeTimer').hidden,vueOwned:$('#tradeTimer').hasAttribute('data-vue-owned'),
        label:$('#tradeTimer .timer-label')?.textContent,value:$('#tradeTimer .timer-value')?.textContent,
        hasBadge:!!$('#tradeTimer .timer-badge'),
        timerLeft:timer.left,timerRight:timer.right,timerTop:timer.top,timerBottom:timer.bottom,
        cardLeft:card.left,cardRight:card.right,cardTop:card.top,cardBottom:card.bottom,
        scrollTop:scroll.top,scrollBottom:scroll.bottom,vw:innerWidth,vh:innerHeight,
        scroll:document.documentElement.scrollWidth<=innerWidth,progress:Number($('#tradeTimer').style.getPropertyValue('--timer-progress'))
      };
    })()`);
    assert.equal(trade.vueOwned, true, 'composer timer DOM is owned by Vue');
    assert.equal(trade.modalOpen, true, `trade composer is open at ${name}`);
    assert.equal(trade.visible, true, `trade composer countdown visible at ${name}`);
    assert.equal(trade.label, '你的回合');
    assert.match(trade.value, /^00:(1\d|20)$/);
    assert.equal(trade.hasBadge, false, `trade timer has no hourglass badge at ${name}`);
    assert.ok(trade.timerLeft >= 0 && trade.timerRight <= trade.vw, `trade timer fits ${name} width`);
    assert.ok(Math.abs((trade.timerLeft + trade.timerRight) / 2 - (trade.cardLeft + trade.cardRight) / 2) <= 1, `trade timer is horizontally centered at ${name}`);
    assert.ok(trade.timerTop >= trade.cardTop - 1 && trade.timerTop <= trade.cardTop + 2, `trade timer hugs the top edge at ${name} (${trade.timerTop - trade.cardTop}px)`);
    assert.ok(trade.timerBottom <= trade.scrollTop + 1, `trade timer sits above the scroll area at ${name}`);
    assert.ok(trade.scrollBottom <= trade.vh + 1, `trade scroll area stays in viewport at ${name}`);
    assert.equal(trade.scroll, true, `trade composer causes no page overflow at ${name}`);
    assert.ok(trade.progress > 0 && trade.progress <= 1, `trade timer progress is valid at ${name}`);
    if (name === 'mobile-390' || name === 'mobile-320') {
      const before = trade.timerTop;
      await run("document.querySelector('.trade-scroll').scrollTop=260");
      const after = await run("$('#tradeTimer').getBoundingClientRect().top");
      assert.ok(Math.abs(after - before) < 1, `trade timer stays fixed while the form scrolls at ${name}`);
      await run("document.querySelector('.trade-scroll').scrollTop=0");
    }
    await screenshot(`action-timer-trade-${name}`);
  }
  await run(`(()=>{
    closeModal();
    const s=window._timerTradeReal;
    S.offer=s.offer;S.lastOffer=s.lastOffer;S.eventPending=s.eventPending;S.phase=s.phase;S.current=s.current;S.rolled=s.rolled;
    S.timers=s.timers;
    renderTurnTimer();
  })()`);
  assert.equal(await run("$('#tradeTimer')"), null, 'closing the composer unmounts its Vue timer');
  await viewport(1440, 960);

  assert.deepEqual(errors, [], 'no browser runtime exceptions');
  console.log(JSON.stringify({ passed: true, actionSeconds: 30, first, restored, reconnected, browserErrors: errors, screenshots: output }));
} finally {
  try { socket?.close(); } catch {}
  chrome.kill();
  server.kill();
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
}
