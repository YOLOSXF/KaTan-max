import type { MapSize, StartBonus } from './protocol'

export type Resource = 'wood' | 'brick' | 'sheep' | 'wheat' | 'ore'
export type Resources = Record<Resource, number>
export type Development = 'knight' | 'vp' | 'road' | 'year' | 'mono'
type Bundle = Partial<Resources> | { res: Resource; n: number }

export type GameAction =
  | { type: 'placeSettlement' | 'buildSettlement' | 'buildCity'; vertex: string }
  | { type: 'placeRoad' | 'buildRoad'; edge: string }
  | { type: 'roll' | 'buyDev' | 'playKnight' | 'playRoad' | 'endTurn' }
  | { type: 'moveRobber'; hex: string }
  | { type: 'steal'; from: number }
  | { type: 'discard'; res: Partial<Resources> }
  | { type: 'playYear'; r1: Resource; r2: Resource }
  | { type: 'playMono'; res: Resource }
  | { type: 'bankTrade'; give: Resource; want: Resource }
  | { type: 'offerTrade'; give: Bundle; want: Bundle; targets?: number[] }
  | { type: 'acceptOffer' | 'rejectOffer' | 'cancelOffer' }

type PortType = '3' | `2:${Resource}`
interface Point { x: number; y: number }
export interface GameMap {
  hexes: (Point & { id: string; q: number; r: number; resource: Resource | 'desert'; number: number | null })[]
  vertices: (Point & { id: string; port: PortType | null; hexes: string[] })[]
  edges: { id: string; a: string; b: string; owner: string | null }[]
  ports: (Point & { a: string; b: string; hex: string; type: PortType })[]
  robber: string
}

interface PublicPlayer {
  id: string
  name: string
  kind: 'bot' | 'human'
  difficulty: string | null
  color: string
  total: number
  devCount: number
  knightsPlayed: number
  robberMoves: number
  settlements: number
  cities: number
  roads: number
  roadLength: number
  cityVerts: string[]
  settleVerts: string[]
  roadEdges: string[]
  vp: number
  current: boolean
  needDiscard: boolean
}

// serialize() supplies all three private fields only to the owning player.
export interface OwnPlayer extends PublicPlayer {
  res: Resources
  dev: Record<Development, number>
  ports: Record<Resource, 2 | 3 | 4>
}
export type Player = OwnPlayer | (PublicPlayer & { res: null; dev: null; ports: null })

export interface ProductionGrant { player: number; hexId: string; resource: Resource; amount: number }
export interface TradeOffer {
  from: number
  fromName: string
  fromColor: string
  give: Resources
  want: Resources
  targets: number[]
  rejected: number[]
}

export interface RankingEntry {
  player: number
  rank: number
  vp: number
  breakdown: { buildings: number; longestRoad: number; largestArmy: number; victoryPointCards: number }
  stats: {
    cities: number
    settlements: number
    roads: number
    longestRoadLength: number
    knightsPlayed: number
    robberMoves: number
  }
}
export interface GameResult { winner: number; ranking: RankingEntry[] }
export interface ActionTimer { actor: number; kind: 'turn' | 'setup' | 'offer' | 'discard'; deadline: number }
export type BotTool = 'inspectBuilds' | 'inspectResources' | 'evaluateTrade' | 'inspectRobber' | 'inspectHistory'
export type BotPhase = 'thinking' | 'continue' | 'repair' | 'review' | 'formatFallback' | 'tool'
export interface BotProgress {
  gameId: string
  actor: number
  runId: number
  phase: BotPhase | 'done'
  attempt?: number
  tool?: BotTool
}

export interface GameLogEntry {
  t: number
  seat: number | null
  color: string | null
  name: string
  text: string
  kind: 'event' | 'bot-thought' | 'bot-fallback'
  detail?: { tools: BotTool[] }
}

// Public history omits the discarded resources and the identity of stolen cards.
type PublicEvent = { seq: number; turn: number; actor: number } & (
  | { type: 'placeSettlement' | 'buildSettlement' | 'buildCity'; data: { vertex: string } }
  | { type: 'placeRoad' | 'buildRoad'; data: { edge: string } }
  | { type: 'roll'; data: { sum: number | null } }
  | { type: 'discard'; data: { count: number } }
  | { type: 'moveRobber'; data: { hex: string } }
  | { type: 'playYear'; data: { resources: [Resource, Resource] } }
  | { type: 'playMono'; data: { resource: Resource } }
  | { type: 'bankTrade'; data: { give: Resource; want: Resource; rate: number } }
  | { type: 'offerTrade'; data: { give: Resources; want: Resources; targets: number[] } }
  | { type: 'steal' | 'acceptOffer' | 'rejectOffer' | 'cancelOffer'; data: { from: number } }
  | { type: 'buyDev' | 'playKnight' | 'playRoad' | 'endTurn'; data: Record<string, never> }
)

type LegalActions =
  | { setup: string[]; kind: 'settlement' | 'road'; setupPlayer: number }
  | { road: string[]; city: string[]; settlement: string[]; dev: boolean; canPlayRoad: boolean;
      settlementSites: string[]; freeRoads?: number }

export interface GameSnapshot {
  id: string
  settings: { mapSize: MapSize; targetVP: number; startBonus: StartBonus; actionSeconds: number }
  phase: 'setup' | 'play' | 'over'
  turn: number
  winner: number | null
  result: GameResult | null
  startedAt: number
  endedAt: number | null
  serverNow: number
  timers: ActionTimer[]
  bank: Resources
  devPlayed: boolean
  map: GameMap
  players: Player[]
  viewer: number
  current: number
  rolled: boolean
  eventPending: boolean
  dice: { a: number; b: number; when: number } | null
  tally: Partial<Record<number, number>>
  deckLeft: number
  production: { when: number; roll: number; grants: ProductionGrant[] } | null
  offer: TradeOffer | null
  lastOffer: (TradeOffer & { acceptedBy: number | null; at: number }) | null
  longest: { holder: number | null; len: number; name: string | null }
  army: { holder: number | null; count: number; name: string | null }
  roadBuildLeft: number
  discardCount: number
  robberPending: boolean
  stealPending: boolean
  needMoveRobber: boolean
  stealFrom: number[]
  log: GameLogEntry[]
  history: PublicEvent[]
  cards: (Omit<Record<Development, number>, 'vp'> & { fresh: Development[] }) | null
  legal: LegalActions | null
}
