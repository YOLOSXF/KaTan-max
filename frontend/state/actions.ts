import type { GameAction } from '../types/game'
import type { ClientMessage } from '../types/protocol'

// The single typed action gate. One gate instance owns the one pending truth:
// submitting an action while pending is refused before it can reach the
// connection or start an animation. `pending` only means the action was handed
// to the connection; the protocol has no per-action acknowledgement id, so a
// true result is not server confirmation and nothing here retries or replays.
export interface ActionGate {
  readonly pending: boolean
  submit(action: GameAction): boolean
  release(): void
}

export function createActionGate(
  send: (command: ClientMessage) => boolean,
  onLocalRoll: () => void,
): ActionGate {
  let pending = false
  return {
    get pending() { return pending },
    submit(action: GameAction): boolean {
      if (pending) return false
      // Set before the send is attempted: a reentrant submit from inside the
      // connection layer is refused like any other duplicate.
      pending = true
      let sent: unknown
      try {
        sent = send({ type: 'action', action })
      } catch (error) {
        pending = false
        throw error
      }
      if (sent !== true) {
        pending = false
        return false
      }
      if (action?.type === 'roll') onLocalRoll()
      return true
    },
    release(): void {
      pending = false
    },
  }
}

// Lifecycle hooks injected by the startup layer (main.ts): release signals for
// the current session's messages, reset and disconnect, and the classic local
// dice-motion callback. This module never subscribes to the connection itself
// and never imports the startup or bridge modules.
export interface ActionLifecycle {
  onMessage?(message: { type: string }): void
  onDisconnect?(): void
}

let installed: ActionGate | null = null
let lifecycle: ActionLifecycle | null = null
let localRollArmed = false
// Ordering guard for the installed gate's local-roll notification. Each
// submission takes a token; a current-session completion signal (state, error,
// disconnect, reset, dispose) invalidates the token captured for the send that
// is in flight. If the send synchronously delivered such a signal, the
// trailing `onLocalRoll()` of that accepted roll is stale and ignored (the
// state already owns the motion); the next accepted roll takes a fresh token
// and works normally. This is ordering bookkeeping, not a second pending truth:
// the gate's own `pending` flag remains the only pending state.
let actionToken = 0

/**
 * Submit a player action through the unique installed gate. Returns false
 * when no gate is installed, when an action is already pending, or when the
 * connection refused the send. Never calls the legacy `window.act` forward.
 */
export function submitGameAction(action: GameAction): boolean {
  return installed?.submit(action) ?? false
}

/** Whether the installed gate currently waits for a completion signal. */
export function actionPending(): boolean {
  return installed?.pending ?? false
}

/** Release the installed gate (new state, operation error, disconnect, reset, dispose). */
export function releaseGameAction(): void {
  actionToken++
  installed?.release()
}

/** Install the unique gate. Replaces and releases any previous gate. */
export function installActionGate(
  send: (command: ClientMessage) => boolean,
  onLocalRoll: () => void,
): () => void {
  installed?.release()
  localRollArmed = false
  actionToken++
  let pendingToken = 0
  const gate = createActionGate(command => {
    // Capture the token for this send: a completion signal delivered
    // synchronously by send() bumps actionToken and makes the trailing roll
    // notification of this submission stale.
    pendingToken = actionToken
    return send(command)
  }, () => {
    if (pendingToken !== actionToken) return
    localRollArmed = true
    onLocalRoll()
  })
  installed = gate
  return () => {
    gate.release()
    if (installed === gate) installed = null
    localRollArmed = false
    actionToken++
  }
}

/**
 * Install the lifecycle adapter used by the startup bridge: it owns the
 * current session's hooks. Replacing it (or stopping the replaced handle) is
 * harmless; the latest installation is the only active one.
 */
export function connectActionLifecycle(hooks: ActionLifecycle): () => void {
  lifecycle = hooks
  return () => { if (lifecycle === hooks) lifecycle = null }
}

/**
 * Startup install/dispose pair used by main.ts: one gate + one lifecycle
 * adapter, disposed together on app unmount or startup failure.
 */
export function installActionBridge(
  send: (command: ClientMessage) => boolean,
  onLocalRoll: () => void,
  hooks: ActionLifecycle = {},
): () => void {
  const disposeGate = installActionGate(send, onLocalRoll)
  const disposeLifecycle = connectActionLifecycle(hooks)
  return () => {
    disposeLifecycle()
    disposeGate()
    localRollArmed = false
    actionToken++
  }
}

/** Deliver a current-session message to the lifecycle adapter. */
export function messageActions(message: { type: string }): void {
  switch (message.type) {
    case 'state':
    case 'error':
      releaseGameAction()
      localRollArmed = false
      lifecycle?.onMessage?.(message)
      break
    case 'bot-progress':
      // Not a completion signal: pending and the armed roll are untouched.
      break
    case 'room':
    case 'joined':
      // A room update is ordinary; reset-to-waiting is the app's own decision
      // and arrives through resetActions().
      lifecycle?.onMessage?.(message)
      break
    default:
      lifecycle?.onMessage?.(message)
  }
}

/** Operation reset to the waiting room: clear pending and any armed roll. */
export function resetActions(): void {
  releaseGameAction()
  localRollArmed = false
  lifecycle?.onMessage?.({ type: 'room' })
}

/** Current-session disconnect: release pending and the armed roll. */
export function disconnected(): void {
  localRollArmed = false
  releaseGameAction()
  lifecycle?.onDisconnect?.()
}

/** True while an accepted roll's optimistic motion has not been consumed. */
export function armedLocalRoll(): boolean {
  return localRollArmed
}

/** Take the armed local-roll notification exactly once. */
export function takeLocalRoll(): boolean {
  if (!localRollArmed) return false
  localRollArmed = false
  return true
}

/** Drop an armed roll without playing it (error, disconnect, reset, dispose). */
export function releaseLocalRoll(): void {
  localRollArmed = false
}
