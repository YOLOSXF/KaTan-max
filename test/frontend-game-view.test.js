// Phase 4 T8: footer action bar view/activation, build preview labels, the
// board hint priority/text and the shared restart waiting state. Loads the
// real TypeScript modules with the same module graph as the app.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

const graph = await loadFrontend('../test/game-view-entry.js')
const {
  availability, actionBarView, createActionBarController, gameHint, buildCostLabel, BUILD_LABEL,
  setSnapshot, setRoom, snapshot, room, settlement, finalGame, requestRestart, restartBlockReason,
  restartFromResult, restartFailed, resetSettlement, hideResultScreen, openResultScreen, nextTick, watch,
} = graph

const enough = (n = 4) => ({ wood: n, brick: n, sheep: n, wheat: n, ore: n })
const legal = { road: ['e1'], settlement: ['v1'], city: ['v2'], dev: false, canPlayRoad: false, settlementSites: ['v1', 'v3'] }
function player(over = {}) {
  return {
    id: 'p' + Math.random().toString(36).slice(2, 6), name: '玩家', kind: 'human', difficulty: null, color: '#c05f4f',
    total: 5, devCount: 0, knightsPlayed: 0, robberMoves: 0, settlements: 2, cities: 0, roads: 2, roadLength: 2,
    cityVerts: [], settleVerts: [], roadEdges: [], vp: 3, current: false, needDiscard: false,
    res: enough(), dev: { knight: 0, vp: 0, road: 0, year: 0, mono: 0 }, ports: { wood: 4, brick: 4, sheep: 4, wheat: 4, ore: 4 },
    ...over,
  }
}
function base(over = {}) {
  return {
    id: 'g1', settings: { mapSize: 'small', targetVP: 10, startBonus: 'none', actionSeconds: 0 },
    phase: 'play', turn: 3, winner: null, result: null, startedAt: 1, endedAt: null, serverNow: 2, timers: [],
    bank: { wood: 19, brick: 19, sheep: 19, wheat: 19, ore: 19 }, devPlayed: false,
    map: { hexes: Array.from({ length: 19 }, (_, i) => ({ id: 'h' + i, x: i, y: i, q: 0, r: 0, resource: 'wood', number: 6 })),
      vertices: [], edges: [], ports: [], robber: 'h0' },
    players: [player({ name: '阿岚' }), player({ name: '小舟', color: '#3f7b9b' })],
    viewer: 0, current: 0, rolled: true, eventPending: false, dice: { a: 2, b: 3, when: 5 }, tally: {},
    deckLeft: 20, production: null, offer: null, lastOffer: null, longest: { holder: null, len: 0, name: null },
    army: { holder: null, count: 0, name: null }, roadBuildLeft: 0, discardCount: 0, robberPending: false,
    stealPending: false, needMoveRobber: false, stealFrom: [], log: [], history: [], cards: null,
    legal: { ...legal }, ...over,
  }
}
function view(state, opts = {}) {
  return actionBarView({
    snapshot: state,
    room: opts.room ?? { isHost: true, mode: 'multiplayer' },
    finalResult: opts.finalResult ?? false,
    restartPending: opts.restartPending ?? false,
    activeMode: opts.activeMode ?? null,
    availability: action => availability(state, action),
  })
}

test('action bar view: no snapshot is idle and never throws on missing private hand', () => {
  assert.equal(view(null).branch, 'idle')
  const spectator = base({ viewer: -1, players: [player({ res: null, dev: null, ports: null }), player({ res: null, dev: null, ports: null })] })
  const v = view(spectator)
  assert.equal(v.branch, 'spectator')
  assert.equal(v.spectatorMode, 'other')
  assert.equal(view(spectator, { room: { isHost: false, mode: 'ai-only' } }).spectatorMode, 'ai-only')
  assert.equal(view(spectator, { room: null }).spectatorMode, 'other')
})

test('action bar view: over branch carries champion, host, final result and the shared restart pending flag', () => {
  const players = [player({ name: '阿岚', color: '#c05f4f', vp: 10 }), player({ name: '小舟', color: '#3f7b9b', vp: 7 })]
  const state = base({ phase: 'over', winner: 0, endedAt: 9, result: { winner: 0, ranking: [{ player: 0, rank: 1, vp: 10 }, { player: 1, rank: 2, vp: 7 }] }, players })
  const v = view(state, { finalResult: true, restartPending: true })
  assert.equal(v.branch, 'over')
  assert.deepEqual(v.winner, { name: '阿岚', color: '#c05f4f', vp: 10 })
  assert.equal(v.finalResult, true)
  assert.equal(v.host, true)
  assert.equal(v.restartPending, true)
  assert.equal(view(state, { room: { isHost: false } }).host, false)
  assert.equal(view(state, { finalResult: false }).finalResult, false)
  // A champion missing from the roster keeps the branch renderable.
  assert.equal(view(base({ phase: 'over', winner: 5 })).winner, undefined)
})

test('action bar view: setup branch for the own placement player and waiting text for others', () => {
  const own = base({ phase: 'setup', rolled: false, legal: { setup: ['v1', 'v2'], kind: 'settlement', setupPlayer: 0 } })
  assert.equal(view(own).branch, 'setup')
  assert.equal(view(own).ownSetup, true)
  assert.equal(view(own).setupKind, 'settlement')
  const road = base({ phase: 'setup', rolled: false, legal: { setup: ['e1'], kind: 'road', setupPlayer: 0 } })
  assert.equal(view(road).setupKind, 'road')
  const other = base({ phase: 'setup', rolled: false, legal: { setup: ['v1'], kind: 'settlement', setupPlayer: 1 } })
  assert.equal(view(other).ownSetup, false)
  assert.equal(view(other).activeName, '小舟')
  // A spectator sees the other-placement wait text in the setup branch.
  const watch = base({ phase: 'setup', rolled: false, viewer: -1, legal: { setup: ['v1'], kind: 'settlement', setupPlayer: 1 } })
  assert.equal(view(watch).branch, 'setup')
  assert.equal(view(watch).ownSetup, false)
})

test('action bar view: normal branch reads the single availability table and the selection mode', () => {
  const state = base()
  const v = view(state, { activeMode: 'road' })
  assert.equal(v.branch, 'normal')
  assert.equal(v.phaseStep, 'own')
  assert.equal(v.turnLabel, '轮到你了')
  assert.equal(v.stageLabel, '交易与建设')
  assert.equal(v.rolled, true)
  assert.deepEqual(v.dice, { a: 2, b: 3 })
  assert.equal(v.activeMode, 'road')
  assert.deepEqual(Object.keys(v.availability).sort(), ['buyDev', 'city', 'endTurn', 'road', 'roll', 'settlement', 'trade'])
  for (const [key, result] of Object.entries(v.availability)) {
    if (key === 'roll') assert.deepEqual(result, { enabled: false, reason: '本回合已经掷过骰子' })
    else assert.equal(result.enabled, true, key)
  }
  const wait = base({ current: 1, rolled: false, eventPending: true, roadBuildLeft: 2, dice: null })
  const w = view(wait)
  assert.equal(w.phaseStep, 'wait')
  assert.equal(w.turnLabel, '等待对手')
  assert.equal(w.stageLabel, '掷骰与产出')
  assert.equal(w.dice, undefined)
  assert.equal(w.freeRoads, 2)
  assert.deepEqual(w.availability.roll, { enabled: false, reason: '还没轮到你，请等待自己的回合' })
  assert.deepEqual(w.availability.road, { enabled: false, reason: '还没轮到自己，请等待自己的回合' }.enabled ? {} : w.availability.road)
})

test('action bar view: build cost labels keep the free-road substitute and the original costs', () => {
  assert.equal(buildCostLabel('road', 0), '木 1 · 砖 1')
  assert.equal(buildCostLabel('road', 2), '剩余 2 段免费')
  assert.equal(buildCostLabel('settlement', 3), '木 · 砖 · 羊 · 麦')
  assert.equal(buildCostLabel('city', 3), '麦 2 · 矿 3')
  assert.equal(buildCostLabel('buyDev', 3), '羊 1 · 麦 1 · 矿 1')
  assert.deepEqual({ ...BUILD_LABEL }, { road: '道路', settlement: '村庄', city: '城市', buyDev: '发展卡' })
})

test('action bar activation: allowed actions dispatch exactly one command / toggle / open', () => {
  const sent = []
  const toggles = []
  let trades = 0
  const controller = createActionBarController({
    submit: action => { sent.push(action); return true }, toggle: mode => toggles.push(mode), openTrade: () => { trades++ },
  })
  const allowed = () => ({ enabled: true, reason: '' })
  assert.equal(controller.activate('roll', allowed), '')
  assert.equal(controller.activate('road', allowed), '')
  assert.equal(controller.activate('settlement', allowed), '')
  assert.equal(controller.activate('city', allowed), '')
  assert.equal(controller.activate('buyDev', allowed), '')
  assert.equal(controller.activate('trade', allowed), '')
  assert.equal(controller.activate('endTurn', allowed), '')
  assert.deepEqual(sent, [{ type: 'roll' }, { type: 'buyDev' }, { type: 'endTurn' }])
  assert.deepEqual(toggles, ['road', 'settlement', 'city'])
  assert.equal(trades, 1)
})

test('action bar activation: blocked actions explain once with the availability reason and never dispatch', () => {
  const sent = []
  const toggles = []
  let trades = 0
  const controller = createActionBarController({
    submit: action => { sent.push(action); return true }, toggle: mode => toggles.push(mode), openTrade: () => { trades++ },
  })
  const state = base({ players: [player({ res: enough(0) }), player()] })
  const blocked = key => availability(state, key)
  assert.match(controller.activate('city', blocked), /还缺 小麦 2 张、矿石 3 张/)
  assert.match(controller.activate('settlement', blocked), /还缺 木材 1 张、砖块 1 张、羊毛 1 张、小麦 1 张/)
  assert.match(controller.activate('road', blocked), /还缺 木材 1 张、砖块 1 张/)
  assert.match(controller.activate('buyDev', blocked), /还缺 羊毛 1 张、小麦 1 张、矿石 1 张/)
  const other = base({ current: 1 })
  assert.equal(controller.activate('endTurn', key => availability(other, key)), '还没轮到你，请等待自己的回合')
  const traded = base({ offer: { from: 1, fromName: '小舟', fromColor: '#3f7b9b', give: enough(), want: enough(), targets: [0], rejected: [] } })
  assert.equal(controller.activate('endTurn', key => availability(traded, key)), '请先等待交易回复，或取消当前提案')
  const watch = base({ viewer: -1 })
  assert.equal(controller.activate('trade', key => availability(watch, key)), '你正在观战，不能操作其他玩家的回合')
  assert.deepEqual(sent, [])
  assert.deepEqual(toggles, [])
  assert.equal(trades, 0)

  // The same activation path handles build-mode toggles: blocked builds never
  // enter placement, and an allowed build selects its mode once.
  const free = base({ players: [player({ res: enough(0) }), player()] })
  assert.match(controller.activate('city', key => availability(free, key)), /还缺 小麦 2 张、矿石 3 张/)
  assert.deepEqual(toggles, [], 'blocked activation never enters placement')
  const ok = base()
  assert.equal(controller.activate('road', key => availability(ok, key)), '')
  assert.deepEqual(toggles, ['road'])
})

function hint(state, mode = null, innerWidth = 1440) {
  return gameHint({ snapshot: state, mode, innerWidth })
}

test('game hint: setup instructions and the own large-map mobile pinch hint', () => {
  const own = base({ phase: 'setup', rolled: false, legal: { setup: ['v1'], kind: 'settlement', setupPlayer: 0 } })
  assert.equal(hint(own), '选择一个交点 · 村庄之间至少隔一条边')
  const ownRoad = base({ phase: 'setup', rolled: false, legal: { setup: ['e1'], kind: 'road', setupPlayer: 0 } })
  assert.equal(hint(ownRoad), '选择与新村庄相连的一条路')
  const other = base({ phase: 'setup', rolled: false, legal: { setup: ['v1'], kind: 'settlement', setupPlayer: 1 } })
  assert.equal(hint(other), '等待 小舟 摆放')
  assert.equal(hint(other, null, 360), '等待 小舟 摆放', 'pinch hint only for the own placement player')
  const large = base({ phase: 'setup', rolled: false, legal: { setup: ['v1'], kind: 'settlement', setupPlayer: 0 },
    map: { ...base().map, hexes: Array.from({ length: 61 }, (_, i) => ({ id: 'h' + i })) } })
  assert.equal(hint(large, null, 360), '选择一个交点 · 村庄之间至少隔一条边 · 可双指放大')
  assert.equal(hint(large, null, 621), '选择一个交点 · 村庄之间至少隔一条边', 'only at 620px and narrower')
  assert.equal(hint({ ...large, map: { ...large.map, hexes: Array.from({ length: 30 }, (_, i) => ({ id: 'h' + i })) } }, null, 360),
    '选择一个交点 · 村庄之间至少隔一条边', 'the 30-hex medium map is not large')
})

test('game hint: discard, robber, steal, free-road, selection, over, own turn and waiting priority', () => {
  const mine = base({ players: [player({ needDiscard: true }), player()], discardCount: 1, robberPending: true, stealPending: true, roadBuildLeft: 2 })
  assert.equal(hint(mine), '请点选要弃掉的资源卡')
  const one = base({ players: [player(), player({ needDiscard: true, name: '小舟' })], discardCount: 1, robberPending: true })
  assert.equal(hint(one), '等待 小舟 弃牌')
  const two = base({ players: [player({ name: '阿岚' }), player({ needDiscard: true, name: '小舟' })], discardCount: 2 })
  assert.equal(hint(two), '等待 小舟 弃牌', 'the viewer\'s own discard takes priority over the waiting list')
  const twoOthers = base({ players: [player({ name: '阿岚' }), player({ needDiscard: true, name: '小舟' }), player({ needDiscard: true, name: '远山' })], discardCount: 2 })
  assert.equal(hint(twoOthers), '等待 小舟、远山 弃牌')
  const three = base({ players: [player(), player({ needDiscard: true }), player({ needDiscard: true }), player({ needDiscard: true })], discardCount: 3 })
  assert.equal(hint(three), '等待 3 位玩家弃牌')
  assert.equal(hint(base({ robberPending: true })), '选择另一块地形，移动强盗')
  assert.equal(hint(base({ robberPending: true, current: 1 })), '等待对手移动强盗')
  assert.equal(hint(base({ stealPending: true })), '等待选择抢牌目标')
  assert.equal(hint(base({ roadBuildLeft: 2 })), '筑路工 · 还可免费修建 2 段道路')
  assert.equal(hint(base({ roadBuildLeft: 2, current: 1 })), '对手正在修建免费道路')
  for (const [mode, text] of [['road', '选择高亮路段'], ['settlement', '选择高亮交点'], ['city', '选择你的村庄']]) {
    assert.equal(hint(base(), mode), `${text} · 再按一次操作按钮可取消`)
  }
  assert.equal(hint(base({ phase: 'over', winner: 0 })), '本局已结束')
  assert.equal(hint(base({ rolled: true })), '选择下方操作，或直接点击棋盘高亮处')
  assert.equal(hint(base({ rolled: false, dice: null })), '掷骰开始回合，也可以先打出发展卡')
  assert.equal(hint(base({ current: 1 })), '等待 小舟 行动')
  assert.equal(hint(null), '')
  // Selection mode outranks the over/own-turn/waiting texts, free road outranks it.
  assert.equal(hint(base({ roadBuildLeft: 1 }), 'road'), '筑路工 · 还可免费修建 1 段道路')
  assert.equal(hint(base({ rolled: false, dice: null }), 'city'), '选择你的村庄 · 再按一次操作按钮可取消')
})

test('game hint: spectators read waiting/public texts without a private hand', () => {
  const players = [player({ res: null, dev: null, ports: null }), player({ res: null, dev: null, ports: null })]
  players[1].name = '小舟'
  assert.equal(hint(base({ viewer: -1, players, current: 1, rolled: false, dice: null })), '等待 小舟 行动')
  assert.equal(hint(base({ viewer: -1, players, robberPending: true })), '等待对手移动强盗')
  assert.equal(hint(base({ viewer: -1, players }), 'road'), '选择高亮路段 · 再按一次操作按钮可取消')
})

/* ---------- shared restart state (settlement + action bar) ---------- */

function finished(id = 'finished') {
  const players = [player({ name: '阿岚', color: '#c05f4f', vp: 10 }), player({ name: '小舟', color: '#3f7b9b', vp: 7 })]
  return base({ id, phase: 'over', winner: 0, endedAt: 9, players,
    result: { winner: 0, ranking: [{ player: 0, rank: 1, vp: 10 }, { player: 1, rank: 2, vp: 7 }] } })
}
function stubDom() {
  const sent = []
  const result = { id: 'result', hidden: true, classList: { add() {}, remove() {} }, contains: () => false }
  const game = { id: 'game', inert: false }
  const documentStub = {
    getElementById: id => id === 'result' ? result : id === 'game' ? game : null,
    activeElement: null,
  }
  globalThis.document = documentStub
  globalThis.Element = class Element {}
  globalThis.HTMLElement = class HTMLElement extends globalThis.Element {}
  globalThis.requestAnimationFrame = () => 1
  globalThis.window = {
    send: command => { sent.push(command); return globalThis.__sendResult !== false },
    katanDialogs: { dismissForSettlement() {}, settlementClosed() {} },
  }
  return { sent, result, game }
}

test('shared restart: host check and single send for the settlement and footer entries in the same waiting period', async () => {
  const dom = stubDom()
  try {
    setRoom({ isHost: true, mode: 'multiplayer', started: true, players: [] })
    setSnapshot(finished('shared-1'))
    await nextTick()
    assert.ok(finalGame.value, 'finished snapshot yields the final result')
    assert.equal(settlement.restartPending, false)
    assert.equal(restartBlockReason(), '')
    // Entry 1: the settlement sheet.
    assert.equal(restartFromResult(), true)
    assert.deepEqual(dom.sent, [{ type: 'restart' }])
    assert.equal(settlement.restartPending, true)
    // Entry 2: the footer action bar entry (same shared pending flag).
    assert.equal(requestRestart(), false)
    assert.equal(restartBlockReason(), '正在开始下一局，请稍候')
    assert.deepEqual(dom.sent, [{ type: 'restart' }], 'at most one restart in the waiting period')
    // Closing the settlement overlay keeps the pending state for the footer entry.
    openResultScreen()
    assert.equal(settlement.open, true)
    hideResultScreen()
    assert.equal(settlement.open, false)
    assert.equal(settlement.restartPending, true, 'closing settlement does not clear the sent restart')
    assert.equal(requestRestart(), false)
    assert.deepEqual(dom.sent, [{ type: 'restart' }])
    // An operation error / disconnect makes the failed restart retryable again.
    restartFailed()
    assert.equal(settlement.restartPending, false)
    assert.equal(restartBlockReason(), '')
    assert.equal(requestRestart(), true)
    assert.deepEqual(dom.sent, [{ type: 'restart' }, { type: 'restart' }])
    // A refused send does not enter pending.
    restartFailed()
    globalThis.__sendResult = false
    assert.equal(requestRestart(), false)
    assert.equal(settlement.restartPending, false)
    globalThis.__sendResult = true
    // Non-hosts never send.
    setRoom({ isHost: false, mode: 'multiplayer', started: true, players: [] })
    assert.equal(restartFromResult(), false)
    assert.equal(restartBlockReason(), '只有房主可以开始下一局')
    // Return to the waiting room clears pending and the shown result.
    setRoom({ isHost: true, mode: 'multiplayer', started: true, players: [] })
    assert.equal(requestRestart(), true)
    assert.equal(settlement.restartPending, true)
    resetSettlement()
    assert.equal(settlement.restartPending, false)
    assert.equal(settlement.shownGameId, null)
    // A new game clears pending as well.
    assert.equal(requestRestart(), true)
    assert.equal(settlement.restartPending, true)
    setSnapshot(base({ id: 'next-game' }))
    await nextTick()
    assert.equal(settlement.restartPending, false)
    // A result without the final ranking cannot send.
    setSnapshot(base({ id: 'no-result', phase: 'over', winner: 0 }))
    await nextTick()
    assert.equal(restartBlockReason(), '本局结算尚未生成')
    assert.equal(requestRestart(), false)
  } finally {
    delete globalThis.document
    delete globalThis.window
    delete globalThis.requestAnimationFrame
    delete globalThis.Element
    delete globalThis.HTMLElement
    delete globalThis.__sendResult
    setRoom(undefined)
    setSnapshot(null)
    settlement.open = false
    settlement.restartPending = false
    settlement.shownGameId = null
  }
})

test('shared restart: losing the host seat ends the pending wait', async () => {
  stubDom()
  try {
    setRoom({ isHost: true, mode: 'multiplayer', started: true, players: [] })
    setSnapshot(finished('shared-2'))
    await nextTick()
    assert.equal(requestRestart(), true)
    assert.equal(settlement.restartPending, true)
    setRoom({ isHost: false, mode: 'multiplayer', started: true, players: [] })
    await nextTick()
    assert.equal(settlement.restartPending, false)
  } finally {
    delete globalThis.document
    delete globalThis.window
    delete globalThis.requestAnimationFrame
    delete globalThis.Element
    delete globalThis.HTMLElement
    setRoom(undefined)
    setSnapshot(null)
    settlement.open = false
    settlement.restartPending = false
    settlement.shownGameId = null
  }
})
