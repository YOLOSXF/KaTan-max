// Phase 4 T7: split board selection (mode, pending confirmation target and
// snapshot reconciliation). Drives the real TypeScript module with injected
// submit dependencies; geometry stays in board.js and is covered by the
// browser regressions.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'
import { createGame, legalSetup, playerAct, serialize } from '../game/engine.js'

const graph = await loadFrontend('../test/board-selection-entry.js')
const { createBoardSelection, targets, blockedSettlementTargets, boardAction, isBoardHit, installBoardBridge, watch } = graph

const HEXES = ['h1', 'h2', 'h3']
const VERTICES = ['v1', 'v2', 'v3', 'v4', 'v5']
const EDGES = ['e1', 'e2', 'e3']

function base(overrides = {}) {
  return {
    id: 'g1', phase: 'play', turn: 3, current: 0, viewer: 0, rolled: true, winner: null,
    eventPending: false, discardCount: 0, robberPending: false, stealPending: false, needMoveRobber: false,
    roadBuildLeft: 0, offer: null,
    map: {
      hexes: HEXES.map(id => ({ id })), vertices: VERTICES.map(id => ({ id })),
      edges: EDGES.map(id => ({ id })), robber: 'h1',
    },
    players: [{ res: null }, { res: null }],
    legal: { road: ['e1', 'e2'], settlement: ['v1', 'v2'], city: ['v3'], dev: false, canPlayRoad: true, settlementSites: ['v1', 'v2', 'v5'] },
    ...overrides,
  }
}

function setupState(overrides = {}) {
  return base({
    phase: 'setup', rolled: false,
    legal: { kind: 'settlement', setup: ['v1', 'v2'], setupPlayer: 0 }, ...overrides,
  })
}

function robberState(overrides = {}) {
  return base({ rolled: false, needMoveRobber: true, robberPending: true, eventPending: true, ...overrides })
}

const hit = (kind, id) => ({ kind, id })

// A recording submit double: by default the first submit succeeds; a test can
// install a custom answer, and the gate stays pending until released so that a
// second confirm behaves like the real single action gate would.
function harness(t, initial = base(), answer = () => true) {
  let state = initial
  const attempts = []
  let held = false
  const submit = action => {
    if (held) return false
    attempts.push({ type: action.type, ...action })
    const result = answer(action, attempts.length)
    if (result === true || result) held = true
    return result === true || result === 'ok'
  }
  const selection = createBoardSelection({ submit })
  const release = () => { held = false }
  const reconcile = next => { selection.reconcile(state, next); state = next }
  t.after(() => selection.clear())
  return { selection, attempts, release, reconcile, get state() { return state } }
}

test('selection: the public shape is mode/pending/toggle/choose/confirm/cancelPending/clear/reconcile', () => {
  const selection = createBoardSelection({ submit: () => true })
  assert.equal(selection.mode, null)
  assert.equal(selection.pending, null)
  for (const key of ['toggle', 'choose', 'confirm', 'cancelPending', 'clear', 'reconcile']) {
    assert.equal(typeof selection[key], 'function', key)
  }
})

test('selection: toggle selects, same mode cancels mode and pending, switching clears pending, nothing is sent', t => {
  const h = harness(t)
  h.reconcile(base())
  h.selection.toggle('road')
  assert.equal(h.selection.mode, 'road')
  assert.equal(h.selection.pending, null)
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.pending, null, 'contradictory hit is blank in road mode')
  h.reconcile(base({ legal: { ...base().legal, road: ['e1'] } }))
  h.selection.choose(hit('edge', 'e1'), true)
  assert.deepEqual(h.selection.pending && { target: h.selection.pending.target, label: h.selection.pending.label }, { target: { kind: 'edge', id: 'e1' }, label: '修建道路 · 木1 砖1' })
  h.selection.toggle('settlement')
  assert.equal(h.selection.mode, 'settlement')
  assert.equal(h.selection.pending, null, 'changing mode clears pending')
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.pending?.target.id, 'v1')
  h.selection.toggle('settlement')
  assert.equal(h.selection.mode, null, 'same mode again cancels mode')
  assert.equal(h.selection.pending, null, 'same mode again cancels pending')
  assert.equal(h.attempts.length, 0, 'toggle/preview never send')
})

test('selection: blank and mismatched hits do nothing and keep no pending', t => {
  const h = harness(t)
  h.reconcile(base())
  h.selection.toggle('road')
  h.selection.choose(null, true)
  h.selection.choose(undefined, false)
  h.selection.choose({ kind: 'edge' }, false)
  h.selection.choose({ kind: 'bogus', id: 'e1' }, false)
  h.selection.choose(hit('edge', ''), false)
  for (const bad of [hit('edge', 'e3'), hit('vert', 'v4'), hit('hex', 'h2'), hit('vert', 'e1'), hit('edge', 'v1')]) {
    h.selection.choose(bad, false)
    h.selection.choose(bad, true)
  }
  assert.equal(h.attempts.length, 0, 'blank, illegal or kind-mismatched targets never send')
  assert.equal(h.selection.pending, null)
  assert.equal(h.selection.pending, null)
})

test('selection: desktop choose(false) submits once directly, keeps the mode and leaves no pending; re-entry is refused while the gate is pending', t => {
  const h = harness(t)
  h.reconcile(base())
  h.selection.toggle('road')
  h.selection.choose(hit('edge', 'e1'), false)
  assert.deepEqual(h.attempts, [{ type: 'buildRoad', edge: 'e1' }])
  assert.equal(h.selection.pending, null)
  assert.equal(h.selection.mode, 'road', 'mode remains after a successful action')
  h.selection.choose(hit('edge', 'e2'), false)
  assert.equal(h.attempts.length, 1, 'the single action gate refuses a duplicate while pending')
  h.release()
  h.selection.choose(hit('edge', 'e2'), false)
  assert.deepEqual(h.attempts.at(-1), { type: 'buildRoad', edge: 'e2' })
  assert.equal(h.attempts.length, 2)
})

test('selection: touch choose(true) only previews and sends nothing; confirm sends exactly once and clears pending', t => {
  const h = harness(t)
  h.reconcile(base())
  h.selection.toggle('settlement')
  h.selection.choose(hit('vert', 'v2'), true)
  assert.equal(h.attempts.length, 0, 'preview sends nothing')
  assert.deepEqual(h.selection.pending?.target, { kind: 'vert', id: 'v2' })
  assert.equal(h.selection.mode, 'settlement')
  assert.equal(h.selection.confirm(), true)
  assert.deepEqual(h.attempts, [{ type: 'buildSettlement', vertex: 'v2' }])
  assert.equal(h.selection.pending, null, 'success clears pending')
  assert.equal(h.selection.confirm(), false, 'nothing left to confirm')
  assert.equal(h.selection.mode, 'settlement', 'mode survives the confirmed action')
})

test('selection: all six actions derive the exact type, target field and label', t => {
  const h = harness(t)
  // Setup settlement / road.
  h.reconcile(setupState())
  h.selection.toggle('settlement')
  h.selection.choose(hit('vert', 'v2'), true)
  assert.deepEqual(h.selection.pending, { target: { kind: 'vert', id: 'v2' }, label: '在此安放村庄' })
  h.selection.clear()
  h.reconcile(setupState({ legal: { kind: 'road', setup: ['e3'], setupPlayer: 0 } }))
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.pending, null, 'wrong hit kind has no setup action')
  h.selection.choose(hit('edge', 'e3'), true)
  assert.deepEqual(h.selection.pending, { target: { kind: 'edge', id: 'e3' }, label: '在此安放道路' })
  assert.equal(h.selection.confirm(), true)
  assert.deepEqual(h.attempts.at(-1), { type: 'placeRoad', edge: 'e3' })
  h.release()
  // Robber: valid although eventPending is set; the current robber hex is not a target.
  h.reconcile(robberState())
  h.selection.choose(hit('hex', 'h1'), false)
  assert.equal(h.attempts.length, 1, 'the robber hex itself is not a move target')
  h.selection.choose(hit('hex', 'h2'), true)
  assert.deepEqual(h.selection.pending, { target: { kind: 'hex', id: 'h2' }, label: '把强盗移到这里' })
  assert.equal(h.selection.confirm(), true)
  assert.deepEqual(h.attempts.at(-1), { type: 'moveRobber', hex: 'h2' })
  h.release()
  // Normal play: road, city, settlement with exact labels and fields.
  h.reconcile(base())
  h.selection.choose(hit('edge', 'e2'), true)
  assert.deepEqual(h.selection.pending, { target: { kind: 'edge', id: 'e2' }, label: '修建道路 · 木1 砖1' })
  h.selection.choose(hit('vert', 'v3'), true)
  assert.deepEqual(h.selection.pending, { target: { kind: 'vert', id: 'v3' }, label: '升级城市 · 麦2 矿3' })
  assert.equal(h.selection.confirm(), true)
  assert.deepEqual(h.attempts.at(-1), { type: 'buildCity', vertex: 'v3' })
  h.release()
  h.selection.choose(hit('vert', 'v1'), true)
  assert.deepEqual(h.selection.pending, { target: { kind: 'vert', id: 'v1' }, label: '建村庄 · 木砖羊麦各1' })
  assert.equal(h.selection.confirm(), true)
  assert.deepEqual(h.attempts.at(-1), { type: 'buildSettlement', vertex: 'v1' })
  assert.deepEqual(h.attempts.map(a => a.type), ['placeRoad', 'moveRobber', 'buildCity', 'buildSettlement'])
})

test('selection: free road label/action and setup-vs-normal semantics', t => {
  const h = harness(t)
  const free = base({ rolled: false, roadBuildLeft: 2, legal: { ...base().legal, settlement: [], city: [], road: ['e1', 'e2'] } })
  h.reconcile(free)
  h.selection.toggle('road')
  h.selection.choose(hit('edge', 'e1'), true)
  assert.deepEqual(h.selection.pending?.label, '免费修建道路')
  // The same pending is kept across ordinary free-road count updates.
  h.reconcile({ ...free, roadBuildLeft: 1, turn: free.turn })
  assert.equal(h.selection.pending?.target.id, 'e1', 'ordinary update keeps the same pending')
  // Becoming paid (free road exhausted) invalidates the preview even for the same target.
  h.reconcile({ ...free, roadBuildLeft: 0, rolled: true, legal: { ...free.legal, settlement: ['v1'] } })
  assert.equal(h.selection.pending, null, 'free -> paid requires re-selection')
  assert.equal(h.selection.confirm(), false)
  assert.equal(h.attempts.length, 0)
  // Setup settlement -> normal build settlement for the same vertex id.
  h.selection.clear()
  h.reconcile(setupState())
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.pending?.label, '在此安放村庄')
  h.reconcile(base({ legal: { ...base().legal, settlement: ['v1'] } }))
  assert.equal(h.selection.pending, null, 'setup -> normal requires re-selection even for the same vertex')
  h.selection.toggle('settlement')
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.pending?.label, '建村庄 · 木砖羊麦各1')
  // Village upgrade vs settlement at the same vertex id.
  h.reconcile(base({ legal: { ...base().legal, settlement: ['v3'], city: ['v1'] } }))
  assert.equal(h.selection.pending, null, 'settlement -> city on the same target requires re-selection')
  h.selection.clear()
  h.reconcile(base({ legal: { ...base().legal, city: ['v1'], settlement: ['v1'] } }))
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.pending?.label, '升级城市 · 麦2 矿3', 'an un-moded vertex hit prefers the city upgrade branch as before')
  h.reconcile(base({ legal: { ...base().legal, city: [], settlement: ['v1'] } }))
  assert.equal(h.selection.pending, null, 'city -> settlement on the same target requires re-selection')
})

test('selection: mode is set-aware (only its own kind) and cleared when the mode has no legal position', t => {
  const h = harness(t)
  const normal = base()
  h.reconcile(normal)
  h.selection.toggle('road')
  assert.deepEqual([...targets(normal, 'road').edges], ['e1', 'e2'])
  assert.equal(targets(normal, 'road').verts.size, 0)
  h.selection.choose(hit('vert', 'v1'), false)
  assert.equal(h.attempts.length, 0, 'settlement vertex is not chosen in road mode')
  h.selection.toggle('city')
  assert.deepEqual([...targets(normal, 'city').verts], ['v3'])
  assert.equal(targets(normal, 'city').edges.size, 0)
  h.selection.choose(hit('edge', 'e1'), false)
  assert.equal(h.attempts.length, 0, 'road edge is not chosen in city mode')
  // city and settlement are both vertex hits: the mode picks the branch.
  const both = base({ legal: { ...base().legal, city: ['v1'], settlement: ['v1'] } })
  h.reconcile(both)
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.pending?.label, '升级城市 · 麦2 矿3')
  h.selection.toggle('settlement')
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.pending?.label, '建村庄 · 木砖羊麦各1')
  // Removing all legal positions of the active mode clears mode and pending.
  h.reconcile(base({ legal: { ...base().legal, settlement: [] } }))
  assert.equal(h.selection.mode, null)
  assert.equal(h.selection.pending, null)
  // An un-moded click allows all legal hits.
  h.reconcile(both)
  h.selection.choose(hit('edge', 'e1'), false)
  assert.deepEqual(h.attempts[0], { type: 'buildRoad', edge: 'e1' })
})

test('selection: targets for setup, robber and normal play; no targets when not allowed', () => {
  const empty = { verts: [], edges: [], hexes: [] }
  const flat = t => ({ verts: [...t.verts], edges: [...t.edges], hexes: [...t.hexes] })
  assert.deepEqual(flat(targets(null)), empty)
  assert.deepEqual(flat(targets(setupState())), { verts: ['v1', 'v2'], edges: [], hexes: [] })
  assert.deepEqual(flat(targets(setupState({ legal: { kind: 'road', setup: ['e3'], setupPlayer: 0 } }))), { verts: [], edges: ['e3'], hexes: [] })
  assert.deepEqual(flat(targets(setupState({ legal: { kind: 'settlement', setup: ['v1'], setupPlayer: 1 } }))), empty, 'waiting setup player has no targets')
  assert.deepEqual(flat(targets(robberState())), { verts: [], edges: [], hexes: ['h2', 'h3'] })
  assert.deepEqual(flat(targets(robberState({ viewer: 1 }))), empty, 'robber move only for the current viewer')
  assert.deepEqual(flat(targets(base())), { verts: ['v1', 'v2', 'v3'], edges: ['e1', 'e2'], hexes: [] })
  assert.deepEqual(flat(targets(base({ eventPending: true }))), empty)
  assert.deepEqual(flat(targets(base({ viewer: 1 }))), empty)
  assert.deepEqual(flat(targets(base({ rolled: false }))), empty)
  const free = base({ rolled: false, roadBuildLeft: 1 })
  assert.deepEqual(flat(targets(free)), { verts: [], edges: ['e1', 'e2'], hexes: [] }, 'free roads only highlight roads')
  assert.deepEqual(flat(targets(free, 'road')), { verts: [], edges: ['e1', 'e2'], hexes: [] })
  assert.deepEqual(flat(targets(free, 'settlement')), empty)
  assert.deepEqual(flat(targets(base({ legal: null }))), empty)
  assert.deepEqual(flat(targets(base({ phase: 'over' }))), empty)
  // Robber branch is checked before the normal branch (needMoveRobber is a valid move despite eventPending).
  assert.deepEqual(flat(targets(robberState({ rolled: true }), 'road')), { verts: [], edges: [], hexes: ['h2', 'h3'] })
})

test('selection: blocked settlement sites are gap-only and never produce an action', t => {
  const normal = base()
  assert.deepEqual([...blockedSettlementTargets(normal)], ['v5'])
  assert.deepEqual([...blockedSettlementTargets(normal, 'settlement')], ['v5'])
  assert.deepEqual([...blockedSettlementTargets(normal, 'road')], [])
  assert.deepEqual([...blockedSettlementTargets(normal, 'city')], [])
  assert.deepEqual([...blockedSettlementTargets(base({ viewer: 1 }))], [])
  assert.deepEqual([...blockedSettlementTargets(base({ rolled: false }))], [])
  assert.deepEqual([...blockedSettlementTargets(base({ eventPending: true }))], [])
  assert.deepEqual([...blockedSettlementTargets(base({ phase: 'setup' }))], [])
  // A blocked hit never enters choose/confirm, even if it is called.
  const h = harness(t)
  h.reconcile(normal)
  h.selection.choose({ ...hit('vert', 'v5'), blocked: true }, false)
  h.selection.choose({ ...hit('vert', 'v5'), blocked: true }, true)
  assert.equal(h.attempts.length, 0, 'blocked hit emits no action')
  assert.equal(h.selection.pending, null)
  assert.equal(boardAction(normal, hit('vert', 'v5'), null), null)
})

test('selection: pure action derivation covers setup/robber/normal gating', () => {
  assert.equal(boardAction(null, hit('edge', 'e1'), null), null)
  assert.deepEqual(boardAction(setupState(), hit('vert', 'v1'), null)?.action, { type: 'placeSettlement', vertex: 'v1' })
  assert.equal(boardAction(setupState(), hit('edge', 'e1'), null), null)
  assert.deepEqual(boardAction(robberState(), hit('hex', 'h3'), null)?.action, { type: 'moveRobber', hex: 'h3' })
  assert.equal(boardAction(robberState(), hit('hex', 'h1'), null), null)
  assert.equal(boardAction(base({ phase: 'over' }), hit('edge', 'e1'), null), null)
  assert.equal(boardAction(base({ viewer: 1 }), hit('edge', 'e1'), null), null)
  assert.equal(boardAction(base({ eventPending: true }), hit('edge', 'e1'), null), null)
  assert.equal(boardAction(base({ rolled: false }), hit('edge', 'e1'), null), null)
  assert.equal(boardAction(base({ rolled: false, roadBuildLeft: 0 }), hit('edge', 'e1'), null), null)
  assert.equal(boardAction(base({ legal: null }), hit('edge', 'e1'), null), null)
  assert.equal(isBoardHit(hit('vert', 'v1')), true)
  assert.equal(isBoardHit({ kind: 'edge', id: '' }), false)
  assert.equal(isBoardHit({ kind: 'hex', id: 3 }), false)
  assert.equal(isBoardHit(null), false)
})

test('selection: reconcile clears pending on target invalidation, new game, viewer, turn, phase, permission, event, offer and null', t => {
  const h = harness(t)
  const scenarios = [
    ['target invalid', base({ legal: { ...base().legal, road: ['e2'] } }), 'e1'],
    ['new game', base({ id: 'g2' })],
    ['viewer change', base({ viewer: 1 })],
    ['turn change', base({ turn: 4 })],
    ['current change', base({ current: 1 })],
    ['phase change', base({ phase: 'setup', legal: { kind: 'settlement', setup: ['v1'], setupPlayer: 0 } })],
    ['over', base({ phase: 'over', winner: 0 })],
    ['event pending', base({ eventPending: true })],
    ['robber pending', base({ robberPending: true, needMoveRobber: true, eventPending: true })],
    ['discard pending', base({ discardCount: 1 })],
    ['steal pending', base({ stealPending: true })],
    ['not rolled', base({ rolled: false })],
    ['offer', base({ offer: { from: 1, give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 }, want: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 }, targets: [0], rejected: [] } })],
    ['null snapshot', null],
  ]
  for (const [name, next] of scenarios) {
    h.reconcile(base())
    h.selection.toggle('road')
    h.selection.choose(hit('edge', 'e1'), true)
    assert.equal(h.selection.pending?.target.id, 'e1', `${name}: fixture pending`)
    h.reconcile(next)
    assert.equal(h.selection.pending, null, `${name}: pending cleared`)
    assert.equal(h.selection.confirm(), false, `${name}: confirm refused`)
  }
  assert.equal(h.attempts.length, 0, 'no invalidation ever sends')

  // An ordinary same-turn update keeps the pending confirmation.
  h.reconcile(base())
  h.selection.toggle('road')
  h.selection.choose(hit('edge', 'e1'), true)
  h.reconcile(base({ players: [{ res: null }, { res: null }], dice: { a: 1, b: 2, when: 2 }, log: [] }))
  assert.equal(h.selection.pending?.target.id, 'e1', 'ordinary state update preserves pending')
  assert.equal(h.selection.mode, 'road')
  assert.equal(h.selection.confirm(), true)
  assert.equal(h.attempts.length, 1)
  h.release()
  // Robber pending target survives a same-state update, but not the robber actually moving.
  h.reconcile(robberState())
  h.selection.choose(hit('hex', 'h2'), true)
  h.reconcile(robberState({ turn: 3, log: [] }))
  assert.equal(h.selection.pending?.target.id, 'h2')
  h.reconcile(robberState({ map: { ...robberState().map, robber: 'h2' } }))
  assert.equal(h.selection.pending, null, 'moved robber invalidates')
})

test('selection: reconcile clears mode on setup/over/not current/no roll/no free road/event pending/no legal positions, ignores offers', t => {
  const h = harness(t)
  for (const next of [
    setupState(), base({ phase: 'over', winner: 0 }), base({ viewer: 1 }), base({ current: 1 }),
    base({ rolled: false }), base({ eventPending: true }), base({ legal: { ...base().legal, road: [] } }),
    base({ legal: null }), null, base({ discardCount: 1 }),
  ]) {
    h.reconcile(base())
    h.selection.toggle('road')
    assert.equal(h.selection.mode, 'road')
    h.reconcile(next)
    assert.equal(h.selection.mode, null, JSON.stringify({ phase: next?.phase, viewer: next?.viewer, rolled: next?.rolled }))
  }
  h.reconcile(base())
  h.selection.toggle('road')
  h.reconcile(base({ offer: { from: 1, give: {}, want: {}, targets: [0], rejected: [] } }))
  assert.equal(h.selection.mode, 'road', 'an offer does not clear the selection mode itself')
})

test('selection: roadBuildLeft auto-enters road mode for the current viewer and continues from the latest count/positions', t => {
  const h = harness(t)
  const free2 = base({ rolled: false, roadBuildLeft: 2, legal: { road: ['e1', 'e2'], settlement: [], city: [] } })
  h.reconcile(base())
  assert.equal(h.selection.mode, null)
  h.reconcile(free2)
  assert.equal(h.selection.mode, 'road', 'new snapshot with roadBuildLeft auto-enters road mode')
  h.selection.toggle('city')
  h.selection.choose(hit('edge', 'e1'), false)
  assert.deepEqual(h.attempts.at(-1), { type: 'buildRoad', edge: 'e1' })
  assert.equal(h.selection.mode, 'road', 'mode continues')
  h.release()
  // First segment completes: latest count and positions drive continuation (e1 is now owned, e4 connected).
  const free1 = base({ rolled: false, roadBuildLeft: 1, legal: { road: ['e2', 'e4'], settlement: [], city: [] }, map: { ...base().map, edges: [...EDGES, 'e4'].map(id => ({ id })) } })
  h.reconcile(free1)
  assert.equal(h.selection.mode, 'road', 'first segment completion continues')
  assert.deepEqual([...targets(free1, 'road').edges], ['e2', 'e4'])
  h.selection.toggle('road')
  h.reconcile(free1)
  assert.equal(h.selection.mode, null, 'the same free-road state does not re-enter after the user cancelled')
  h.reconcile(free1) // identical state again: still no re-entry
  assert.equal(h.selection.mode, null)
  // A later free-road phase (count left 0 then re-entered) auto-selects road again.
  h.reconcile(base({ rolled: true, roadBuildLeft: 0, legal: { road: ['e2'], settlement: [], city: [] } }))
  assert.equal(h.selection.mode, null)
  h.reconcile(base({ rolled: false, roadBuildLeft: 1, legal: { road: ['e2'], settlement: [], city: [] } }))
  assert.equal(h.selection.mode, 'road')
  h.reconcile(base({ rolled: true, roadBuildLeft: 0, legal: { road: [], settlement: [], city: [] } }))
  assert.equal(h.selection.mode, null)
  // Other viewers never auto-enter.
  h.reconcile(base({ rolled: false, roadBuildLeft: 2, viewer: 1, legal: null }))
  assert.equal(h.selection.mode, null)
  // Free road mode only highlights roads even when settlement/city ids are (unexpectedly) present.
  assert.deepEqual([...targets(base({ rolled: false, roadBuildLeft: 1 }), null).edges], ['e1', 'e2'])
})

test('selection: send failure keeps a still-valid pending for manual retry, never auto-retries', t => {
  let answer = false
  const h = harness(t, base(), () => answer)
  h.reconcile(base())
  h.selection.toggle('settlement')
  h.selection.choose(hit('vert', 'v1'), true)
  assert.equal(h.selection.confirm(), false, 'failed send returns false')
  assert.equal(h.attempts.length, 1, 'exactly one send attempt, no automatic retry')
  assert.equal(h.selection.pending?.target.id, 'v1', 'still-valid pending is kept')
  assert.equal(h.selection.confirm(), false)
  assert.equal(h.attempts.length, 2, 'a second manual confirm is a new explicit attempt')
  h.reconcile(base({ log: [] }))
  assert.equal(h.attempts.length, 2, 'a snapshot after the failure does not auto-resend')
  answer = true
  assert.equal(h.selection.confirm(), true, 'manual retry succeeds once the connection accepts')
  assert.deepEqual(h.attempts, [{ type: 'buildSettlement', vertex: 'v1' }, { type: 'buildSettlement', vertex: 'v1' }, { type: 'buildSettlement', vertex: 'v1' }])
  assert.equal(h.selection.pending, null)
})

test('selection: a throwing submit leaves the gate idle and the pending available; non-true results are failures', t => {
  let mode = 'throw'
  const attempts = []
  const selection = createBoardSelection({ submit: action => { attempts.push(action); if (mode === 'throw') throw new Error('socket closed'); if (mode === 'truthy') return 'ok'; return mode } })
  t.after(() => selection.clear())
  selection.reconcile(null, base())
  selection.toggle('road')
  selection.choose(hit('edge', 'e1'), true)
  assert.throws(() => selection.confirm(), /socket closed/)
  assert.equal(selection.pending?.target.id, 'e1')
  mode = 'truthy'
  assert.equal(selection.confirm(), false, 'a truthy non-boolean result is not success')
  assert.equal(selection.pending?.target.id, 'e1')
  mode = true
  assert.equal(selection.confirm(), true)
  assert.equal(selection.pending, null)
  assert.equal(attempts.length, 3)
})

test('selection: cancelPending leaves the mode, clear clears both', t => {
  const h = harness(t)
  h.reconcile(base())
  h.selection.toggle('road')
  h.selection.choose(hit('edge', 'e1'), true)
  h.selection.cancelPending()
  assert.equal(h.selection.pending, null)
  assert.equal(h.selection.mode, 'road', 'cancelPending only clears pending')
  h.selection.choose(hit('edge', 'e2'), true)
  h.selection.clear()
  assert.equal(h.selection.mode, null)
  assert.equal(h.selection.pending, null)
  assert.equal(h.attempts.length, 0)
})

test('selection: a new game resets carried free-road state and re-enters only for its own free roads', t => {
  const h = harness(t)
  const gameA = base({ id: 'gA', rolled: false, roadBuildLeft: 2, legal: { road: ['e1', 'e2'], settlement: [], city: [] } })
  h.reconcile(base({ id: 'gA' }))
  h.reconcile(gameA)
  assert.equal(h.selection.mode, 'road')
  // Game B starts without free roads: the old game's counter cannot leak in.
  h.reconcile(base({ id: 'gB', rolled: true, roadBuildLeft: 0 }))
  assert.equal(h.selection.mode, null)
  // Later in game B the free-road phase still auto-selects road.
  h.reconcile(base({ id: 'gB', rolled: false, roadBuildLeft: 1, legal: { road: ['e1'], settlement: [], city: [] } }))
  assert.equal(h.selection.mode, 'road')
  // A direct first publication (prev=null) resets carried state too.
  h.selection.clear()
  h.selection.reconcile(null, base({ id: 'gC', rolled: false, roadBuildLeft: 1, legal: { road: ['e1'], settlement: [], city: [] } }))
  assert.equal(h.selection.mode, 'road')
})

test('selection: the bridge adapter installs the single reactive instance over the canonical snapshot', async t => {
  const previousWindow = globalThis.window
  globalThis.window = {}
  t.after(() => { if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow })
  const bridge = installBoardBridge()
  t.after(() => bridge.dispose())
  assert.equal(window.katanBoard, bridge)
  graph.setSnapshot(setupState())
  bridge.reconcile(null, graph.snapshot.value)
  assert.equal(bridge.mode, null)
  assert.deepEqual([...bridge.targets(graph.snapshot.value, null).verts], ['v1', 'v2'])
  bridge.toggle('road')
  assert.equal(bridge.mode, null, 'a road mode is not valid during a settlement setup step')
  bridge.toggle('settlement')
  assert.equal(bridge.mode, 'settlement', 'the valid setup mode is accepted')
  assert.equal(bridge.mode, 'settlement')
  bridge.choose(hit('vert', 'v1'), true)
  assert.deepEqual(bridge.pending?.target, { kind: 'vert', id: 'v1' })
  assert.deepEqual(bridge.pending?.label, '在此安放村庄')
  // The bridge forwards confirm to the single installed action gate.
  const sent = []
  const disposeGate = graph.installActionGate(command => { sent.push(command); return true }, () => {})
  t.after(() => disposeGate())
  assert.equal(bridge.confirm(), true)
  assert.deepEqual(sent, [{ type: 'action', action: { type: 'placeSettlement', vertex: 'v1' } }])
  graph.releaseGameAction()
  // The same instance is observable from Vue (reactive).
  const seen = []
  const stop = watch(() => bridge.mode, m => seen.push(m), { flush: 'sync' })
  t.after(() => stop())
  bridge.toggle('settlement')
  bridge.toggle('settlement')
  assert.deepEqual(seen, [null, 'settlement'], 'Vue watchers observe mode changes of the shared selection state')
  bridge.clear()
  assert.equal(bridge.mode, null)
  assert.equal(bridge.pending, null)
  bridge.dispose()
  assert.equal(window.katanBoard, undefined)
  assert.equal(bridge.mode, null)
})

// The engine keeps current at the first seat until the whole snake draft ends.
// Exercise both passes for every seat, with and without a fresh snapshot between
// the first tap and confirmation. Advance only through commands the engine accepts.
for (const count of [2, 3, 4]) {
  for (const refresh of [false, true]) {
    test(`setup: ${count} seats, both passes, refresh before confirm = ${refresh}`, () => {
      const game = createGame({
        mapSize: 'small', targetVP: 10, startBonus: 'none',
        playerNames: Array.from({ length: count }, (_, i) => 'Seat ' + i),
      })
      const order = Array.from({ length: count }, (_, i) => i)
      for (const seat of [...order, ...order.slice().reverse()]) {
        for (const kind of ['settlement', 'road']) {
          const player = game.players[seat]
          const state = serialize(game, player.id)
          assert.equal(state.legal.setupPlayer, seat)
          assert.equal(state.legal.kind, kind)
          const id = legalSetup(game)[0]
          const target = hit(kind === 'settlement' ? 'vert' : 'edge', id)
          const action = kind === 'settlement'
            ? { type: 'placeSettlement', vertex: id } : { type: 'placeRoad', edge: id }
          const sent = []
          const board = createBoardSelection({ submit: command => {
            sent.push(command)
            assert.equal(playerAct(game, player.id, command), null)
            return true
          } })
          board.reconcile(null, state)
          board.choose(target, true)
          if (refresh) board.reconcile(state, serialize(game, player.id))
          assert.deepEqual(board.pending?.target, target, 'preserve preview for seat ' + seat)
          assert.equal(sent.length, 0)
          assert.equal(board.confirm(), true, 'confirm ' + kind + ' for seat ' + seat)
          assert.equal(board.confirm(), false)
          assert.deepEqual(sent, [action])
        }
      }
      assert.equal(game.phase, 'play')
    })
  }
}

test('setup: a different setupPlayer revokes an otherwise identical pending target', () => {
  const board = createBoardSelection({ submit: () => assert.fail('stale setup command') })
  const first = setupState({ viewer: 1, legal: { setupPlayer: 1, kind: 'settlement', setup: ['v1'] } })
  board.reconcile(null, first)
  board.choose(hit('vert', 'v1'), true)
  assert.ok(board.pending)
  board.reconcile(first, { ...first, legal: { ...first.legal, setupPlayer: 0 } })
  assert.equal(board.pending, null)
  assert.equal(board.confirm(), false)
})
