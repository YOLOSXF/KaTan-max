import type { GameAction, GameSnapshot } from '../types/game'
import type { Availability, BarAction } from './actionAvailability'
import { finalGame, settlement } from './settlement'
import { submitGameAction as submitTyped } from './actions'

// Phase 4 T8: pure view state for the Vue footer action bar and the board hint.
// The classic game.js only forwards its compatibility entries (togglePick,
// confirmBoardAction, cancelBoardAction, explainUnavailable) to these helpers,
// so the action bar, the hint, the build buttons, the build confirmation and
// the click handlers all read the same snapshot and the same single
// availability table (state/actionAvailability).

export type ActionBarBranch = 'over' | 'setup' | 'spectator' | 'normal' | 'idle'
export type BuildKind = 'road' | 'settlement' | 'city' | 'buyDev'
export type PickModeName = 'road' | 'settlement' | 'city'

export interface ActionBarView {
  branch: ActionBarBranch
  phaseStep?: 'own' | 'wait'
  /** both lines of the .phase-step (own turn / opponent and rolled / not yet). */
  turnLabel: string
  stageLabel: string
  activePlayer?: number
  /** setup: the viewer is the active placement player. */
  ownSetup?: boolean
  setupKind?: 'settlement' | 'road'
  activeName?: string
  /** over: champion. */
  winner?: { name: string; color: string; vp: number }
  host: boolean
  finalResult: boolean
  restartPending: boolean
  // normal turn
  rolled: boolean
  dice?: { a: number; b: number }
  freeRoads: number
  activeMode: PickModeName | null
  availability: Record<BarAction, Availability>
  spectatorMode: 'ai-only' | 'other' | null
}

export interface ActionBarInput {
  snapshot: GameSnapshot | null
  room: { mode?: string; isHost?: boolean } | null
  finalResult: boolean
  restartPending: boolean
  activeMode: PickModeName | null
  availability: (action: BarAction) => Availability
}

const BAR_ACTIONS: BarAction[] = ['roll', 'road', 'settlement', 'city', 'buyDev', 'trade', 'endTurn']
const NO_AVAILABILITY = {} as Record<BarAction, Availability>

export function activePlayerOf(state: GameSnapshot): number {
  const legal = state.legal
  return state.phase === 'setup' ? (legal && 'setupPlayer' in legal ? legal.setupPlayer : state.current) : state.current
}

export function actionBarView(input: ActionBarInput): ActionBarView {
  const { snapshot: s, room, availability } = input
  const base = {
    turnLabel: '', stageLabel: '', host: !!room?.isHost, finalResult: false, restartPending: false,
    rolled: false, freeRoads: 0, activeMode: null as PickModeName | null,
    availability: NO_AVAILABILITY, spectatorMode: null as ActionBarView['spectatorMode'],
  }
  if (!s) return { ...base, branch: 'idle' }
  const common = {
    host: !!room?.isHost, finalResult: input.finalResult, restartPending: input.restartPending,
    rolled: !!s.rolled, freeRoads: 0, activeMode: null as PickModeName | null,
    availability: NO_AVAILABILITY, spectatorMode: null as ActionBarView['spectatorMode'],
  }
  if (s.phase === 'over') {
    const winner = s.winner == null ? undefined : s.players[s.winner]
    return {
      ...common, branch: 'over', turnLabel: '', stageLabel: '',
      winner: winner ? { name: winner.name, color: winner.color, vp: winner.vp } : undefined,
    }
  }
  const active = activePlayerOf(s)
  if (s.phase === 'setup') {
    return {
      ...common, branch: 'setup', turnLabel: '', stageLabel: '', activePlayer: active,
      ownSetup: active === s.viewer,
      setupKind: s.legal && 'kind' in s.legal && s.legal.kind === 'settlement' ? 'settlement' : 'road',
      activeName: s.players[active]?.name ?? '', activeMode: input.activeMode,
    }
  }
  const me = s.viewer >= 0 ? s.players[s.viewer] : null
  if (!me) {
    return {
      ...common, branch: 'spectator', turnLabel: '', stageLabel: '', activeMode: input.activeMode,
      spectatorMode: room?.mode === 'ai-only' ? 'ai-only' : 'other',
    }
  }
  const table = {} as Record<BarAction, Availability>
  for (const action of BAR_ACTIONS) table[action] = availability(action)
  const myTurn = s.viewer === s.current && !s.eventPending
  return {
    ...common, branch: 'normal', phaseStep: myTurn ? 'own' : 'wait',
    turnLabel: myTurn ? '轮到你了' : '等待对手', stageLabel: s.rolled ? '交易与建设' : '掷骰与产出',
    dice: s.dice ? { a: s.dice.a, b: s.dice.b } : undefined,
    freeRoads: s.roadBuildLeft || 0, activeMode: input.activeMode, availability: table,
  }
}

/**
 * The single activation path behind the action-bar buttons. Every activation
 * (mouse, touch, keyboard or a compatibility forward) is checked against the
 * one availability table of the latest snapshot before anything happens; a
 * blocked activation explains itself once and never enters placement, opens a
 * dialog or sends a command.
 */
export interface ActionBarControllerOptions {
  submit?: (action: GameAction) => boolean
  toggle?: (mode: PickModeName) => void
  openTrade?: () => void
}

export function createActionBarController(options: ActionBarControllerOptions = {}) {
  const submit = (action: GameAction) => (options.submit ?? submitTyped)(action) === true
  const toggle = (mode: PickModeName) => options.toggle?.(mode)
  const openTrade = () => options.openTrade?.()
  const check = (action: BarAction, availability: (key: BarAction) => Availability): string => {
    const result = availability(action)
    return result.enabled ? '' : result.reason
  }
  return {
    check,
    /** Returns the block reason ('' when the action was allowed and dispatched). */
    activate(action: BarAction, availability: (key: BarAction) => Availability): string {
      const reason = check(action, availability)
      if (reason) return reason
      if (action === 'roll') submit({ type: 'roll' })
      else if (action === 'road' || action === 'settlement' || action === 'city') toggle(action)
      else if (action === 'buyDev') submit({ type: 'buyDev' })
      else if (action === 'trade') openTrade()
      else if (action === 'endTurn') submit({ type: 'endTurn' })
      return ''
    },
    /** Classic compatibility entry (togglePick): explains first, then toggles. */
    togglePick(mode: PickModeName, availability: (key: BarAction) => Availability): string {
      const reason = check(mode, availability)
      if (reason) return reason
      toggle(mode)
      return ''
    },
  }
}

/* ---------- game hint ---------- */

const MODE_HINT: Record<PickModeName, string> = {
  road: '选择高亮路段', settlement: '选择高亮交点', city: '选择你的村庄',
}

export interface HintInput {
  snapshot: GameSnapshot | null
  mode: PickModeName | null
  innerWidth: number
}

/**
 * The exact hint priority/text of the classic page: setup instructions, own
 * discard, waiting discard (names for one or two players, a count otherwise),
 * robber, steal, free road (own/opponent), selection mode, over, own turn,
 * waiting player. The large-map mobile pinch hint is appended to the own
 * placement instruction only.
 */
export function gameHint(input: HintInput): string {
  const s = input.snapshot
  if (!s) return ''
  const me = s.viewer >= 0 ? s.players[s.viewer] : null
  let text: string
  if (s.phase === 'setup') {
    const active = activePlayerOf(s)
    text = active === s.viewer
      ? ((s.legal && 'kind' in s.legal && s.legal.kind === 'settlement') ? '选择一个交点 · 村庄之间至少隔一条边' : '选择与新村庄相连的一条路')
      : `等待 ${s.players[active]?.name ?? ''} 摆放`
  } else if (me?.needDiscard) {
    text = '请点选要弃掉的资源卡'
  } else if (s.discardCount) {
    const waiting = s.players.filter(p => p.needDiscard)
    text = waiting.length <= 2
      ? `等待 ${waiting.map(p => p.name).join('、')} 弃牌`
      : `等待 ${waiting.length} 位玩家弃牌`
  } else if (s.robberPending) {
    text = s.viewer === s.current ? '选择另一块地形，移动强盗' : '等待对手移动强盗'
  } else if (s.stealPending) {
    text = '等待选择抢牌目标'
  } else if (s.roadBuildLeft) {
    text = s.viewer === s.current ? `筑路工 · 还可免费修建 ${s.roadBuildLeft} 段道路` : '对手正在修建免费道路'
  } else if (input.mode) {
    text = `${MODE_HINT[input.mode]} · 再按一次操作按钮可取消`
  } else if (s.phase === 'over') {
    text = '本局已结束'
  } else if (s.viewer === s.current) {
    text = s.rolled ? '选择下方操作，或直接点击棋盘高亮处' : '掷骰开始回合，也可以先打出发展卡'
  } else {
    text = `等待 ${s.players[s.current]?.name ?? ''} 行动`
  }
  if (s.phase === 'setup' && activePlayerOf(s) === s.viewer && (s.map?.hexes?.length ?? 0) > 37 && input.innerWidth <= 620) {
    text += ' · 可双指放大'
  }
  return text
}

/* ---------- build button presentation ---------- */

export const BUILD_LABEL: Record<BuildKind, string> = {
  road: '道路', settlement: '村庄', city: '城市', buyDev: '发展卡',
}

const BUILD_COST_LABEL: Record<BuildKind, string> = {
  road: '木 1 · 砖 1', settlement: '木 · 砖 · 羊 · 麦', city: '麦 2 · 矿 3', buyDev: '羊 1 · 麦 1 · 矿 1',
}

export function buildCostLabel(kind: BuildKind, freeRoads: number): string {
  return kind === 'road' && freeRoads ? `剩余 ${freeRoads} 段免费` : BUILD_COST_LABEL[kind]
}

export { finalGame, settlement }
