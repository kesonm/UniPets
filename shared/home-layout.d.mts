export type BlockId = 'banners' | 'directory' | 'offers' | 'partner'
export interface Lane {
  enabled: boolean
  autoplay: boolean
  interval: number
}
export interface HomeBanner {
  id: string
  imageId: string
  title: string
  subtitle: string
  routeId: string
  enabled: boolean
}
export interface HomeAnnouncement {
  enabled: boolean
  text: string
  routeId: string
}
export interface HomeRoutePreset {
  id: string
  label: string
  summary: string
  page: string
  params?: Record<string, string>
}
export interface HomeLayout {
  blocks: { id: BlockId; enabled: boolean }[]
  entries: { id: string; label: string; enabled: boolean }[]
  lanes: { deal: Lane; hot: Lane }
  banners: HomeBanner[]
  announcement: HomeAnnouncement
}
export const homeEntries: ReadonlyArray<{ id: string; label: string; page: string; params?: Record<string, string> }>
export const homeRoutePresets: ReadonlyArray<HomeRoutePreset>
export const homeBlocks: Readonly<Record<BlockId, string>>
export function defaultHomeLayout(): HomeLayout
export function normalizeHomeLayout(raw: unknown): HomeLayout
