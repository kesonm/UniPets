export type BlockId = 'directory' | 'offers' | 'partner'
export interface Lane {
  enabled: boolean
  autoplay: boolean
  interval: number
}
export interface HomeLayout {
  blocks: { id: BlockId; enabled: boolean }[]
  entries: { id: string; label: string; enabled: boolean }[]
  lanes: { deal: Lane; hot: Lane }
}
export const homeEntries: ReadonlyArray<{ id: string; label: string; page: string; params?: Record<string, string> }>
export const homeBlocks: Readonly<Record<BlockId, string>>
export function defaultHomeLayout(): HomeLayout
