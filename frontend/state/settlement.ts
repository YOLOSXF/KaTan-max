import { computed, nextTick, reactive, watch } from 'vue'
import { sendCommand } from '../bridge/legacy'
import { room, snapshot } from './game'

// The shared host check + restart send + pending truth for every restart entry
// (the settlement sheet and the footer action bar). There is one `restartPending`
// flag in the same waiting period: both entries disable together, at most one
// {type:'restart'} reaches the connection, and only a failed send, an
// operation error, a disconnect, a new game or a return to the waiting room
// clears it again. Closing the settlement overlay does NOT clear it.

export const settlement = reactive({
  open: false,
  shownGameId: null as string | null,
  expandedPlayer: null as number | null,
  restartPending: false,
})

// Champion and shared ranks come from the server, including when the winner
// is not the player with the highest raw score.
export const finalGame = computed(() => {
  const state = snapshot.value
  const ranking = state?.result?.ranking
  if (!state || state.phase !== 'over' || state.winner == null || !Array.isArray(ranking)
    || ranking.length !== state.players.length || ranking[0]?.player !== state.winner) return null
  const champion = state.players[state.winner]
  if (!champion) return null
  return { state, ranking, champion, winningScore: ranking[0].vp }
})

export function openResultScreen() {
  if (!finalGame.value || settlement.open) return
  // Settlement is the top layer. It yields the dialog layer through the
  // controller (DialogHost hides #modal/#modalCard); the controller refuses
  // every dialog open while settlement is open.
  window.katanDialogs?.dismissForSettlement()
  settlement.open = true
  settlement.expandedPlayer = null
  const root = document.getElementById('result')!
  root.classList.add('is-open')
  root.hidden = false
  // Settlement is the sole owner of game.inert: it is set here and only
  // cleared by hideResultScreen below. Closing a normal dialog never runs this.
  document.getElementById('game')!.inert = true
  requestAnimationFrame(() => {
    if (settlement.open) document.getElementById('resultSheet')?.focus({ preventScroll: true })
  })
}

/** The visible restart entry that currently holds restart focus (settlement first). */
function visibleRestartEntry(): HTMLElement | null {
  const candidates = settlement.open
    ? ['resultRestart', 'resultOpenBtn']
    : ['resultOpenBtn', 'resultRestart']
  for (const id of candidates) {
    const node = document.getElementById(id)
    if (node instanceof HTMLElement && node.isConnected && node.getClientRects().length > 0
      && getComputedStyle(node).visibility !== 'hidden') return node
  }
  return null
}

export function hideResultScreen(restoreFocus = true) {
  const wasOpen = settlement.open
  if (typeof document === 'undefined') {
    settlement.open = false
    settlement.expandedPlayer = null
    if (!restoreFocus) settlement.restartPending = false
    return
  }
  const resultRoot = document.getElementById('result')
  const focusWasInResult = wasOpen && typeof Element !== 'undefined' && document.activeElement instanceof Element
    && !!resultRoot?.contains(document.activeElement)
  settlement.open = false
  settlement.expandedPlayer = null
  // A pending restart belongs to the waiting period, not to this overlay: only
  // hideResultScreen(false) (new game, return to the waiting room) clears it.
  if (!restoreFocus && settlement.restartPending) settlement.restartPending = false
  const root = resultRoot!
  root.classList.remove('is-open')
  root.hidden = true
  document.getElementById('game')!.inert = false
  window.katanDialogs?.settlementClosed()
  if (restoreFocus && focusWasInResult) {
    requestAnimationFrame(() => {
      if (settlement.open) return
      const entry = visibleRestartEntry()
      if (entry) entry.focus({ preventScroll: true })
      else if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) document.activeElement.blur()
    })
  } else if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) {
    document.activeElement.blur()
  }
}

function syncResult() {
  const game = finalGame.value
  if (!game) {
    if (settlement.open) hideResultScreen(false)
    if (snapshot.value?.winner == null) settlement.shownGameId = null
    return
  }
  if (settlement.shownGameId === game.state.id) return
  settlement.shownGameId = game.state.id
  settlement.restartPending = false
  settlement.expandedPlayer = null
  openResultScreen()
}

export function toggleResultRow(player: number) {
  settlement.expandedPlayer = settlement.expandedPlayer === player ? null : player
}

// Settlement is the top layer while it is open: Tab stays inside its own controls
// and Escape closes it (returning focus through hideResultScreen). Attached to the
// #result root element by SettlementView.vue, so it only sees keys pressed while
// focus is in or below the settlement sheet.
export function onSettlementKeydown(event: KeyboardEvent) {
  if (!settlement.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    hideResultScreen()
  } else if (event.key === 'Tab') {
    const root = document.getElementById('result')
    if (!root) return
    const nodes = [...root.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')]
      .filter(node => node.getClientRects().length > 0)
    const active = document.activeElement
    const first = nodes[0], last = nodes[nodes.length - 1]
    if (!root.contains(active) || active?.id === 'resultSheet' || active === (event.shiftKey ? first : last)) {
      event.preventDefault()
      event.stopPropagation()
      const target = event.shiftKey ? last : first
      target?.focus()
    }
  }
}

/**
 * The shared restart entry question: a finished game with a final result, a
 * host seat and no restart already pending in this waiting period. Returns the
 * block reason ('' when `requestRestart` would send).
 */
export function restartBlockReason(): string {
  if (!finalGame.value) return '本局结算尚未生成'
  if (!room.value?.isHost) return '只有房主可以开始下一局'
  if (settlement.restartPending) return '正在开始下一局，请稍候'
  return ''
}

function setRestartPending(pending: boolean) {
  const was = settlement.restartPending
  settlement.restartPending = pending
  if (was === pending) return
  // Keep restart focus on the visible restart entry of the current layer: the
  // settlement button while the sheet is open, otherwise the footer entry.
  nextTick(() => {
    if (typeof document === 'undefined') return
    const entry = visibleRestartEntry()
    if (!entry) return
    const active = document.activeElement
    if (active === entry) return
    const withinEntries = typeof HTMLElement !== 'undefined' && active instanceof HTMLElement
      && (active.id === 'resultRestart' || active.id === 'resultOpenBtn')
    if (withinEntries) entry.focus({ preventScroll: true })
  })
}

/**
 * Send the room-level restart once for the shared waiting period. Used by the
 * settlement sheet ("再来一局 →") and the footer action bar alike.
 */
export function requestRestart(): boolean {
  if (restartBlockReason()) return false
  if (!sendCommand({ type: 'restart' })) return false
  setRestartPending(true)
  // The activation may come from a disabled-looking (aria-disabled) button:
  // give the visible entry of this layer the focus back once pending, so the
  // disabled explanation and a failed/disconnected retry stay where the user
  // acted. (Only when focus is on the entry that was just activated.)
  nextTick(() => {
    if (typeof document === 'undefined' || settlement.restartPending !== true) return
    const entry = visibleRestartEntry()
    if (!entry) return
    if (document.activeElement === entry) return
    if (document.activeElement === null || document.activeElement === document.body || document.activeElement?.id === 'resultSheet') {
      entry.focus({ preventScroll: true })
    }
  })
  return true
}

export function restartFromResult() {
  return requestRestart()
}

/** Operation error or disconnect: the failed restart becomes retryable again. */
export function restartFailed() {
  if (settlement.restartPending) setRestartPending(false)
}

/** Return to the waiting room / a new game: clear restart pending and the shown result. */
export function resetSettlement() {
  if (settlement.open || settlement.shownGameId !== null) hideResultScreen(false)
  settlement.shownGameId = null
  if (settlement.restartPending) setRestartPending(false)
}

// Losing the host seat (role change, seat hand-over) ends a pending wait so the
// new role sees the screen's non-host state; a new game ends it in syncResult.
watch(() => room.value?.isHost, host => {
  if (!host && settlement.restartPending) setRestartPending(false)
})
watch(() => snapshot.value?.id, (id, previous) => {
  if (previous !== undefined && id !== previous && settlement.restartPending) setRestartPending(false)
})

// The settlement UI is Vue (SettlementView.vue): its toggle, restart and close
// handlers call the exported functions directly. reset/error/disconnect call
// resetSettlement/restartFailed through window.katanSettlement; the action-bar
// "查看本局结算" button is a Vue event in ActionBar.vue that calls
// openResultScreen() directly. The classic page keeps no settlement writer.
export function installSettlementBridge() {
  Object.assign(window, {
    katanSettlement: {
      hasFinalResult: () => !!finalGame.value,
      sync: syncResult,
      reset: resetSettlement,
      restartFailed,
    },
    openResultScreen,
    onSettlementKeydown,
  })
}
