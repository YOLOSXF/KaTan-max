import { computed } from 'vue'
import { gameDurationDisplay } from './clock'
import { connection, playerColor, snapshot } from './game'
import type { GameSnapshot } from '../types/game'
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
