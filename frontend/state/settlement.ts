import { computed, nextTick, reactive } from 'vue'
import { sendCommand } from '../bridge/legacy'
import { room, snapshot } from './game'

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
  if (!document.getElementById('modal')!.hidden) window.katanPresentation.closeModal()
  settlement.open = true
  settlement.expandedPlayer = null
  const root = document.getElementById('result')!
  root.classList.add('is-open')
  root.hidden = false
  document.getElementById('game')!.inert = true
  requestAnimationFrame(() => {
    if (settlement.open) document.getElementById('resultSheet')?.focus({ preventScroll: true })
  })
}

export function hideResultScreen(restoreFocus = true) {
  const wasOpen = settlement.open
  settlement.open = false
  settlement.expandedPlayer = null
  settlement.restartPending = false
  const root = document.getElementById('result')!
  root.classList.remove('is-open')
  root.hidden = true
  document.getElementById('game')!.inert = false
  if (restoreFocus && wasOpen) {
    requestAnimationFrame(() => {
      if (!settlement.open) document.getElementById('resultOpenBtn')?.focus({ preventScroll: true })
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

function handleKeydown(event: KeyboardEvent) {
  if (!settlement.open) return false
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    hideResultScreen()
  } else if (event.key === 'Tab') {
    const root = document.getElementById('result')!
    const nodes = [...root.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')]
      .filter(node => node.getClientRects().length > 0)
    const active = document.activeElement
    const first = nodes[0], last = nodes.at(-1)
    if (!root.contains(active) || active?.id === 'resultSheet' || active === (event.shiftKey ? first : last)) {
      event.preventDefault()
      event.stopImmediatePropagation()
      const target = event.shiftKey ? last : first
      target?.focus()
    }
  }
  return true
}

function setRestartPending(pending: boolean) {
  settlement.restartPending = pending
  nextTick(() => {
    if (settlement.open) document.getElementById('resultRestart')?.focus({ preventScroll: true })
  })
}

export function restartFromResult() {
  if (!finalGame.value || !room.value?.isHost || settlement.restartPending) return
  if (sendCommand({ type: 'restart' })) setRestartPending(true)
}

export function installSettlementBridge() {
  Object.assign(window, {
    katanSettlement: {
      hasFinalResult: () => !!finalGame.value,
      sync: syncResult,
      reset() {
        hideResultScreen(false)
        settlement.shownGameId = null
      },
      restartFailed() {
        if (settlement.restartPending) setRestartPending(false)
      },
      handleKeydown,
    },
    // The action bar is still classic. Older callers can request a Vue flush
    // after changing the room or expansion, without rendering another tree.
    openResultScreen, closeResultScreen: () => hideResultScreen(), toggleResultRow, restartFromResult,
    renderResultContent: () => nextTick(), syncResultExpansion: () => nextTick(),
  })
  Object.defineProperties(window, {
    resultShownGameId: {
      get: () => settlement.shownGameId,
      set: (id: string | null) => { settlement.shownGameId = id },
    },
    resultExpandedPlayer: {
      get: () => settlement.expandedPlayer,
      set: (player: number | null) => { settlement.expandedPlayer = player },
    },
  })
}
