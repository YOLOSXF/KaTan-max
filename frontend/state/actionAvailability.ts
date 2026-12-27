import type { GameSnapshot, Resource } from '../types/game'
import { resourceNames, resources } from './resources'

export type BarAction = 'roll' | 'road' | 'settlement' | 'city' | 'buyDev' | 'trade' | 'endTurn'
export type Availability = { enabled: true; reason: '' } | { enabled: false; reason: string }

type BuildAction = 'road' | 'settlement' | 'city' | 'buyDev'
type Cost = Partial<Record<Resource, number>>

interface BuildRule {
  cost: Cost
  limit?: { field: 'roads' | 'settlements' | 'cities'; value: number; label: string }
  noPosition?: string
}

// Costs, building limits and the original no-position explanations in one
// table. The server's legal ids remain the only source of legal positions.
const BUILD_RULES: Record<BuildAction, BuildRule> = {
  road: {
    cost: { wood: 1, brick: 1 },
    limit: { field: 'roads', value: 15, label: '道路' },
    noPosition: '没有可连接的空路段；道路不能穿过对手的建筑',
  },
  settlement: {
    cost: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
    limit: { field: 'settlements', value: 5, label: '村庄' },
    noPosition: '没有合法交点：需要连接自己的道路，且与其他建筑至少隔一条边',
  },
  city: {
    cost: { wheat: 2, ore: 3 },
    limit: { field: 'cities', value: 4, label: '城市' },
    noPosition: '没有可升级的村庄',
  },
  buyDev: { cost: { sheep: 1, wheat: 1, ore: 1 } },
}

function buildAction(action: BarAction): action is BuildAction {
  return action === 'road' || action === 'settlement' || action === 'city' || action === 'buyDev'
}

function shortage(res: Record<Resource, number> | undefined, cost: Cost): string {
  const missing = resources.filter(r => (res?.[r] ?? 0) < (cost[r] ?? 0))
  return missing.length
    ? '资源不足：还缺 ' + missing.map(r => `${resourceNames[r]} ${(cost[r] ?? 0) - (res?.[r] ?? 0)} 张`).join('、')
    : ''
}

function blocked(reason: string): Availability {
  return { enabled: false, reason }
}

/**
 * The single client-side availability table for the action bar and click
 * handlers. It explains why an action is unavailable; the server still decides
 * legality of an accepted command.
 */
export function availability(state: GameSnapshot | null, action: BarAction): Availability {
  const player = state?.players[state.viewer]
  if (!state || !player?.res) return blocked('你正在观战，不能操作其他玩家的回合')
  if (state.phase === 'over') return blocked('本局已结束')
  if (state.phase === 'setup') return blocked('请先完成初始摆放')
  if (state.viewer !== state.current) return blocked('还没轮到你，请等待自己的回合')
  if (state.discardCount) return blocked(player.needDiscard ? '请先选择并确认要弃掉的资源卡' : '请等待其他玩家完成弃牌')
  if (state.robberPending) return blocked('请先移动强盗')
  if (state.stealPending) return blocked('请先选择抢牌目标')
  if (action === 'trade' && state.eventPending) return blocked('请先完成弃牌、移动强盗或抢牌')
  if (state.roadBuildLeft && action !== 'road') return blocked('请先完成筑路工的免费道路')
  if (action === 'roll') return state.rolled ? blocked('本回合已经掷过骰子') : { enabled: true, reason: '' }
  if (!state.rolled && !(action === 'road' && state.roadBuildLeft)) return blocked('请先掷骰子')
  if (action === 'endTurn') {
    return state.offer ? blocked('请先等待交易回复，或取消当前提案') : { enabled: true, reason: '' }
  }
  if (!buildAction(action)) return { enabled: true, reason: '' }

  const rule = BUILD_RULES[action]
  if (rule.limit) {
    const owned = player[rule.limit.field] ?? 0
    if (owned >= rule.limit.value) return blocked(`${rule.limit.label}已达到 ${rule.limit.value} 个的上限`)
  }
  if (action === 'buyDev' && !state.deckLeft) return blocked('发展卡牌堆已空')
  const freeRoad = action === 'road' && state.roadBuildLeft > 0
  if (!freeRoad) {
    const missing = shortage(player.res, rule.cost)
    if (missing) return blocked(missing)
  }
  if (action === 'buyDev') return { enabled: true, reason: '' }
  const positions = state.legal && 'road' in state.legal
    ? state.legal[action as 'road' | 'settlement' | 'city']
    : undefined
  if (positions?.length) return { enabled: true, reason: '' }
  return blocked(rule.noPosition as string)
}
