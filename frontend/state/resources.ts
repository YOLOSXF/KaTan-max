import type { Resource } from '../types/game'

export const resourceNames: Record<Resource, string> = { wood: '木材', brick: '砖块', sheep: '羊毛', wheat: '小麦', ore: '矿石' }
export const resources = Object.keys(resourceNames) as Resource[]
