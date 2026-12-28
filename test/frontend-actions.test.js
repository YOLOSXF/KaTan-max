import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

// T5: the typed action gate is the one pending truth. These tests drive the
// real module with injected recording senders; the legacy window.act is only
// the compatibility forward to the installed gate.
const actions = await loadFrontend('state/actions.ts')
const bridge = await loadFrontend('bridge/actions.ts')
const graph = await loadFrontend('../test/actions-entry.js')

function recordingSend(result = true) {
  const sent = []
  const send = command => { sent.push(command); return result }
  return { send, sent }
}

function gate(t, result = true) {
  const rec = recordingSend(result)
  let rolls = 0
  const g = actions.createActionGate(rec.send, () => { rolls++ })
  t.after(() => g.release())
  return { g, rec, rolls: () => rolls }
}

test('actions: an accepted action is handed to the connection exactly once as {type:"action", action}', t => {
  const { g, rec, rolls } = gate(t)
  assert.equal(g.pending, false)
  const action = { type: 'bankTrade', give: 'wood', want: 'brick' }
  assert.equal(g.submit(action), true)
  assert.equal(g.pending, true)
  assert.equal(rec.sent.length, 1)
  assert.deepEqual(Object.keys(rec.sent[0]), ['type', 'action'])
  assert.equal(rec.sent[0].type, 'action')
  assert.equal(rec.sent[0].action, action, 'the same action object is forwarded (no copy/rewrite)')
  assert.deepEqual(action, { type: 'bankTrade', give: 'wood', want: 'brick' }, 'the payload is untouched')
  assert.equal(rolls(), 0, 'a non-roll action never notifies the local dice motion')
})

test('actions: a second submission while pending is refused without send or animation', t => {
  const { g, rec, rolls } = gate(t)
  const first = { type: 'roll' }
  assert.equal(g.submit(first), true)
  assert.equal(rolls(), 1)
  assert.equal(g.submit({ type: 'roll' }), false)
  assert.equal(g.submit({ type: 'endTurn' }), false)
  assert.equal(g.pending, true, 'the refusal does not release the pending action')
  assert.equal(rec.sent.length, 1, 'only the accepted action reaches the connection')
  assert.equal(rolls(), 1, 'no second local-roll animation')
})

test('actions: a reentrant submit from inside send is refused before it can send again', t => {
  const sent = []
  let inner = null
  let rolls = 0
  const g = actions.createActionGate(command => {
    sent.push(command)
    // The connection layer calls back into the gate while the first send is in flight.
    inner = g.submit({ type: 'endTurn' })
    assert.equal(g.pending, true, 'pending is set before the send is attempted')
    return true
  }, () => { rolls++ })
  t.after(() => g.release())
  assert.equal(g.submit({ type: 'roll' }), true)
  assert.equal(inner, false, 'the reentrant call is refused')
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0], { type: 'action', action: { type: 'roll' } })
  assert.equal(rolls, 1, 'local roll animation only for the accepted roll')
})

test('actions: the local roll animation is notified once only for an accepted roll action', t => {
  const rec = recordingSend(true)
  let rolls = 0
  const g = actions.createActionGate(rec.send, () => { rolls++ })
  t.after(() => g.release())
  assert.equal(g.submit({ type: 'buyDev' }), true)
  assert.equal(rolls, 0)
  g.release()
  assert.equal(g.submit({ type: 'playKnight' }), true)
  assert.equal(rolls, 0)
  g.release()
  assert.equal(g.submit({ type: 'roll' }), true)
  assert.equal(rolls, 1, 'one notification for the accepted roll')
  g.release()
  assert.equal(g.submit({ type: 'roll' }), true)
  assert.equal(rolls, 2, 'a new accepted roll after release animates again')
  assert.equal(rec.sent.length, 4)
})

test('actions: a refused send stays idle, returns false, never animates and is never retried', () => {
  const rec = recordingSend(false)
  let rolls = 0
  const g = actions.createActionGate(rec.send, () => { rolls++ })
  assert.equal(g.submit({ type: 'roll' }), false)
  assert.equal(g.pending, false, 'a failed send does not become pending')
  assert.equal(rolls, 0, 'no local dice motion for a refused roll')
  assert.equal(rec.sent.length, 1, 'one attempt, no automatic retry')
  // A throwing connection layer also leaves the gate idle and the error propagates.
  const boom = actions.createActionGate(() => { throw new Error('socket closed') }, () => { rolls++ })
  assert.throws(() => boom.submit({ type: 'roll' }), /socket closed/)
  assert.equal(boom.pending, false)
  assert.equal(rolls, 0)
  // A non-boolean truthy result is not success.
  const truthy = actions.createActionGate(() => 'ok', () => { rolls++ })
  assert.equal(truthy.submit({ type: 'roll' }), false)
  assert.equal(truthy.pending, false)
  assert.equal(rolls, 0)
})

test('actions: release clears pending idempotently and only the pending flag', t => {
  const { g, rec, rolls } = gate(t)
  assert.equal(g.submit({ type: 'roll' }), true)
  g.release()
  assert.equal(g.pending, false)
  g.release()
  assert.equal(g.pending, false, 'repeated release is harmless')
  assert.equal(g.submit({ type: 'endTurn' }), true, 'the gate is idle again after release')
  assert.equal(g.pending, true)
  assert.equal(rec.sent.length, 2)
  assert.equal(rolls(), 1)
})

test('actions: uninitialized module-level submit returns false without sending', async () => {
  // loadFrontend bundles an isolated module graph, so nothing is installed yet.
  assert.equal(actions.submitGameAction({ type: 'roll' }), false)
  const previous = globalThis.window
  try {
    // An old-style global forward by itself never becomes the typed gate.
    globalThis.window = { legacyGate() { throw new Error('new code must not call a legacy global') } }
    assert.equal(actions.submitGameAction({ type: 'roll' }), false)
  } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
})

test('actions: one installed gate is shared by the module entry, the bridge and the classic forward', t => {
  const rec = recordingSend(true)
  let rolls = 0
  const dispose = graph.installActionGate(rec.send, () => { rolls++ })
  t.after(() => dispose())
  const action = { type: 'offerTrade', give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 }, want: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 }, targets: [1] }
  assert.equal(graph.submitViaBridge(action), true)
  assert.equal(graph.submitViaBridge(action), false, 'the bridge forwards to the same gate, which is now pending')
  assert.equal(rec.sent.length, 1, 'both typed entries share the single pending truth')
  graph.releaseGameAction()
  assert.equal(graph.isActionPending(), false)
  assert.equal(graph.submitViaBridge({ type: 'roll' }), true)
  assert.equal(graph.isActionPending(), true)
  assert.equal(rolls, 1)
})

test('actions: the bridge follows the installed gate, not a legacy global resolved at call time', t => {
  const rec = recordingSend(false)
  const dispose = graph.installActionGate(rec.send, () => { throw new Error('no animation for a refused roll') })
  t.after(() => dispose())
  const previous = globalThis.window
  let legacyGateCalls = 0
  try {
    const action = { type: 'bankTrade', give: 'wood', want: 'brick' }
    globalThis.window = {
      submitGameAction: () => { throw new Error('the bridge must not call a window submit function either') },
      legacyGate() { legacyGateCalls++; return true },
    }
    assert.equal(graph.submitViaBridge(action), false, 'the installed gate refused the send')
    assert.equal(rec.sent.length, 1, 'the refusal forwards exactly once')
    assert.equal(legacyGateCalls, 0, 'the bridge never calls a legacy global forward')
    // A successful send still returns exactly what the gate returned.
    const ok = recordingSend(true)
    const disposeOk = graph.installActionGate(ok.send, () => {})
    t.after(() => disposeOk())
    assert.equal(graph.submitViaBridge(action), true)
    assert.equal(ok.sent.length, 1)
    assert.equal(ok.sent[0].action, action, 'the same action object reaches the connection')
    assert.equal(legacyGateCalls, 0)
  } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
})

test('actions: installing replaces the previous gate, and disposing it clears the shared entry', t => {
  const first = recordingSend(true)
  const second = recordingSend(true)
  const disposeFirst = graph.installActionGate(first.send, () => {})
  t.after(() => disposeFirst())
  const disposeSecond = graph.installActionGate(second.send, () => {})
  t.after(() => disposeSecond())
  assert.equal(graph.submitViaBridge({ type: 'roll' }), true)
  assert.equal(first.sent.length, 0, 'a replaced gate is never called again')
  assert.equal(second.sent.length, 1)
  disposeSecond()
  assert.equal(graph.submitViaBridge({ type: 'roll' }), false, 'a disposed gate refuses')
  assert.equal(second.sent.length, 1)
  // Disposing the already-replaced first installer must not clear the current gate
  // (it is a no-op because the gate it installed is already gone).
  disposeFirst()
  const third = recordingSend(true)
  const disposeThird = graph.installActionGate(third.send, () => {})
  t.after(() => disposeThird())
  disposeFirst()
  assert.equal(graph.submitViaBridge({ type: 'roll' }), true, 'a stale dispose cannot clear a newer installation')
  assert.equal(third.sent.length, 1)
})

test('actions: pending from a disposed gate cannot affect the next gate or session', t => {
  const old = recordingSend(true)
  const oldGate = graph.createActionGate(old.send, () => {})
  const oldDispose = graph.installActionGate(old.send, () => {})
  t.after(() => oldDispose())
  assert.equal(graph.submitViaBridge({ type: 'roll' }), true)
  assert.equal(graph.isActionPending(), true)
  oldDispose()
  assert.equal(graph.isActionPending(), false)
  assert.equal(graph.submitViaBridge({ type: 'endTurn' }), false, 'no gate after dispose')
  const fresh = recordingSend(true)
  let rolls = 0
  const freshDispose = graph.installActionGate(fresh.send, () => { rolls++ })
  t.after(() => freshDispose())
  assert.equal(graph.isActionPending(), false, 'the new installation starts idle')
  assert.equal(graph.submitViaBridge({ type: 'roll' }), true, 'the old pending flag cannot refuse the new gate')
  assert.equal(fresh.sent.length, 1)
  assert.equal(rolls, 1)
  // Releasing the old, independent gate has no effect on the installed one.
  oldGate.release()
  assert.equal(graph.isActionPending(), true, 'an old gate release cannot clear the new pending state')
  assert.equal(graph.submitViaBridge({ type: 'roll' }), false)
  assert.equal(fresh.sent.length, 1)
})

test('actions: the installed gate rejects while pending through its own state', t => {
  const rec = recordingSend(true)
  const dispose = graph.installActionGate(rec.send, () => {})
  t.after(() => dispose())
  assert.equal(graph.submitViaBridge({ type: 'roll' }), true)
  assert.equal(graph.isActionPending(), true)
  assert.equal(graph.submitViaBridge({ type: 'roll' }), false, 'the installed gate enforces the pending refusal')
  assert.equal(graph.submitViaBridge({ type: 'endTurn' }), false)
  assert.equal(rec.sent.length, 1)
  graph.releaseGameAction()
  assert.equal(graph.isActionPending(), false)
  assert.equal(graph.submitViaBridge({ type: 'endTurn' }), true)
  assert.equal(rec.sent.length, 2)
})

test('actions: installing another gate drops the previous pending state', t => {
  const a = recordingSend(true)
  const b = recordingSend(true)
  const disposeA = graph.installActionGate(a.send, () => {})
  t.after(() => disposeA())
  assert.equal(graph.submitViaBridge({ type: 'roll' }), true)
  assert.equal(graph.isActionPending(), true)
  const disposeB = graph.installActionGate(b.send, () => {})
  t.after(() => disposeB())
  assert.equal(graph.isActionPending(), false, 'a fresh installation never inherits pending')
  assert.equal(graph.submitViaBridge({ type: 'roll' }), true)
  assert.equal(b.sent.length, 1)
  // Releasing through the old installer has no effect on B.
  disposeA()
  assert.equal(graph.isActionPending(), true)
  assert.equal(graph.submitViaBridge({ type: 'roll' }), false)
})


// --- Lifecycle wiring: the minimal lifecycle adapter owns the single pending
// gate's release, the once-armed local-roll notification and the startup
// install/dispose pair used by main.ts. The session -> adapter composition is
// covered by the browser suites and by the bridge tests below. -------------
const noHooks = {}

test('lifecycle: without an installed adapter the module-level entry still submits and release helpers are inert', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const sent = []
  const dispose = isolated.installActionGate(command => { sent.push(command); return true }, () => {})
  try {
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true)
    assert.equal(isolated.isActionPending(), true)
    assert.equal(isolated.armedLocalRoll(), true, 'the accepted roll arms its optimistic motion')
    isolated.releaseGameAction()
    assert.equal(isolated.isActionPending(), false)
    isolated.releaseLocalRoll()
    assert.equal(isolated.armedLocalRoll(), false)
    isolated.disconnected()
    assert.equal(isolated.isActionPending(), false)
    isolated.resetActions()
    assert.equal(isolated.isActionPending(), false)
  } finally { dispose() }
})

test('lifecycle: installing an adapter replaces the previous one and its disposer only removes itself', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const seen = []
  const disposeGate = isolated.installActionGate(() => true, () => {})
  try {
    const first = isolated.connectActionLifecycle({ onMessage: message => seen.push(['first', message.type]) })
    const second = isolated.connectActionLifecycle({ onMessage: message => seen.push(['second', message.type]) })
    // Stopping the already-replaced first adapter must not clear the current one.
    first()
    second()
    const stop = isolated.connectActionLifecycle({ onMessage: message => seen.push(['third', message.type]) })
    isolated.submitGameAction({ type: 'roll' })
    isolated.messageActions({ type: 'state' })
    assert.deepEqual(seen, [['third', 'state']], 'the newest adapter is the only active one')
    stop()
  } finally { disposeGate() }
})

test('lifecycle: the current session state releases pending and consumes an armed roll before the caller sees it', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const disposeGate = isolated.installActionGate(() => true, () => {})
  const order = []
  const stop = isolated.connectActionLifecycle({
    onMessage: message => order.push(['hook', message.type, isolated.armedLocalRoll()]),
  })
  try {
    isolated.submitGameAction({ type: 'roll' })
    assert.equal(isolated.armedLocalRoll(), true)
    isolated.messageActions({ type: 'state' })
    assert.equal(isolated.isActionPending(), false, 'a state message releases the pending action')
    assert.equal(isolated.armedLocalRoll(), false, 'the optimistic roll motion is consumed by the following snapshot')
    assert.deepEqual(order, [['hook', 'state', false]], 'the roll is released and consumed before hooks read it')
    // Pending was already clear: another state is a harmless no-op.
    isolated.messageActions({ type: 'state' })
    assert.equal(isolated.isActionPending(), false)
    assert.equal(isolated.armedLocalRoll(), false)
  } finally { stop(); disposeGate() }
})

test('lifecycle: an error releases pending and motion; a manual retry still sends once and arms once', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const sent = []
  let rolls = 0
  const disposeGate = isolated.installActionGate(command => { sent.push(command); return true }, () => { rolls++ })
  const stop = isolated.connectActionLifecycle(noHooks)
  try {
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true)
    assert.equal(rolls, 1)
    isolated.messageActions({ type: 'error' })
    assert.equal(isolated.isActionPending(), false)
    assert.equal(isolated.armedLocalRoll(), false)
    assert.equal(sent.length, 1, 'the error never replays the action')
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true, 'manual retry after the error')
    assert.equal(sent.length, 2)
    assert.equal(rolls, 2)
    assert.equal(isolated.armedLocalRoll(), true)
  } finally { stop(); disposeGate() }
})

test('lifecycle: bot progress and ordinary room updates are not completion signals; reset-to-waiting is', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const disposeGate = isolated.installActionGate(() => true, () => {})
  const stop = isolated.connectActionLifecycle(noHooks)
  try {
    isolated.submitGameAction({ type: 'roll' })
    isolated.messageActions({ type: 'bot-progress' })
    assert.equal(isolated.isActionPending(), true, 'bot progress never releases pending')
    assert.equal(isolated.armedLocalRoll(), true, 'bot progress never consumes the armed roll')
    isolated.messageActions({ type: 'room' })
    assert.equal(isolated.isActionPending(), true, 'an ordinary room update keeps pending')
    assert.equal(isolated.armedLocalRoll(), true)
    isolated.resetActions()
    assert.equal(isolated.isActionPending(), false, 'a reset to the waiting room clears pending')
    assert.equal(isolated.armedLocalRoll(), false)
    // A reset while nothing is pending is harmless.
    isolated.resetActions()
    assert.equal(isolated.isActionPending(), false)
  } finally { stop(); disposeGate() }
})

test('lifecycle: disconnect releases pending and motion; a new gate never inherits the old pending flag', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const firstSent = []
  const disposeFirst = isolated.installActionGate(command => { firstSent.push(command); return true }, () => {})
  const stopFirst = isolated.connectActionLifecycle(noHooks)
  isolated.submitGameAction({ type: 'roll' })
  assert.equal(isolated.isActionPending(), true)
  isolated.disconnected()
  assert.equal(isolated.isActionPending(), false)
  assert.equal(isolated.armedLocalRoll(), false)
  disposeFirst()
  stopFirst()
  // A new session installs a fresh gate and adapter.
  const secondSent = []
  const disposeSecond = isolated.installActionGate(command => { secondSent.push(command); return true }, () => {})
  const stopSecond = isolated.connectActionLifecycle(noHooks)
  try {
    assert.equal(isolated.isActionPending(), false, 'the new installation starts idle')
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true, 'the old pending flag cannot refuse the new gate')
    assert.equal(secondSent.length, 1)
    assert.equal(firstSent.length, 1, 'nothing is delivered to a replaced gate')
    isolated.disconnected()
    assert.equal(isolated.isActionPending(), false)
  } finally { stopSecond(); disposeSecond() }
})

test('lifecycle: the classic motion hook is notified only for the accepted roll, and taking it consumes the arm once', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  let rolls = 0
  const disposeGate = isolated.installActionGate(command => command.action.type !== 'endTurn', () => { rolls++ })
  const stop = isolated.connectActionLifecycle(noHooks)
  try {
    assert.equal(isolated.submitGameAction({ type: 'endTurn' }), false, 'a refused send never notifies the roll motion')
    assert.equal(rolls, 0)
    assert.equal(isolated.armedLocalRoll(), false)
    assert.equal(isolated.submitGameAction({ type: 'buyDev' }), true, 'an accepted non-roll action')
    assert.equal(rolls, 0)
    assert.equal(isolated.armedLocalRoll(), false)
    assert.equal(isolated.submitGameAction({ type: 'roll' }), false, 'the pending action still refuses a second action')
    assert.equal(rolls, 0)
    isolated.releaseGameAction()
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true)
    assert.equal(rolls, 1, 'one notification for the accepted roll')
    assert.equal(isolated.armedLocalRoll(), true)
    assert.equal(isolated.takeLocalRoll(), true, 'taking the arm reports it was armed')
    assert.equal(isolated.takeLocalRoll(), false, 'a second take is empty (animated once)')
    assert.equal(isolated.armedLocalRoll(), false)
    isolated.releaseLocalRoll()
    assert.equal(isolated.armedLocalRoll(), false)
  } finally { stop(); disposeGate() }
})

test('lifecycle: installActionBridge composes gate and adapter and its disposer clears both', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const sent = []
  let rolls = 0
  const seen = []
  const dispose = isolated.installActionBridge(
    command => { sent.push(command); return true },
    () => { rolls++ },
    { onMessage: message => seen.push(message.type), onDisconnect: () => seen.push('disconnect') },
  )
  assert.equal(isolated.submitGameAction({ type: 'roll' }), true)
  assert.equal(isolated.isActionPending(), true)
  assert.equal(rolls, 1)
  isolated.messageActions({ type: 'state' })
  assert.equal(isolated.isActionPending(), false)
  assert.equal(isolated.armedLocalRoll(), false)
  assert.deepEqual(seen, ['state'])
  assert.equal(isolated.submitGameAction({ type: 'endTurn' }), true)
  dispose()
  assert.equal(isolated.isActionPending(), false, 'dispose clears pending')
  assert.equal(isolated.submitGameAction({ type: 'endTurn' }), false, 'a disposed gate refuses')
  assert.equal(sent.length, 2)
  isolated.disconnected()
  assert.deepEqual(seen, ['state'], 'a disposed adapter is not called')
})

test('lifecycle: hooks receive every current-session message type unchanged', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const hook = { messages: [], errors: 0, disconnects: 0 }
  const disposeGate = isolated.installActionGate(() => true, () => {})
  const stop = isolated.connectActionLifecycle({
    onMessage: message => hook.messages.push(message.type),
    onDisconnect: () => hook.disconnects++,
  })
  try {
    isolated.messageActions({ type: 'state' })
    isolated.messageActions({ type: 'error' })
    isolated.messageActions({ type: 'bot-progress' })
    isolated.messageActions({ type: 'room' })
    isolated.messageActions({ type: 'joined' })
    isolated.disconnected()
    assert.deepEqual(hook.messages, ['state', 'error', 'room', 'joined'], 'bot-progress is never a completion signal and is not forwarded to the action lifecycle')
    assert.equal(hook.disconnects, 1)
  } finally { stop(); disposeGate() }
})

// --- Ordering gap: a current-session completion signal delivered synchronously
// from inside send() must cancel the trailing local-roll notification of that
// accepted roll. The gate stays one pending truth: no second variable. --------
test('ordering: a current-session state released during send cancels the trailing local-roll arm', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  let rolls = 0
  const stop = isolated.connectActionLifecycle(noHooks)
  const dispose = isolated.installActionGate(command => {
    // The connection layer delivers the authoritative state synchronously while
    // still inside the send call (e.g. a local socket/echo path).
    isolated.messageActions({ type: 'state' })
    return true
  }, () => { rolls++ })
  try {
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true, 'the accepted send still reports success')
    assert.equal(rolls, 0, 'the local roll notification waits for the send to return')
    assert.equal(isolated.isActionPending(), false, 'the synchronous state released the pending action')
    assert.equal(isolated.armedLocalRoll(), false, 'the accepted roll cannot re-arm motion after its state arrived')
    assert.equal(isolated.takeLocalRoll(), false, 'no local roll can be consumed after the state already arrived')
  } finally { stop(); dispose() }
})

test('ordering: error, disconnect, reset and dispose during send all cancel the trailing local roll', async () => {
  for (const signal of ['error', 'disconnect', 'reset', 'dispose']) {
    const isolated = await loadFrontend('state/actions.ts')
    let rolls = 0
    let dispose = () => {}
    const stop = isolated.connectActionLifecycle(noHooks)
    dispose = isolated.installActionGate(() => {
      if (signal === 'error') isolated.messageActions({ type: 'error' })
      else if (signal === 'disconnect') isolated.disconnected()
      else if (signal === 'reset') isolated.resetActions()
      else dispose()
      return true
    }, () => { rolls++ })
    try {
      assert.equal(isolated.submitGameAction({ type: 'roll' }), true, `${signal}: accepted send`)
      assert.equal(rolls, 0, `${signal}: no trailing local roll after the completion signal`)
      assert.equal(isolated.armedLocalRoll(), false, `${signal}: nothing armed`)
      assert.equal(isolated.isActionPending(), false, `${signal}: pending released`)
    } finally { stop(); dispose() }
  }
})

test('ordering: a normal accepted roll still notifies exactly once and arms once; a later state consumes it', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  let rolls = 0
  const stop = isolated.connectActionLifecycle(noHooks)
  const dispose = isolated.installActionGate(() => true, () => { rolls++ })
  try {
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true)
    assert.equal(rolls, 1, 'one notification after a normal send')
    assert.equal(isolated.armedLocalRoll(), true)
    assert.equal(isolated.submitGameAction({ type: 'roll' }), false)
    assert.equal(rolls, 1, 'a refused duplicate never notifies')
    isolated.messageActions({ type: 'state' })
    assert.equal(isolated.armedLocalRoll(), false)
    assert.equal(isolated.isActionPending(), false)
  } finally { stop(); dispose() }
})

test('ordering: the createActionGate contract is unchanged for a synchronous state inside send', () => {
  // Direct gate tests have no lifecycle; the gate itself stays exactly as the brief
  // specifies (pending every attempt, roll once on accepted roll, false on refusal).
  const sent = []
  let rolls = 0
  const g = graph.createActionGate(command => {
    sent.push(command)
    g.release()
    return true
  }, () => { rolls++ })
  assert.equal(g.submit({ type: 'roll' }), true)
  assert.deepEqual(sent, [{ type: 'action', action: { type: 'roll' } }])
  assert.equal(rolls, 1, 'createActionGate is the plain gate; the installed-gate generation guard is separate')
  assert.equal(g.pending, false, 'send released it synchronously')
})

test('ordering: a throwing local-roll callback never allows a duplicate send and loses no pending truth', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const sent = []
  const stop = isolated.connectActionLifecycle(noHooks)
  const dispose = isolated.installActionGate(command => { sent.push(command); return true }, () => { throw new Error('motion failed') })
  try {
    assert.throws(() => isolated.submitGameAction({ type: 'roll' }), /motion failed/, 'the callback error surfaces')
    assert.equal(sent.length, 1, 'the send happened exactly once')
    assert.equal(isolated.isActionPending(), true, 'the accepted send stays pending: no duplicate send is allowed on failure')
    assert.equal(isolated.submitGameAction({ type: 'roll' }), false, 'a retry while the accepted action is pending is refused')
    assert.equal(sent.length, 1, 'still one send')
    isolated.messageActions({ type: 'state' })
    assert.equal(isolated.isActionPending(), false, 'the current-session state releases it')
  } finally { stop(); dispose() }
})

test('ordering: a throwing onLocalRoll after a refused send leaves the gate idle and never sends again', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  const sent = []
  const stop = isolated.connectActionLifecycle(noHooks)
  const dispose = isolated.installActionGate(command => { sent.push(command); return false }, () => { throw new Error('must not run') })
  try {
    assert.equal(isolated.submitGameAction({ type: 'roll' }), false, 'a refused send never notifies the roll motion')
    assert.equal(sent.length, 1)
    assert.equal(isolated.isActionPending(), false)
    assert.equal(isolated.armedLocalRoll(), false)
  } finally { stop(); dispose() }
})

test('ordering: a later accepted roll after the cancelled one still notifies exactly once', async () => {
  const isolated = await loadFrontend('state/actions.ts')
  let rolls = 0
  let syncState = true
  const stop = isolated.connectActionLifecycle(noHooks)
  const dispose = isolated.installActionGate(() => {
    if (syncState) isolated.messageActions({ type: 'state' })
    return true
  }, () => { rolls++ })
  try {
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true)
    assert.equal(rolls, 0, 'the first roll is cancelled by its synchronous state')
    assert.equal(isolated.armedLocalRoll(), false)
    syncState = false
    assert.equal(isolated.submitGameAction({ type: 'roll' }), true, 'a later roll is accepted normally')
    assert.equal(rolls, 1, 'the later accepted roll notifies exactly once')
    assert.equal(isolated.armedLocalRoll(), true)
    assert.equal(isolated.takeLocalRoll(), true)
    assert.equal(isolated.takeLocalRoll(), false)
  } finally { stop(); dispose() }
})
