import type { GameAction } from '../types/game'

// Typed game-action bridge shared by Vue components and the classic action bar.
// It only forwards to the EXISTING single gate `window.act` (defined by the
// classic game script) as resolved at call time. There is no pending state and
// no direct session send here: a refused or failed forward stays false and is
// never retried or reported as success. A `true` result only means the gate
// accepted the action into the connection; it is not server confirmation.
export function submitGameAction(action: GameAction): boolean {
  const gate = typeof window === 'undefined' ? undefined : (window as { act?: unknown }).act
  if (typeof gate !== 'function') return false
  const accepted: unknown = (gate as (value: GameAction) => unknown)(action)
  return accepted === true
}
