<script setup lang="ts">
import { computed, onUnmounted, reactive } from 'vue'
import { displayOwnRes, displayTotal, ownPlayer, snapshot } from '../../state/game'
import type { Resource } from '../../types/game'
import { bindDockHover } from './dockHover'

const labels: Record<Resource, string> = { wood: '木材', brick: '砖块', sheep: '羊毛', wheat: '小麦', ore: '矿石' }
const resources = Object.keys(labels) as Resource[]
const fallback = reactive(new Set<Resource>())
const hand = computed(() => {
  const state = snapshot.value
  if (!state || !ownPlayer.value) return null
  return {
    total: displayTotal(state.viewer),
    devCount: ownPlayer.value.devCount,
    cards: resources.map(resource => ({ resource, label: labels[resource], count: displayOwnRes(resource) })),
  }
})
const openCards = () => window.katanPresentation.openCards()
onUnmounted(bindDockHover(document.getElementById('handTray')!, '.hand-card,.hand-dev'))
</script>

<template>
  <template v-if="hand">
    <div class="hand-label"><span class="eyebrow">你的资源</span><b>{{ hand.total }}<small>张手牌</small></b></div>
    <div v-for="{ resource, label, count } in hand.cards" :key="resource"
      class="hand-card" :class="[`res-${resource}`, { empty: !count }]" :title="`${label} ${count} 张`">
      <span class="hand-count">{{ count }}</span>
      <img class="resource-icon" :src="fallback.has(resource) ? `/assets/${resource}.svg` : `/assets/resources/${resource}.webp`"
        :alt="label" draggable="false" @error.once="fallback.add(resource)" />
      <span class="hand-card-name">{{ label }}</span>
    </div>
    <button class="hand-dev" aria-label="查看我的发展卡" @click="openCards">
      <img class="hand-dev-art" src="/assets/ui/dev-card-back.webp" alt="" aria-hidden="true" />
      <strong>{{ hand.devCount }}</strong><span>发展卡</span>
    </button>
  </template>
  <span v-else-if="snapshot" class="waitmsg">你正在观战 · 资源手牌仅对持有者可见</span>
</template>
