<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import { displayTotal, playerColor, snapshot } from '../../state/game'
import DifficultyBadge from './DifficultyBadge.vue'

const list = document.getElementById('playerCards')!
const active = computed(() => {
  const state = snapshot.value
  if (!state || state.phase === 'over') return -1
  const seat = state.phase === 'setup' && state.legal && 'setupPlayer' in state.legal
    ? state.legal.setupPlayer : state.current
  return state.players[seat] ? seat : -1
})
const seats = computed(() => {
  const state = snapshot.value
  if (!state) return []
  const rows = state.players.map((player, index) => ({ player, index, total: displayTotal(index) }))
  const first = rows[active.value]
  return first ? [first, ...rows.filter(row => row !== first)] : rows
})

// Measure the old layout before Vue moves the keyed cards, then animate the
// displacement from those positions once the new layout is committed.
watch([() => snapshot.value?.id, active], async ([id, seat], [previousId]) => {
  list.dataset.gameId = id ?? ''
  list.dataset.active = String(seat)
  list.scrollTop = 0
  if (!id || previousId !== id) return
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const tops = new Map<Element, number>()
  for (const card of list.children) {
    if (!reduced) tops.set(card, card.getBoundingClientRect().top)
    for (const animation of card.getAnimations()) animation.cancel()
  }
  if (reduced) return
  await nextTick()
  for (const [card, top] of tops) {
    const dy = top - card.getBoundingClientRect().top
    if (Math.abs(dy) > 1) card.animate([
      { transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' },
    ], { duration: 580, easing: 'cubic-bezier(.22,1,.36,1)' })
  }
  list.querySelector('.pcard.cur')?.animate([
    { boxShadow: '0 0 0 5px color-mix(in srgb,var(--player-color),transparent 80%)' },
    { boxShadow: '0 3px 14px color-mix(in srgb,var(--player-color),transparent 84%)' },
  ], { duration: 850, easing: 'ease-out' })
})
</script>

<template>
  <template v-if="snapshot">
    <div v-for="{ player: p, index: i, total } in seats" :key="`${snapshot.id}:${i}`"
      class="pcard" :class="{ cur: i === active }" :data-player-index="i"
      :aria-current="i === active" :style="{ '--player-color': playerColor(p.color) }">
      <div class="top">
        <span class="avatar" :aria-label="`玩家 ${i + 1}`" :title="`玩家 ${i + 1}`">{{ i + 1 }}</span>
        <span class="player-identity">
          <span class="nm" :title="p.name">{{ p.name }}<small v-if="i === snapshot.viewer" class="you-tag">你</small></span>
          <DifficultyBadge v-if="p.kind === 'bot'" :difficulty="p.difficulty" />
        </span>
        <span v-if="i === active" class="turn-status"><i></i>行动中</span>
        <span class="vp"><b>{{ p.vp }}</b>分</span>
      </div>
      <div class="pcard-metrics" :aria-label="`${p.name}的建筑与行动统计`">
        <div title="村庄">
          <span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7"/></svg>村庄</span>
          <strong>{{ p.settlements }}</strong>
        </div>
        <div title="城市">
          <span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21V9h7v12M10 21V3h10v18M1 21h22M6 12v2m0 3v1M14 7h2m-2 4h2m-2 4h2"/></svg>城市</span>
          <strong>{{ p.cities }}</strong>
        </div>
        <div title="最长连续道路">
          <span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 20 4-16m6 0 4 16M12 5v3m0 3v3m0 3v3"/></svg>道路</span>
          <strong>{{ p.roadLength ?? p.roads }}</strong>
        </div>
        <div title="仅统计主动打出骑士卡后的成功移动；掷出 7 不计入">
          <span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6ZM12 7v9M8 11h8"/></svg>骑士</span>
          <strong>{{ p.robberMoves ?? 0 }}</strong>
        </div>
      </div>
      <div class="pcard-inventory">
        <span title="资源手牌数量">手 {{ total }}</span><span title="发展卡数量">卡 {{ p.devCount }}</span>
        <span v-if="p.needDiscard" title="等待弃牌">弃</span>
      </div>
      <div class="pcard-details">
        <span>已建道路 {{ p.roads }}</span><span>骑士出牌 {{ p.knightsPlayed || 0 }}</span>
        <span>手牌 {{ total }}</span><span>{{ p.needDiscard ? '待弃牌' : `发展卡 ${p.devCount}` }}</span>
      </div>
      <div class="score-track"><span :style="{ width: Math.min(100, p.vp / snapshot.settings.targetVP * 100) + '%' }"></span></div>
    </div>
  </template>
</template>
