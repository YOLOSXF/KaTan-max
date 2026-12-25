import { ref, shallowRef } from 'vue'
import type { BotCatalog, BotProfile, GameAdapter, MapSize, PublicRoom, RoomListing } from '../types/protocol'

export const game = shallowRef<GameAdapter>()
export const startupError = ref(false)
export const room = shallowRef<PublicRoom>()
export const rooms = shallowRef<RoomListing[]>([])
export const listStatus = ref<'loading' | 'ready' | 'error'>('loading')

let request = 0
export async function refreshRooms() {
  const current = ++request
  try {
    const res = await fetch('/api/rooms', { cache: 'no-store' })
    if (!res.ok) throw new Error()
    const data: RoomListing[] = await res.json()
    if (!Array.isArray(data) || data.some(item => !item?.settings)) throw new Error()
    if (current !== request) return
    rooms.value = data
    listStatus.value = 'ready'
  } catch {
    if (current === request) listStatus.value = 'error'
  }
}

export const mapNames: Record<MapSize, string> = {
  small: '小地图', medium: '中地图', large: '大地图', epic: '超大大陆', twin: '双岛地峡',
}
export const mapDescriptions: Record<MapSize, string> = {
  small: '19 块地形 · 9 座港口。紧凑的经典岛屿，适合 2–4 人。',
  medium: '30 块地形 · 11 座港口。纵向延展的海岸，适合 5–6 人。',
  large: '37 块地形 · 12 座港口。完整的大岛，适合 7–8 人。',
  epic: '61 块地形 · 18 座港口。广阔完整大陆，适合 6–8 人长局；手机可双指放大后建造。',
  twin: '73 块地形 · 20 座港口。两座大岛由中央地峡连通，可沿陆地修路争夺通道；适合 6–8 人。',
}

export const profiles = shallowRef<BotProfile[]>([
  { id: 'low', label: '低', description: '纯本地规则策略，不调用外部模型，速度最快。' },
  { id: 'medium', label: '中', description: '近期公开历史辅助的一次模型决策；失败时自动回退规则策略。' },
  { id: 'high', label: '高', description: '近期历史与短期目标；每步最多两次调用、一次只读查询或动作修正。' },
  { id: 'very-high', label: '极高', description: '详细局面与跨回合计划；每步最多三次调用、一次只读查询。' },
  { id: 'highest', label: '最高', description: '跨回合计划与公开历史；每步最多五次调用、两次只读查询和复核。' },
])
export const difficulty = ref('medium')
export const profile = (id: string | null) => profiles.value.find(item => item.id === id)

async function loadCatalog() {
  try {
    const res = await fetch('/api/bot-profiles')
    if (!res.ok) return false
    const catalog: BotCatalog = await res.json()
    if (!Array.isArray(catalog.profiles)
      || !catalog.profiles.every(item => typeof item?.id === 'string' && item.id.length > 0
        && typeof item.label === 'string' && typeof item.description === 'string')
      || !catalog.profiles.some(item => item.id === catalog.defaultDifficulty)) return false
    profiles.value = catalog.profiles
    if (!profile(difficulty.value)) difficulty.value = catalog.defaultDifficulty
    return true
  } catch {
    return false
  }
}

export const catalogReady = loadCatalog()
