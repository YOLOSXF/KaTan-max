<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { playerColor } from '../../../state/game'
import { dismissOffer, offerView, resourceNames, resources, submitOffer, type OfferAction } from '../../../state/trade'
import type { Resource, Resources } from '../../../types/game'
import { offerOwnsTop } from '../../../state/dialogs'
import ActionTimer from '../ActionTimer.vue'

const view = computed(() => offerView.value?.collapsed ? null : offerView.value)
const card = ref<HTMLElement | null>(null)
const fallback = reactive(new Set<Resource>())
function art(r: Resource) { return fallback.has(r) ? `/assets/${r}.svg` : `/assets/resources/${r}.webp` }
function rows(bundle: Resources) { return resources.filter(r => bundle[r] > 0) }
function plain(bundle: Resources) { return rows(bundle).map(r => `${resourceNames[r]} ${bundle[r]} 张`).join('、') }
function handler(type: OfferAction, shown: NonNullable<typeof view.value>) {
  return () => {
    const reason = submitOffer(type, shown)
    if (reason) window.katanPresentation.toast(reason)
  }
}

// A forced dialog or settlement suppresses this view. An ordinary dialog
// leaves the proposal rendered behind #modal, but owns focus and keys: the
// offer neither takes focus on opening/role change nor handles Tab/Escape.
// Focus only upon a forced/settlement-free top layer, never for a patch.
watch(() => view.value?.kind, kind => {
  if (kind && !document.hidden && offerOwnsTop()) card.value?.focus({ preventScroll: true })
}, { flush: 'post' })
function onKeydown(event: KeyboardEvent) {
  const root = card.value
  if (!view.value || !root || event.defaultPrevented || !offerOwnsTop()) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    dismissOffer()
    return
  }
  if (event.key !== 'Tab') return
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    .filter(button => button.tabIndex >= 0 && button.getClientRects().length > 0)
  const first = buttons[0], last = buttons.at(-1)
  const active = document.activeElement
  if (root.contains(active) && active !== root && active !== (event.shiftKey ? first : last)) return
  event.preventDefault()
  event.stopImmediatePropagation()
  const next = (event.shiftKey ? last : first) ?? root
  next.focus({ preventScroll: true })
}
onMounted(() => document.addEventListener('keydown', onKeydown, true))
onUnmounted(() => document.removeEventListener('keydown', onKeydown, true))
</script>

<template>
  <div id="offerDialog" :hidden="!view" @click.self="dismissOffer">
    <ActionTimer id="offerDialogTimer" class="turn-timer--dialog" />
    <div id="offerDialogCard" data-vue-owned ref="card" class="trade-proposal-card" role="dialog" aria-modal="true"
      aria-labelledby="offerDialogTitle" tabindex="-1">
      <template v-if="view">
        <div class="tp-frame">
          <img class="tp-art" :src="view.kind === 'incoming' ? '/assets/ui/trade-proposal-incoming.webp' : '/assets/ui/trade-proposal.webp'" alt="" draggable="false">
          <h2 class="sr-only" id="offerDialogTitle">{{ view.title }}</h2>
          <p class="sr-only">{{ view.subtitle }}：你将获得 {{ plain(view.receive) }}，你需要支付 {{ plain(view.pay) }}。</p>
          <button type="button" class="tp-close" aria-label="收起交易提案" @click="dismissOffer"></button>
          <div class="tp-name" :style="{ '--offer-color': playerColor(view.fromColor) }" :title="view.fromName">{{ view.fromName }}</div>
          <div v-if="view.kind !== 'incoming'" class="tp-title"><span>{{ view.title }}</span></div>
          <div class="tp-subtitle"><span>{{ view.subtitle }}</span></div>
          <div v-for="(bundle, side) in { left: view.receive, right: view.pay }" :key="side"
            class="tp-res" :class="`tp-res-${side}`" :data-rows="rows(bundle).length">
            <span v-for="r in rows(bundle)" :key="r" class="tp-res-row">
              <img class="resource-icon" :src="art(r)" :alt="resourceNames[r]" draggable="false" @error.once="fallback.add(r)">
              <span class="tp-res-name">{{ resourceNames[r] }}</span><span class="tp-res-count">×{{ bundle[r] }}</span>
            </span>
          </div>
          <div class="tp-avail" role="group" aria-label="当前玩家可用资源">
            <span v-for="r in resources" :key="r" class="tp-avail-item" :class="[`res-${r}`, { 'is-empty': !view.held[r] }]"
              :title="`${resourceNames[r]}：${view.held[r]} 张`" :aria-label="`${resourceNames[r]} ${view.held[r]} 张`">
              <img class="resource-icon" :src="art(r)" :alt="resourceNames[r]" draggable="false" @error.once="fallback.add(r)">
              <span class="tp-avail-count">{{ view.held[r] }}</span>
            </span>
          </div>
          <template v-if="view.kind === 'incoming'">
            <button type="button" class="tp-action tp-reject" aria-label="拒绝交易" aria-disabled="false" :onClick="handler('rejectOffer', view)"></button>
            <button type="button" class="tp-action tp-accept" aria-label="接受交易" :aria-disabled="!!view.acceptReason"
              :data-disabled-reason="view.acceptReason || undefined" :title="view.acceptReason || undefined" :onClick="handler('acceptOffer', view)"></button>
          </template>
          <div v-else-if="view.kind === 'outgoing'" class="tp-own-actions">
            <button type="button" class="tp-own-btn" @click="dismissOffer">收起</button>
            <button type="button" class="tp-own-btn danger" :onClick="handler('cancelOffer', view)">取消提案</button>
          </div>
          <div v-else class="tp-own-actions single">
            <button type="button" class="tp-own-btn primary" @click="dismissOffer">关闭</button>
          </div>
        </div>
        <div v-if="view.responses.length" class="tp-responses" aria-label="回应情况">
          <span class="tp-responses-label">回应情况</span>
          <span v-for="chip in view.responses" :key="`${chip.kind}-${chip.seat}`" class="tp-respond" :class="`is-${chip.kind}`">
            <i :style="{ background: playerColor(chip.color) }"></i>{{ chip.name }}<small>{{ chip.label }}</small>
          </span>
        </div>
      </template>
    </div>
  </div>
</template>
