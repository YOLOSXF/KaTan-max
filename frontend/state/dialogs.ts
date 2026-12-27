import { reactive, shallowRef } from 'vue'
import type { GameSnapshot } from '../types/game'
import { snapshot } from './game'

export type DialogKind = 'trade' | 'cards' | 'year' | 'mono' | 'discard' | 'steal' | 'help'
export type DialogCloseReason = 'button' | 'escape' | 'backdrop'

// Every ordinary dialog (trade, development cards, resource choices, forced
// actions, help) is rendered by DialogHost. The controller only tracks which
// kind is open and whether settlement owns the top layer; it never touches the
// DOM. The classic page has no dialog renderer or card of its own.
interface State { active: DialogKind | null; settlementOpen: boolean }
const state = reactive<State>({ active: null, settlementOpen: false })

export interface DialogState {
  readonly open: readonly DialogKind[]
  readonly settlementOpen: boolean
}

// Read-only view for the compatibility bridge (window.katanDialogs.state).
// The state above is the sole source of truth; replaced dialogs are never
// queued behind the card that replaced them.
export const dialogState: DialogState = {
  get open() { return state.active !== null ? [state.active] : [] },
  get settlementOpen() { return state.settlementOpen },
}

type ForcedKind = 'discard' | 'steal'
export function isForcedDialog(kind: DialogKind | null): kind is ForcedKind {
  return kind === 'discard' || kind === 'steal'
}

export function requiredForced(next: GameSnapshot | null): ForcedKind | null {
  if (!next || next.phase === 'over' || next.viewer < 0) return null
  if (next.viewer === next.current && next.stealFrom?.length) return 'steal'
  return next.players[next.viewer]?.needDiscard ? 'discard' : null
}

// The episode outlives a collapsed steal card. Its identity invalidates old
// handlers even if another mandate for the same player arrives in one Vue tick.
type Episode = { kind: ForcedKind; game: string; viewer: number; turn: number }
export const forcedEpisode = shallowRef<Episode | null>(null)
let awaitingRecovery = false

export interface DialogHostInput {
  show(kind: DialogKind | null): void
  beforeOpen?(kind: DialogKind): void
}
let host: DialogHostInput | null = null
let focusFallback: (() => void) | null = null

export function connectFocusFallback(fallback: () => void): () => void {
  focusFallback = fallback
  return () => { if (focusFallback === fallback) focusFallback = null }
}
export function topKind(): DialogKind | null { return state.active }
/** True when the mounted Vue host currently owns the top ordinary dialog layer. */
export function vueDialogOwnsTop(): boolean {
  return host !== null && state.active !== null && !state.settlementOpen
}

// The proposal overlay belongs to the offer panel, not to DialogHost. It keeps
// rendering an ordinary dialog's underlying proposal, but must not take focus
// or handle Tab/Escape while an ordinary dialog, a forced task (even a
// collapsed steal) or settlement owns the top layer. Forced/settlement also
// suppress the offer from rendering (see state/trade.ts).
export function offerOwnsTop(): boolean {
  return state.active === null && !state.settlementOpen && requiredForced(snapshot.value) === null
}

function clearActive(): DialogKind | null {
  const previous = state.active
  // Release ownership before the host is asked to hide the card, so nothing
  // observes a closed dialog as still active.
  state.active = null
  if (previous !== null) host?.show(null)
  return previous
}
function closeActive(restoreFocus: boolean): void {
  const previous = clearActive()
  if (restoreFocus && previous !== null && !state.settlementOpen) focusFallback?.()
}
function mayOpen(kind: DialogKind): boolean {
  if (state.settlementOpen || (forcedEpisode.value && forcedEpisode.value.kind !== kind)
    || (awaitingRecovery && isForcedDialog(kind))) return false
  const previous = state.active
  // Ordinary opens cannot replace a server-mandated operation. Different
  // forced kinds are reconciled by snapshots, never layered locally.
  return previous === null || !isForcedDialog(previous) || previous === kind
}

export function openDialog(kind: DialogKind): boolean {
  if (isForcedDialog(kind) && forcedEpisode.value?.kind !== kind) return false
  if (!mayOpen(kind) || host === null) return false
  const previous = state.active
  if (previous === kind) {
    if (!isForcedDialog(kind)) host.show(kind)
    return true
  }
  // Capture before clearing the previous card, so a Vue-to-Vue switch keeps
  // the original opener. A replaced dialog is never restored afterwards.
  if (previous === null) host.beforeOpen?.(kind)
  clearActive()
  state.active = kind
  host.show(kind)
  return true
}

export function requestCloseDialog(reason: DialogCloseReason): boolean {
  const active = state.active
  if (active === null || state.settlementOpen) return false
  if (reason === 'escape' && isForcedDialog(active)) return false
  if (reason === 'backdrop' && active === 'discard') return false
  closeActive(true)
  return true
}

export function attachDialogHost(input: DialogHostInput): () => void {
  host = input
  input.show(state.active !== null && !state.settlementOpen ? state.active : null)
  return () => {
    if (host !== input) return
    // Unmounting the host may only release the dialog it was asked to show.
    if (state.active !== null) state.active = null
    host = null
  }
}

export function renderForced(next: GameSnapshot): void {
  if (awaitingRecovery || state.settlementOpen) return
  const kind = requiredForced(next)
  const prior = forcedEpisode.value
  const same = prior && prior.kind === kind && prior.game === next.id
    && prior.viewer === next.viewer && prior.turn === next.turn
  if (!same) {
    if (isForcedDialog(state.active)) closeActive(false)
    forcedEpisode.value = kind ? { kind, game: next.id, viewer: next.viewer, turn: next.turn } : null
  }
  if (kind && state.active !== kind) openDialog(kind)
}

export function suspendForced(): void {
  awaitingRecovery = true
  if (isForcedDialog(state.active)) closeActive(false)
}

export function syncDialogs(previous: GameSnapshot | null, next: GameSnapshot): void {
  if (awaitingRecovery) forcedEpisode.value = null
  awaitingRecovery = false
  const active = state.active
  if (active !== null && (!previous || previous.id !== next.id || previous.viewer !== next.viewer ||
    next.phase === 'over' || (!isForcedDialog(active) && (previous.current !== next.current || next.eventPending)))) {
    closeActive(false)
  }
  renderForced(next)
}

export function resetDialogs(): void {
  awaitingRecovery = false
  forcedEpisode.value = null
  state.settlementOpen = false
  closeActive(false)
}
export function dismissDialogsForSettlement(): void {
  forcedEpisode.value = null
  state.settlementOpen = true
  closeActive(false)
}
export function releaseSettlementDialogs(): void { state.settlementOpen = false }
