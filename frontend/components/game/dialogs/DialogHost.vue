<script setup lang="ts">
import DiscardDialog from './DiscardDialog.vue'
import StealDialog from './StealDialog.vue'
import HelpDialog from './HelpDialog.vue'
import DevelopmentCardsDialog from './DevelopmentCardsDialog.vue'
import YearOfPlentyDialog from './YearOfPlentyDialog.vue'
import MonopolyDialog from './MonopolyDialog.vue'
import TradeComposer from './TradeComposer.vue'
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  attachDialogHost, connectFocusFallback, dialogState, requestCloseDialog,
  type DialogKind,
} from '../../../state/dialogs'

// The host is the only owner of ordinary dialogs: it renders the #modal
// backdrop wrapper together with the #modalCard (the dialog role container)
// under the stable #vueModalHost mount point. Visibility, backdrop clicks and
// the keyboard/focus protocol are all Vue-driven; the classic page never
// writes, toggles or focuses these nodes. Settlement is the only layer on top;
// it suppresses and dismisses the dialog through the controller.
// Keep the root box of #modal in the page; Vue only controls the nodes here.
const modalEl = ref<HTMLElement | null>(null)
const card = ref<HTMLElement | null>(null)
const dialogOpen = ref(0)
const shown = ref<DialogKind | null>(null)
// Never shown on top of settlement: the controller dismisses before it opens.
const kind = computed<DialogKind | null>(() => shown.value !== null && !dialogState.settlementOpen ? shown.value : null)
const labels: Record<DialogKind, string> = {
  trade: '交易', cards: '发展卡', year: '丰收之年', mono: '垄断之年', discard: '弃牌', steal: '抢牌目标', help: '玩法说明',
}
const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])'

// The element that had focus when the current dialog was opened (fallback: the card).
let opener: Element | null = null

function visible(node: Element | null | undefined): node is HTMLElement {
  return node instanceof HTMLElement && node.isConnected && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden'
}
function focusables(): HTMLElement[] {
  return card.value ? [...card.value.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible) : []
}

// Focus return: the saved opener only receives focus while it is still in the
// document and rendered (getClientRects); otherwise the page focuses a visible
// operation entry (hand development button, action-bar control, help).
function restoreFocus() {
  if (visible(opener)) { opener.focus({ preventScroll: true }); return }
  window.katanPresentation?.focusOperationEntry?.()
}

function own(event: KeyboardEvent) {
  event.preventDefault()
  event.stopImmediatePropagation()
}

// Document-level capture listener: while the card is shown on top it owns
// Tab/Escape. Settlement and the offer overlay are mounted before this host,
// so their capture listeners run first and cancel the event; a cancelled event
// is never handled here. The classic page has no modal keyboard handler.
function onKeydown(event: KeyboardEvent) {
  if (kind.value === null || !card.value || event.defaultPrevented) return
  if (event.key === 'Escape') {
    own(event)
    requestCloseDialog('escape')
    return
  }
  if (event.key !== 'Tab') return
  const nodes = focusables()
  const first = nodes[0], last = nodes[nodes.length - 1]
  if (!first || !last) { own(event); return }
  const active = document.activeElement
  const inside = active instanceof Node && card.value.contains(active)
  const onCard = active === card.value
  if (event.shiftKey) {
    if (!inside || onCard || active === first) { own(event); last.focus() }
  } else if (!inside) {
    own(event); first.focus()
  } else if (active === last) {
    own(event); first.focus()
  }
}

// The controller asks the host to show a kind or hide the card.
function show(next: DialogKind | null) {
  const valid = next !== null && !dialogState.settlementOpen ? next : null
  if (valid === null && shown.value === null) return
  if (valid) dialogOpen.value++
  shown.value = valid
  if (valid === null) {
    const active = document.activeElement
    if (card.value !== null && active === card.value && active instanceof HTMLElement) active.blur()
    return
  }
  nextTick(() => {
    const target = card.value
    if (shown.value !== valid || !target) { return }
    target.focus({ preventScroll: true })
  })
}

let stopHost: (() => void) | null = null
let stopFocus: (() => void) | null = null
function onCardClick(event: MouseEvent) {
  const target = card.value
  if (target !== null && event.target === target) target.focus({ preventScroll: true })
}
// The backdrop is the #modal wrapper itself. Only a click whose target is that
// element (outside the card) asks the controller to close; discard stays open.
function onBackdropClick(event: MouseEvent) {
  if (event.target !== modalEl.value || kind.value === null) return
  requestCloseDialog('backdrop')
}
onMounted(() => {
  stopHost = attachDialogHost({
    show,
    beforeOpen() {
      // Only the opener that started this Vue dialog session is kept: switching
      // between Vue kinds or restoring focus must not replace it with the card.
      if (shown.value === null) opener = document.activeElement
    },
  })
  stopFocus = connectFocusFallback(restoreFocus)
  document.addEventListener('keydown', onKeydown, true)
})
onUnmounted(() => {
  document.removeEventListener('keydown', onKeydown, true)
  stopHost?.()
  stopFocus?.()
  stopHost = null
  stopFocus = null
  shown.value = null
  opener = null
})
</script>

<template>
  <div id="modal" ref="modalEl" :hidden="kind === null" @click="onBackdropClick">
    <div :hidden="kind === null" :data-v-show="String(kind !== null)" id="modalCard" data-vue-owned class="modal-card" role="dialog" aria-modal="true"
      :aria-label="kind ? labels[kind] : '游戏操作'" tabindex="-1" ref="card" @click="onCardClick">
      <TradeComposer v-if="kind === 'trade'" :key="dialogOpen" />
      <DevelopmentCardsDialog v-else-if="kind === 'cards'" :key="dialogOpen" />
      <YearOfPlentyDialog v-else-if="kind === 'year'" :key="dialogOpen" />
      <MonopolyDialog v-else-if="kind === 'mono'" :key="dialogOpen" />
      <DiscardDialog v-else-if="kind === 'discard'" :key="dialogOpen" />
      <StealDialog v-else-if="kind === 'steal'" :key="dialogOpen" />
      <HelpDialog v-else-if="kind === 'help'" :key="dialogOpen" />
    </div>
  </div>
</template>
