import {
  boardSelection, blockedSettlementTargets, selectionSnapshot, targets,
  type BoardHit, type BoardTargets, type PickMode,
} from '../state/boardSelection'
import type { GameSnapshot } from '../types/game'

/** Read-only selection snapshot plus the typed action methods used by classic scripts. */
export interface BoardWindowBridge {
  readonly mode: PickMode
  readonly pending: { target: BoardHit; label: string } | null
  targets(state: GameSnapshot | null, mode?: PickMode): BoardTargets
  blockedSettlementTargets(state: GameSnapshot | null, mode?: PickMode): Set<string>
  toggle(mode: NonNullable<PickMode>): void
  choose(hit: BoardHit, confirmFirst: boolean): void
  confirm(): boolean
  cancelPending(): void
  clear(): void
  reconcile(previous: GameSnapshot | null, next: GameSnapshot | null): void
  dispose(): void
}

declare global {
  interface Window {
    katanBoard?: BoardWindowBridge
  }
}

let installed: BoardWindowBridge | null = null

/**
 * Install the single board adapter before the classic scripts load. It carries
 * no geometry or DOM: the Canvas keeps hit testing and drawing; this exposes
 * the one reactive selection instance plus the pure target helpers.
 */
export function installBoardBridge(): BoardWindowBridge {
  if (installed && typeof window !== 'undefined' && window.katanBoard === installed) return installed
  const bridge: BoardWindowBridge = {
    get mode() { return boardSelection.mode },
    get pending() { return boardSelection.pending },
    targets,
    blockedSettlementTargets,
    toggle(mode) { boardSelection.toggle(mode) },
    choose(hit, confirmFirst) { boardSelection.choose(hit, confirmFirst) },
    confirm() { return boardSelection.confirm() },
    cancelPending() { boardSelection.cancelPending() },
    clear() { boardSelection.clear() },
    reconcile(previous, next) {
      boardSelection.reconcile(previous, next)
      selectionSnapshot.value = next
    },
    dispose() {
      boardSelection.clear()
      selectionSnapshot.value = null
      if (typeof window !== 'undefined' && window.katanBoard === bridge) delete window.katanBoard
      if (installed === bridge) installed = null
    },
  }
  installed = bridge
  window.katanBoard = bridge
  return bridge
}

export function disposeBoardBridge() {
  if (installed && (typeof window === 'undefined' || window.katanBoard === installed)) installed.dispose()
  else installed = null
}
