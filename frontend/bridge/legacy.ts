import {
  arriveProduction, beginProduction, botProgress, clearBotProgress, clearProduction, displayOwnRes,
  displayTotal, notifySnapshot, playerColor, room, setConnection, setRoom, setSnapshot, snapshot, updateBotProgress,
} from '../state/game'
import { availability } from '../state/actionAvailability'
import type { Availability, BarAction } from '../state/actionAvailability'
import {
  dialogState, dismissDialogsForSettlement, openDialog, releaseSettlementDialogs, requestCloseDialog, resetDialogs, renderForced,
  suspendForced, syncDialogs, topKind, vueDialogOwnsTop,
} from '../state/dialogs'
import { actionTimerDisplay, displayServerNow, gameDurationDisplay, recordClockSnapshot } from '../state/clock'
import { createSession } from '../transport/session'
import { copyCurrentInviteLink } from '../share'
import {
  disconnected as actionsDisconnected, installActionGate, messageActions, releaseGameAction, resetActions, takeLocalRoll,
} from '../state/actions'
import type { GameAction, GameSnapshot } from '../types/game'
import type { ClientMessage, PublicRoom, ServerMessage } from '../types/protocol'
import type { DialogCloseReason, DialogKind, DialogState } from '../state/dialogs'

interface Presentation {
  beforeSnapshot(previous: GameSnapshot | null, next: GameSnapshot): void
  afterSnapshot(previous: GameSnapshot | null, next: GameSnapshot): void
  resetGame(): void
  showRoom(next: PublicRoom): void
  disconnected(): void
  error(message: string): void
  toast(message: string): void
  /** Focus a visible operation entry when a closing dialog's opener is no longer usable. */
  focusOperationEntry?(): void
  /** Current-session completion signal delivered before presentation hooks. */
  beforeActions?(kind: 'state' | 'error'): void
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
    /** Legacy compatibility forward installed by the classic game script; only forwards to the typed gate. */
    act(action: GameAction): boolean
    /** Classic game-layer hooks for the typed action gate (classic script owns local-roll legality). */
    katanActions: {
      release(): void
      takeLocalRoll(): boolean
      localRoll(armed: boolean): void
    }
    send(command: ClientMessage): boolean
    katanDialogs: DialogWindowBridge
    katanSettlement: {
      hasFinalResult(): boolean
      sync(): void
      reset(): void
      restartFailed(): void
    }
    openResultScreen(): void
  }
}

// Resolve at call time so both Vue actions and the retained inline handlers use
// the same classic send facade during migration.
export function sendCommand(command: ClientMessage) {
  return window.send(command)
}

function showRoom(next: PublicRoom) {
  if (!next.started) {
    // Back in the waiting room: clear any pending action without replaying it.
    resetActions()
    if (snapshot.value) {
      window.katanPresentation.resetGame()
      setSnapshot(null)
    }
  }
  setRoom(next)
  window.katanPresentation.showRoom(next)
}

function onMessage(message: ServerMessage) {
  const view = window.katanPresentation
  // The current session's message reaches the action lifecycle first; bot
  // progress is not a completion signal and is skipped.
  if (message.type === 'state' || message.type === 'error') {
    view.beforeActions?.(message.type)
    messageActions(message)
  }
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
      // State only: BotProgress.vue subscribes to the botProgress ref directly.
      updateBotProgress(message)
      break
    case 'error':
      view.error(message.msg)
      if (/密码/.test(message.msg)) window.katanLobby.focusPassword()
      break
  }
}

export function installLegacyBridge() {
  const session = createSession({
    onMessage,
    // The reactive connection ref is the single source; GameHeader renders the
    // label/offline class from it. No classic presentation writer remains.
    onConnection(status) {
      setConnection(status)
    },
    onDisconnect() {
      clearBotProgress()
      // Release the pending action and the armed roll before presentation clears motion.
      actionsDisconnected()
      window.katanPresentation.disconnected()
    },
    onNotice: message => window.katanPresentation.toast(message),
  })

  // Only the two historical assignment points forward writes. All other
  // compatibility properties read the same session or shallow Vue refs.
  // The classic fixtures still assign window.S / window.currentRoom directly.
  // Those plain assignments bypass Vue's reactivity, so bump a revision that a
  // small page-level watcher observes and re-notifies the shared refs; the Vue
  // subscribers then update like they did under the classic render() loop.
  const revision = bumpRevision
  Object.defineProperties(window, {
    S: { get: () => snapshot.value, set: next => { setSnapshot(next); revision() } },
    currentRoom: { get: () => room.value ?? null, set: next => { setRoom(next); revision() } },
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
      // Typed gate lifecycle hooks for the classic presentation: release the
      // pending action (error/disconnect/state) and consume the once-armed roll.
      releaseAction: () => releaseGameAction(),
      takeLocalRoll: () => takeLocalRoll(),
      actionTimerDisplay, displayServerNow, gameDurationDisplay,
      availability: (action: BarAction): Availability => availability(snapshot.value, action),
      beginProduction, arriveProduction, clearProduction, displayTotal, displayOwnRes,
    },
  })
  window.katanGame = {
    create: session.create,
    join: session.join,
    canResume: session.canResume,
    send: sendCommand,
    toast: message => window.katanPresentation.toast(message),
    copyLink: () => { void copyCurrentInviteLink() },
  }
  // One typed action gate for this session, installed here so it exists before
  // the classic scripts load and before resume. The real session.send delivers
  // the command; the classic game layer decides local-roll legality (the gate
  // only notifies an accepted roll). New code never calls window.act; the
  // legacy window.act forward installed by the classic script calls the typed
  // gate. Disposing (startup failure / app unmount) clears the pending state.
  actionGateDisposer = installActionGate(command => session.send(command) === true, () => {
    window.katanActions?.localRoll(true)
  })
  return session
}

let actionGateDisposer: (() => void) | undefined
let bumpRevision: () => void = () => {}
/** Register the classic-assignment notifier (started by main.ts). */
export function setRevisionNotifier(notify: () => void) { bumpRevision = notify }
/** Dispose the installed gate when the page tears down (startup failure / app unmount). */
export function disposeActionBridge() {
  actionGateDisposer?.()
  actionGateDisposer = undefined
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
