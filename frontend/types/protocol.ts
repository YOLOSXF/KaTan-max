// The lobby only receives the server's public projections. Game state and
// reconnect tokens stay inside the existing WebSocket controller.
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

type SettingsChange = Partial<Pick<RoomSettings, 'mapSize' | 'targetVP' | 'startBonus' | 'actionSeconds'>> & {
  password?: string
}

export type LobbyCommand =
  | { type: 'settings'; settings: SettingsChange }
  | { type: 'addBot'; difficulty: string }
  | { type: 'updateBot'; seatId: string; difficulty: string }
  | { type: 'removeBot'; seatId: string }
  | { type: 'setRole'; role: 'player' | 'spectator' }
  | { type: 'start' | 'leaveRoom' }

export interface GameAdapter {
  resume(): void
  create(nickname: string, mode: Mode): void
  join(nickname: string, code: string, password: string, watch: boolean): void
  canResume(code: string): boolean
  send(command: LobbyCommand): boolean
  copyLink(): void
  toast(message: string): void
}

export interface LobbyAdapter {
  showRoom(room: PublicRoom): void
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
