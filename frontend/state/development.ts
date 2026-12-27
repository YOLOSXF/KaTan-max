import { computed, ref } from 'vue'
import { submitGameAction } from '../bridge/actions'
import type { Development, Resource } from '../types/game'
import { openDialog, topKind, vueDialogOwnsTop } from './dialogs'
import { ownPlayer, snapshot } from './game'

type ActionCard = Exclude<Development, 'vp'>
type CardDialog = 'cards' | 'year' | 'mono'
const descriptions = {
  knight: ['骑士', '移动强盗，并从相邻玩家处抢一张资源。'],
  road: ['筑路工', '免费修建两段道路，不需要消耗资源。'],
  year: ['丰收之年', '从银行选择两张资源，可以选同一种。'],
  mono: ['垄断之年', '选一种资源，收取其他所有玩家手中的该资源。'],
} as const

function count(type: ActionCard) { return snapshot.value?.cards?.[type] ?? 0 }
function ready(type: ActionCard) { return count(type) - (snapshot.value?.cards?.fresh?.filter(card => card === type).length ?? 0) }

// Each instance represents a displayed dialog. Recheck its game, viewer and
// top-layer ownership before using even a still-connected, pre-render button.
export function createDevelopment(kind: CardDialog) {
  const gameId = snapshot.value?.id
  const viewer = snapshot.value?.viewer
  function reason(type: ActionCard): string {
    const state = snapshot.value
    if (!state || !ownPlayer.value || state.viewer !== viewer || state.id !== gameId
      || topKind() !== kind || !vueDialogOwnsTop()) return '当前操作不可用'
    if (state.viewer !== state.current || state.phase !== 'play' || state.winner != null) return '等待自己的回合'
    if (state.eventPending || state.roadBuildLeft) return '先完成当前事件'
    if (state.devPlayed) return '本回合已使用发展卡'
    if (!count(type)) return '未持有这张发展卡'
    if (ready(type) <= 0) return '新购入 · 下回合可用'
    if (type === 'road' && !(state.legal && 'canPlayRoad' in state.legal && state.legal.canPlayRoad)) return '暂无可修建的道路'
    return ''
  }
  const rows = computed(() => (Object.keys(descriptions) as ActionCard[]).filter(type => ownPlayer.value && count(type) > 0).map(type => {
    const [label, description] = descriptions[type]
    const blocked = reason(type)
    return { type, label, description, count: count(type), reason: blocked, status: blocked || '可用 ' + ready(type) + ' 张' }
  }))
  function play(type: ActionCard): string {
    const blocked = reason(type)
    if (blocked) return blocked
    if (type === 'year' || type === 'mono') openDialog(type)
    else submitGameAction({ type: type === 'knight' ? 'playKnight' : 'playRoad' })
    return ''
  }
  function submitMono(res: Resource): string {
    const blocked = reason('mono')
    if (blocked) return blocked
    submitGameAction({ type: 'playMono', res })
    return ''
  }
  return { rows, reason, play, submitMono }
}

export function createYearSelection() {
  const { reason } = createDevelopment('year')
  const selected = ref<Resource[]>([])
  function stock(resource: Resource) { return snapshot.value?.bank?.[resource] ?? 0 }
  function choiceReason(resource: Resource): string {
    const blocked = reason('year')
    if (blocked) return blocked
    if (selected.value.length >= 2) return '已选满 2 张，请重新选择后再修改'
    if (!stock(resource)) return '银行已没有这类资源'
    if (selected.value.filter(r => r === resource).length >= stock(resource)) return '银行的这类资源已选完'
    return ''
  }
  function pick(resource: Resource): string {
    const blocked = choiceReason(resource)
    if (!blocked) selected.value.push(resource)
    return blocked
  }
  function confirmReason(): string {
    const blocked = reason('year')
    if (blocked) return blocked
    const [r1, r2] = selected.value
    if (!r1 || !r2 || selected.value.length !== 2) return '请选择 2 张资源'
    if (stock(r1) < (r1 === r2 ? 2 : 1) || stock(r2) < 1) return '银行资源不足'
    return ''
  }
  function submitYear(): string {
    const blocked = confirmReason()
    if (blocked) return blocked
    const [r1, r2] = selected.value as [Resource, Resource]
    submitGameAction({ type: 'playYear', r1, r2 })
    return ''
  }
  function reset() { selected.value = [] }
  return { selected, stock, choiceReason, pick, confirmReason, submitYear, reset }
}
