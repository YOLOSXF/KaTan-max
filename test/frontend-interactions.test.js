import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

const dialogs = await loadFrontend('state/dialogs.ts')
// One module graph: the typed gate (state/actions) and its stable bridge entry.
const actions = await loadFrontend('../test/actions-entry.js')
const bridge = { submitGameAction: actions.submitViaBridge }

// No DOM is needed: the controller calls the attached host's show()/beforeOpen()
// directly. DialogHost is the only ordinary-dialog owner: there is no classic
// card, no owner hand-off and no legacy clear hook to represent.

function harness() {
  const events = []
  const hosted = []
  let stop = null
  const host = {
    beforeOpen(kind) { events.push(['before-open', kind]) },
    show(kind) { hosted.push(kind); events.push(['vue', kind]) },
  }
  const attachAt = events.length
  stop = dialogs.attachDialogHost(host)
  stopHosts.add(stop)
  // the attach-time sync (show current state) is not an open request
  events.splice(0, attachAt)
  hosted.length = 0
  return {
    events, hosted, stop,
    state: () => ({ open: [...dialogs.dialogState.open], settlement: dialogs.dialogState.settlementOpen }),
  }
}
const stopHosts = new Set()
function closeHarness(h) {
  while (stopHosts.size) { const stop = stopHosts.values().next().value; stopHosts.delete(stop); stop() }
  h.state = null
}

function snapshot(overrides = {}) {
  return { id: 'g1', viewer: 0, phase: 'play', eventPending: false, stealFrom: [], stealPending: false, discardCount: 0,
    players: [{ needDiscard: false, res: { wood: 1 } }, { needDiscard: false }], current: 0, ...overrides }
}

function requireTask(kind) {
  dialogs.renderForced(snapshot(kind === 'steal' ? { stealFrom: [1] } : {
    players: [{needDiscard: true, res: {wood: 8}, total: 8}, {needDiscard: false}],
  }))
}

test('dialogs: open tracks the single Vue-owned kind and keeps game snapshot out of the controller', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    assert.deepEqual(h.state(), { open: [], settlement: false })
    assert.equal(dialogs.openDialog('trade'), true)
    assert.deepEqual([dialogs.topKind(), h.state().open, dialogs.vueDialogOwnsTop()], ['trade', ['trade'], true])
    assert.deepEqual(h.hosted, ['trade'])
    // opening another ordinary kind switches in place (no second card left visible)
    assert.equal(dialogs.openDialog('help'), true)
    assert.deepEqual(h.hosted, ['trade', null, 'help'])
    assert.equal(dialogs.openDialog('help'), true)
    assert.deepEqual(h.hosted, ['trade', null, 'help', 'help'], 'reopening the same kind re-focuses the card')
    assert.deepEqual(Object.keys(dialogs.dialogState).sort(), ['open', 'settlementOpen'])
  } finally { closeHarness(h) }
})

test('dialogs: priority — forced kinds preempt ordinary ones, ordinary never preempts forced, settlement blocks all', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    assert.equal(dialogs.openDialog('trade'), true)
    // server-mandated discard arrives while the Vue trade card is open: it takes over,
    // the Vue host is hidden first and the Vue discard card renders instead.
    requireTask('discard')
    assert.equal(dialogs.openDialog('discard'), true)
    assert.deepEqual([dialogs.topKind(), h.state().open, dialogs.vueDialogOwnsTop()], ['discard', ['discard'], true])
    // the ordinary card is hidden BEFORE the mandated discard card is shown, under the single host
    assert.deepEqual(h.hosted.slice(-2), [null, 'discard'], 'previous dialog hidden before the mandated one is shown')
    // ordinary kinds cannot steal the top layer from a forced dialog
    assert.equal(dialogs.openDialog('cards'), false)
    assert.equal(dialogs.openDialog('help'), false)
    assert.equal(dialogs.topKind(), 'discard')
    // only the top layer answers Tab/Escape: discard/steal refuse Escape, the top closes first
    assert.equal(dialogs.requestCloseDialog('escape'), false)
    assert.equal(dialogs.requestCloseDialog('button'), true)
    assert.deepEqual([dialogs.topKind(), h.state().open], [null, []], 'the forced operation replaces the ordinary dialog; closing cannot resurrect it')
    assert.equal(h.hosted.at(-1), null, 'closing hides the only card under the host')
    requireTask('steal')
    assert.equal(dialogs.openDialog('steal'), true)
    assert.equal(dialogs.requestCloseDialog('backdrop'), true, 'steal backdrop closes (baseline)')
    assert.equal(dialogs.topKind(), null)
    dialogs.resetDialogs()
    assert.deepEqual(h.state(), { open: [], settlement: false })
  } finally { closeHarness(h) }
})

test('dialogs: backdrop rules follow the baseline (discard stays, steal and ordinary close)', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    requireTask('discard')
    assert.equal(dialogs.requestCloseDialog('backdrop'), false)
    assert.equal(dialogs.requestCloseDialog('escape'), false)
    assert.equal(dialogs.requestCloseDialog('button'), true)
    requireTask('steal')
    assert.equal(dialogs.requestCloseDialog('escape'), false)
    assert.equal(dialogs.requestCloseDialog('backdrop'), true)
    assert.equal(dialogs.topKind(), null)
    dialogs.renderForced(snapshot())
    dialogs.openDialog('trade')
    assert.equal(dialogs.requestCloseDialog('backdrop'), true)
    assert.equal(dialogs.topKind(), null)
    // nothing open: close is a no-op reported as false
    assert.equal(dialogs.requestCloseDialog('button'), false)
  } finally { closeHarness(h) }
})

test('dialogs: settlement mutual exclusion — opening settlement dismisses a Vue dialog and blocks normal opens until closed', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    dialogs.openDialog('cards')
    dialogs.dismissDialogsForSettlement()
    assert.deepEqual(h.hosted, ['cards', null]); assert.equal(dialogs.vueDialogOwnsTop(), false)
    assert.deepEqual(h.state(), { open: [], settlement: true })
    assert.equal(dialogs.openDialog('trade'), false)
    assert.equal(dialogs.openDialog('discard'), false)
    assert.equal(dialogs.requestCloseDialog('button'), false)
    assert.deepEqual(h.state(), { open: [], settlement: true })
    dialogs.releaseSettlementDialogs()
    assert.equal(dialogs.openDialog('trade'), true)
  } finally { closeHarness(h) }
})

test('dialogs: syncDialogs closes on new game, viewer change, ended game and dropped forced mandate; same-game keeps', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    const prev = snapshot()
    dialogs.openDialog('trade')
    dialogs.syncDialogs(prev, snapshot())
    assert.equal(dialogs.topKind(), 'trade', 'same game/viewer snapshot keeps the dialog')
    dialogs.syncDialogs(prev, snapshot({ eventPending: true }))
    assert.equal(dialogs.topKind(), null, 'eventPending dismisses ordinary dialogs, matching the classic beforeSnapshot path')
    dialogs.openDialog('trade')
    dialogs.syncDialogs(prev, snapshot({ id: 'g2' }))
    assert.deepEqual([dialogs.topKind(), h.hosted.at(-1)], [null, null], 'new game closes')
    const g2 = snapshot({ id: 'g2' })
    dialogs.openDialog('help')
    dialogs.syncDialogs(g2, snapshot({ id: 'g2', viewer: 1 }))
    assert.equal(dialogs.topKind(), null, 'viewer change closes')
    const v1 = snapshot({ id: 'g2', viewer: 1 })
    dialogs.openDialog('year')
    dialogs.syncDialogs(v1, snapshot({ id: 'g2', viewer: 1, phase: 'over' }))
    assert.equal(dialogs.topKind(), null, 'ended game closes')
    dialogs.resetDialogs()
    requireTask('discard')
    dialogs.syncDialogs(snapshot({ players: [{ needDiscard: true }, {}] }), snapshot())
    assert.equal(dialogs.topKind(), null, 'forced dialog closes when its mandate disappears')
    // a second forced kind must not replace an already-open forced kind
    requireTask('discard')
    assert.equal(dialogs.openDialog('steal'), false)
    assert.equal(dialogs.topKind(), 'discard')
    assert.equal(dialogs.requestCloseDialog('button'), true)
    requireTask('steal')
    assert.equal(dialogs.openDialog('steal'), true)
    dialogs.syncDialogs(snapshot({ stealFrom: [1] }), snapshot({ stealFrom: [1], viewer: 0 }))
    assert.equal(dialogs.topKind(), 'steal', 'still-mandated forced dialog stays')
    dialogs.syncDialogs(snapshot({ stealFrom: [1] }), snapshot())
    assert.equal(dialogs.topKind(), null, 'stolen-card completion closes the forced card')
    dialogs.resetDialogs()
  } finally { closeHarness(h) }
})

test('dialogs: reset and host dispose are idempotent and only the mounted host is ever asked to show/hide', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    dialogs.openDialog('trade')
    dialogs.resetDialogs()
    dialogs.resetDialogs()
    assert.deepEqual(h.state(), { open: [], settlement: false })
    // the single host was asked to show and then hide the card exactly once
    assert.deepEqual(h.hosted, ['trade', null])
    // reset again: no card is asked to show/hide again
    const afterReset = h.events.length
    dialogs.resetDialogs()
    assert.deepEqual(h.events.slice(afterReset), [], 'idempotent reset re-writes no card')
    // host unmount while a dialog is open: the unmount releases the controller state and is idempotent
    const h2 = harness()
    dialogs.openDialog('help')
    assert.deepEqual(h2.hosted, ['help'])
    const before = h2.events.length
    h2.stop(); h2.stop()
    assert.deepEqual(h2.state(), { open: [], settlement: false })
    assert.equal(dialogs.vueDialogOwnsTop(), false)
    assert.equal(h2.events.slice(before).some(e => e[0] === 'vue'), false, 'the disposed host is not asked to hide a card after teardown')
    // No host mounted: ordinary and forced kinds are both refused.
    assert.equal(dialogs.openDialog('trade'), false)
    assert.equal(dialogs.openDialog('discard'), false)
    assert.equal(dialogs.topKind(), null)
    dialogs.resetDialogs()
  } finally { closeHarness(h) }
})

test('dialogs: the host is told beforeOpen (opener capture) only when no Vue card was on top', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    dialogs.openDialog('trade')
    const before = () => h.events.filter(e => e[0] === 'before-open').map(e => e[1])
    assert.deepEqual(before(), ['trade'], 'first Vue dialog captures the opener')
    dialogs.openDialog('help') // Vue -> Vue switch keeps the original opener
    dialogs.openDialog('help') // re-open same kind does not recapture
    assert.deepEqual(before(), ['trade'], 'switching between Vue kinds does not replace the opener')
    requireTask('discard') // forced card preempts; ordinary kinds cannot preempt it
    assert.equal(dialogs.openDialog('cards'), false)
    assert.deepEqual([dialogs.topKind(), dialogs.vueDialogOwnsTop()], ['discard', true], 'the Vue forced card is on top')
    assert.equal(dialogs.requestCloseDialog('button'), true)
    assert.deepEqual([dialogs.topKind(), before()], [null, ['trade']], 'a replaced dialog is not restored behind a forced operation')
    dialogs.resetDialogs() // restart from an empty layer
    assert.equal(dialogs.openDialog('cards'), true)
    assert.deepEqual([dialogs.topKind(), before()], ['cards', ['trade', 'cards']], 'a fresh dialog session captures its opener again')
    dialogs.resetDialogs()
  } finally { closeHarness(h) }
})

test('dialogs: switching from trade to help and closing leaves no stale controller state after Escape', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    assert.equal(dialogs.openDialog('trade'), true)
    assert.deepEqual(h.state(), { open: ['trade'], settlement: false })
    assert.equal(dialogs.openDialog('help'), true)
    assert.deepEqual(h.state(), { open: ['help'], settlement: false })
    assert.deepEqual(h.hosted, ['trade', null, 'help'], 'the replaced trade is hidden by the same host before help shows')
    assert.equal(dialogs.requestCloseDialog('escape'), true)
    assert.deepEqual(h.state(), { open: [], settlement: false })
    assert.equal(dialogs.vueDialogOwnsTop(), false)
    assert.deepEqual(h.events.at(-1), ['vue', null], 'Escape closes through the host')
    assert.equal(dialogs.requestCloseDialog('escape'), false, 'a late Escape cannot close anything twice')
  } finally { closeHarness(h) }
})

test('dialogs: switching ordinary Vue kinds replaces rather than queues a hidden dialog', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    dialogs.openDialog('trade')
    dialogs.openDialog('help')
    assert.deepEqual(h.state().open, ['help'])
    dialogs.requestCloseDialog('button')
    assert.equal(dialogs.topKind(), null, 'the replaced trade cannot keep the overlay alive')
    assert.deepEqual(h.hosted, ['trade', null, 'help', null])
  } finally { closeHarness(h) }
})

test('dialogs: host disposal releases the open dialog so no disposed host can keep the overlay alive', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    dialogs.openDialog('trade')
    assert.equal(dialogs.vueDialogOwnsTop(), true)
    const before = h.events.length
    h.stop(); h.stop()
    assert.deepEqual(h.state(), { open: [], settlement: false }, 'the dialog belonged to the disposed host and is released with it')
    assert.equal(dialogs.vueDialogOwnsTop(), false)
    assert.deepEqual(h.events.slice(before), [], 'a late or repeated dispose never calls the disposed host')
    dialogs.resetDialogs()
    assert.deepEqual(h.events.slice(before), [], 'reset after disposal has nothing left to hide through the old host')
  } finally { closeHarness(h) }
})

test('dialogs: reset and settlement dismiss the open dialog through its only owner, the host', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    for (const dismiss of [dialogs.resetDialogs, dialogs.dismissDialogsForSettlement]) {
      assert.equal(dialogs.openDialog('trade'), true)
      h.events.length = 0
      dismiss()
      assert.equal(dialogs.topKind(), null)
      assert.deepEqual(h.state().open, [], 'no open kind survives reset or settlement takeover')
      assert.equal(dialogs.vueDialogOwnsTop(), false)
      assert.ok(h.events.some(e => e[0] === 'vue' && e[1] === null), 'the host is asked to hide the card')
    }
  } finally { dialogs.releaseSettlementDialogs(); closeHarness(h) }
})

test('dialogs: same-kind reopen, close and late closes use the single owner and release all state', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    dialogs.openDialog('trade')
    assert.deepEqual(h.events.filter(e => e[0] === 'before-open').length, 1, 'opening captures the opener once')
    h.events.length = 0
    assert.equal(dialogs.openDialog('trade'), true)
    assert.deepEqual(h.state(), { open: ['trade'], settlement: false })
    assert.deepEqual(h.hosted, ['trade', 'trade'], 'same-kind reopen asks the host to refocus without hiding the card')
    assert.equal(h.events.some(e => e[0] === 'before-open'), false, 'same-kind reopen never recaptures the opener')
    assert.equal(dialogs.requestCloseDialog('button'), true)
    assert.equal(dialogs.requestCloseDialog('button'), false, 'a second close (button repeat or late classic close) is a no-op')
    assert.equal(dialogs.requestCloseDialog('escape'), false)
    assert.equal(dialogs.topKind(), null)
    assert.equal(dialogs.vueDialogOwnsTop(), false)
    assert.deepEqual(h.hosted, ['trade', 'trade', null], 'the card is hidden exactly once through the host')
    assert.equal(dialogs.openDialog('help'), true)
    assert.equal(h.events.filter(e => e[0] === 'before-open').at(-1)[1], 'help', 'a fresh session captures the opener again')
    assert.equal(dialogs.requestCloseDialog('escape'), true, 'the new session closes normally')
    assert.equal(dialogs.topKind(), null)
    assert.deepEqual(h.hosted.slice(-2), ['help', null])
    assert.deepEqual(h.state(), { open: [], settlement: false })
    const afterClose = h.hosted.length
    dialogs.resetDialogs()
    assert.equal(h.hosted.length, afterClose, 'resetting an empty layer never re-hides or reopens a card')
  } finally { closeHarness(h) }
})

test('dialogs: forced snapshots replace ordinary dialogs in one pass and never resurrect them', () => {
  const h = harness()
  try {
    dialogs.resetDialogs()
    const prev = snapshot()
    dialogs.openDialog('trade')
    dialogs.syncDialogs(prev, snapshot({ players: [{ needDiscard: true }, {}] }))
    assert.equal(dialogs.topKind(), 'discard', 'the mandated card replaces the ordinary card in this publication')
    assert.deepEqual(h.hosted.slice(-2), [null, 'discard'])
    assert.equal(dialogs.openDialog('help'), false, 'ordinary opens stay refused while the forced discard is mandated')
    assert.equal(dialogs.topKind(), 'discard')
    dialogs.syncDialogs(snapshot({ players: [{ needDiscard: true }, {}] }), snapshot())
    assert.equal(dialogs.topKind(), null)
    assert.deepEqual(h.events.at(-1), ['vue', null], 'the host hides the card when the mandate ends')
    dialogs.openDialog('help')
    dialogs.syncDialogs(prev, snapshot({ current: 1 }))
    assert.equal(dialogs.topKind(), null, 'turn changes also dismiss ordinary cards')
  } finally { closeHarness(h) }
})

test('dialogs: a disposed focus callback cannot outlive or clear a replacement host callback', () => {
  const h = harness()
  let calls = 0
  const stopOld = dialogs.connectFocusFallback(() => { calls += 100 })
  const stopNew = dialogs.connectFocusFallback(() => { calls++ })
  try {
    dialogs.resetDialogs()
    stopOld(); stopOld()
    dialogs.openDialog('help')
    dialogs.requestCloseDialog('escape')
    assert.equal(calls, 1)
    stopNew(); stopNew()
    dialogs.openDialog('help')
    dialogs.requestCloseDialog('button')
    assert.equal(calls, 1, 'unmounted focus handling is never called again')
  } finally { stopNew(); closeHarness(h) }
})

test('actions: submitGameAction forwards the exact action once to the installed typed gate (not window.act)', async () => {
  // The recording send below is the connection boundary of the real gate.
  const sent = []
  const stop = actions.installActionGate(command => { sent.push(command); actions.releaseGameAction(); return true }, () => {})
  try {
    const action = { type: 'bankTrade', give: 'wood', want: 'brick' }
    assert.equal(bridge.submitGameAction(action), true)
    assert.equal(sent.length, 1)
    assert.deepEqual(Object.keys(sent[0]), ['type', 'action'])
    assert.equal(sent[0].type, 'action')
    assert.equal(sent[0].action, action, 'the same action object reaches the connection (no copy/rewrite)')
    assert.deepEqual(Object.keys(sent[0].action), ['type', 'give', 'want'])
    // A refusing connection returns false and is not retried or turned into success.
    let refusals = 0
    const stopRefusing = actions.installActionGate(() => { refusals++; return false }, () => {})
    try {
      assert.equal(bridge.submitGameAction(action), false)
      assert.equal(refusals, 1)
    } finally { stopRefusing() }
    // A throwing connection does not fabricate success either.
    const stopThrowing = actions.installActionGate(() => { throw new Error('socket closed') }, () => {})
    try {
      assert.throws(() => bridge.submitGameAction(action), /socket closed/)
    } finally { stopThrowing() }
    // The bridge follows the installed gate, never window.act resolved at call time.
    const swapped = []
    const stopSwapped = actions.installActionGate(value => { swapped.push(value); actions.releaseGameAction(); return true }, () => {})
    try {
      globalThis.window = { act() { throw new Error('new code must not call window.act') } }
      assert.equal(bridge.submitGameAction({ type: 'roll' }), true)
      assert.deepEqual(swapped, [{ type: 'action', action: { type: 'roll' } }])
    } finally { stopSwapped() }
    // Non-boolean truthy connection results are not success.
    const stopTruthy = actions.installActionGate(() => 'ok', () => {})
    try {
      assert.equal(bridge.submitGameAction({ type: 'roll' }), false)
    } finally { stopTruthy() }
  } finally {
    stop()
  }
})

test('actions: uninitialized gate returns false without calling window.act', async () => {
  // loadFrontend('bridge/actions.ts') is an isolated module graph with no gate installed.
  const previous = globalThis.window
  try {
    // Only a legacy window.act is present; the typed entry never calls it.
    globalThis.window = { act() { throw new Error('new code must not call window.act') } }
    assert.equal(bridge.submitGameAction({ type: 'roll' }), false)
    globalThis.window = {}
    assert.equal(bridge.submitGameAction({ type: 'roll' }), false)
    delete globalThis.window
    assert.equal(bridge.submitGameAction({ type: 'roll' }), false)
  } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
})

const loadClock = () => loadFrontend('state/clock.ts')

function clockSnapshot(overrides = {}) {
  return snapshot({
    serverNow: 120000, startedAt: 60000, endedAt: null, winner: null,
    settings: { actionSeconds: 30 },
    players: [{ name: '甲', kind: 'human' }, { name: '乙', kind: 'bot' }],
    timers: [{ actor: 0, kind: 'turn', deadline: 150000 }],
    ...overrides,
  })
}

test('clock: absolute deadlines survive in-place redraws and a reconnect snapshot', async () => {
  const clock = await loadClock()
  const state = clockSnapshot()
  clock.recordClockSnapshot(state, 500)
  assert.equal(clock.serverNowAt(1500), 121000)
  assert.equal(clock.actionTimerDisplay(state, clock.serverNowAt(1500)).text, '00:29')
  // Local fixture writes do not represent a server message.
  state.serverNow = 220000
  assert.equal(clock.serverNowAt(2500), 122000)
  const reconnect = clockSnapshot({ serverNow: 122000 })
  clock.recordClockSnapshot(reconnect, 2500)
  assert.equal(clock.actionTimerDisplay(reconnect, clock.serverNowAt(3000)).text, '00:28')
  assert.equal(clock.gameDurationDisplay(reconnect, clock.serverNowAt(3000)), '00:01:02')
  assert.equal(clock.gameDurationDisplay(clockSnapshot({ endedAt: 125000 }), 480000), '00:01:05')
})

test('clock: viewer timer preference preserves absolute deadline and actor ordering', async () => {
  const { selectViewerTimer } = await loadClock()
  const self = { actor: 0, kind: 'discard', deadline: 149000 }
  const laterSelf = { actor: 0, kind: 'turn', deadline: 150000 }
  const main = { actor: 1, kind: 'setup', deadline: 145000 }
  const another = { actor: 1, kind: 'offer', deadline: 142000 }
  const sameDeadline = { ...another, actor: 2 }
  const timers = [sameDeadline, laterSelf, main, another, self]
  assert.equal(selectViewerTimer(clockSnapshot({ timers })), self)
  assert.equal(selectViewerTimer(clockSnapshot({ viewer: 3, timers })), main)
  assert.equal(selectViewerTimer(clockSnapshot({ viewer: -1, timers })), main)
  assert.equal(selectViewerTimer(clockSnapshot({ viewer: -1, timers: [sameDeadline, another] })), another)
  assert.equal(selectViewerTimer(clockSnapshot({ timers: [another] })), null)
  assert.equal(selectViewerTimer(clockSnapshot({ phase: 'over', timers })), null)
  assert.equal(selectViewerTimer(clockSnapshot({ winner: 0, timers })), null)
  assert.deepEqual(timers, [sameDeadline, laterSelf, main, another, self], 'timer selection does not reorder the snapshot')
})

test('clock: rounding, progress, urgency, and expiry derive from the same instant', async () => {
  const { actionTimerDisplay } = await loadClock()
  const state = clockSnapshot()
  const before = actionTimerDisplay(state, 139999)
  assert.deepEqual([before.text, before.urgent, before.expired], ['00:11', false, false])
  const urgent = actionTimerDisplay(state, 140000)
  assert.deepEqual([urgent.text, urgent.urgent, urgent.progress, urgent.aria, urgent.title],
    ['00:10', true, '0.3333', '你的回合，剩余 10 秒', '行动超时后由系统自动继续'])
  assert.equal(actionTimerDisplay(state, 149999).text, '00:01')
  const expired = actionTimerDisplay(state, 150000)
  assert.deepEqual([expired.text, expired.urgent, expired.expired, expired.progress, expired.aria, expired.title],
    ['00:00', false, true, '0.0000', '你的回合，时间已到，正在等待系统处理', '时间已到，正在等待系统处理'])
  assert.equal(actionTimerDisplay(state, 110000).progress, '1.0000')
  assert.equal(actionTimerDisplay(clockSnapshot({ settings: { actionSeconds: 0 } }), 145000).progress, '0.0000')
  assert.equal(actionTimerDisplay(clockSnapshot({ timers: [] }), 150000), null)
  assert.equal(actionTimerDisplay(clockSnapshot({ viewer: 1 }), 145000).label, '甲 的回合')
  assert.equal(actionTimerDisplay(clockSnapshot({ viewer: -1, timers: [{ actor: 1, kind: 'offer', deadline: 150000 }] }), 145000).label, '乙 · 2 号 回应交易')
})

test('clock: repeated starts share a scheduler and visible resume samples elapsed time once', async () => {
  const clock = await loadClock()
  let now = 500
  const scheduled = new Map()
  const visible = new Set()
  let nextId = 0
  const platform = {
    now: () => now,
    schedule(tick, delay) {
      assert.equal(delay, 250)
      scheduled.set(++nextId, tick)
      return nextId
    },
    cancel: id => scheduled.delete(id),
    listenVisible(tick) {
      visible.add(tick)
      return () => visible.delete(tick)
    },
  }
  const state = clockSnapshot()
  clock.recordClockSnapshot(state, now)
  const legacy = []
  const vue = []
  const stopLegacy = clock.subscribeDisplayClock(() => legacy.push(clock.gameDurationDisplay(state)))
  const stopVue = clock.subscribeDisplayClock(() => vue.push(clock.actionTimerDisplay(state).text))
  const stop = clock.startDisplayClock(platform)
  try {
    assert.equal(clock.startDisplayClock(platform), stop)
    assert.deepEqual([scheduled.size, visible.size], [1, 1])
    assert.deepEqual([legacy, vue], [['00:01:00'], ['00:30']])
    now += 1001
    for (const tick of scheduled.values()) tick()
    assert.deepEqual([legacy.at(-1), vue.at(-1)], ['00:01:01', '00:29'])
    now += 40000
    for (const resume of visible) resume()
    assert.deepEqual([legacy.at(-1), vue.at(-1), legacy.length, vue.length], ['00:01:41', '00:00', 3, 3])
    stop()
    stop()
    assert.deepEqual([scheduled.size, visible.size], [0, 0])
    stopVue()
    const restart = clock.startDisplayClock(platform)
    try {
      assert.deepEqual([scheduled.size, visible.size, legacy.length, vue.length], [1, 1, 4, 3])
      stop()
      assert.deepEqual([scheduled.size, visible.size], [1, 1], 'a stale disposer cannot stop the new lifetime')
    } finally { restart() }
  } finally {
    stop()
    stopLegacy()
    stopVue()
  }
})
