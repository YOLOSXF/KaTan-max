// Phase 4 T1: header, turn banner and total game duration.
// Pure HUD helpers + shared invite link + the shared-clock-driven duration
// computed, all against the real TS modules (no DOM needed).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

const hud = await loadFrontend('../test/hud-entry.js')

function player(name, kind = 'human', color = '#c05f4f') {
  return { name, kind, color, res: null, dev: null, ports: null }
}

function snapshot(overrides = {}) {
  return {
    id: 'g1', viewer: 0, current: 0, phase: 'play', turn: 3, winner: null,
    startedAt: 60000, endedAt: null, serverNow: 120000,
    settings: { mapSize: 'small', targetVP: 10, startBonus: 'none', actionSeconds: 30 },
    players: [player('甲'), player('乙', 'bot', '#3f7b9b')],
    timers: [], legal: null,
    map: { hexes: Array.from({ length: 19 }, (_, i) => ({ id: 'h' + i })), ports: Array.from({ length: 9 }, (_, i) => ({ id: 'p' + i })) },
    ...overrides,
  }
}

test('hud: empty snapshot keeps the initial banner, subtitle and duration defaults', () => {
  hud.setSnapshot(null)
  assert.equal(hud.activeSeat(null), -1)
  assert.equal(hud.turnBannerView(null), null)
  assert.equal(hud.boardSubtitle(null), '每一次选择，都让岛屿不同。')
  assert.equal(hud.gameDurationText(null), '00:00:00')
})

test('hud: setup actor comes from legal.setupPlayer, other phases keep current', () => {
  const setup = snapshot({ phase: 'setup', current: 0, legal: { setup: ['v1'], kind: 'settlement', setupPlayer: 1 } })
  assert.equal(hud.activeSeat(setup), 1)
  const view = hud.turnBannerView(setup)
  assert.equal(view.pill, '摆放')
  assert.equal(view.name, '乙')
  assert.equal(view.seatSuffix, ' · 2 号')
  assert.equal(view.suffix, ' 的回合')
  assert.equal(view.color, hud.playerColor('#3f7b9b'))
  // A setup snapshot without legal falls back to current (never crashes).
  assert.equal(hud.activeSeat(snapshot({ phase: 'setup', current: 1, legal: null })), 1)
  // Play ignores a stale setupPlayer field: current wins.
  const play = snapshot({ phase: 'play', current: 1, turn: 7, legal: { road: [], city: [], settlement: [], dev: false, canPlayRoad: false, settlementSites: [] } })
  assert.equal(hud.activeSeat(play), 1)
  const playView = hud.turnBannerView(play)
  assert.equal(playView.pill, '回合 7')
  assert.equal(playView.name, '乙')
  assert.equal(playView.suffix, ' 的回合')
})

test('hud: human actor has no seat suffix; over shows 已结束 without 的回合', () => {
  const human = hud.turnBannerView(snapshot({ current: 0 }))
  assert.equal(human.name, '甲')
  assert.equal(human.seatSuffix, '')
  assert.equal(human.pill, '回合 3')
  const over = hud.turnBannerView(snapshot({ phase: 'over', winner: 0, current: 0 }))
  assert.equal(over.pill, '已结束')
  assert.equal(over.suffix, '')
  assert.equal(over.name, '甲')
})

test('hud: connection labels and offline class follow the reactive status', () => {
  for (const [status, label, offline] of [
    ['idle', '已连接', false], ['connecting', '连接中', true], ['connected', '已连接', false],
    ['disconnected', '连接断开', true], ['rejected', '未连接', true],
  ]) {
    hud.setConnection(status)
    assert.deepEqual(hud.connectionView(), { label, offline }, status)
  }
  hud.setConnection('idle')
})

test('hud: board subtitle counts map hexes and ports', () => {
  assert.equal(hud.boardSubtitle(snapshot()), '19 块地形 · 9 座港口')
  assert.equal(hud.boardSubtitle(snapshot({ map: { hexes: [], ports: [] } })), '0 块地形 · 0 座港口')
})

test('hud: end-AI button visibility needs started host ai-only room', () => {
  const base = { started: true, isHost: true, mode: 'ai-only' }
  assert.equal(hud.canEndAiGame(base), true)
  assert.equal(hud.canEndAiGame({ ...base, started: false }), false)
  assert.equal(hud.canEndAiGame({ ...base, isHost: false }), false)
  assert.equal(hud.canEndAiGame({ ...base, mode: 'mixed' }), false)
  assert.equal(hud.canEndAiGame(undefined), false)
  assert.equal(hud.canEndAiGame(null), false)
})

test('share: invite link keeps the spectator flag and clipboard fallback', async () => {
  assert.equal(hud.inviteUrl('https://x.test', 'ABCD', false), 'https://x.test/?room=ABCD')
  assert.equal(hud.inviteUrl('https://x.test', 'ABCD', true), 'https://x.test/?room=ABCD&watch=1')
  const prompts = [], toasts = [], writes = []
  const env = {
    origin: 'https://x.test', code: 'ABCD', watching: true,
    clipboard: { writeText: url => { writes.push(url); return Promise.resolve() } },
    prompt: (message, url) => prompts.push([message, url]),
    toast: (message, ok) => toasts.push([message, ok]),
  }
  await hud.copyInviteLink(env)
  assert.deepEqual(writes, ['https://x.test/?room=ABCD&watch=1'])
  assert.deepEqual(toasts, [['邀请链接已复制', true]])
  assert.deepEqual(prompts, [])
  // Clipboard rejection falls back to the prompt with the same URL.
  writes.length = 0; toasts.length = 0
  await hud.copyInviteLink({ ...env, clipboard: { writeText: () => Promise.reject(new Error('denied')) } })
  assert.deepEqual(prompts, [['复制链接发给朋友：', 'https://x.test/?room=ABCD&watch=1']])
  assert.deepEqual(toasts, [])
  // No clipboard API at all: prompt immediately.
  prompts.length = 0
  await hud.copyInviteLink({ ...env, clipboard: undefined })
  assert.deepEqual(prompts, [['复制链接发给朋友：', 'https://x.test/?room=ABCD&watch=1']])
})

test('hud: duration computed tracks the shared clock without any interval', () => {
  let now = 500
  const scheduled = new Map()
  let nextId = 0
  const platform = {
    now: () => now,
    schedule(tick, delay) { assert.equal(delay, 250); scheduled.set(++nextId, tick); return nextId },
    cancel: id => scheduled.delete(id),
    listenVisible(tick) { scheduled.set('visible', tick); return () => scheduled.delete('visible') },
  }
  const state = snapshot()
  hud.setSnapshot(state)
  hud.recordClockSnapshot(state, now)
  const stop = hud.startDisplayClock(platform)
  try {
    // The component-style computed reads the shared displayTime: no local
    // accumulation, no forced render, no extra periodic task.
    const duration = hud.durationComputed()
    assert.equal(duration.value, '00:01:00')
    assert.equal(scheduled.size, 2, 'only the shared clock interval + visibility listener exist')
    now += 3000
    for (const tick of scheduled.values()) tick()
    assert.equal(duration.value, '00:01:03', 'the same computed advances with the shared clock alone')
    // endedAt freezes the total even while the clock keeps ticking.
    const ended = snapshot({ endedAt: 125000 })
    hud.setSnapshot(ended)
    hud.recordClockSnapshot(ended, now)
    now += 60000
    for (const tick of scheduled.values()) tick()
    assert.equal(duration.value, '00:01:05')
    // Back to no snapshot: initial value again.
    hud.setSnapshot(null)
    assert.equal(duration.value, '00:00:00')
  } finally {
    stop()
    hud.setSnapshot(null)
  }
})

test('hud: in-place fixture edits still reach the computed via notifySnapshot', () => {
  const state = snapshot()
  hud.setSnapshot(state)
  hud.recordClockSnapshot(state, 0)
  const duration = hud.durationComputed()
  assert.equal(duration.value, '00:01:00')
  state.startedAt = 119000
  hud.notifySnapshot()
  assert.equal(duration.value, '00:00:01')
  hud.setSnapshot(null)
})

// Phase 4 T2: sidebar goal, achievement badges, bank reserves and dice statistics.
// Pure helpers over the canonical snapshot plus the single-writer panel toggles.

test('hud: sidebar goal counts players and target VP; empty snapshot is blank', () => {
  assert.equal(hud.sidebarGoal(null), '')
  assert.equal(hud.sidebarGoal(snapshot()), '2 位玩家 · 目标 10 分')
  assert.equal(hud.sidebarGoal(snapshot({ settings: { mapSize: 'small', targetVP: 12, startBonus: 'none', actionSeconds: 30 } })), '2 位玩家 · 目标 12 分')
})

test('hud: badge rows keep server holders as-is with waiting fallbacks', () => {
  const none = hud.badgeRows(snapshot({ longest: { holder: null, len: 0, name: null }, army: { holder: null, count: 0, name: null } }))
  assert.deepEqual(none, { road: '等待 5 段连路', army: '等待 3 张骑士' })
  // Holder changes and ties are decided by the server; the view never re-judges.
  const held = hud.badgeRows(snapshot({
    longest: { holder: 1, len: 7, name: '乙' },
    army: { holder: 0, count: 3, name: '甲' },
  }))
  assert.deepEqual(held, { road: '乙 · 7 段', army: '甲' })
  // Empty names fall back to the waiting texts.
  const lenOnly = hud.badgeRows(snapshot({ longest: { holder: null, len: 0, name: '' }, army: { holder: null, count: 0, name: '' } }))
  assert.deepEqual(lenOnly, { road: '等待 5 段连路', army: '等待 3 张骑士' })
})

test('hud: bank rows use resource order/names, actual 0 stays 0, missing bank defaults to 29', () => {
  assert.equal(hud.BANK_SIZE, 29)
  const state = snapshot({ bank: { wood: 0, brick: 29, sheep: 3, wheat: 12, ore: 0 } })
  const rows = hud.bankRows(state)
  assert.deepEqual(rows.map(r => r.resource), ['wood', 'brick', 'sheep', 'wheat', 'ore'])
  assert.deepEqual(rows.map(r => r.count), [0, 29, 3, 12, 0])
  assert.deepEqual(rows.map(r => r.title), ['木材剩余 0 张', '砖块剩余 29 张', '羊毛剩余 3 张', '小麦剩余 12 张', '矿石剩余 0 张'])
  // Nullish default only: a missing bank (or missing entry) uses the 29-card stock.
  const missing = hud.bankRows(snapshot({ bank: undefined }))
  assert.deepEqual(missing.map(r => r.count), [29, 29, 29, 29, 29])
  const partial = hud.bankRows(snapshot({ bank: { wood: 0 } }))
  assert.deepEqual(partial.map(r => r.count), [0, 29, 29, 29, 29])
})

test('hud: dice rows cover 2-12 with one-decimal percent and independent theoretical marks', () => {
  const empty = hud.diceRows({})
  assert.equal(empty.total, 0)
  assert.equal(empty.rows.length, 11)
  assert.deepEqual(empty.rows.map(r => r.n), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  for (const row of empty.rows) {
    assert.equal(row.count, 0)
    assert.equal(row.percent, '0.0')
    assert.equal(row.fill, 0)
    assert.ok(Number.isFinite(row.mark) && row.mark > 0, 'theoretical mark exists with no rolls')
  }
  const dist = hud.diceRows({ 6: 1, 7: 2, 8: 1 })
  assert.equal(dist.total, 4)
  const byN = Object.fromEntries(dist.rows.map(r => [r.n, r]))
  assert.equal(byN[6].percent, '25.0')
  assert.equal(byN[7].percent, '50.0')
  assert.equal(byN[8].percent, '25.0')
  assert.equal(byN[2].percent, '0.0')
  assert.equal(byN[6].hot, true)
  assert.equal(byN[8].hot, true)
  assert.equal(byN[7].hot, false)
  // The theoretical line does not depend on the tally.
  for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    assert.equal(byN[n].mark, empty.rows.find(r => r.n === n).mark)
  }
  assert.equal(byN[7].mark, 16.67 * 5)
  // Bar width is capped at 100% even when one number dominates.
  const allSeven = hud.diceRows({ 7: 4 })
  const seven = allSeven.rows.find(r => r.n === 7)
  assert.equal(seven.percent, '100.0')
  assert.equal(seven.fill, 100)
  // Missing/undefined tally behaves like an empty one.
  assert.deepEqual(hud.diceRows(undefined), empty)
  assert.deepEqual(hud.diceRows(null), empty)
})

test('hud: statsOpen and infoOpen toggles are single-writer reactive state', () => {
  hud.setStatsOpen(false)
  hud.setInfoOpen(false)
  assert.equal(hud.statsOpen.value, false)
  assert.equal(hud.infoOpen.value, false)
  // Desktop-width opening never touches the drawer.
  hud.toggleStatsPanel(() => false)
  assert.equal(hud.statsOpen.value, true)
  assert.equal(hud.infoOpen.value, false)
  // Closing stats never forces the drawer closed.
  hud.setInfoOpen(true)
  hud.toggleStatsPanel(() => false)
  assert.equal(hud.statsOpen.value, false)
  assert.equal(hud.infoOpen.value, true)
  // Opening at <=900px with a closed drawer also expands the drawer.
  hud.toggleStatsPanel(() => true)
  assert.equal(hud.statsOpen.value, true)
  assert.equal(hud.infoOpen.value, true)
  // The mobile button toggles the drawer independently of the stats panel.
  hud.toggleInfoPanel()
  assert.equal(hud.infoOpen.value, false)
  assert.equal(hud.statsOpen.value, true, 'closing the drawer does not close stats')
  hud.toggleInfoPanel()
  assert.equal(hud.infoOpen.value, true)
  hud.setStatsOpen(false)
  hud.setInfoOpen(false)
})

test('hud: dice view follows the latest snapshot while stats stay closed', () => {
  hud.setStatsOpen(false)
  const first = snapshot({ bank: { wood: 5, brick: 5, sheep: 5, wheat: 5, ore: 5 }, tally: {} })
  hud.setSnapshot(first)
  const rows = hud.diceRowsComputed()
  assert.equal(rows.value.total, 0)
  // State keeps arriving while the panel is closed; reopening reads the latest.
  const next = snapshot({ tally: { 6: 1, 7: 2, 8: 1 } })
  hud.setSnapshot(next)
  assert.equal(rows.value.total, 4)
  assert.equal(rows.value.rows.find(r => r.n === 7).percent, '50.0')
  // A new game resets the tally view without any panel interaction.
  hud.setSnapshot(snapshot({ id: 'g2', tally: {} }))
  assert.equal(rows.value.total, 0)
  hud.setSnapshot(null)
  assert.equal(rows.value.total, 0)
})
