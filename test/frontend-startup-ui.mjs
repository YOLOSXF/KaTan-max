import assert from 'node:assert/strict'

// Reuse the smoke suite's actual host room and CDP session. Hold just the
// board script so events arrive between controller evaluation and resume.
// T7: when `setup` is given the shipped page itself (not a test mount) must
// produce the game room after resume; the socket counter is skipped then.
export async function checkDelayedBoardStartup({ call, run, until, socket, setup }) {
  // `socket` is the page's own live WebSocket (or the dedicated session socket): the
  // delayed-board assertion resumes the original seat with exactly one connection.
  // Reload under Fetch so the board script is held back while game.js evaluates.
  let connections = 0;
  function countConnections(bytes) {
    if (JSON.parse(bytes).method === 'Network.webSocketCreated') connections++;
  }
  // Capture the session identity before the reload (the caller is a live host).
  const identity = '({ code: currentRoom.code, seat: currentRoom.viewerSeatId, host: currentRoom.isHost, players: currentRoom.players.length })';
  const before = await run(identity);
  const token = await run('myToken');
  assert.ok(token && before.seat && before.host);
  await call('Network.enable');
  if (!setup) socket?.on('message', countConnections);
  try {
    await call('Fetch.enable', { patterns: [{ urlPattern: '*/assets/board-*.js', resourceType: 'Script' }] });
    try {
      await call('Page.reload', { ignoreCache: true });
      await until("window.katanGame && typeof terrainImages === 'undefined' && document.querySelector('script[src*=\"/assets/board-\"]') !== null");
      await run(`window.dispatchEvent(new Event('orientationchange'));
        window.dispatchEvent(new Event('resize'));
        window.dispatchEvent(new Event('online'));
        document.dispatchEvent(new Event('visibilitychange'))`);
      assert.equal(await run('ws === null'), true, 'a delayed board cannot open a socket before token restoration');
      // T7: game.js has already evaluated while board.js is still held back. The
      // classic page must start cleanly with no dialog nodes in the document: #modal
      // and #modalCard are Vue-owned and only exist after DialogHost mounts.
      assert.equal(await run("document.querySelector('#modal')===null && document.querySelector('#modalCard')===null && document.getElementById('vueModalHost').children.length===0"), true, 'classic startup never requires the Vue dialog nodes (no module-init #modal/#modalCard reads)');
      assert.equal(await run("typeof openTrade==='function' && typeof closeModal==='function' && typeof renderModals==='function' && window.katanDialogs.vueOwnsTop()===false"), true, 'classic dialog forwards evaluate before any card/host exists');
      // T1: the header/banner/duration writers are gone from the classic page;
      // Vue owns them and the classic script must not query them at load time.
      assert.equal(await run("['renderHeader','renderDuration','renderTurnTimer','renderHeaderTimer','renderClock','connectionStatus','copyLink','renderStats','renderGameGoal','renderSidebar','renderBotProgress','act','togglePick','confirmBoardAction','cancelBoardAction','explainUnavailable','isBuildLongPressClick'].every(n=>{let v;try{v=eval(n)}catch(e){return e instanceof ReferenceError}return typeof v!=='function'}) && typeof window.__katanTurnTimer==='undefined' && typeof window.toggleStats==='undefined' && typeof window.katanPresentation.renderBotProgress==='undefined'"), true, 'the removed classic header/duration/stats/log/progress globals no longer exist');
      assert.equal(await run("window.katanDialogs.open('help')"), false, 'no dialog opens before DialogHost mounted');
      await run("window.katanDialogs.reset()");
    } finally {
      await call('Fetch.disable');
    }
    await until("typeof terrainImages !== 'undefined' && currentRoom && !$('#roomView').hidden");
    if (!setup) assert.equal(connections, 1, 'one socket resumes the original session');
    await until("document.querySelector('#vueModalHost > #modal > #modalCard') !== null");
    assert.equal(await run("document.querySelector('#modalCard').hasAttribute('data-vue-owned') && $('#modal').hidden"), true, 'DialogHost mounts after the classic scripts and owns the hidden Vue modal');
    if (setup) { await setup(); return; }
    assert.deepEqual(await run(identity), before, 'reload resumes the same host seat without adding a second player');
    assert.equal(await run('typeof S !== "undefined" && currentRoom.players.length === ' + before.players), true, 'no second player was added by the reload');
    assert.equal(await run('myToken') === token, true, 'resume keeps the original token');
  } finally {
    if (!setup) socket?.off('message', countConnections);
    await call('Network.disable');
  }
}

// Serve the real compiled document with just the T1 host missing. A missing
// mount point must fail before session.start(), dispose already mounted panels,
// and leave the lobby's recoverable error message visible.
export async function checkMissingDialogHostStartup({ call, run, until, socket }) {
  let connections = 0;
  let resolveDocument, rejectDocument;
  const documentServed = new Promise((resolve, reject) => { resolveDocument = resolve; rejectDocument = reject; });
  const observe = bytes => {
    const message = JSON.parse(bytes);
    if (message.method === 'Network.webSocketCreated') connections++;
    if (message.method !== 'Fetch.requestPaused') return;
    const requestId = message.params.requestId;
    (async () => {
      const response = await call('Fetch.getResponseBody', { requestId });
      const html = response.base64Encoded ? Buffer.from(response.body, 'base64').toString() : response.body;
      assert.ok(html.includes('id="vueModalHost"'), 'the actual compiled document contains the dialog host mount point');
      assert.equal(/id="modal"/.test(html), false, 'T7: the compiled document no longer contains a classic #modal/#modalCard; DialogHost creates them');
      const body = html.replace('<div id="vueModalHost"></div>', '');
      assert.equal(body.includes('id="vueModalHost"'), false);
      await call('Fetch.fulfillRequest', { requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
        body: Buffer.from(body).toString('base64') });
      resolveDocument();
    })().catch(rejectDocument);
  };
  await call('Network.enable');
  socket.on('message', observe);
  try {
    await call('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Response' }] });
    await call('Page.reload', { ignoreCache: true });
    await documentServed;
    await until("document.querySelector('#lobby [role=alert]')?.textContent.includes('游戏加载失败')");
    assert.equal(connections, 0, 'a missing dialog mount point cannot resume a session');
    assert.equal(await run("ws===null && !document.querySelector('#nameInput')"), true, 'failed startup stays in the lobby error state');
    assert.equal(await run("['playerCards','handTray','result'].every(id=>!document.getElementById(id).__vue_app__)"), true, 'already mounted game panels are disposed on failure');
    await run("window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange'))");
    await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    assert.equal(connections, 0, 'disposed startup cannot reconnect on visibility or online events');
  } finally {
    await call('Fetch.disable');
    socket.off('message', observe);
    await call('Network.disable');
  }
}

export async function checkDialogHostMountErrorStartup({ call, run, until, socket }) {
  let connections = 0;
  const observe = bytes => { if (JSON.parse(bytes).method === 'Network.webSocketCreated') connections++; };
  // Inject one concrete failure in DialogHost's onMounted hook. T7: the host
  // renders the Vue-owned #modal/#modalCard inside #vueModalHost, so the selector
  // follows the final card id; classic keydown listeners are installed before it.
  const script = await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    const originalAdd = document.addEventListener;
    document.addEventListener = function(type, listener, options) {
      if (type === 'keydown' && options === true && document.querySelector('#vueModalHost #modalCard')) {
        document.addEventListener = originalAdd;
        window.__t1MountFaultInjected = true;
        throw new Error('Injected host mount failure');
      }
      return originalAdd.call(this, type, listener, options);
    };` });
  await call('Network.enable');
  socket.on('message', observe);
  try {
    await call('Page.reload', { ignoreCache: true });
    await until('window.__t1MountFaultInjected===true');
    await until("document.querySelector('#lobby [role=alert]')?.textContent.includes('游戏加载失败')");
    assert.equal(connections, 0, 'an exception during DialogHost mount cannot resume a session');
    assert.equal(await run("['playerCards','handTray','result','vueModalHost'].every(id=>!document.getElementById(id).__vue_app__)"), true, 'partial mounts are all disposed after a hook exception');
    assert.equal(await run("window.katanDialogs.open('help')"), false, 'partial host registration was disposed');
    assert.equal(await run("ws===null && document.querySelector('#modal')===null && document.getElementById('vueModalHost').children.length===0"), true, 'no connection, stale overlay or partial DialogHost nodes survive the failure');
    await run("window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange'))");
    await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    assert.equal(connections, 0, 'failed mount cannot reconnect after disposal');
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.identifier });
    socket.off('message', observe);
    await call('Network.disable');
  }
}
