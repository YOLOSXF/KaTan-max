import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

const game = await loadFrontend('../test/development-entry.js')

function start(t, kind = 'cards') {
  const original = globalThis.window
  const calls = []
  if (!globalThis.window) globalThis.window = {}
  const gate = game.installActionGate(action => { calls.push(structuredClone(action)); game.releaseGameAction(); return true }, () => {})
  const bridge = game.installDialogBridge()
  const state = {
    id: 'A', turn: 2, phase: 'play', current: 0, viewer: 0, rolled: false,
    players: [{ res: {}, dev: { vp: 2 } }, { get res() { throw Error('opponent private hand read') } }],
    cards: { knight: 2, road: 1, year: 1, mono: 1, fresh: ['knight'] },
    bank: { wood: 2, brick: 1, wheat: 0, sheep: 0, ore: 0 }, legal: { canPlayRoad: true },
  }
  game.setSnapshot(state)
  const detach = game.attachDialogHost({ show() {} })
  bridge.open(kind)
  t.after(() => { detach(); game.setSnapshot(null); gate(); globalThis.window = original })
  return { bridge, state, calls }
}

test('development: hand, year and monopoly route to the single Vue dialog host', t => {
  const { bridge } = start(t)
  assert.deepEqual(['year', 'mono'].map(kind => [bridge.open(kind), bridge.vueKind]), [[true, 'year'], [true, 'mono']], 'each kind opens through the only host and replaces the previous one')
  assert.equal(bridge.open('cards'), true)
  assert.equal(bridge.vueKind, 'cards')
})

test('development: eligible before and after roll with an older copy; current events, fresh, road and ownership guard the gate', t => {
  const { state, calls } = start(t)
  const cards = game.createDevelopment('cards')
  assert.equal(cards.reason('knight'), '')
  cards.play('knight')
  state.rolled = true
  cards.play('road')
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'playKnight' } }, { type: 'action', action: { type: 'playRoad' } }])
  const checks = [
    [{ eventPending: true }, 'knight', '先完成当前事件'],
    [{ roadBuildLeft: 1 }, 'knight', '先完成当前事件'],
    [{ devPlayed: true }, 'knight', '本回合已使用发展卡'],
    [{ cards: { ...state.cards, fresh: ['knight','knight'] } }, 'knight', '新购入 · 下回合可用'],
    [{ legal: { canPlayRoad: false } }, 'road', '暂无可修建的道路'],
    [{ cards: { ...state.cards, knight: 0 } }, 'knight', '未持有这张发展卡'],
    [{ current: 1 }, 'knight', '等待自己的回合'],
  ]
  for (const [patch, card, reason] of checks) {
    game.setSnapshot({ ...state, ...patch })
    assert.equal(cards.play(card), reason)
  }
  for (const patch of [{ viewer: -1 }, { id: 'B' }, { phase: 'over' }]) {
    game.setSnapshot({ ...state, ...patch })
    assert.ok(cards.play('knight'))
  }
  game.setSnapshot(null)
  assert.ok(cards.play('knight'))
  assert.equal(calls.length, 2)
})

test('development: exactly two bank cards, same type in stock, recheck before submit and reset', t => {
  const { state, calls } = start(t, 'year')
  const card = game.createYearSelection()
  assert.equal(card.pick('ore'), '银行已没有这类资源')
  assert.equal(card.submitYear(), '请选择 2 张资源')
  assert.equal(card.pick('brick'), '')
  assert.equal(card.pick('brick'), '银行的这类资源已选完')
  card.reset()
  assert.equal(card.pick('wood'), '')
  assert.equal(card.pick('wood'), '')
  assert.ok(card.pick('brick'))
  state.bank.wood = 1
  assert.ok(card.submitYear())
  assert.deepEqual(calls, [])
  state.bank.wood = 2
  assert.equal(card.submitYear(), '')
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'playYear', r1: 'wood', r2: 'wood' } }])
})

test('development: monopoly requests a resource type; invalidated identity, new snapshot and reconnect never replay', t => {
  const { state, calls } = start(t, 'mono')
  const card = game.createDevelopment('mono')
  assert.equal(card.submitMono('ore'), '')
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'playMono', res: 'ore' } }])
  game.setSnapshot(null)
  assert.ok(card.submitMono('ore'))
  game.setSnapshot({ ...state, viewer: -1, cards: null })
  assert.ok(card.submitMono('wood'))
  game.setSnapshot({ ...state, id: 'B' })
  assert.ok(card.submitMono('wood'))
  game.setSnapshot(state)
  game.requestCloseDialog('button')
  assert.ok(card.submitMono('wood'))
  assert.equal(calls.length, 1)
})

test('development: mixed year picks keep click order and reject after the second resource runs out', t => {
  const { state, calls } = start(t, 'year')
  const card = game.createYearSelection()
  assert.equal(card.pick('wood'), '')
  assert.equal(card.pick('brick'), '')
  assert.deepEqual([...card.selected.value], ['wood', 'brick'], 'selected resources stay in click order')
  assert.equal(card.confirmReason(), '')
  state.bank.brick = 0 // the second chosen resource runs out before submit
  assert.equal(card.confirmReason(), '银行资源不足')
  assert.equal(card.submitYear(), '银行资源不足')
  assert.deepEqual(calls, [], 'no partial or reordered command is sent after the stock shrinks')
  state.bank.brick = 1
  assert.equal(card.submitYear(), '')
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'playYear', r1: 'wood', r2: 'brick' } }], 'the payload preserves the first/second pick')
})
