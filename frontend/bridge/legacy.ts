import {
  arriveProduction, beginProduction, botProgress, clearBotProgress, clearProduction, displayOwnRes,
  displayTotal, notifySnapshot, playerColor, room, setConnection, setRoom, setSnapshot, snapshot, updateBotProgress,
} from '../state/game'
import { createSession } from '../transport/session'
import type { GameSnapshot } from '../types/game'
import type { ClientMessage, PublicRoom, ServerMessage } from '../types/protocol'

interface Presentation {
  beforeSnapshot(previous: GameSnapshot | null, next: GameSnapshot): void
  afterSnapshot(previous: GameSnapshot | null, next: GameSnapshot): void
  resetGame(): void
  openCards(): void
  closeModal(): void
  showRoom(next: PublicRoom): void
  renderBotProgress(): void
  connectionStatus(label: string, offline: boolean): void
  disconnected(): void
  error(message: string): void
  toast(message: string): void
  copyLink(): void
}

declare global {
  interface Window {
    katanPresentation: Presentation
    send(command: ClientMessage): boolean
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
      // Robber interpolation reads the old board, then dice and production
      // animations read the new board. Publish exactly once between the two.
      const previous = snapshot.value
      view.beforeSnapshot(previous, message.state)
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
