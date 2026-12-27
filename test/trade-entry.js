// Bundle the controller and the same canonical snapshot in one module graph.
export * from '../frontend/state/game'
export * from '../frontend/state/trade'
export * from '../frontend/state/dialogs'
export * from '../frontend/state/actions'
import { installDialogBridge } from '../frontend/bridge/legacy'
import { attachDialogHost } from '../frontend/state/dialogs'
// Minimal stand-in for the mounted Vue host: the offer tests drive forced-dialog
// priority (an active discard/steal must keep proposals closed) through the
// real classic dialog bridge without a DOM. The attached host is shared and
// never detached, matching the single always-mounted DialogHost of the page.
let hostReady = false
export function attachForcedHost() {
  const bridge = window.katanDialogs ?? installDialogBridge()
  if (!hostReady) {
    hostReady = true
    attachDialogHost({ show() {} })
  }
  return bridge
}
