import {
  arriveProduction, beginProduction, botProgress, clearBotProgress, clearProduction, displayOwnRes,
  displayTotal, notifySnapshot, playerColor, room, setConnection, setRoom, setSnapshot, snapshot, turnActionReason, updateBotProgress,
} from '../state/game'
import {
  dialogState, dismissDialogsForSettlement, openDialog, releaseSettlementDialogs, requestCloseDialog, resetDialogs, renderForced,
  suspendForced, syncDialogs, topKind, vueDialogOwnsTop,
} from '../state/dialogs'
import { actionTimerDisplay, displayServerNow, gameDurationDisplay, recordClockSnapshot } from '../state/clock'
import { createSession } from '../transport/session'
import type { GameAction, GameSnapshot } from '../types/game'
import type { ClientMessage, PublicRoom, ServerMessage } from '../types/protocol'
import type { DialogCloseReason, DialogKind, DialogState } from '../state/dialogs'

interface Presentation {
  beforeSnapshot(previous: GameSnapshot | null, next: GameSnapshot): void
  afterSnapshot(previous: GameSnapshot | null, next: GameSnapshot): void
  resetGame(): void
  showRoom(next: PublicRoom): void
  renderBotProgress(): void
  connectionStatus(label: string, offline: boolean): void
  disconnected(): void
  error(message: string): void
  toast(message: string): void
  copyLink(): void
  /** Focus a visible operation entry when a closing dialog's opener is no longer usable. */
  focusOperationEntry?(): void
}

/**
 * Compatibility bridge for the classic scripts and the existing browser and
 * Node regressions. Installing it never touches the DOM. Ownership is not
 * routed here any more: DialogHost.vue is the only ordinary-dialog renderer
 * and all classic openers call `open(kind)` -> typed controller -> host. There
 * are no classic card hooks, ownership claims or dual-card hand-offs.
 */
export interface DialogWindowBridge {
  /** Read-only controller state: open kinds and whether settlement suppresses dialogs. */
  readonly state: DialogState
  /** Kind currently shown on top, null when none or suppressed by settlement. */
  readonly vueKind: DialogKind | null
  /** True when the dialog layer owns the top layer (not settlement, mounted and open). */
  vueOwnsTop(): boolean
  /** Programmatic opener used by compatibility forwards and tests. */
  open(kind: DialogKind): boolean
  /** Request a user-initiated close of the top layer; refusal keeps it open. */
  close(reason: DialogCloseReason): boolean
  /** Controller reset (new game / room reset), idempotent. */
  reset(): void
  /** Release the Vue card when a settlement takes over. */
  dismissForSettlement(): void
  /** Settlement closed again. */
  settlementClosed(): void
  /** Reconcile server-mandated forced dialogs with the current snapshot. */
  renderForced(next: GameSnapshot): void
  suspendForced(): void
  sync(previous: GameSnapshot | null, next: GameSnapshot): void
}

declare global {
  interface Window {
    katanPresentation: Presentation
    /** Existing single action gate defined by the classic game script (resolved at call time). */
    act(action: GameAction): boolean
    send(command: ClientMessage): boolean
    katanDialogs: DialogWindowBridge
    katanSettlement: {
      hasFinalResult(): boolean
      sync(): void
      reset(): void
      restartFailed(): void
    }
    openResultScreen(): void
    /** Internal startup hook: the Vue header timer host used by the classic banner. */
    __katanTurnTimer?: { turnTimerHost(banner: Element | null): HTMLElement }
  }
}

// Resolve at call time so both Vue actions and the retained inline handlers use
// the same classic send facade during migration.
export function sendCommand(command: ClientMessage) {
  return window.send(command)
}

function showRoom(next: PublicRoom) {
  if (!next.started && snapshot.value) {
    window.katanPresentation.resetGame()
    setSnapshot(null)
  }
  setRoom(next)
  window.katanPresentation.showRoom(next)
}

function onMessage(message: ServerMessage) {
  const view = window.katanPresentation
  switch (message.type) {
    case 'joined':
    case 'room':
      showRoom(message.room)
      break
    case 'state': {
      const receivedAt = performance.now()
      // Robber interpolation reads the old board, then dice and production
      // animations read the new board. Publish exactly once between the two.
      const previous = snapshot.value
      /* sync runs in beforeSnapshot so the dialog controller reconciles before presentation */
      view.beforeSnapshot(previous, message.state)
      recordClockSnapshot(message.state, receivedAt)
      setSnapshot(message.state)
      view.afterSnapshot(previous, message.state)
      break
    }
    case 'bot-progress':
      updateBotProgress(message)
      view.renderBotProgress()
      break
    case 'error':
      view.error(message.msg)
      if (/密码/.test(message.msg)) window.katanLobby.focusPassword()
      break
  }
}

export function installLegacyBridge() {
  const labels = { connecting: '连接中', connected: '已连接', disconnected: '连接断开', rejected: '未连接' }
  const session = createSession({
    onMessage,
    onConnection(status) {
      setConnection(status)
      if (status !== 'idle') window.katanPresentation.connectionStatus(labels[status], status !== 'connected')
    },
    onDisconnect() {
      clearBotProgress()
      window.katanPresentation.disconnected()
    },
    onNotice: message => window.katanPresentation.toast(message),
  })

  // Only the two historical assignment points forward writes. All other
  // compatibility properties read the same session or shallow Vue refs.
  Object.defineProperties(window, {
    S: { get: () => snapshot.value, set: setSnapshot },
    currentRoom: { get: () => room.value ?? null, set: setRoom },
    roomCode: { get: () => room.value?.code ?? '' },
    watchRoom: { get: () => room.value?.viewerKind === 'spectator' || room.value?.mode === 'ai-only' },
    botProgress: { get: () => botProgress.value },
    ws: { get: () => session.socket },
    myToken: { get: () => session.token },
  })
  Object.assign(window, {
    showRoom,
    katanBridge: {
      send: session.send, notifySnapshot, playerColor,
      actionTimerDisplay, displayServerNow, gameDurationDisplay, turnActionReason,
      beginProduction, arriveProduction, clearProduction, displayTotal, displayOwnRes,
    },
  })
  window.katanGame = {
    create: session.create,
    join: session.join,
    canResume: session.canResume,
    send: sendCommand,
    toast: message => window.katanPresentation.toast(message),
    copyLink: () => window.katanPresentation.copyLink(),
  }
  return session
}

/**
 * Installed explicitly by main.ts BEFORE the classic scripts load (nothing
 * here reads the DOM). It only forwards to the typed dialog controller; the
 * mounted DialogHost registers itself with the controller (attachDialogHost)
 * and owns #modal, #modalCard, their visibility, backdrop click and listeners.
 */
export function installDialogBridge() {
  const bridge: DialogWindowBridge = {
    state: dialogState,
    get vueKind() { return bridgeViewKind() },
    vueOwnsTop: vueDialogOwnsTop,
    open: kind => openDialog(kind),
    close: reason => requestCloseDialog(reason),
    reset: resetDialogs,
    dismissForSettlement: () => dismissDialogsForSettlement(),
    settlementClosed: () => releaseSettlementDialogs(),
    sync: syncDialogs,
    renderForced, suspendForced,
  }
  Object.defineProperty(window, 'katanDialogs', { value: bridge, configurable: true, writable: true })
  return bridge
}

function bridgeViewKind(): DialogKind | null {
  const top = topKind()
  return top !== null && !dialogState.settlementOpen ? top : null
}
