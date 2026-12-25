import type { BotProgress, GameAction, GameSnapshot } from './game'

export type Mode = 'multiplayer' | 'ai-only'
export type MapSize = 'small' | 'medium' | 'large' | 'epic' | 'twin'
export type StartBonus = 'none' | 'random1' | 'random2'

export interface RoomSettings {
  mapSize: MapSize
  targetVP: number
  startBonus: StartBonus
  actionSeconds?: number
  withBots: boolean
  botCount: number
  botDifficulty: string
}

export interface RoomListing {
  code: string
  mode: Mode
  locked: boolean
  players: number
  humans: number
  bots?: number
  maxPlayers: number
  spectators: number
  status: 'waiting' | 'playing' | 'finished'
  canJoin?: boolean
  settings: RoomSettings
}

export interface Seat {
  seatId: string
  name: string
  kind: 'human' | 'bot'
  difficulty: string | null
  isHost: boolean
  connected: boolean
}

export interface PublicRoom {
  code: string
  mode: Mode
  settings: RoomSettings
  locked: boolean
  started: boolean
  rosterVersion?: number
  isHost: boolean
  viewerKind: 'human' | 'spectator'
  viewerSeatId?: string
  spectatorCount: number
  players: Seat[]
}

export interface BotProfile {
  id: string
  label: string
  description: string
}

export interface BotCatalog {
  defaultDifficulty: string
  profiles: BotProfile[]
}

type SettingsChange = Partial<RoomSettings> & {
  password?: string
}

export type LobbyCommand =
  | { type: 'settings'; settings: SettingsChange }
  | { type: 'addBot'; difficulty: string }
  | { type: 'updateBot'; seatId: string; difficulty: string }
  | { type: 'removeBot'; seatId: string }
  | { type: 'setRole'; role: 'player' | 'spectator' }
  | { type: 'start'; bots?: { type?: string; name?: string; difficulty?: string }[] }
  | { type: 'rename'; name: string }
  | { type: 'leaveRoom' }

export type ClientMessage =
  | LobbyCommand
  | { type: 'restart' | 'endGame' }
  | { type: 'action'; action: GameAction }

export type ServerMessage =
  | { type: 'created'; code: string }
  | { type: 'me'; token: string; spectator?: boolean }
  | { type: 'joined'; code: string; room: PublicRoom }
  | { type: 'room'; room: PublicRoom }
  | { type: 'left'; reason?: string }
  | { type: 'state'; state: GameSnapshot }
  | ({ type: 'bot-progress' } & BotProgress)
  | { type: 'error'; msg: string }

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'rejected'

export interface GameAdapter {
  create(nickname: string, mode: Mode): void
  join(nickname: string, code: string, password: string, watch: boolean): void
  canResume(code: string): boolean
  send(command: ClientMessage): boolean
  copyLink(): void
  toast(message: string): void
}

export interface LobbyAdapter {
  focusPassword(): void
  catalogReady: Promise<boolean>
  profile(id: string | null): BotProfile | undefined
  mapNames: Record<MapSize, string>
}

declare global {
  interface Window {
    katanGame: GameAdapter
    katanLobby: LobbyAdapter
    quickJoin(code: string, locked: boolean, watching?: boolean): void
  }
}
