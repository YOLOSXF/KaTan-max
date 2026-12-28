import { reactive } from 'vue'
import type { GameAction, GameSnapshot } from '../types/game'
import { activeSeat } from './game'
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
    if (activeSeat(state) === state.viewer) {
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
    if (!('setupPlayer' in legal) || activeSeat(state) !== state.viewer || !legal.setup.includes(hit.id)) return null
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
  actionType: BoardAction['type']
  freeRoad: boolean
  mode: PickMode
}

type SelectionState = { mode: PickMode; pending: Pending | null; snapshot: GameSnapshot | null }

export interface BoardSelectionOptions {
  /** Submit one derived action through the single action gate. Default: the installed gate. */
  submit?: (action: GameAction) => boolean
}

// A snapshot refresh and a tap on Confirm must agree about whose turn it is.
// The action type distinguishes setup from play and building from upgrading.
// A road can also change price without changing its action type or edge.
function revalidate(state: GameSnapshot | null, pending: Pending): BoardAction | null {
  if (!state || state.id !== pending.gameId || state.viewer !== pending.viewer
      || state.turn !== pending.turn || state.phase !== pending.phase
      || activeSeat(state) !== pending.actor) return null
  const next = boardAction(state, pending.target, pending.mode)
  if (!next || next.action.type !== pending.actionType) return null
  if (next.action.type === 'buildRoad' && (state.roadBuildLeft > 0) !== pending.freeRoad) return null
  return next.action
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

  return {
    get mode() { return state.mode },
    get pending() { return publicPending() },
    toggle(mode) {
      if (state.mode === mode) {
        state.mode = null
        state.pending = null
        return
      }
      if (!validMode(state.snapshot, mode)) return
      state.mode = mode
      state.pending = null
    },
    choose(hit, confirmFirst) {
      const current = state.snapshot
      if (!isBoardHit(hit)) return
      const derived = boardAction(current, hit, state.mode)
      if (!derived || !current) return
      if (!confirmFirst) {
        // Desktop: the same derived action is submitted directly; the mode stays.
        state.pending = null
        submit(derived.action)
        return
      }
      state.pending = {
        target: derived.target, label: derived.label, mode: state.mode,
        gameId: current.id, viewer: current.viewer, turn: current.turn,
        actor: activeSeat(current), phase: current.phase, actionType: derived.action.type,
        freeRoad: derived.action.type === 'buildRoad' && current.roadBuildLeft > 0,
      }
    },
    confirm() {
      if (!state.pending) return false
      const action = revalidate(state.snapshot, state.pending)
      if (!action) { state.pending = null; return false }
      if (!submit(action)) return false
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
        // An incoming offer interrupts a build preview. Moving the robber
        // is itself a forced event and remains valid while that move is due.
        const interrupted = next.discardCount || next.stealPending ||
          (state.pending.actionType !== 'moveRobber' && (next.eventPending || next.needMoveRobber || next.offer))
        if (interrupted || !revalidate(next, state.pending)) state.pending = null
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
