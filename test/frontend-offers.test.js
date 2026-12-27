import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

const {
  setSnapshot, beginProduction, displayOwnRes, notifySnapshot, offerView, observeOffers,
  dismissOffer, reopenOffer, submitOffer, resetDialogs, dismissDialogsForSettlement, attachForcedHost,
  releaseSettlementDialogs, openDialog, requestCloseDialog, dialogState, offerOwnsTop,
  installActionGate, releaseGameAction,
} = await loadFrontend('../test/trade-entry.js')
const bundle = (wood = 0, ore = 0) => ({ wood, brick: 0, sheep: 0, wheat: 0, ore })
function setup(t, viewer = 0) {
  const offer = { from: 0, fromName: '甲', fromColor: '#3f7b9b', give: bundle(1), want: bundle(0, 2), targets: [1, 2], rejected: [] }
  const state = {
    id: 'game', viewer, phase: 'play', current: 0, rolled: false, eventPending: false, offer,
    players: ['甲', '乙', '丙', '丁'].map((name, seat) => ({ name, color: '#3f7b9b', res: viewer === seat ? bundle(3, 2) : null })),
  }
  const calls = []
  const original = globalThis.window
  if (!globalThis.window) globalThis.window = {}
  assert.equal(typeof observeOffers, 'function', 'observe canonical offer transitions')
  const stop = observeOffers()
  const gate = installActionGate(action => { calls.push(structuredClone(action)); releaseGameAction(); return true }, () => {})
  t.after(() => {
    if (globalThis.window?.katanDialogs) { globalThis.window.katanDialogs.reset(); globalThis.window.katanDialogs.renderForced({ ...state, offer: null, players: state.players.map(p => ({ ...p, needDiscard: false })), stealFrom: [] }) }
    releaseGameAction(); gate(); setSnapshot(null); stop(); resetDialogs(); if (original === undefined) delete globalThis.window; else globalThis.window = original
  })
  setSnapshot(state)
  return { state, offer, calls }
}

test('proposal signature excludes responses, resources and targets, collapse ends after cancellation', t => {
  const { state, offer, calls } = setup(t)
  const original = structuredClone(offer)
  assert.equal(offerView.value.signature, 'game|0|1,0,0,0,0|0,0,0,0,2')
  assert.equal(offerView.value.kind, 'outgoing')
  assert.deepEqual(offerView.value.receive, offer.want)
  assert.deepEqual(offerView.value.pay, offer.give)
  dismissOffer()
  const changed = { ...state, offer: { ...offer, targets: [2], rejected: [1] } }
  changed.players[0].res.wood = 1
  setSnapshot(changed)
  assert.equal(offerView.value.collapsed, true)
  assert.deepEqual(offerView.value.responses.map(c => [c.name, c.label]), [['丙', '等待'], ['乙', '已拒绝']])
  reopenOffer()
  assert.equal(offerView.value.collapsed, false)
  dismissOffer()
  submitOffer('cancelOffer', offerView.value)
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'cancelOffer' } }])
  assert.deepEqual(offer, original)
  setSnapshot({ ...state, offer: null })
  assert.equal(offerView.value, null)
  setSnapshot(state)
  assert.equal(offerView.value.collapsed, false)
  dismissOffer()
  setSnapshot({ ...state, offer: { ...offer, give: bundle(2) } })
  assert.equal(offerView.value.collapsed, false)
})

test('proposal observes active to result synchronously behind other layers and respects outcome.at', t => {
  const { state, offer } = setup(t)
  setSnapshot(null)
  const lastOffer = { ...offer, at: 100, acceptedBy: null, rejected: [1, 2], targets: [] }
  const result = { ...state, offer: null, lastOffer }
  setSnapshot(result)
  assert.equal(offerView.value, null, 'no unseen outcome on first projection')
  // A server-mandated forced dialog (discard or steal) is the top layer here: offers stay behind it.
  const bridge = attachForcedHost()
  bridge.sync(state, { ...state, offer: null, players: [{ ...state.players[0], needDiscard: true }, ...state.players.slice(1)] })
  assert.equal(bridge.vueKind, 'discard')
  setSnapshot(state)
  setSnapshot(result)
  assert.equal(offerView.value.kind, 'rejected', 'the outcome was observed synchronously behind the forced dialog and stays visible there (forced tasks suppress only by priority, not observation)')
  resetDialogs()
  assert.equal(offerView.value.kind, 'rejected')
  setSnapshot({ ...result, serverNow: 999999 })
  assert.equal(offerView.value.kind, 'rejected', 'no local expiry')
  dismissOffer()
  notifySnapshot()
  assert.equal(offerView.value, null)
  setSnapshot(state)
  setSnapshot(result)
  assert.equal(offerView.value, null, 'same projected timestamp stays dismissed')
  setSnapshot(state)
  dismissOffer()
  setSnapshot({ ...result, lastOffer: { ...lastOffer, acceptedBy: 2, rejected: [1], at: 101 } })
  assert.equal(offerView.value.kind, 'accepted')
  assert.deepEqual(offerView.value.responses.map(c => [c.name, c.label]), [['丙', '已接受'], ['乙', '已拒绝']])
  dismissDialogsForSettlement()
  assert.equal(offerView.value, null)
  resetDialogs()
  dismissOffer()
  assert.equal(offerView.value, null)
})

test('proposal hides private data on loss of target, spectator, viewer change, new game and reset', t => {
  const { state, offer, calls } = setup(t, 1)
  const first = offerView.value
  dismissOffer()
  for (const next of [
    { ...state, viewer: 3 }, { ...state, viewer: -1 }, { ...state, id: 'new', offer: null }, null,
  ]) {
    setSnapshot(next)
    assert.equal(offerView.value, null)
    setSnapshot(state)
    assert.equal(offerView.value.collapsed, false)
    dismissOffer()
  }
  setSnapshot({ ...state, offer: { ...offer, targets: [2], rejected: [1] } })
  assert.equal(offerView.value, null)
  submitOffer('acceptOffer', first)
  setSnapshot({ ...state, offer: null, lastOffer: { ...offer, acceptedBy: 2, at: 200 } })
  assert.equal(offerView.value, null)
  assert.deepEqual(calls, [])
})

test('recipient on another turn can accept with raw grants, retry manually, and reject during events', t => {
  const { state, offer, calls } = setup(t, 1)
  const first = offerView.value
  assert.equal(first.kind, 'incoming')
  assert.deepEqual(first.receive, offer.give)
  assert.deepEqual(first.pay, offer.want)
  beginProduction([{ player: 1, resource: 'ore', amount: 2 }])
  assert.equal(displayOwnRes('ore'), 0)
  const before = structuredClone(state)
  submitOffer('acceptOffer', first)
  assert.deepEqual(state, before)
  notifySnapshot()
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'acceptOffer' } }], 'refusal does not replay on refresh')
  submitOffer('acceptOffer', first)
  state.players[1].res.ore = 1
  assert.equal(submitOffer('acceptOffer', first), '资源不足：还缺 矿石 1 张')
  state.eventPending = true
  assert.equal(submitOffer('acceptOffer', first), '请先完成弃牌、移动强盗或抢牌')
  submitOffer('rejectOffer', first)
  submitOffer('cancelOffer', first)
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'acceptOffer' } }, { type: 'action', action: { type: 'acceptOffer' } }, { type: 'action', action: { type: 'rejectOffer' } }])
  setSnapshot({ ...before, offer: null, lastOffer: { ...offer, acceptedBy: 1, at: 300, targets: [2] } })
  assert.equal(offerView.value.subtitle, '你接受了 甲 的交易')
  assert.equal(offerView.value.responses.at(-1).label, '未回应')
})

test('stale buttons cannot respond to a replaced, cancelled, untargeted or blocked proposal', t => {
  const { state, offer, calls } = setup(t, 1)
  const shown = offerView.value
  for (const next of [
    { ...state, offer: { ...offer, want: bundle(0, 1) } },
    { ...state, offer: { ...offer, targets: [2] } },
    { ...state, viewer: 2, players: state.players.map(p => ({ ...p, res: bundle(3, 2) })) },
    { ...state, id: 'another' }, { ...state, offer: null }, { ...state, phase: 'over' }, null,
  ]) {
    setSnapshot(next)
    submitOffer('acceptOffer', shown)
    submitOffer('rejectOffer', shown)
  }
  // A same-viewer game restart starts a fresh forced episode for a steal mandate;
  // the viewer must still be the current actor so the steal card is the top layer.
  setSnapshot(state)
  const bridge = attachForcedHost()
  bridge.sync(state, { ...state, id: 'game-steal', offer: null, current: state.viewer, stealFrom: [1] })
  assert.equal(bridge.vueKind, 'steal')
  submitOffer('acceptOffer', shown)
  assert.deepEqual(calls, [])
})

for (const [viewer, response] of [[0, 'cancelOffer'], [1, 'rejectOffer']]) {
  test(response + ' only needs the current participant and a live proposal', t => {
    const { state, calls } = setup(t, viewer)
    const shown = offerView.value
    const players = state.players.map(p => ({ ...p, res: null }))
    const latest = { ...state, phase: 'setup', eventPending: true, players }
    setSnapshot(latest)
    submitOffer('acceptOffer', shown)
    submitOffer(response, shown)
    assert.deepEqual(calls, [{ type: 'action', action: { type: response } }])
    for (const ended of [{ ...latest, phase: 'over' }, { ...state, winner: 0 }]) {
      setSnapshot(ended)
      submitOffer(response, shown)
    }
    assert.deepEqual(calls, [{ type: 'action', action: { type: response } }], 'an ended game rejects stale actions')
  })
}

test('an unrelated player with a real hand cannot inspect, cancel or accept another proposal', t => {
  const { state, offer, calls } = setup(t, 3)
  assert.ok(state.players[3].res)
  assert.equal(offerView.value, null)
  setSnapshot({ ...state, offer: { ...offer, targets: [3] } })
  const shown = offerView.value
  assert.equal(shown.kind, 'incoming')
  setSnapshot(state)
  assert.equal(offerView.value, null)
  for (const action of ['acceptOffer', 'rejectOffer', 'cancelOffer']) submitOffer(action, shown)
  assert.deepEqual(calls, [])
})

test('changing seats or game clears a dismissed result even for the same projected timestamp', t => {
  const { state, offer } = setup(t)
  const lastOffer = { ...offer, acceptedBy: 1, targets: [2], at: 80 }
  const result = { ...state, offer: null, lastOffer }
  setSnapshot(result)
  dismissOffer()
  assert.equal(offerView.value, null)
  const players = state.players.map((p, i) => ({ ...p, res: i === 1 ? bundle(5, 3) : null }))
  const next = { ...state, viewer: 1, players }
  setSnapshot(next)
  setSnapshot({ ...next, offer: null, lastOffer })
  assert.equal(offerView.value.kind, 'accepted')
  assert.deepEqual(offerView.value.held, bundle(5, 3))
  dismissOffer()
  setSnapshot({ ...next, id: 'game-b' })
  setSnapshot({ ...next, id: 'game-b', offer: null, lastOffer })
  assert.equal(offerView.value.kind, 'accepted')
})

test('ordinary dialogs leave the offer visible behind #modal but own focus and refuse offer actions', t => {
  const { state, calls } = setup(t, 1)
  const bridge = attachForcedHost()
  const shown = offerView.value
  assert.equal(shown.kind, 'incoming')
  assert.equal(offerOwnsTop(), true, 'with no dialog open the proposal owns its layer')
  for (const kind of ['help', 'trade', 'cards', 'year', 'mono']) {
    assert.equal(bridge.open(kind), true)
    assert.ok(offerView.value, `${kind}: the offer view stays available behind the ordinary dialog`)
    assert.equal(offerView.value.signature, shown.signature)
    assert.equal(offerView.value.collapsed, false)
    assert.equal(offerOwnsTop(), false, `${kind}: the ordinary dialog owns focus and keys`)
    submitOffer('acceptOffer', offerView.value)
    submitOffer('rejectOffer', offerView.value)
    assert.equal(bridge.close('escape'), true)
    assert.ok(offerView.value, `${kind}: closing the ordinary dialog leaves the offer visible`)
    assert.equal(offerOwnsTop(), true)
  }
  assert.deepEqual(calls, [], 'no offer command is sent while an ordinary dialog is on top')
  submitOffer('rejectOffer', offerView.value)
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'rejectOffer' } }], 'once the ordinary dialog closes the offer responds again')
})

test('an offer arriving while an ordinary dialog is open is kept but neither owns the top nor can act', t => {
  const { state, calls } = setup(t, 1)
  const bridge = attachForcedHost()
  setSnapshot({ ...state, offer: null })
  assert.equal(offerView.value, null)
  assert.equal(bridge.open('help'), true)
  setSnapshot(state)
  assert.ok(offerView.value, 'the proposal renders behind the open help dialog')
  assert.equal(offerOwnsTop(), false)
  submitOffer('acceptOffer', offerView.value)
  submitOffer('rejectOffer', offerView.value)
  assert.deepEqual(calls, [])
  // A collapsed proposal still keeps its view (bar) behind the ordinary dialog.
  dismissOffer()
  assert.equal(offerView.value.collapsed, true)
  assert.equal(offerOwnsTop(), false)
  submitOffer('rejectOffer', offerView.value)
  assert.deepEqual(calls, [])
  requestCloseDialog('button')
  assert.equal(offerView.value.collapsed, true, 'dismissal memory is untouched by the ordinary dialog')
  assert.equal(offerOwnsTop(), true)
  submitOffer('rejectOffer', offerView.value)
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'rejectOffer' } }])
})

test('forced tasks (including a collapsed steal) and settlement still suppress the offer view', t => {
  const { state, calls } = setup(t, 1)
  const bridge = attachForcedHost()
  const shown = offerView.value
  const steal = { ...state, current: state.viewer, stealFrom: [1], stealPending: true }
  // Same projections the host and the store read: the steal mandate is visible in both.
  bridge.sync(state, steal)
  setSnapshot(steal)
  assert.equal(bridge.vueKind, 'steal')
  assert.equal(offerView.value, null, 'forced steal suppresses the offer overlay')
  assert.equal(offerOwnsTop(), false)
  submitOffer('rejectOffer', shown)
  submitOffer('acceptOffer', shown)
  // Collapsing the steal card (user backdrop) keeps the mandate: still suppressed.
  assert.equal(bridge.close('backdrop'), true)
  assert.equal(bridge.vueKind, null)
  assert.equal(dialogState.open.length, 0)
  assert.equal(offerView.value, null, 'a collapsed steal still suppresses the offer')
  assert.equal(offerOwnsTop(), false, 'a collapsed steal still owns the keyboard over the offer')
  submitOffer('rejectOffer', shown)
  assert.equal(bridge.open('help'), false, 'ordinary dialogs stay refused during the steal mandate')
  assert.equal(offerView.value, null)
  setSnapshot(state)
  bridge.sync(steal, state)
  assert.equal(bridge.vueKind, null)
  assert.ok(offerView.value, 'clearing the mandate restores the offer')
  assert.equal(offerOwnsTop(), true)
  // Forced discard for the viewer from the snapshot alone, before any host renders the card.
  const outgoing = { ...state, viewer: 0 }
  const inbox = { ...outgoing, players: outgoing.players.map(p => p.res ? p : { ...p, res: bundle(3, 2) }), offer: { ...outgoing.offer, from: 1, targets: [0] } }
  setSnapshot(inbox)
  assert.equal(offerView.value.kind, 'incoming', 'the viewer receives as before')
  const discard = { ...inbox, players: [{ ...inbox.players[0], needDiscard: true }, ...inbox.players.slice(1)] }
  setSnapshot(discard)
  assert.equal(offerView.value, null, 'a mandatory discard suppresses the offer')
  assert.equal(offerOwnsTop(), false)
  submitOffer('rejectOffer', offerView.value ?? shown)
  assert.equal(bridge.vueKind, null, 'no host-rendered card is involved yet')
  setSnapshot(inbox)
  assert.equal(offerView.value.kind, 'incoming')
  bridge.sync(discard, inbox) // the mandate is gone; the host clears its forced episode
  assert.equal(bridge.vueKind, null)
  assert.equal(dialogState.open.length, 0)
  dismissDialogsForSettlement()
  assert.equal(offerView.value, null, 'settlement suppresses the offer overlay')
  assert.equal(offerOwnsTop(), false)
  submitOffer('rejectOffer', offerView.value ?? shown)
  releaseSettlementDialogs()
  assert.ok(offerView.value)
  assert.deepEqual(calls, [])
})
