import { computed, ref } from 'vue'
import { gameDurationDisplay } from './clock'
import { connection, playerColor, snapshot } from './game'
import { resourceNames, resources } from './resources'
import type { GameLogEntry, GameSnapshot, Resource } from '../types/game'
import type { ConnectionStatus, PublicRoom } from '../types/protocol'

// Shared HUD helpers for the Vue header/banner/duration components. Pure
// functions read the canonical snapshot; nothing here touches the DOM or
// starts a periodic task. The total duration reads the shared display clock
// through gameDurationDisplay's default `now`, so a single computed tracks
// every tick without setInterval, forced renders or local accumulation.

export const INITIAL_SUBTITLE = '每一次选择，都让岛屿不同。'

/** Active seat: setup uses legal.setupPlayer, every other phase keeps current. */
export function activeSeat(state: GameSnapshot | null): number {
  if (!state) return -1
  if (state.phase === 'setup' && state.legal && 'setupPlayer' in state.legal) return state.legal.setupPlayer
  return state.current
}

export interface TurnBannerView {
  pill: string
  name: string
  seatSuffix: string
  suffix: string
  color: string
}

export function turnBannerView(state: GameSnapshot | null): TurnBannerView | null {
  if (!state) return null
  const seat = activeSeat(state)
  const player = state.players[seat]
  if (!player) return null
  return {
    pill: state.phase === 'setup' ? '摆放' : state.phase === 'over' ? '已结束' : `回合 ${state.turn}`,
    name: player.name,
    seatSuffix: player.kind === 'bot' ? ` · ${seat + 1} 号` : '',
    suffix: state.phase === 'over' ? '' : ' 的回合',
    color: playerColor(player.color),
  }
}

export function boardSubtitle(state: GameSnapshot | null): string {
  if (!state) return INITIAL_SUBTITLE
  return `${state.map.hexes.length} 块地形 · ${state.map.ports.length} 座港口`
}

const CONNECTION_LABELS: Record<ConnectionStatus, string> = {
  idle: '已连接', connecting: '连接中', connected: '已连接', disconnected: '连接断开', rejected: '未连接',
}

export function connectionView() {
  const status = connection.value
  return { label: CONNECTION_LABELS[status], offline: status !== 'idle' && status !== 'connected' }
}

/** End-game button: only the host of a started pure-AI room may end it. */
export function canEndAiGame(room: PublicRoom | undefined | null): boolean {
  return !!room && room.started && room.isHost && room.mode === 'ai-only'
}

export function gameDurationText(state: GameSnapshot | null): string {
  return gameDurationDisplay(state) ?? '00:00:00'
}

/** Component-style computed over the shared clock; also used by the Node tests. */
export function durationComputed() {
  return computed(() => gameDurationText(snapshot.value))
}

// --- T2: sidebar goal, achievements, bank reserves and dice statistics ---

/** Per-resource stock of a fresh bank; also the nullish display default. */
export const BANK_SIZE = 29

export function sidebarGoal(state: GameSnapshot | null): string {
  if (!state) return ''
  return `${state.players.length} 位玩家 · 目标 ${state.settings.targetVP} 分`
}

export interface BadgeRows { road: string; army: string }

/** Server-decided holders shown as-is; the view never re-judges ties. */
export function badgeRows(state: GameSnapshot): BadgeRows {
  const longest = state.longest
  const army = state.army
  return {
    road: (longest.name || '等待 5 段连路') + (longest.len ? ` · ${longest.len} 段` : ''),
    army: army.name || '等待 3 张骑士',
  }
}

export interface BankRow { resource: Resource; label: string; count: number; title: string }

/** Actual 0 must stay 0; only a missing bank/entry falls back to 29 (nullish). */
export function bankRows(state: GameSnapshot): BankRow[] {
  return resources.map(resource => {
    const count = state.bank?.[resource] ?? BANK_SIZE
    return { resource, label: resourceNames[resource], count, title: `${resourceNames[resource]}剩余 ${count} 张` }
  })
}

/** Theoretical two-dice probabilities in percent, unchanged from the classic panel. */
const DICE_EXPECTED: Record<number, number> = {
  2: 2.78, 3: 5.56, 4: 8.33, 5: 11.11, 6: 13.89, 7: 16.67, 8: 13.89, 9: 11.11, 10: 8.33, 11: 5.56, 12: 2.78,
}

export interface DiceRow {
  n: number
  count: number
  /** One-decimal percent text; '0.0' when nothing was rolled yet. */
  percent: string
  /** Actual bar width in percent, capped at 100. */
  fill: number
  /** Theoretical mark position in percent of the bar; independent of the tally. */
  mark: number
  hot: boolean
}

export interface DiceView { total: number; rows: DiceRow[] }

export function diceRows(tally: Partial<Record<number, number>> | null | undefined): DiceView {
  const counts = tally ?? {}
  const total = Object.values(counts).reduce<number>((sum, n) => sum + (n ?? 0), 0)
  const rows: DiceRow[] = []
  for (let n = 2; n <= 12; n++) {
    const count = counts[n] ?? 0
    const pct = total ? count / total * 100 : 0
    rows.push({
      n, count,
      percent: pct.toFixed(1),
      fill: Math.min(100, pct * 5),
      mark: (DICE_EXPECTED[n] ?? 0) * 5,
      hot: n === 6 || n === 8,
    })
  }
  return { total, rows }
}

/** Component-style computed: keeps receiving state while the panel is closed. */
export function diceRowsComputed() {
  return computed(() => diceRows(snapshot.value?.tally))
}

// Single-writer panel switches. Only these functions assign the refs; the
// components call them from their one button event each. No DOM here: the
// mobile-width decision is injected by the caller (matchMedia in the browser).
export const statsOpen = ref(false)
export const infoOpen = ref(false)

export function setStatsOpen(open: boolean) { statsOpen.value = open }
export function setInfoOpen(open: boolean) { infoOpen.value = open }

/** Opening stats on a narrow screen also expands a closed drawer; closing never collapses it. */
export function toggleStatsPanel(isNarrow: () => boolean) {
  const open = !statsOpen.value
  statsOpen.value = open
  if (open && isNarrow() && !infoOpen.value) infoOpen.value = true
}

export function toggleInfoPanel() { infoOpen.value = !infoOpen.value }

// --- T3: game log keys and bot progress labels ---

/** Public bot tool whitelist; anything outside it is never displayed. */
export const BOT_TOOL_LABELS: Readonly<Record<string, string>> = Object.freeze({
  inspectBuilds: '建造位置', inspectResources: '资源缺口', evaluateTrade: '交易收益',
  inspectRobber: '强盗落点', inspectHistory: '近期局势',
})

/** Public phase labels for the live status line (done is handled by clearing). */
export const BOT_PHASE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  thinking: '分析当前局面', continue: '继续决策', tool: '读取只读工具结果',
  repair: '校正不合法的建议', review: '复核关键动作', formatFallback: '切换兼容输出格式',
})

/** Log summary chips: bot-thought only, whitelist only, capped at two. */
export function thoughtToolLabels(entry: GameLogEntry): string[] {
  if (entry.kind !== 'bot-thought' || !Array.isArray(entry.detail?.tools)) return []
  return entry.detail.tools
    .filter(tool => Object.hasOwn(BOT_TOOL_LABELS, tool))
    .slice(0, 2)
    .map(tool => BOT_TOOL_LABELS[tool]!)
}

export interface KeyedLogRow { key: string; entry: GameLogEntry }

export interface LogKeyTracker {
  /** Newest-first rows with stable keys; never mutates or reverses the input. */
  assign(gameId: string, log: readonly GameLogEntry[] | null | undefined): KeyedLogRow[]
  /** Drop all key state (state reset / leaving the game). */
  reset(): void
}

/**
 * Pure keyed-log assignment for the 80-entry server window. Records are matched
 * between adjacent snapshots by content signature plus occurrence index, so
 * identical-millisecond duplicates keep distinct keys and overlapping records
 * reuse theirs. Keys are game-unique (`gameId:serial`); a new game id or an
 * explicit reset starts a fresh series. Trimmed records lose their keys, and a
 * record that reappears after trimming is treated as new.
 */
export function createLogKeyTracker(): LogKeyTracker {
  let gameId: string | null = null
  let generation = 0
  let serial = 0
  // signature -> queue of keys in append order (oldest first)
  let keys = new Map<string, string[]>()
  const signature = (entry: GameLogEntry) => JSON.stringify([
    entry.t, entry.seat, entry.color, entry.name, entry.text, entry.kind, entry.detail?.tools ?? null,
  ])
  const freshGame = (id: string | null) => { gameId = id; generation++; serial = 0; keys = new Map() }
  return {
    assign(nextGameId, log) {
      if (nextGameId !== gameId) freshGame(nextGameId)
      const entries = log ?? []
      // A temporarily empty window keeps the key state: the same records may
      // come back with the next snapshot of the same game.
      if (!entries.length) return []
      const used = new Map<string, number>()
      const nextKeys = new Map<string, string[]>()
      const rows: KeyedLogRow[] = []
      for (const entry of entries) {
        const sig = signature(entry)
        const occurrence = used.get(sig) ?? 0
        used.set(sig, occurrence + 1)
        const previous = keys.get(sig)
        const key = previous && occurrence < previous.length
          ? previous[occurrence]!
          : `${nextGameId}:${generation}:${serial++}`
        const bucket = nextKeys.get(sig)
        if (bucket) bucket.push(key)
        else nextKeys.set(sig, [key])
        rows.push({ key, entry })
      }
      keys = nextKeys
      return rows.reverse()
    },
    reset() { freshGame(null) },
  }
}
