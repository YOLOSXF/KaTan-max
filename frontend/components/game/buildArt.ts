// 底部建设选项的水彩成本卡：icon 用于按钮，card 用于悬停/长按预览（与原经典页面一致）。
export const BUILD_ART = {
  road: { icon: '/assets/ui/build-road-icon.webp', card: '/assets/ui/build-road.webp', alt: '道路建造成本：木材 1、砖块 1' },
  settlement: { icon: '/assets/ui/build-settlement-icon.webp', card: '/assets/ui/build-settlement.webp', alt: '村庄建造成本：木材 1、砖块 1、羊毛 1、小麦 1' },
  city: { icon: '/assets/ui/build-city-icon.webp', card: '/assets/ui/build-city.webp', alt: '城市建造成本：小麦 2、矿石 3' },
  buyDev: { icon: '/assets/ui/build-dev-icon.webp', card: '/assets/ui/build-dev.webp', alt: '发展卡建造成本：羊毛 1、小麦 1、矿石 1' },
} as const

export type BuildArtKey = keyof typeof BUILD_ART
export const buildArt: Record<BuildArtKey, { icon: string; card: string; alt: string }> = BUILD_ART
