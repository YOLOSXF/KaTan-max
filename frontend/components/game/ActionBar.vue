<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch, watchEffect } from 'vue'
import { availability } from '../../state/actionAvailability'
import type { Availability, BarAction } from '../../state/actionAvailability'
import { playerColor, room, snapshot } from '../../state/game'
import { actionBarView, buildCostLabel, createActionBarController, type BuildKind } from '../../state/gameView'
import { buildArt } from './buildArt'
import { finalGame, openResultScreen, requestRestart, restartBlockReason, restartFailed, settlement } from '../../state/settlement'
import { boardSelection } from '../../state/boardSelection'
import { openDialog } from '../../state/dialogs'
import { submitGameAction } from '../../bridge/actions'
import BuildButton from './BuildButton.vue'
import BuildPreview from './BuildPreview.vue'
import { bindDockHover } from './dockHover'
import {
  buildPreview, disposeBuildPreviewController, installBuildPreviewController, markActionBarMounted,
  PREVIEW_MOVE_THRESHOLD_PX, type PreviewShowReason,
} from './buildPreview'

// Vue owns the footer actions. It is mounted on the existing footer#actionbar
// element (Vue replaces the host's inner content only; the host keeps its id
// and class) and renders the same four branches as the classic bar: over,
// setup, spectator and the normal turn. Every action button uses Vue events;
// blocked actions stay focusable (aria-disabled + data-disabled-reason + title)
// and one activation shows exactly one toast through the availability table.
const ICONS: Record<string, string> = {
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1"/><circle cx="16" cy="8" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="8" cy="16" r="1"/><circle cx="16" cy="16" r="1"/>',
  trade: '<path d="M3 7h17l-4-4m5 14H4l4 4M20 7l-4 4M4 17l4-4"/>',
  end: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
}
const BUILD_KINDS: BuildKind[] = ['road', 'settlement', 'city']
const BAR_ACTIONS: BarAction[] = ['roll', 'road', 'settlement', 'city', 'buyDev', 'trade', 'endTurn']

const controller = createActionBarController({
  submit: action => submitGameAction(action),
  toggle: mode => { boardSelection.toggle(mode) },
  // The trade entry opens the existing typed dialog controller directly.
  openTrade: () => { openDialog('trade') },
})

const availabilityOf = (action: BarAction): Availability => availability(snapshot.value, action)

const view = computed(() => actionBarView({
  snapshot: snapshot.value,
  room: room.value ?? null,
  finalResult: !!finalGame.value,
  restartPending: settlement.restartPending,
  activeMode: boardSelection.mode,
  availability: availabilityOf,
}))
// The single availability table of the normal branch: the template reads the
// same rows the click handler re-reads (from the latest snapshot) on activation.
const table = computed(() => view.value.availability)
const reasons = computed(() => {
  const rows = {} as Record<BarAction, string>
  for (const action of BAR_ACTIONS) {
    const result = table.value[action]
    rows[action] = result && !result.enabled ? result.reason : ''
  }
  return rows
})
const setupText = computed(() => view.value.ownSetup
  ? (view.value.setupKind === 'settlement' ? '选择高亮交点，安放你的村庄' : '选择相连的高亮道路，开启你的路网')
  : `等待 ${view.value.activeName ?? ''} 完成摆放`)
const spectatorText = computed(() => `正在观战 · ${view.value.spectatorMode === 'ai-only' ? 'AI 会自动掷骰、交易与建造' : '等待各位开拓者行动'}`)
const rollCost = computed(() => view.value.rolled && view.value.dice ? `${view.value.dice.a} + ${view.value.dice.b}` : '开始你的回合')
const restartDisabledReason = computed(() => view.value.restartPending ? '正在开始下一局，请稍候' : '')

function activate(action: BarAction) {
  const blocked = controller.activate(action, availabilityOf)
  if (blocked) window.katanPresentation.toast(blocked)
}
function restart() {
  if (restartBlockReason()) return
  if (!requestRestart()) restartFailed()
}
function openResult() { openResultScreen() }
function playerNameColor(color: string) { return playerColor(color) }

// ---- build preview interaction (hover / focus-visible / touch long-press) ----
const preview = installBuildPreviewController()
let dockDispose: (() => void) | null = null
let press: { key: string; kind: BuildKind; cost: string; x: number; y: number; pointerId: number } | null = null

function buildButton(event: Event | null): HTMLElement | null {
  const target = event?.target
  if (!(target instanceof Element)) return null
  return target.closest<HTMLElement>('#actionbar .build-btn')
}
function buttonKey(btn: HTMLElement): string { return btn.dataset.build ?? '' }
function showFor(btn: HTMLElement, reason: PreviewShowReason) {
  const kind = buttonKey(btn) as BuildKind
  if (!(kind in buildArt)) return
  const cost = btn.querySelector('.cost')?.textContent?.trim() ?? ''
  if (reason === 'longpress') preview.startPress(kind, cost, kind)
  else preview.queueHover(kind, cost)
}
function onPointerOver(event: PointerEvent) {
  // A mouse pointer event is already an explicit hover intent (hybrid devices
  // can report hover:none even with a real mouse attached).
  if (event.pointerType !== 'mouse') return
  const btn = buildButton(event)
  if (!btn || btn.contains(event.relatedTarget as Node | null)) return
  showFor(btn, 'hover')
}
function onPointerOut(event: PointerEvent) {
  const btn = buildButton(event)
  if (!btn || btn.contains(event.relatedTarget as Node | null)) return
  if (press?.key !== buttonKey(btn)) preview.leave()
}
function onFocusIn(event: FocusEvent) {
  const btn = buildButton(event)
  if (btn && btn.matches(':focus-visible')) showFor(btn, 'focus')
}
function onFocusOut(event: FocusEvent) {
  const btn = buildButton(event)
  if (btn && buildPreview.visible) preview.leave()
}
function onPointerDown(event: PointerEvent) {
  const btn = buildButton(event)
  // A tap elsewhere dismisses a touch preview (mouse hover is handled by out).
  if (buildPreview.visible && event.pointerType !== 'mouse') preview.leave()
  if (!btn || event.pointerType === 'mouse') return
  const kind = buttonKey(btn) as BuildKind
  if (!(kind in buildArt)) return
  const cost = btn.querySelector('.cost')?.textContent?.trim() ?? ''
  press = { key: kind, kind, cost, x: event.clientX, y: event.clientY, pointerId: event.pointerId }
  showFor(btn, 'longpress')
}
function onPointerMove(event: PointerEvent) {
  if (!press || event.pointerId !== press.pointerId) return
  const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y)
  if (distance > PREVIEW_MOVE_THRESHOLD_PX) {
    preview.pressMoved(distance)
    press = null
  }
}
function onPointerUp(event: PointerEvent) {
  if (!press || event.pointerId !== press.pointerId) return
  const key = press.key
  press = null
  preview.release(key)
}
function onPointerCancel() {
  // Cancels only a pending press/preview; a shown long press keeps its release
  // window (the classic behaviour).
  press = null
  preview.leave()
}
function onScroll() {
  // Scrolling cancels the pending press and hides the card. A shown touch long
  // press keeps its 700ms release window (so the release never activates the
  // button), and the card is hidden through the controller's touch claim.
  if (press) { press = null; preview.scrollAway() }
  else preview.scrollAway()
}
function onResize() {
  press = null
  preview.cancel()
}
function onEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') preview.hide()
}
function onContextMenu(event: MouseEvent) {
  if (buildButton(event)) event.preventDefault()
}
function onDocumentClick(event: MouseEvent) {
  const btn = buildButton(event)
  if (!btn) return
  if (preview.shouldSuppressClick(buttonKey(btn))) {
    event.preventDefault(); event.stopImmediatePropagation()
  }
}

// The cost-card preview never shows under the settlement sheet (which owns the
// top layer); opening it hides and cancels any pending preview.
watchEffect(() => { buildPreview.suspended = settlement.open })
watch(() => settlement.open, open => { if (open) { press = null; preview.cancel() } })
// A mode switch (the same button, another button or Escape) hides the cost card.
watch(() => boardSelection.mode, () => { press = null; preview.cancel() })
onMounted(() => {
  // bindDockHover is bound once, by the dock that owns the .abtn items (the
  // hand tray binds itself the same way) and disposed with this component.
  const dock = document.getElementById('actionbar')
  if (dock) {
    dockDispose = bindDockHover(dock, '.abtn')
    // Listen on the stable footer host itself: no extra layout wrapper is
    // inserted between the footer's flex/grid style and its action items.
    dock.addEventListener('pointerover', onPointerOver)
    dock.addEventListener('pointerout', onPointerOut)
    dock.addEventListener('focusin', onFocusIn)
    dock.addEventListener('focusout', onFocusOut)
    dock.addEventListener('pointerdown', onPointerDown)
  }
  document.addEventListener('pointermove', onPointerMove, { passive: true })
  document.addEventListener('pointerup', onPointerUp, { passive: true })
  document.addEventListener('pointercancel', onPointerCancel, { passive: true })
  document.addEventListener('click', onDocumentClick, true)
  document.addEventListener('contextmenu', onContextMenu)
  document.addEventListener('keydown', onEscape)
  window.addEventListener('scroll', onScroll, { passive: true, capture: true })
  window.addEventListener('resize', onResize)
  for (const art of Object.values(buildArt)) { const img = new Image(); img.src = art.card }
})
onBeforeUnmount(() => {
  markActionBarMounted(false)
  press = null
  disposeBuildPreviewController(preview)
  const dock = document.getElementById('actionbar')
  if (dock) {
    dock.removeEventListener('pointerover', onPointerOver)
    dock.removeEventListener('pointerout', onPointerOut)
    dock.removeEventListener('focusin', onFocusIn)
    dock.removeEventListener('focusout', onFocusOut)
    dock.removeEventListener('pointerdown', onPointerDown)
  }
  dockDispose?.()
  dockDispose = null
  document.removeEventListener('pointermove', onPointerMove)
  document.removeEventListener('pointerup', onPointerUp)
  document.removeEventListener('pointercancel', onPointerCancel)
  document.removeEventListener('click', onDocumentClick, true)
  document.removeEventListener('contextmenu', onContextMenu)
  document.removeEventListener('keydown', onEscape)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', onResize)
})
</script>
<template>
  <BuildPreview />
  <template v-if="view.branch === 'over'">
    <span class="waitmsg">本局冠军 <b v-if="view.winner" :style="{ color: playerNameColor(view.winner.color) }">{{ view.winner.name }}</b> · {{ view.winner?.vp }} 分</span>
    <button v-if="view.finalResult" id="resultOpenBtn" class="btn" type="button" @click="openResult">查看本局结算</button>
    <button v-if="view.host" class="btn primary" type="button"
      :aria-disabled="view.restartPending ? 'true' : 'false'" :data-disabled-reason="restartDisabledReason || undefined"
      :title="restartDisabledReason || undefined" @click="restart">{{ view.restartPending ? '正在开始…' : '再来一局 →' }}</button>
    <span v-else class="waitmsg">等待房主开始下一局</span>
  </template>
  <span v-else-if="view.branch === 'setup'" class="waitmsg">{{ setupText }}<div class="wait-secondary">先放村庄，再放道路 · 正序与倒序各一轮</div></span>
  <span v-else-if="view.branch === 'spectator'" class="waitmsg">{{ spectatorText }}<div class="wait-secondary">可查看玩家、骰子统计与岛上动态</div></span>
  <template v-else-if="view.branch === 'normal'">
    <span class="phase-step">{{ view.turnLabel }}<br>{{ view.stageLabel }}</span>
    <button class="btn primary abtn rollbtn" type="button" :aria-disabled="reasons.roll ? 'true' : 'false'"
      :data-disabled-reason="reasons.roll || undefined" :title="reasons.roll || undefined" @click="activate('roll')"><span class="action-name"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true" v-html="ICONS.dice" /><span>{{ view.rolled ? '已掷骰' : '掷骰子' }}</span></span><span class="cost">{{ rollCost }}</span></button>
    <BuildButton v-for="kind in BUILD_KINDS" :key="kind" :kind="kind" :label="kind === 'road' ? '道路' : kind === 'settlement' ? '村庄' : '城市'"
      :cost="buildCostLabel(kind, view.freeRoads)" :pressed="view.activeMode === kind" :pressable="true"
      :disabled-reason="reasons[kind] || ''" @activate="activate(kind)" />
    <BuildButton kind="buyDev" label="发展卡" :cost="buildCostLabel('buyDev', view.freeRoads)" :pressable="false"
      :disabled-reason="reasons.buyDev || ''" @activate="activate('buyDev')" />
    <button class="btn abtn trade-btn" type="button" :aria-disabled="reasons.trade ? 'true' : 'false'"
      :data-disabled-reason="reasons.trade || undefined" :title="reasons.trade || undefined" @click="activate('trade')"><span class="action-name"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true" v-html="ICONS.trade" />交易</span><span class="cost">玩家 / 银行</span></button>
    <button class="btn abtn end-btn" type="button" :aria-disabled="reasons.endTurn ? 'true' : 'false'"
      :data-disabled-reason="reasons.endTurn || undefined" :title="reasons.endTurn || undefined" @click="activate('endTurn')"><span class="action-name">结束回合 <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" v-html="ICONS.end" /></span><span class="cost">交给下一位</span></button>
  </template>
</template>
