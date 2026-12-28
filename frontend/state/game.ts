import { computed, ref, shallowRef, triggerRef } from 'vue'
import type { BotPhase, BotProgress, BotTool, GameSnapshot, OwnPlayer, ProductionGrant, Resource, Resources } from '../types/game'
import type { ConnectionStatus, PublicRoom } from '../types/protocol'
import { releaseGameAction } from './actions'

// Keep the server projection as plain data. The Canvas and Vue read the same
// objects, and a viewer without private fields never gets a synthetic hand.
export const snapshot = shallowRef<GameSnapshot | null>(null)
export const room = shallowRef<PublicRoom>()
export const connection = ref<ConnectionStatus>('idle')
export const ownPlayer = computed<OwnPlayer | null>(() => {
  const state = snapshot.value
  const player = state?.players[state.viewer]
  return player?.res ? player : null
})

/** Active seat: setup uses legal.setupPlayer, every other phase keeps current. */
export function activeSeat(state: GameSnapshot | null): number {
  if (!state) return -1
  if (state.phase === 'setup' && state.legal && 'setupPlayer' in state.legal) return state.legal.setupPlayer
  return state.current
}

export function setRoom(next: PublicRoom | undefined) {
  room.value = next
}

export function setConnection(status: ConnectionStatus) {
  connection.value = status
}

export function setSnapshot(next: GameSnapshot | null) {
  // A new state for the current session is the completion signal that frees
  // the single pending action gate supplied by the module.
  releaseGameAction()
  const previous = snapshot.value
  if (!next || next.id !== previous?.id || next.winner != null) clearBotProgress()
  if (!next || next.id !== previous?.id || next.viewer !== previous.viewer
    || next.dice?.when !== previous.dice?.when || next.winner != null) clearProduction()
  snapshot.value = next
}

// Classic callers can still edit a fixture in place before calling render().
export function notifySnapshot() {
  triggerRef(snapshot)
}

interface PendingProduction {
  totals: number[]
  own: Partial<Resources>
}

// Counts here are only the grants still in flight. Subsequent snapshots may
// already include trades or purchases, so always subtract from the latest one.
export const pendingProduction = shallowRef<PendingProduction | null>(null)

export function beginProduction(grants: ProductionGrant[]) {
  const state = snapshot.value
  if (!state) return
  const totals = state.players.map(() => 0)
  const own: Partial<Resources> = {}
  for (const { player, resource, amount } of grants) {
    totals[player] = (totals[player] ?? 0) + amount
    if (player === state.viewer) own[resource] = (own[resource] ?? 0) + amount
  }
  pendingProduction.value = { totals, own }
}

export function arriveProduction({ player, resource, amount }: ProductionGrant) {
  const pending = pendingProduction.value
  if (!pending) return
  pending.totals[player] = Math.max(0, (pending.totals[player] ?? 0) - amount)
  if (player === snapshot.value?.viewer) pending.own[resource] = Math.max(0, (pending.own[resource] ?? 0) - amount)
  triggerRef(pendingProduction)
}

export function clearProduction() {
  pendingProduction.value = null
}

export function displayOwnRes(resource: Resource) {
  return Math.max(0, (ownPlayer.value?.res[resource] ?? 0) - (pendingProduction.value?.own[resource] ?? 0))
}

export function displayTotal(index: number) {
  return Math.max(0, (snapshot.value?.players[index]?.total ?? 0) - (pendingProduction.value?.totals[index] ?? 0))
}

interface BotActivity { actor: number; runId: number; phase: BotPhase; tools: BotTool[] }
export const botProgress = shallowRef<BotActivity | null>(null)

export function clearBotProgress() {
  botProgress.value = null
}

export function updateBotProgress({ gameId, actor, runId, phase, tool }: BotProgress) {
  const state = snapshot.value
  if (!state || state.id !== gameId || !state.players[actor] || state.winner != null) return
  const previous = botProgress.value
  if (phase === 'done') {
    if (previous?.runId === runId) clearBotProgress()
    return
  }
  const tools = previous?.runId === runId ? [...previous.tools] : []
  if (phase === 'tool' && tool && !tools.includes(tool)) tools.push(tool)
  botProgress.value = { actor, runId, phase, tools }
}

// Preserve the original server palette in snapshots. Only display colors use
// the higher-contrast palette shared by Canvas and the player panels.
const palette: Record<string, string> = {
  '#c05f4f': '#cf342d', '#3f7b9b': '#1763c0', '#568361': '#197344', '#b5843e': '#b95d00',
  '#896699': '#733bb3', '#a69836': '#92720a', '#378c85': '#00838b', '#b45f85': '#c32e7a',
}
export function playerColor(color: string) {
  return palette[color] ?? color
}
