// Bundle the board selection module with the shared canonical snapshot/state
// and the installable bridge adapter in one module graph.
export * from '../frontend/state/game'
export * from '../frontend/state/actions'
export * from '../frontend/state/boardSelection'
export { installBoardBridge } from '../frontend/bridge/board'
export { watch } from 'vue'
