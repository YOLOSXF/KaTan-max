<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { createDevelopment } from '../../../state/development'
import { requestCloseDialog } from '../../../state/dialogs'
import { ownPlayer } from '../../../state/game'
import type { Development } from '../../../types/game'

type Card = Exclude<Development, 'vp'>
const { rows, play } = createDevelopment('cards')
const explaining = ref<Card | null>(null)
let press: { id: number; x: number; y: number; timer: number; art: HTMLElement } | null = null

function clearPress() {
  const pending = press
  press = null
  if (!pending) return
  window.clearTimeout(pending.timer)
  if (pending.art.hasPointerCapture(pending.id)) pending.art.releasePointerCapture(pending.id)
}
function start(event: PointerEvent, type: Card) {
  clearPress()
  if (event.pointerType === 'mouse' || !(event.currentTarget instanceof HTMLElement)) return
  const art = event.currentTarget
  if (explaining.value !== type) explaining.value = null
  // Capture a real contact even if its next move is outside the artwork.
  // Native scrolling can still take the contact via pointercancel.
  if (event.isTrusted) art.setPointerCapture(event.pointerId)
  const timer = window.setTimeout(() => {
    clearPress()
    if (!art.isConnected) return
    explaining.value = explaining.value === type ? null : type
    if (explaining.value) {
      try { navigator.vibrate?.(8) } catch {}
    }
  }, 520)
  press = { id: event.pointerId, x: event.clientX, y: event.clientY, art, timer }
}
function move(event: PointerEvent) {
  if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) clearPress()
}
function end(event: PointerEvent) {
  if (press?.id === event.pointerId) clearPress()
}
function outsideArt(event: PointerEvent) {
  if (event.target instanceof Element && !event.target.closest('.dev-card-art')) {
    clearPress()
    explaining.value = null
  }
}
function enterArt(event: PointerEvent, type: Card) {
  if (event.pointerType === 'mouse') explaining.value = type
}
function leaveCard(event: PointerEvent, type: Card) {
  if (event.pointerType === 'mouse' && explaining.value === type) explaining.value = null
}
function playCard(type: Card) {
  const reason = play(type)
  if (reason) window.katanPresentation.toast(reason)
  else if (type === 'knight' || type === 'road') requestCloseDialog('button')
}
onBeforeUnmount(clearPress)
</script>

<template>
  <div @pointerdown="outsideArt">
    <div class="dev-modal-head">
      <div><span class="eyebrow">YOUR DEVELOPMENT</span><h3>每张卡，都是新的可能</h3><p class="tip">每回合可打一张行动发展卡，新购入的卡要等下回合。</p></div>
      <div class="dev-deck" aria-hidden="true">
        <img class="dev-deck-art dev-deck-under" src="/assets/ui/dev-card-back.webp" alt="">
        <img class="dev-deck-art" src="/assets/ui/dev-card-back.webp" alt="">
      </div>
    </div>
    <div class="dev-grid">
      <div v-for="card in rows" :key="card.type" class="dev-card" :data-dev="card.type"
        :class="['dev-' + card.type, { 'is-unavailable': card.reason, 'is-explaining': explaining === card.type }]"
        @pointerleave="leaveCard($event, card.type)">
        <button type="button" class="dev-card-art" :aria-label="card.label + '发展卡：' + card.description + ' ' + card.status"
          @pointerenter="enterArt($event, card.type)"
          @pointerdown="start($event, card.type)" @pointermove="move" @pointerup="end" @pointercancel="end" @lostpointercapture="end"
          @contextmenu.prevent>
          <img :src="'/assets/ui/dev-' + card.type + '.webp'" :alt="card.label + '发展卡'" draggable="false">
          <span class="dev-count" :title="'持有 ' + card.count + ' 张'">×{{ card.count }}</span>
          <span class="dev-info-hint" aria-hidden="true"><span class="for-hover">ⓘ 悬停查看说明</span><span class="for-touch">ⓘ 长按查看说明</span></span>
          <span class="dev-tooltip" role="tooltip"><strong>{{ card.label }}</strong><span>{{ card.description }}</span><small>{{ card.status }}</small></span>
        </button>
        <button type="button" class="btn" :class="{ primary: !card.reason }" :aria-disabled="!!card.reason"
          :data-disabled-reason="card.reason || undefined" :title="card.reason || undefined" @click="playCard(card.type)">
          {{ card.reason ? '暂不可用' : '打出这张卡' }}
        </button>
      </div>
    </div>
    <div v-if="!rows.length" class="empty-state dev-empty">还没有行动发展卡。<br>用羊毛、小麦、矿石各一张购买。</div>
    <div v-if="ownPlayer" class="dev-vp"><img class="dev-vp-art" src="/assets/ui/dev-vp.webp" alt="" aria-hidden="true">
      <span><b>胜利点卡 · {{ ownPlayer.dev.vp }} 张</b><small>已自动计入自己的分数</small></span>
    </div>
    <div class="mbtns"><button type="button" class="btn" @click="requestCloseDialog('button')">返回棋盘</button></div>
  </div>
</template>
