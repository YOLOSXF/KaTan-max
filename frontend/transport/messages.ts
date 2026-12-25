import type { ServerMessage } from '../types/protocol'

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const text = (value: unknown) => typeof value === 'string' && value.length > 0
const list = (value: unknown) => Array.isArray(value) && value.every(object)

// Check the wire envelope and the structures the UI dereferences immediately.
// Rules, legal actions and private hand projection remain server responsibilities.
function isMessage(value: unknown): value is ServerMessage {
  if (!object(value)) return false
  switch (value.type) {
    case 'created': return text(value.code)
    case 'me': return text(value.token) && (value.spectator === undefined || typeof value.spectator === 'boolean')
    case 'left': return value.reason === undefined || typeof value.reason === 'string'
    case 'error': return text(value.msg)
    case 'joined':
    case 'room': {
      const room = value.room
      return object(room) && text(room.code) && (value.type === 'room' || value.code === room.code)
        && typeof room.started === 'boolean' && object(room.settings) && list(room.players)
        && (room.viewerKind === 'human' || room.viewerKind === 'spectator')
    }
    case 'state': {
      const state = value.state
      if (!object(state) || !text(state.id) || !object(state.map) || !object(state.settings)
        || !Array.isArray(state.players) || !state.players.every(object)) return false
      const { players, viewer, current, map } = state
      return typeof current === 'number' && Number.isInteger(current) && !!players[current]
        && typeof viewer === 'number' && Number.isInteger(viewer) && (viewer === -1 || !!players[viewer])
        && (state.phase === 'play' || state.phase === 'over' || state.phase === 'setup')
        && list(map.hexes) && list(map.edges) && list(map.vertices) && list(map.ports)
        && object(state.bank) && object(state.tally) && list(state.log)
        && object(state.longest) && object(state.army)
        && (state.phase !== 'setup' || (object(state.legal) && Array.isArray(state.legal.setup)))
    }
    case 'bot-progress':
      return text(value.gameId) && Number.isInteger(value.actor) && Number.isInteger(value.runId)
        && typeof value.phase === 'string'
        && ['thinking', 'continue', 'repair', 'review', 'formatFallback', 'tool', 'done'].includes(value.phase)
        && (value.tool === undefined || (typeof value.tool === 'string'
          && ['inspectBuilds', 'inspectResources', 'evaluateTrade', 'inspectRobber', 'inspectHistory'].includes(value.tool)))
    default: return false
  }
}

export function parseMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== 'string') return null
  try {
    const value: unknown = JSON.parse(raw)
    return isMessage(value) ? value : null
  } catch {
    return null
  }
}
