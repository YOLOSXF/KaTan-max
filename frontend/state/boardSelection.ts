import { reactive, shallowRef } from 'vue'
import type { GameAction, GameSnapshot } from '../types/game'
import { submitGameAction } from './actions'

export type PickMode = 'road' | 'settlement' | 'city' | null
export type BoardHit = { kind: 'vert' | 'edge' | 'hex'; id: string }
export type BoardTargets = { verts: Set<string>; edges: Set<string>; hexes: Set<string> }
export type PendingTarget = { target: BoardHit; label: string }

export interface BoardSelection {
  readonly mode: PickMode
  readonly pending: PendingTarget | null
  toggle(mode: NonNullable<PickMode>): void
  choose(hit: BoardHit, confirmFirst: boolean): void
  confirm(): boolean
  cancelPending(): void
  clear(): void
  reconcile(previous: GameSnapshot | null, next: GameSnapshot | null): void
}

export type BoardAction = GameAction & (
  | { type: 'placeSettlement' | 'placeRoad' | 'buildSettlement' | 'buildRoad' | 'buildCity' }
  | { type: 'moveRobber' }
)


function emptyTargets(): BoardTargets {
  return { verts: new Set(), edges: new Set(), hexes: new Set() }
}

export function isBoardHit(value: unknown): value is BoardHit {
  if (!value || typeof value !== 'object') return false
  const hit = value as { kind?: unknown; id?: unknown }
  return (hit.kind === 'vert' || hit.kind === 'edge' || hit.kind === 'hex')
    && typeof hit.id === 'string' && hit.id.length > 0
}

// Whether the snapshot is in the normal-play branch where the viewer may build:
// own turn, rolled (or free roads), no pending forced event.
function normalBranch(state: GameSnapshot, mode: PickMode = null): boolean {
  if (state.phase !== 'play' || state.viewer !== state.current || state.eventPending) return false
  if (state.discardCount || state.stealPending || state.needMoveRobber) return false
  if (!state.rolled && !(state.roadBuildLeft > 0)) return false
  if (state.roadBuildLeft > 0 && mode !== null && mode !== 'road') return false
  return true
}

/**
 * Legal highlight positions from the latest snapshot, identical conditions for
 * drawing, choosing and confirmation. Geometry is not decided here.
 */
export function targets(state: GameSnapshot | null, mode: PickMode = null): BoardTargets {
  const t = emptyTargets()
  if (!state) return t
  const legal = state.legal
  if (!legal) return t
  if (state.phase === 'setup' && 'setupPlayer' in legal) {
    if (legal.setupPlayer === state.viewer) {
      if (legal.kind === 'settlement') legal.setup.forEach(id => t.verts.add(id))
      else legal.setup.forEach(id => t.edges.add(id))
    }
    return t
  }
  if (state.needMoveRobber && state.viewer === state.current) {
    state.map.hexes.forEach(h => { if (h.id !== state.map.robber) t.hexes.add(h.id) })
    return t
  }
  if (!normalBranch(state, mode) || !('road' in legal)) return t
  if (!mode || mode === 'road') legal.road?.forEach(id => t.edges.add(id))
  if (!state.roadBuildLeft && (!mode || mode === 'settlement')) legal.settlement?.forEach(id => t.verts.add(id))
  if (!state.roadBuildLeft && (!mode || mode === 'city')) legal.city?.forEach(id => t.verts.add(id))
  return t
}

/**
 * Structural settlement sites the viewer cannot afford right now. A hit there
 * is a shortage hint only (the geometry compares it with adjacent road dots),
 * never a board action or pending confirmation.
 */
export function blockedSettlementTargets(state: GameSnapshot | null, mode: PickMode = null): Set<string> {
  const blocked = new Set<string>()
  if (!state || state.phase !== 'play' || state.viewer !== state.current || !state.rolled
    || state.eventPending || state.roadBuildLeft || !state.legal || !('settlementSites' in state.legal)) return blocked
  if (mode !== null && mode !== 'settlement') return blocked
  const legal = new Set(state.legal.settlement || [])
  for (const id of state.legal.settlementSites || []) if (!legal.has(id)) blocked.add(id)
  return blocked
}

/**
 * Derive the single board action for a hit from the latest snapshot; null when
 * the hit is not a legal choice in the current mode. The label is the read-only
 * confirmation text and the action carries only the target field for its type.
 */
export function boardAction(state: GameSnapshot | null, hit: BoardHit, mode: PickMode = null): (PendingTarget & { action: BoardAction }) | null {
  if (!state || !isBoardHit(hit)) return null
  const legal = state.legal
  if (!legal) return null
  if (state.phase === 'setup') {
    if (!('setupPlayer' in legal) || legal.setupPlayer !== state.viewer || !legal.setup.includes(hit.id)) return null
    if (legal.kind === 'settlement' && hit.kind === 'vert' && (!mode || mode === 'settlement')) {
      return { target: { kind: 'vert', id: hit.id }, label: '在此安放村庄', action: { type: 'placeSettlement', vertex: hit.id } }
    }
    if (legal.kind === 'road' && hit.kind === 'edge' && (!mode || mode === 'road')) {
      return { target: { kind: 'edge', id: hit.id }, label: '在此安放道路', action: { type: 'placeRoad', edge: hit.id } }
    }
    return null
  }
  if (state.phase !== 'play') return null
  // A pending robber move is itself an event: it is checked before the event gate.
  if (state.needMoveRobber && state.viewer === state.current) {
    if (hit.kind !== 'hex' || hit.id === state.map.robber || !state.map.hexes.some(h => h.id === hit.id)) return null
    return { target: { kind: 'hex', id: hit.id }, label: '把强盗移到这里', action: { type: 'moveRobber', hex: hit.id } }
  }
  if (!normalBranch(state, mode) || !('road' in legal)) return null
  const id = hit.id
  const targetSets = targets(state, mode)
  if (hit.kind === 'edge' && mode !== 'settlement' && mode !== 'city' && targetSets.edges.has(id)) {
    return {
      target: { kind: 'edge', id }, label: state.roadBuildLeft ? '免费修建道路' : '修建道路 · 木1 砖1',
      action: { type: 'buildRoad', edge: id },
    }
  }
  if (hit.kind === 'vert') {
    if (mode !== 'road' && mode !== 'settlement' && targetSets.verts.has(id) && legal.city?.includes(id)) {
      return { target: { kind: 'vert', id }, label: '升级城市 · 麦2 矿3', action: { type: 'buildCity', vertex: id } }
    }
    if (mode !== 'road' && mode !== 'city' && targetSets.verts.has(id) && legal.settlement?.includes(id)) {
      return { target: { kind: 'vert', id }, label: '建村庄 · 木砖羊麦各1', action: { type: 'buildSettlement', vertex: id } }
    }
  }
  return null
}

function modeForSetting(setting: Pending['setting']): PickMode {
  if (setting === 'free-road' || setting === 'paid-road') return 'road'
  if (setting === 'city') return 'city'
  if (setting === 'settlement' || setting === 'setup-settlement') return 'settlement'
  return null
}

function validMode(state: GameSnapshot | null, mode: Exclude<PickMode, null>): boolean {
  if (!state || !state.legal) return false
  if (state.phase === 'setup') {
    const t = targets(state, null)
    return mode === 'settlement' ? t.verts.size > 0 : mode === 'road' ? t.edges.size > 0 : false
  }
  if (state.phase !== 'play' || state.eventPending || state.viewer !== state.current) return false
  if (state.discardCount || state.stealPending || state.needMoveRobber) return false
  if (!state.rolled && !(state.roadBuildLeft > 0)) return false
  if (state.roadBuildLeft > 0 && mode !== 'road') return false
  const t = targets(state, mode)
  return mode === 'road' ? t.edges.size > 0 : t.verts.size > 0
}

// Internal pending remembers the whole semantics of what was previewed, not
// just the target id: game, viewer, turn, actor, phase, target, action kind and
// whether it was a setup placement or a free/paid normal build.
type Pending = PendingTarget & {
  gameId: string
  viewer: number
  turn: number
  actor: number
  phase: GameSnapshot['phase']
  actionType: GameAction['type']
  setting: 'setup-settlement' | 'setup-road' | 'free-road' | 'paid-road' | 'city' | 'settlement' | 'robber'
  action: BoardAction
}

type SelectionState = { mode: PickMode; pending: Pending | null; snapshot: GameSnapshot | null }

export interface BoardSelectionOptions {
  /** Submit one derived action through the single action gate. Default: the installed gate. */
  submit?: (action: GameAction) => boolean
}

function sameTarget(a: BoardHit, b: BoardHit) {
  return a.kind === b.kind && a.id === b.id
}

/**
 * The single board selection truth. `mode`, `pending` (exposed as
 * `{target,label}`) and the last reconciled snapshot are Vue-reactive so T8
 * components subscribe to the same instance the classic board adapter drives.
 */
export function createBoardSelection(options: BoardSelectionOptions = {}): BoardSelection {
  const submit = (action: GameAction) => (options.submit ? options.submit(action) : submitGameAction(action)) === true
  const state = reactive<SelectionState>({ mode: null, pending: null, snapshot: null })
  // Previous free-road count; used only to detect entry into the free-road phase.
  let lastFreeRoads = 0
  const publicPending = (): PendingTarget | null => state.pending
    ? { target: { kind: state.pending.target.kind, id: state.pending.target.id }, label: state.pending.label }
    : null

  function sender(action: BoardAction): boolean {
    try {
      return submit(action)
    } catch (error) {
      // A throwing connection leaves the gate idle; the pending stays available
      // for manual retry and the error surfaces unchanged.
      throw error
    }
  }

  return {
    get mode() { return state.mode },
    get pending() { return publicPending() },
    toggle(mode) {
      if (state.mode === mode) {
        state.mode = null
        state.pending = null
        return
      }
      if (!validMode(state.snapshot, mode)) {
        state.mode = state.mode === mode ? null : state.mode
        return
      }
      state.mode = mode
      state.pending = null
    },
    choose(hit, confirmFirst) {
      const current = state.snapshot
      if (!isBoardHit(hit)) return
      const derived = boardAction(current, hit, state.mode)
      if (!derived || !current) {
        if (!hit || typeof hit !== 'object') state.pending = null
        return
      }
      if (!confirmFirst) {
        // Desktop: the same derived action is submitted directly; the mode stays.
        state.pending = null
        if (sender(derived.action)) return
        return
      }
      const setting: Pending['setting'] = current.phase === 'setup'
        ? (derived.action.type === 'placeSettlement' ? 'setup-settlement' : 'setup-road')
        : derived.action.type === 'moveRobber' ? 'robber'
          : derived.action.type === 'buildCity' ? 'city'
            : derived.action.type === 'buildSettlement' ? 'settlement'
              : current.roadBuildLeft ? 'free-road' : 'paid-road'
      state.pending = {
        target: { kind: hit.kind, id: hit.id }, label: derived.label,
        gameId: current.id, viewer: current.viewer, turn: current.turn,
        actor: current.phase === 'setup' ? (current.legal && 'setupPlayer' in current.legal ? current.legal.setupPlayer : current.current) : current.current,
        phase: current.phase, actionType: derived.action.type, setting, action: derived.action,
      }
    },
    confirm() {
      const pending = state.pending
      if (!pending) return false
      const current = state.snapshot
      const derived = boardAction(current, pending.target, modeForSetting(pending.setting))
      if (!current || !derived) { state.pending = null; return false }
      // Re-derive from the latest snapshot and compare every recorded semantic.
      const phaseMatches = current.phase === pending.phase
      const settingMatches = phaseMatches && current.phase === 'setup'
        ? derived.action.type === pending.actionType && pending.setting === (derived.action.type === 'placeSettlement' ? 'setup-settlement' : 'setup-road')
        : pending.setting === 'robber' ? derived.action.type === 'moveRobber'
          : derived.action.type === pending.actionType
            && pending.setting === (derived.action.type === 'buildCity' ? 'city'
              : derived.action.type === 'buildSettlement' ? 'settlement'
                : current.roadBuildLeft > 0 ? 'free-road' : 'paid-road')
      const valid = current.id === pending.gameId && current.viewer === pending.viewer
        && current.turn === pending.turn && sameTarget(derived.target, pending.target)
        && derived.label === pending.label && phaseMatches && settingMatches
        && current.current === pending.actor && (!current.legal || !('setupPlayer' in current.legal) || current.legal.setupPlayer === pending.actor)
      if (!valid) { state.pending = null; return false }
      // Submit exactly the freshly derived action (the single gate refuses duplicates).
      if (!sender(derived.action)) return false
      state.pending = null
      return true
    },
    cancelPending() {
      state.pending = null
    },
    clear() {
      state.mode = null
      state.pending = null
    },
    reconcile(previous, next) {
      state.snapshot = next
      const prev = previous ?? null
      const newGame = !prev || !next || prev.id !== next.id
      if (newGame) {
        // New game (or first publication): drop selection state and any
        // carried free-road phase marker before validating the new snapshot.
        lastFreeRoads = 0
        state.mode = null
        state.pending = null
      }
      if (!next) return
      if (state.pending) {
        const p = state.pending
        const derived = boardAction(next, p.target, modeForSetting(p.setting))
        const phaseOk = !!next && next.phase === p.phase
        const setting = !next ? null : next.phase === 'setup'
          ? (derived?.action.type === 'placeSettlement' ? 'setup-settlement' : derived?.action.type === 'placeRoad' ? 'setup-road' : null)
          : derived?.action.type === 'moveRobber' ? 'robber'
            : derived?.action.type === 'buildCity' ? 'city'
              : derived?.action.type === 'buildSettlement' ? 'settlement'
                : derived?.action.type === 'buildRoad' ? (next.roadBuildLeft > 0 ? 'free-road' : 'paid-road') : null
        const actor = next ? (next.phase === 'setup' && next.legal && 'setupPlayer' in next.legal ? next.legal.setupPlayer : next.current) : null
        const valid = !!next && phaseOk && !!derived
          && derived.action.type === p.actionType && setting === p.setting
          && next.id === p.gameId && next.viewer === p.viewer && next.turn === p.turn
          && next.phase === p.phase && actor === p.actor && next.current === p.actor
          && sameTarget(derived.target, p.target) && derived.label === p.label
          // Anything that changes the rules mid-preview (event, discard, steal, offer) revokes it.
          // A robber move is itself an event: allow it while needMoveRobber is true.
          && (p.setting === 'robber'
            ? !!next.needMoveRobber && !next.discardCount && !next.stealPending
            : !next.eventPending && !next.discardCount && !next.stealPending && !next.needMoveRobber && !next.offer)
          && (next.phase !== 'setup' || p.setting.startsWith('setup-'))
        if (!valid) state.pending = null
      }
      if (state.mode !== null && !validMode(next, state.mode)) {
        state.mode = null
        state.pending = null
      }
      // Entering the free-road phase for the current viewer selects the road
      // mode from the authoritative snapshot; continuing after the first free
      // road keeps the mode (validMode only drops it when no road is legal).
      const freeRoads = next && next.viewer === next.current && next.phase === 'play' ? Math.max(0, next.roadBuildLeft || 0) : 0
      if (freeRoads > 0 && lastFreeRoads <= 0 && !state.mode) {
        if (validMode(next, 'road')) state.mode = 'road'
      }
      lastFreeRoads = freeRoads
    },
  }
}

// One selection instance for the page: the classic board adapter and (from T8)
// the Vue components read and drive this same reactive object.
export const boardSelection: BoardSelection = createBoardSelection()

// Shallow holder so the bridge can read the latest canonical snapshot without
// importing the startup layer (the adapter sets it on every reconcile).
export const selectionSnapshot = shallowRef<GameSnapshot | null>(null)
