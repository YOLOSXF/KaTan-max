<script setup lang="ts">
import { computed, reactive } from 'vue'
import { createDiscardSelection } from '../../../state/forced-actions'
import { resourceNames } from '../../../state/resources'
import type { Resource } from '../../../types/game'

const { selected, cards, total, need, reason, cardReason, toggle, autoSelect, submit } = createDiscardSelection()
const fallback = reactive(new Set<Resource>())
const remaining = computed(() => need.value - selected.size)
function explain(message: string) { if (message) window.katanPresentation.toast(message) }
</script>

<template>
  <div class="discard-head"><span class="discard-mark">🃏</span><div><h3>选择要弃的资源卡</h3><p>掷出 7 · 手牌 {{ total }} 张 · 需弃 {{ need }} 张</p></div></div>
  <div class="discard-progress">
    <span>已选 <b id="dSelected">{{ selected.size }}</b> / {{ need }}</span>
    <span id="dLeft">{{ remaining < 0 ? `请取消 ${-remaining} 张` : remaining ? `再选 ${remaining} 张` : '可以弃牌' }}</span>
  </div>
  <div class="discard-cards" id="discCards">
    <button v-for="{resource, key} in cards" :key="key" type="button" class="resource-card"
      :class="[`res-${resource}`, {selected: selected.has(key)}]" :data-key="key" :data-res="resource"
      :aria-pressed="selected.has(key)" :aria-label="`选择${resourceNames[resource]}卡`" :aria-disabled="!!cardReason(key)"
      :data-disabled-reason="cardReason(key)" :title="cardReason(key)" @click="explain(toggle(key))">
      <span class="resource-card-art"><img class="resource-icon" :alt="resourceNames[resource]" draggable="false"
        :src="fallback.has(resource) ? `/assets/${resource}.svg` : `/assets/resources/${resource}.webp`" @error.once="fallback.add(resource)"></span>
      <span class="resource-card-name">{{ resourceNames[resource] }}</span><span class="resource-card-check">✓</span>
    </button>
  </div>
  <div class="discard-actions">
    <button class="btn" id="discAuto" type="button" @click="autoSelect">帮我选择</button>
    <button class="btn primary" id="discOk" type="button" :aria-disabled="!!reason()" :data-disabled-reason="reason()"
      :title="reason()" @click="explain(submit())">确认弃牌</button>
  </div>
</template>
