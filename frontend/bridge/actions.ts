import type { GameAction } from '../types/game'
import { submitGameAction as submitTyped } from '../state/actions'

// Stable typed game-action entry shared by Vue components and the classic
// action bar. It forwards to the ONE typed gate owned by state/actions.ts;
// there is no pending state here and no call-time lookup of the legacy
// `window.act` forward. A refused or failed submit stays false and is never
// retried or reported as success. A `true` result only means the gate accepted
// the action into the connection; it is not server confirmation.
export function submitGameAction(action: GameAction): boolean {
  return submitTyped(action)
}
