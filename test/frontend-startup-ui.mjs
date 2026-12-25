import assert from 'node:assert/strict'

// Reuse the smoke suite's actual host room and CDP session. Hold just the
// board script so events arrive between controller evaluation and resume.
export async function checkDelayedBoardStartup({ call, run, until, socket }) {
  const identity = '({ code: currentRoom.code, seat: currentRoom.viewerSeatId, host: currentRoom.isHost, players: currentRoom.players.length })';
  const before = await run(identity);
  const token = await run('myToken');
  assert.ok(token && before.seat && before.host);
  let connections = 0;
  function countConnections(bytes) {
    if (JSON.parse(bytes).method === 'Network.webSocketCreated') connections++;
  }
  await call('Network.enable');
  socket.on('message', countConnections);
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
    } finally {
      await call('Fetch.disable');
    }
    await until("typeof terrainImages !== 'undefined' && currentRoom && !$('#roomView').hidden");
    assert.equal(connections, 1, 'one socket resumes the original session');
    assert.deepEqual(await run(identity), before, 'reload resumes the same host seat without adding a second player');
    assert.equal(await run('myToken') === token, true, 'resume keeps the original token');
  } finally {
    socket.off('message', countConnections);
    await call('Network.disable');
  }
}
