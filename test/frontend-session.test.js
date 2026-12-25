import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, serialize } from '../game/engine.js'
import { loadFrontend } from './load-frontend.js'

const { createSession } = await loadFrontend('transport/session.ts')

function setup(search = '?room=abcd', name = '猫 & 狗', protocol = 'https:') {
  const store = new Map([['catan_name', name], ['catan_tk_ABCD', 'player'], ['catan_watch_tk_ABCD', 'watcher']])
  const sockets = [], messages = [], statuses = [], notices = [], navigation = [], replacements = []
  const timers = new Map(), listeners = new Map()
  let sequence = 0
  const platform = {
    location: { protocol, host: 'example.test:3141', search },
    storage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: key => store.delete(key),
    },
    open(url) {
      const socket = {
        url: new URL(url), readyState: 0, sent: [],
        send(data) { this.sent.push(JSON.parse(data)) },
        connect() { this.readyState = 1; this.onopen() },
        message(data) { this.onmessage({ data: JSON.stringify(data) }) },
        close(code = 1006) { this.readyState = 3; this.onclose?.({ code }) },
      }
      sockets.push(socket)
      return socket
    },
    schedule(fn, delay) { timers.set(++sequence, { fn, delay }); return sequence },
    cancel(id) { timers.delete(id) },
    listen(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
    navigate(url) { navigation.push(url) },
    replace(url) { replacements.push(url) },
  }
  const session = createSession({
    onMessage: msg => messages.push(msg),
    onConnection: value => statuses.push(value),
    onNotice: text => notices.push(text),
    onDisconnect: () => statuses.push('closed'),
  }, platform)
  function retry() {
    assert.equal(timers.size, 1)
    const [[id, timer]] = timers
    timers.delete(id)
    timer.fn()
    return timer.delay
  }
  function wake() { for (const listener of listeners.values()) listener() }
  return { session, store, sockets, messages, statuses, notices, navigation, replacements, timers, listeners, retry, wake }
}

for (const watch of [false, true]) test('restore after explicit start, ' + (watch ? 'watcher' : 'player'), () => {
  const { session, sockets, listeners, wake } = setup('?room=abcd' + (watch ? '&watch=1' : ''))
  wake()
  assert.equal(sockets.length, 0)
  assert.equal(listeners.size, 0)
  session.start()
  session.start()
  assert.equal(sockets.length, 1)
  assert.equal(listeners.size, 2)
  const { url } = sockets[0]
  assert.equal(url.origin + url.pathname, 'wss://example.test:3141/ws')
  assert.equal(url.searchParams.get('room'), 'ABCD')
  assert.equal(url.searchParams.get('name'), '猫 & 狗')
  assert.equal(url.searchParams.get('token'), watch ? 'watcher' : 'player')
  assert.equal(url.searchParams.get('spectate'), watch ? '1' : null)
})

test('a blank invite stays idle until explicit join and never carries a password to another room', () => {
  const { session, sockets, wake, retry } = setup('?room=abcd', '', 'http:')
  session.start()
  wake()
  assert.equal(sockets.length, 0)
  session.join('abc', 'ABCD', 'p&=', true)
  assert.equal(sockets[0].url.protocol, 'ws:')
  sockets[0].close()
  retry()
  assert.equal(sockets[1].url.searchParams.get('password'), 'p&=')
  session.join('abc', 'XY23', '', false)
  assert.equal(sockets[2].url.searchParams.has('password'), false)
  assert.equal(sockets[2].url.searchParams.has('token'), false)
})

test('superseded callbacks cannot change credentials, status, game, navigation or retries', () => {
  const { session, sockets, messages, statuses, store, navigation, timers, notices } = setup()
  session.start()
  const old = sockets[0]
  const { onopen, onmessage, onclose } = old
  session.join('guest', 'XY23', '', false)
  assert.equal(old.readyState, 3)
  const before = [...statuses]
  onopen()
  for (const msg of [{ type: 'me', token: 'bad' }, { type: 'left' }, { type: 'error', msg: '密码' }])
    onmessage({ data: JSON.stringify(msg) })
  onclose({ code: 4001 })
  assert.equal(session.token, null)
  assert.equal(store.get('catan_tk_ABCD'), 'player')
  assert.deepEqual(statuses, before)
  assert.deepEqual([navigation, notices, messages], [[], [], []])
  assert.equal(timers.size, 0)
  sockets[1].close()
  assert.equal(timers.size, 1)
})

test('retry backs off once per failed attempt, resets on open, and keeps the current role', () => {
  const { session, sockets, retry, timers, wake } = setup()
  session.start()
  for (const delay of [1500, 3000, 6000, 12000, 12000]) {
    sockets.at(-1).close()
    wake()
    assert.equal(timers.size, 1)
    assert.equal(retry(), delay)
  }
  const current = sockets.at(-1)
  current.connect()
  current.message({ type: 'me', spectator: true, token: 'shifted' })
  current.close()
  assert.equal(retry(), 1500)
  assert.equal(sockets.at(-1).url.searchParams.get('token'), 'shifted')
  assert.equal(sockets.at(-1).url.searchParams.get('spectate'), '1')
})

for (const reason of [4001, '房间密码错误', '房间不存在或已解散', '房间已满']) test('no automatic retry after ' + reason, () => {
  const { session, sockets, wake, timers } = setup()
  session.start()
  sockets[0].connect()
  if (typeof reason === 'string') sockets[0].message({ type: 'error', msg: reason })
  sockets[0].close(typeof reason === 'number' ? reason : 1000)
  wake()
  assert.equal(timers.size, 0)
  assert.equal(sockets.length, 1)
  session.join('player', 'ABCD', 'new', false)
  assert.equal(sockets.length, 2)
})

for (const admission of [
  { type: 'me', token: 'player' },
  { type: 'joined', code: 'ABCD', room: { code: 'ABCD', viewerKind: 'human', started: false, settings: {}, players: [] } },
]) test('operation errors after ' + admission.type + ' preserve retry, and a new attempt can be rejected', () => {
  const { session, sockets, messages, statuses, retry, wake, timers } = setup()
  session.start()
  const [socket] = sockets
  socket.connect()
  socket.message(admission)
  for (const msg of ['AI 席位不存在', '房间已满，请等待空闲席位']) {
    const error = { type: 'error', msg }
    socket.message(error)
    assert.deepEqual(messages.at(-1), error)
    assert.equal(statuses.at(-1), 'connected')
  }
  const staleMessage = socket.onmessage
  socket.close(1006)
  assert.equal(retry(), 1500)

  const resumed = sockets[1]
  resumed.connect()
  staleMessage({ data: JSON.stringify(admission) })
  resumed.message({ type: 'error', msg: '房间密码错误' })
  assert.equal(statuses.at(-1), 'rejected')
  resumed.close(1006)
  wake()
  assert.equal(timers.size, 0)
  assert.equal(sockets.length, 2)
})

test('seat replacement remains terminal after admission', () => {
  const { session, sockets, notices, timers, wake } = setup()
  session.start()
  sockets[0].connect()
  sockets[0].message({ type: 'me', token: 'player' })
  sockets[0].close(4001)
  wake()
  assert.deepEqual(notices, ['此席位已在另一个页面打开'])
  assert.equal(timers.size, 0)
  assert.equal(sockets.length, 1)
})

test('role change moves only the matching token, leave removes only this seat and never retries', () => {
  const { session, store, sockets, navigation, timers, wake } = setup()
  session.start()
  const socket = sockets[0]
  assert.equal(session.send({ type: 'start' }), false)
  socket.connect()
  assert.equal(session.send({ type: 'setRole', role: 'spectator' }), true)
  assert.deepEqual(socket.sent, [{ type: 'setRole', role: 'spectator' }])
  socket.message({ type: 'me', token: 'player', spectator: true })
  assert.equal(store.has('catan_tk_ABCD'), false)
  assert.equal(store.get('catan_watch_tk_ABCD'), 'player')
  store.set('catan_tk_ABCD', 'another-player')
  socket.message({ type: 'left' })
  socket.close()
  wake()
  assert.equal(store.get('catan_tk_ABCD'), 'another-player')
  assert.equal(store.has('catan_watch_tk_ABCD'), false)
  assert.deepEqual(navigation, ['/'])
  assert.equal(timers.size, 0)
})

test('malformed frames cannot reach the game or poison a later valid frame', () => {
  const { session, sockets, messages, notices, store } = setup()
  session.start()
  const socket = sockets[0]
  socket.connect()
  const bad = ['{', 'null', '[]', '{}', '{"type":"me","token":42}', '{"type":"state","state":{}}', '{"type":"room","room":null}']
  for (const data of bad) socket.onmessage({ data })
  assert.equal(messages.length, 0)
  assert.equal(notices.length, bad.length)
  assert.equal(store.get('catan_tk_ABCD'), 'player')
  const game = createGame({ playerNames: ['one', 'two'], targetVP: 10, mapSize: 'small', startBonus: 'none' })
  socket.message({ type: 'state', state: serialize(game, null) })
  assert.equal(messages.at(-1).state.id, game.id)
  assert.equal(messages.at(-1).state.players[0].res, null)
})

for (const field of ['longest', 'army']) test('a malformed ' + field + ' is rejected between valid game snapshots', () => {
  const { session, sockets, messages, notices } = setup()
  session.start()
  const [socket] = sockets
  socket.connect()
  const game = createGame({ playerNames: ['one', 'two'], targetVP: 10, mapSize: 'small', startBonus: 'none' })
  const state = serialize(game, null)
  const malformed = { ...state }
  delete malformed[field]

  socket.message({ type: 'state', state })
  socket.message({ type: 'state', state: malformed })
  socket.message({ type: 'state', state })
  assert.equal(messages.length, 2)
  assert.ok(messages.every(message => message.state.id === game.id && message.state[field]))
  assert.deepEqual(notices, ['收到无效服务器消息'])
})

test('create room sends mode only, then navigates to the server-issued code', () => {
  const { session, sockets, navigation } = setup('')
  session.start()
  session.create('host', 'ai-only')
  assert.deepEqual(Object.fromEntries(sockets[0].url.searchParams), { name: 'host', mode: 'ai-only' })
  sockets[0].message({ type: 'created', code: 'ABCD' })
  assert.deepEqual(navigation, ['/?room=ABCD'])
})

test('dispose is terminal, closes the socket, cancels retries and removes both listeners', () => {
  for (const retryPending of [true, false]) {
    const { session, sockets, timers, listeners, wake } = setup()
    session.start()
    const socket = sockets[0]
    if (retryPending) socket.close()
    const scheduled = [...timers.values()][0]
    session.dispose()
    session.dispose()
    assert.equal(socket.readyState, 3)
    assert.equal(timers.size, 0)
    assert.equal(listeners.size, 0)
    scheduled?.fn()
    wake()
    session.start()
    session.join('guest', 'ABCD', '', false)
    assert.equal(sockets.length, 1)
  }
})

test('production delays only displayed counts, follows same-roll changes and clears on a new game', async () => {
  const ui = await loadFrontend('state/game.ts')
  const game = createGame({ playerNames: ['one', 'two'], targetVP: 10, mapSize: 'small', startBonus: 'none' })
  const state = serialize(game, game.players[0].id)
  state.players[0].res.wood = state.players[0].total = 3
  state.players[1].total = 5
  state.dice = { when: 123, a: 2, b: 3 }
  const grants = [{ player: 0, resource: 'wood', amount: 2, hexId: 'h0' }, { player: 1, resource: 'ore', amount: 1, hexId: 'h1' }]
  ui.setSnapshot(state)
  ui.beginProduction(grants)
  assert.equal(ui.displayOwnRes('wood'), 1)
  assert.equal(ui.displayTotal(0), 1)
  assert.equal(ui.displayTotal(1), 4)
  assert.equal(ui.ownPlayer.value.res.wood, 3)
  assert.equal(ui.snapshot.value.players[1].res, null)
  const next = structuredClone(state)
  next.players[1].total++
  ui.setSnapshot(next)
  assert.equal(ui.displayTotal(1), 5)
  ui.arriveProduction(grants[0])
  assert.equal(ui.displayOwnRes('wood'), 3)
  assert.equal(ui.displayTotal(0), 3)
  ui.setSnapshot({ ...next, id: 'another' })
  assert.equal(ui.displayTotal(1), 6)
  assert.equal(ui.pendingProduction.value, null)
  ui.setSnapshot(serialize(game, null))
  assert.equal(ui.ownPlayer.value, null)
  assert.equal(ui.displayOwnRes('wood'), 0)
})

test('progress from another game or a completed earlier bot run cannot replace the active run', async () => {
  const ui = await loadFrontend('state/game.ts')
  const game = createGame({ playerNames: ['one', 'two'], targetVP: 10, mapSize: 'small', startBonus: 'none' })
  ui.setSnapshot(serialize(game, null))
  const progress = { gameId: game.id, actor: 1, runId: 1, phase: 'thinking' }
  ui.updateBotProgress(progress)
  ui.updateBotProgress({ ...progress, runId: 2, phase: 'tool', tool: 'inspectBuilds' })
  ui.updateBotProgress({ ...progress, phase: 'done' })
  ui.updateBotProgress({ ...progress, gameId: 'another' })
  assert.deepEqual(ui.botProgress.value.tools, ['inspectBuilds'])
  ui.setSnapshot(null)
  assert.equal(ui.botProgress.value, null)
})
