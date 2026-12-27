// Phase 4 T6: the single table-driven action availability used by the classic
// action bar and the typed trade composer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

const { availability, setSnapshot, beginProduction, snapshot, createTrade, clearProduction } = await loadFrontend('../test/availability-entry.js')
const actions = ['roll', 'road', 'settlement', 'city', 'buyDev', 'trade', 'endTurn']
const enough = (wood = 4, brick = 4, sheep = 4, wheat = 4, ore = 4) => ({ wood, brick, sheep, wheat, ore })
const legal = { road: ['e1'], settlement: ['v1'], city: ['v2'], dev: false, canPlayRoad: false, settlementSites: ['v1'] }

function base(overrides = {}) {
  return {
    id: 'g', phase: 'play', current: 0, viewer: 0, rolled: true, winner: null,
    eventPending: false, discardCount: 0, robberPending: false, stealPending: false,
    roadBuildLeft: 0, deckLeft: 10, offer: null,
    players: [
      { res: enough(), needDiscard: false, roads: 0, settlements: 0, cities: 0 },
      { res: enough(), needDiscard: false, roads: 0, settlements: 0, cities: 0 },
    ],
    legal: { ...legal },
    ...overrides,
  }
}

const expected = (reason) => reason
  ? { enabled: false, reason }
  : { enabled: true, reason: '' }
const hand = (state, resources) => base({
  ...state,
  players: state.players.map((p, i) => i ? p : { ...p, res: resources }),
})

test('availability: empty snapshot and no private hand are spectators', () => {
  assert.deepEqual(availability(null, 'roll'), expected('你正在观战，不能操作其他玩家的回合'))
  for (const action of actions) {
    assert.deepEqual(availability(null, action), expected('你正在观战，不能操作其他玩家的回合'), action)
  }
  const spectator = base({ viewer: -1 })
  assert.deepEqual(availability(spectator, 'road'), expected('你正在观战，不能操作其他玩家的回合'))
  const hidden = base({ players: base().players.map((p, i) => i === 0 ? { ...p, res: null } : p) })
  assert.deepEqual(availability(hidden, 'endTurn'), expected('你正在观战，不能操作其他玩家的回合'))
})

test('availability: phase and actor gates keep the original precedence', () => {
  const over = base({ phase: 'over', rolled: false, eventPending: true, winner: 0, roadBuildLeft: 2 })
  for (const action of actions) assert.deepEqual(availability(over, action), expected('本局已结束'), action)
  const setup = base({ phase: 'setup', rolled: false, eventPending: true, roadBuildLeft: 2 })
  for (const action of actions) assert.deepEqual(availability(setup, action), expected('请先完成初始摆放'), action)
  const notCurrent = base({ current: 1, rolled: false, eventPending: true, roadBuildLeft: 2 })
  for (const action of actions) assert.deepEqual(availability(notCurrent, action), expected('还没轮到你，请等待自己的回合'), action)
})

test('availability: discard, robber, steal and trade event pending are checked in order', () => {
  const several = base({ discardCount: 1, robberPending: true, stealPending: true, eventPending: true, roadBuildLeft: 2, rolled: false })
  several.players[0].needDiscard = true
  assert.deepEqual(availability(several, 'trade'), expected('请先选择并确认要弃掉的资源卡'))
  const others = base({ discardCount: 1, players: base().players.map((p, i) => i ? { ...p, needDiscard: true } : p) })
  assert.deepEqual(availability(others, 'endTurn'), expected('请等待其他玩家完成弃牌'))
  const robber = base({ robberPending: true, stealPending: true, eventPending: true, roadBuildLeft: 2, rolled: false })
  assert.deepEqual(availability(robber, 'trade'), expected('请先移动强盗'))
  const steal = base({ stealPending: true, eventPending: true, roadBuildLeft: 2, rolled: false })
  assert.deepEqual(availability(steal, 'trade'), expected('请先选择抢牌目标'))
  const event = base({ eventPending: true, roadBuildLeft: 2, rolled: false })
  assert.deepEqual(availability(event, 'trade'), expected('请先完成弃牌、移动强盗或抢牌'))
  assert.deepEqual(availability(event, 'endTurn'), expected('请先完成筑路工的免费道路'))
})

test('availability: road build free road is cost-free only for the road action', () => {
  const poor = hand(base({ rolled: false, roadBuildLeft: 1 }), enough(0, 0, 0, 0, 0))
  assert.deepEqual(availability(poor, 'road'), expected(''))
  const noRoad = base({ rolled: false, roadBuildLeft: 1, legal: { ...legal, road: [] } })
  assert.deepEqual(availability(noRoad, 'road'), expected('没有可连接的空路段；道路不能穿过对手的建筑'))
  for (const action of ['roll', 'settlement', 'city', 'buyDev', 'trade', 'endTurn']) {
    assert.deepEqual(availability(poor, action), expected('请先完成筑路工的免费道路'), action)
  }
})

test('availability: roll state and free road exception', () => {
  assert.deepEqual(availability(base(), 'roll'), expected('本回合已经掷过骰子'))
  const notRolled = base({ rolled: false })
  for (const action of ['settlement', 'city', 'buyDev', 'trade', 'endTurn']) {
    assert.deepEqual(availability(notRolled, action), expected('请先掷骰子'), action)
  }
  assert.deepEqual(availability(notRolled, 'roll'), expected(''))
  const free = base({ rolled: false, roadBuildLeft: 2 })
  assert.deepEqual(availability(free, 'road'), expected(''))
})

test('availability: offer blocks end turn and keeps the exact message', () => {
  const offered = base({ offer: { from: 0 } })
  assert.deepEqual(availability(offered, 'endTurn'), expected('请先等待交易回复，或取消当前提案'))
  assert.deepEqual(availability(offered, 'road'), expected(''))
  assert.deepEqual(availability(offered, 'trade'), expected(''))
})

test('availability: resources are exact and shortages list the original order', () => {
  assert.deepEqual(availability(base(), 'settlement'), expected(''))
  assert.deepEqual(availability(hand(base(), enough(1, 1, 0, 1, 1)), 'road'), expected(''))
  assert.deepEqual(availability(hand(base(), enough(1, 1, 0, 1, 1)), 'settlement'), expected('资源不足：还缺 羊毛 1 张'))
  assert.deepEqual(availability(hand(base(), enough(0, 0, 0, 1, 2)), 'city'), expected('资源不足：还缺 小麦 1 张、矿石 1 张'))
  assert.deepEqual(availability(hand(base(), enough(0, 0, 1, 1, 0)), 'buyDev'), expected('资源不足：还缺 矿石 1 张'))
  assert.deepEqual(availability(hand(base(), enough(0, 1, 0, 0, 0)), 'road'), expected('资源不足：还缺 木材 1 张'))
  assert.deepEqual(availability(hand(base(), enough(0, 0, 0, 0, 0)), 'settlement'), expected('资源不足：还缺 木材 1 张、砖块 1 张、羊毛 1 张、小麦 1 张'))
  // Costs are exact: one short fails while the exact price (and an extra) passes.
  assert.deepEqual(availability(hand(base(), enough(1, 1, 0, 0, 0)), 'road'), expected(''))
  assert.deepEqual(availability(hand(base(), enough(2, 0, 1, 1, 0)), 'settlement'), expected('资源不足：还缺 砖块 1 张'))
  assert.deepEqual(availability(hand(base(), enough(2, 2, 1, 1, 3)), 'city'), expected('资源不足：还缺 小麦 1 张'))
  assert.deepEqual(availability(hand(base(), enough(2, 2, 1, 2, 3)), 'city'), expected(''))
  assert.deepEqual(availability(hand(base(), enough(0, 0, 1, 1, 1)), 'buyDev'), expected(''))
})

test('availability: build limits, deck and legal positions are checked in order', () => {
  for (const [action, field, cap, label] of [
    ['road', 'roads', 15, '道路已达到 15 个的上限'],
    ['settlement', 'settlements', 5, '村庄已达到 5 个的上限'],
    ['city', 'cities', 4, '城市已达到 4 个的上限'],
  ]) {
    const atCap = base({ players: base().players.map((p, i) => i ? p : { ...p, [field]: cap, res: enough(0, 0, 0, 0, 0) }), legal: { ...legal, road: [], settlement: [], city: [] } })
    assert.deepEqual(availability(atCap, action), expected(label), action)
    const below = base({ players: base().players.map((p, i) => i ? p : { ...p, [field]: cap - 1 }) })
    assert.deepEqual(availability(below, action), expected(''), action)
  }
  const emptyDeck = hand(base({ deckLeft: 0, legal: { ...legal, road: [], settlement: [], city: [] } }), enough(0, 0, 0, 0, 0))
  assert.deepEqual(availability(emptyDeck, 'buyDev'), expected('发展卡牌堆已空'))
  assert.deepEqual(availability(base({ legal: { ...legal, road: [] } }), 'road'), expected('没有可连接的空路段；道路不能穿过对手的建筑'))
  assert.deepEqual(availability(base({ legal: { ...legal, settlement: [] } }), 'settlement'), expected('没有合法交点：需要连接自己的道路，且与其他建筑至少隔一条边'))
  assert.deepEqual(availability(base({ legal: { ...legal, city: [] } }), 'city'), expected('没有可升级的村庄'))
  assert.deepEqual(availability(base(), 'buyDev'), expected(''))
})

test('availability: buyDev does not mix in development-card play conditions', () => {
  const played = base({ devPlayed: true, eventPending: false, roadBuildLeft: 0, cards: null, legal: { ...legal, canPlayRoad: false } })
  assert.deepEqual(availability(played, 'buyDev'), expected(''))
  // The existing state gates still apply, while card-play state does not.
  assert.deepEqual(availability(base({ rolled: false }), 'buyDev'), expected('请先掷骰子'))
  assert.deepEqual(availability(base({ devPlayed: true, rolled: false }), 'buyDev'), expected('请先掷骰子'))
})

test('availability: one resource source is the server res, never displayOwnRes', () => {
  const state = hand(base(), enough(1, 1, 0, 0, 0))
  setSnapshot(state)
  beginProduction([{ player: 0, resource: 'wood', amount: 2 }, { player: 0, resource: 'brick', amount: 2 }])
  // In-flight production only changes displayOwnRes; availability reads the raw hand.
  assert.deepEqual(availability(snapshot.value, 'road'), expected(''))
  assert.deepEqual(availability(state, 'settlement'), expected('资源不足：还缺 羊毛 1 张、小麦 1 张'))
  clearProduction()
})

test('availability: multiple simultaneous conditions follow the old precedence chain', () => {
  assert.deepEqual(availability(base({ phase: 'over', winner: 0, current: 1, rolled: false, discardCount: 1, robberPending: true, stealPending: true, eventPending: true, roadBuildLeft: 2, deckLeft: 0 }), 'trade'), expected('本局已结束'))
  assert.deepEqual(availability(base({ phase: 'setup', current: 1, rolled: false, discardCount: 1, robberPending: true, stealPending: true, eventPending: true, roadBuildLeft: 2 }), 'roll'), expected('请先完成初始摆放'))
  assert.deepEqual(availability(base({ current: 1, rolled: false, discardCount: 1, robberPending: true, stealPending: true, eventPending: true, roadBuildLeft: 2 }), 'endTurn'), expected('还没轮到你，请等待自己的回合'))
  const ownDiscard = base({ discardCount: 1, robberPending: true, stealPending: true, eventPending: true, roadBuildLeft: 2, rolled: false })
  ownDiscard.players[0].needDiscard = true
  assert.deepEqual(availability(ownDiscard, 'road'), expected('请先选择并确认要弃掉的资源卡'))
  assert.deepEqual(availability(base({ robberPending: true, stealPending: true, eventPending: true, roadBuildLeft: 2, rolled: false }), 'settlement'), expected('请先移动强盗'))
  assert.deepEqual(availability(base({ stealPending: true, eventPending: true, roadBuildLeft: 2, rolled: false }), 'endTurn'), expected('请先选择抢牌目标'))
  assert.deepEqual(availability(base({ eventPending: true, roadBuildLeft: 2, rolled: false }), 'trade'), expected('请先完成弃牌、移动强盗或抢牌'))
  assert.deepEqual(availability(base({ rolled: false, roadBuildLeft: 2 }), 'road'), expected(''))
  assert.deepEqual(availability(base({ rolled: false, roadBuildLeft: 2 }), 'city'), expected('请先完成筑路工的免费道路'))
  assert.deepEqual(availability(hand(base({ offer: { from: 0 } }), enough(0, 0, 0, 0, 0)), 'endTurn'), expected('请先等待交易回复，或取消当前提案'))
  assert.deepEqual(availability(hand(base({ deckLeft: 0 }), enough(0, 0, 0, 0, 0)), 'buyDev'), expected('发展卡牌堆已空'))
  assert.deepEqual(availability(base({ legal: null }), 'road'), expected('没有可连接的空路段；道路不能穿过对手的建筑'))
  assert.deepEqual(availability(base({ legal: null, rolled: false }), 'road'), expected('请先掷骰子'))
  assert.deepEqual(availability(base({ players: base().players.map((p, i) => i ? p : { ...p, roads: 15, res: enough(0, 0, 0, 0, 0) }), legal: { ...legal, road: [] } }), 'road'), expected('道路已达到 15 个的上限'))
})

test('availability: trade block reason and action shape are compatible with the composer', () => {
  const state = base({ rolled: false })
  setSnapshot(state)
  const trade = createTrade()
  assert.equal(trade.view.value.offerReason, '请先掷骰子')
  assert.equal(trade.view.value.bankReason, '请先掷骰子')
  assert.equal(trade.submit('bankTrade'), '请先掷骰子')
  setSnapshot(state)
  for (const action of actions) {
    const value = availability(state, action)
    assert.equal(typeof value.enabled, 'boolean')
    assert.equal(typeof value.reason, 'string')
    if (value.enabled) assert.equal(value.reason, '')
    else assert.ok(value.reason.length > 0)
  }
  setSnapshot(null)
})
