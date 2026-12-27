// One module graph for the typed action gate and its stable bridge entry so
// Node tests can install the real gate and observe the bridge forwarding to it.
import { submitGameAction as viaBridge } from '../frontend/bridge/actions'
export * from '../frontend/state/actions'
export { viaBridge as submitViaBridge }
