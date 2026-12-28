import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import WebSocket from 'ws'

export async function receiveHostMessage(host, type) {
  const signal = AbortSignal.timeout(5000)
  // Keep listening between frames, even if ws emits several in one socket read.
  for await (const [bytes] of on(host, 'message', { signal, close: ['close'] })) {
    const msg = JSON.parse(bytes)
    assert.notEqual(msg.type, 'error', msg.msg)
    if (msg.type === type) return msg
  }
  throw new Error(`Host socket closed before receiving ${type}`)
}

// One temporary room. The host plays over a second socket, while the browser
// uses the actual canvas, Vue controls and session as the non-first seat.
export async function checkSecondSeat({ origin, call, run, until, viewport, tap, tapElement, socket }) {
  const endpoint = origin.replace('http:', 'ws:') + '/ws'
  const creator = new WebSocket(endpoint)
  const actions = []
  const capture = bytes => {
    const event = JSON.parse(bytes)
    if (event.method !== 'Network.webSocketFrameSent') return
    const frame = JSON.parse(event.params.response.payloadData)
    if (frame.type === 'action') actions.push(frame.action)
  }
  let host
  try {
    const { code } = JSON.parse((await once(creator, 'message', { signal: AbortSignal.timeout(5000) }))[0])
    host = new WebSocket(endpoint + '?name=Host&room=' + code)
    const receive = type => receiveHostMessage(host, type)
    await receive('joined')
    await viewport(390, 844, true)
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await call('Network.enable')
    socket.on('message', capture)
    await run(`window.katanGame.join('SeatTwo', ${JSON.stringify(code)}, '', false)`)
    await until('currentRoom?.players.length === 2')
    const send = async command => {
      const result = receive('state')
      host.send(JSON.stringify(command))
      return (await result).state
    }
    let state = await send({ type: 'start' })
    state = await send({ type: 'action', action: { type: 'placeSettlement', vertex: state.legal.setup[0] } })
    state = await send({ type: 'action', action: { type: 'placeRoad', edge: state.legal.setup[0] } })
    assert.equal(state.legal.setupPlayer, 1)
    await until("S?.viewer === 1 && S.current === 0 && S.legal.setupPlayer === 1 && geom && boardLayer && !$('#game').hidden")
    assert.equal(await run("matchMedia('(pointer: coarse)').matches && matchMedia('(prefers-reduced-motion: reduce)').matches"), true)
    const settled = () => run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
    await settled()
    const commands = []
    for (const kind of ['settlement', 'road']) {
      await until(`S.legal.kind === '${kind}' && S.legal.setupPlayer === 1`)
      const target = await run(`(() => {
        const r = cv.getBoundingClientRect()
        return S.legal.setup.map(id => {
          const edge = S.map.edges.find(e => e.id === id)
          const a = geom.vs[edge ? edge.a : id], b = edge ? geom.vs[edge.b] : a
          const [x, y] = W2S((a.x + b.x) / 2, (a.y + b.y) / 2)
          return { id, x: r.x + x, y: r.y + y, d: Math.hypot(x - r.width/2, y - r.height/2) }
        }).filter(p => document.elementFromPoint(p.x, p.y) === cv).sort((a,b) => a.d - b.d)[0]
      })()`)
      assert.ok(target, 'a visible setup target')
      if (kind === 'settlement') {
        // Compare the composed canvas, not just the Vue pending flag. No manual
        // draw and no new server state between selection and cancellation.
        await run('window.beforePick = cv.toDataURL(); true')
        await tap(target.x, target.y)
        await until("!$('#buildConfirm').hidden && window.katanBoard.pending")
        await settled()
        assert.equal(await run('cv.toDataURL() !== window.beforePick'), true, 'reduced motion draws the selection ring')
        await tapElement('#buildConfirm .text-btn')
        await settled()
        assert.equal(await run('cv.toDataURL() === window.beforePick'), true, 'cancel removes the selection ring')
        assert.equal(actions.length, 0)
      }
      await tap(target.x, target.y)
      await until("!$('#buildConfirm').hidden && window.katanBoard.pending")
      assert.equal(await run('window.katanBoard.pending.target.id'), target.id)
      assert.deepEqual(actions, commands, 'preview sends nothing')
      const update = receive('state')
      await tapElement('#buildConfirm .primary')
      const next = (await update).state
      commands.push(kind === 'settlement'
        ? { type: 'placeSettlement', vertex: target.id } : { type: 'placeRoad', edge: target.id })
      assert.deepEqual(actions, commands, 'one exact action per confirmation')
      assert.equal(next.legal.kind, kind === 'settlement' ? 'road' : 'settlement')
      assert.equal(next.legal.setupPlayer, 1)
    }
    console.log(JSON.stringify({ caseId: 'second-seat-touch', viewer: 1, reducedMotion: true, cancelSends: 0, actions, serverNext: 'settlement' }))
  } finally {
    socket.off('message', capture)
    host?.terminate()
    creator.terminate()
    await call('Emulation.setEmulatedMedia', { features: [] })
  }
}
