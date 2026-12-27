import { computed, reactive, ref, watch } from 'vue'
import { submitGameAction } from '../bridge/actions'
import type { Resources } from '../types/game'
import { forcedEpisode, requestCloseDialog, requiredForced, topKind } from './dialogs'
import { snapshot } from './game'
import { resources } from './resources'

function currentTask(kind: 'discard' | 'steal') {
  const episode = forcedEpisode.value
  return () => {
    const state = snapshot.value
    if (!episode || !state || episode !== forcedEpisode.value || episode.kind !== kind ||
      state.id !== episode.game || state.viewer !== episode.viewer || state.turn !== episode.turn ||
      topKind() !== kind || requiredForced(state) !== kind) return null
    return state
  }
}

export function createDiscardSelection() {
  const current = currentTask('discard')
  const selected = reactive(new Set<string>())
  const touched = ref(false)
  function hand() {
    const state = current()
    return state?.players[state.viewer]
  }
  function heldCards() {
    const own = hand()?.res
    return own ? resources.flatMap(resource => Array.from({length: own[resource]}, (_, i) =>
      ({resource, key: resource + '-' + i}))) : []
  }
  function reconcile() {
    const valid = new Set(heldCards().map(card => card.key))
    for (const key of selected) if (!valid.has(key)) selected.delete(key)
  }
  watch([snapshot, forcedEpisode], reconcile, { flush: 'sync' })
  const total = computed(() => hand()?.total ?? 0)
  const quota = () => Math.floor((hand()?.total ?? 0) / 2)
  function reason() {
    const left = quota() - selected.size
    if (left < 0) return `请取消 ${-left} 张资源卡`
    if (left > 0) return touched.value ? `还需选择 ${left} 张资源卡` : `请先选满 ${quota()} 张资源卡`
    return ''
  }
  function cardReason(key: string) {
    return !selected.has(key) && selected.size >= quota() ? '已选够弃牌数量，可先取消一张再更换' : ''
  }
  function toggle(key: string) {
    reconcile()
    if (!heldCards().some(card => card.key === key)) return '该资源卡已不可用'
    const blocked = cardReason(key)
    if (blocked) return blocked
    touched.value = true
    if (selected.has(key)) selected.delete(key)
    else selected.add(key)
    return ''
  }
  function autoSelect() {
    selected.clear()
    touched.value = true
    for (const card of heldCards().sort(() => Math.random() - .5).slice(0, quota())) selected.add(card.key)
  }
  function submit() {
    reconcile()
    if (!hand()?.res) return '当前无需弃牌'
    const blocked = reason()
    if (blocked) return blocked
    const res: Resources = {wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0}
    for (const {key, resource} of heldCards()) if (selected.has(key)) res[resource]++
    submitGameAction({ type: 'discard', res })
    return ''
  }
  return {selected, cards: computed(heldCards), total, need: computed(quota), reason, cardReason, toggle, autoSelect, submit}
}

export function createStealSelection() {
  const current = currentTask('steal')
  const targets = computed(() => {
    const state = current()
    return state ? state.stealFrom.flatMap(seat => {
      const p = state.players[seat]
      return p ? [{seat, name: p.name, color: p.color, total: p.total}] : []
    }) : []
  })
  function steal(seat: number) {
    const state = current()
    if (!state?.stealFrom.includes(seat) || !state.players[seat]) return false
    const sent = submitGameAction({ type: 'steal', from: seat })
    requestCloseDialog('button')
    return sent
  }
  return {targets, steal}
}
