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
