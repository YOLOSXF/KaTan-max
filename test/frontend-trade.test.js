import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

const { createTrade, setSnapshot, beginProduction, displayOwnRes, clearProduction, installActionGate, releaseGameAction } = await loadFrontend('../test/trade-entry.js')
const bundle = (wood = 0, brick = 0, sheep = 0, wheat = 0, ore = 0) => ({ wood, brick, sheep, wheat, ore })

function open(t) {
  const state = {
    id: 'game', current: 1, viewer: 1, phase: 'play', rolled: true, bank: bundle(22, 26, 28, 25, 21),
    players: [{ res: null }, { res: bundle(4, 2, 1, 1, 1), ports: { wood: 4, brick: 2, sheep: 3 } }, { res: null }],
  }
  clearProduction()
  setSnapshot(state)
  const calls = []
  const original = globalThis.window
  // The installed gate records the exact {type:'action', action} command handed to the
  // connection; the connection boundary here is the recording sender itself.
  const gate = installActionGate(action => { calls.push(structuredClone(action)); releaseGameAction(); return true }, () => {})
  t.after(() => { gate(); globalThis.window = original; setSnapshot(null) })
  const trade = createTrade()
  return { ...trade, state, calls }
}

test('trade: bank uses own 4/3/2 rates, latest inventory, raw grants and the single gate', t => {
  const { state, draft, view, submit, calls } = open(t)
  assert.deepEqual(Object.keys(draft).sort(), ['bankGive', 'bankWant', 'give', 'targets', 'want'])
  assert.deepEqual([draft.bankGive, draft.bankWant, draft.targets], ['wood', 'brick', [0, 2]])
  beginProduction([{ player: 1, resource: 'wood', amount: 2 }])
  assert.equal(displayOwnRes('wood'), 2)
  assert.deepEqual([view.value.rate, view.value.bankReason], [4, ''])
  submit('bankTrade')
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'bankTrade', give: 'wood', want: 'brick' } }])
  draft.bankGive = 'sheep'
  assert.equal(view.value.rate, 3)
  assert.equal(submit('bankTrade'), '资源不足：需要 3 张羊毛，当前只有 1 张')
  draft.bankGive = 'brick'
  assert.equal(view.value.rate, 2)
  assert.equal(submit('bankTrade'), '请选择两种不同的资源')
  draft.bankWant = 'ore'
  assert.equal(view.value.bankReason, '')
  // An in-place update even before a render must block a previously legal trade.
  state.bank.ore = 0
  assert.equal(submit('bankTrade'), '银行已没有矿石')
  assert.equal(calls.length, 1)
  setSnapshot({ ...state, bank: bundle(0, 0, 0, 0, 1) })
  submit('bankTrade')
  assert.deepEqual(calls.slice(1), [{ type: 'action', action: { type: 'bankTrade', give: 'brick', want: 'ore' } }])
})

test('trade: integer limits, both sides, equality, stale targets and one outstanding offer', t => {
  const { state, draft, submit, calls, step } = open(t)
  assert.equal(submit('offerTrade'), '请先选择要给出的资源')
  step('give', 'wood', 1)
  assert.equal(submit('offerTrade'), '请先选择想要的资源')
  step('want', 'wood', 1)
  assert.equal(submit('offerTrade'), '给出和想要的资源不能完全相同')
  for (const side of ['give', 'want']) {
    for (const n of [-1, 1.5, NaN, Infinity, 30]) {
      draft[side].brick = n
      assert.equal(submit('offerTrade'), '请选择有效的资源数量')
    }
    draft[side].brick = 0
  }
  draft.want.ore = 29
  assert.equal(step('want', 'ore', 1), '每种资源最多 29 张')
  assert.equal(draft.want.ore, 29)
  assert.equal(step('give', 'ore', -1), '数量已经为 0')
  draft.targets = []
  assert.equal(submit('offerTrade'), '请至少选择一位交易对象')
  draft.targets = [1, 2, 3]
  setSnapshot({ ...state, players: state.players.slice(0, 2) })
  assert.equal(submit('offerTrade'), '请至少选择一位交易对象')
  setSnapshot({ ...state, offer: { from: 1 } })
  assert.equal(submit('offerTrade'), '请先等待或取消当前交易提案')
  assert.equal(calls.length, 0)
  setSnapshot(state)
  draft.targets = [2, 1, 2, 0, 3]
  draft.give.brick = 2
  submit('offerTrade')
  draft.give.brick = 0
  assert.deepEqual(calls, [{ type: 'action', action: { type: 'offerTrade', give: bundle(1, 2), want: bundle(1, 0, 0, 0, 29), targets: [0, 2] } }])
})

test('trade: decreased hand preserves quantities, permits incremental correction and revalidates on submit', t => {
  const { state, draft, view, submit, step, calls } = open(t)
  draft.give.wood = 4
  draft.want.sheep = 1
  assert.equal(view.value.offerReason, '')
  const players = structuredClone(state.players)
  players[1].res.wood = 1
  setSnapshot({ ...state, players })
  assert.equal(view.value.offerReason, '资源不足：还缺 木材 3 张')
  assert.equal(draft.give.wood, 4)
  assert.equal(step('give', 'wood', 1), '持有的这类资源已全部选中')
  step('give', 'wood', -1)
  assert.equal(draft.give.wood, 3)
  assert.equal(submit('offerTrade'), '资源不足：还缺 木材 2 张')
  assert.deepEqual(calls, [])
  setSnapshot(state)
  assert.equal(view.value.offerReason, '')
  state.players[1].res.wood = 2
  assert.equal(submit('offerTrade'), '资源不足：还缺 木材 1 张')
  assert.equal(calls.length, 0)
})

test('trade: both actions refuse spectators, wrong turn, forced events and stale drafts', t => {
  const { state, draft, submit, calls } = open(t)
  draft.give.wood = draft.want.ore = 1
  for (const patch of [{ viewer: -1 }, { current: 2 }, { phase: 'setup' }, { phase: 'over' },
    { eventPending: true }, { discardCount: 1 }, { robberPending: true }, { stealPending: true },
    { roadBuildLeft: 1 }, { rolled: false }, { id: 'new-game' }, { viewer: 0, current: 0, players: [state.players[1], {}, {}] }]) {
    setSnapshot({ ...state, ...patch })
    assert.ok(submit('bankTrade'), JSON.stringify(patch))
    assert.ok(submit('offerTrade'), JSON.stringify(patch))
  }
  setSnapshot(null)
  assert.ok(submit('bankTrade'))
  assert.ok(submit('offerTrade'))
  assert.deepEqual(calls, [])
})

test('trade: giving the entire stock of 29 still explains the held-resource limit', t => {
  const { state, draft, step } = open(t)
  state.players[1].res.ore = 29
  draft.give.ore = 29
  assert.equal(step('give', 'ore', 1), '持有的这类资源已全部选中')
  assert.equal(draft.give.ore, 29)
})
