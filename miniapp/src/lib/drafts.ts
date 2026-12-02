import type { StoreDraftCounts, StoreDraftDetail, StoreDraftKind, StoreDraftSummary } from '../../../src/h5/types'
import { api, downloadDraftImage, downloadDraftSlotImage, go } from './client'
import { postPhotoLimitMb, readPhoto } from './photo'

export const draftKindOrder: readonly StoreDraftKind[] = ['product', 'service', 'job', 'post', 'story']

export const draftKindMeta: Record<
  StoreDraftKind,
  { label: string; shortLabel: string; tone: string; icon: string }
> = {
  product: { label: '商品草稿', shortLabel: '商品', tone: 'gold', icon: 'entry-shop' },
  service: { label: '服务帖草稿', shortLabel: '服务', tone: 'cyan', icon: 'entry-services' },
  job: { label: '招聘草稿', shortLabel: '招聘', tone: 'violet', icon: 'entry-jobs' },
  post: { label: '门店动态草稿', shortLabel: '动态', tone: 'pink', icon: 'entry-friends' },
  story: { label: '宠物创作草稿', shortLabel: '创作', tone: 'blue', icon: 'entry-stories' },
}

export function emptyDraftCounts(): StoreDraftCounts {
  return { all: 0, product: 0, service: 0, job: 0, post: 0, story: 0 }
}

export async function listStoreDrafts(storeId: string, kind?: StoreDraftKind) {
  const query = `?storeId=${encodeURIComponent(storeId)}${kind ? '&kind=' + encodeURIComponent(kind) : ''}`
  return api<{ items: StoreDraftSummary[]; counts: StoreDraftCounts }>('/h5/catalog/store-drafts' + query)
}

export async function getStoreDraft(draftId: string) {
  const { draft } = await api<{ draft: StoreDraftDetail }>('/h5/catalog/store-drafts/' + encodeURIComponent(draftId))
  return draft
}

export async function restoreDraftImages(draftId: string, imageCount: number): Promise<string[]> {
  if (!imageCount || imageCount <= 0) return []
  const positions = Array.from({ length: Math.min(3, imageCount) }, (_, idx) => idx + 1)
  const results = await Promise.all(
    positions.map(pos => downloadDraftImage(draftId, pos).catch(() => '')),
  )
  return results.filter(Boolean)
}

export async function restoreDraftSlotImages(
  draftId: string,
  slot: 'main' | 'detail',
  imageCount: number,
): Promise<string[]> {
  if (!imageCount || imageCount <= 0) return []
  const max = slot === 'main' ? 5 : 10
  const positions = Array.from({ length: Math.min(max, imageCount) }, (_, idx) => idx + 1)
  const results = await Promise.all(
    positions.map(pos => downloadDraftSlotImage(draftId, slot, pos).catch(() => '')),
  )
  return results.filter(Boolean)
}

export async function syncDraftSlotImages(
  draftId: string,
  slot: 'main' | 'detail',
  photoPaths: string[],
) {
  const max = slot === 'main' ? 5 : 10
  const list = photoPaths.slice(0, max)
  for (let i = 0; i < list.length; i += 3) {
    const chunk = list.slice(i, i + 3)
    await Promise.all(
      chunk.map(async (path, offset) => {
        const position = i + offset + 1
        const image = await readPhoto(path, postPhotoLimitMb)
        await api(
          `/h5/catalog/store-drafts/${encodeURIComponent(draftId)}/images/${slot}/${position}`,
          'PUT',
          { image },
          35000,
        )
      }),
    )
  }
  await api(
    `/h5/catalog/store-drafts/${encodeURIComponent(draftId)}/images/${slot}?fromPosition=${list.length + 1}`,
    'DELETE',
  )
}

export async function restoreDraftSkuImages(
  draftId: string,
  skuFlags: boolean[],
): Promise<string[]> {
  const results = await Promise.all(
    skuFlags.slice(0, 20).map((hasImg, idx) =>
      hasImg ? downloadDraftSlotImage(draftId, 'sku', idx + 1).catch(() => '') : Promise.resolve(''),
    ),
  )
  return results
}

export async function syncDraftSkuImages(draftId: string, skuImagePaths: string[]) {
  const list = skuImagePaths.slice(0, 20)
  for (let i = 0; i < list.length; i += 3) {
    const chunk = list.slice(i, i + 3)
    await Promise.all(
      chunk.map(async (path, offset) => {
        const position = i + offset + 1
        if (path) {
          const image = await readPhoto(path, postPhotoLimitMb)
          await api(
            `/h5/catalog/store-drafts/${encodeURIComponent(draftId)}/images/sku/${position}`,
            'PUT',
            { image },
            35000,
          )
        } else {
          await api(
            `/h5/catalog/store-drafts/${encodeURIComponent(draftId)}/images/sku/${position}`,
            'DELETE',
          ).catch(() => {})
        }
      }),
    )
  }
  await api(
    `/h5/catalog/store-drafts/${encodeURIComponent(draftId)}/images/sku?fromPosition=${list.length + 1}`,
    'DELETE',
  )
}

export async function saveStoreDraft(input: {
  draftId?: string
  storeId: string
  kind: StoreDraftKind
  title: string
  excerpt: string
  payload: Record<string, unknown>
  photoPaths?: string[]
}) {
  const images = input.photoPaths?.length
    ? await Promise.all(input.photoPaths.slice(0, 3).map(path => readPhoto(path, postPhotoLimitMb)))
    : []
  const trimmedTitle = input.title.trim().slice(0, 160)
  const trimmedExcerpt = input.excerpt.replace(/\s+/g, ' ').trim().slice(0, 240)

  if (input.draftId) {
    return api<{ id: string; updatedAt: string }>(
      '/h5/catalog/store-drafts/' + encodeURIComponent(input.draftId),
      'PUT',
      {
        title: trimmedTitle,
        excerpt: trimmedExcerpt,
        payload: input.payload,
        images,
      },
      35000,
    )
  }

  return api<{ id: string; updatedAt: string }>(
    '/h5/catalog/store-drafts',
    'POST',
    {
      storeId: input.storeId,
      kind: input.kind,
      title: trimmedTitle,
      excerpt: trimmedExcerpt,
      payload: input.payload,
      images,
    },
    35000,
  )
}

export async function deleteStoreDraft(draftId: string) {
  if (!draftId) return
  await api('/h5/catalog/store-drafts/' + encodeURIComponent(draftId), 'DELETE')
}

export function openDraftEditor(draft: Pick<StoreDraftSummary, 'id' | 'storeId' | 'kind'>) {
  const args = { storeId: draft.storeId, draftId: draft.id }
  if (draft.kind === 'product') return go('store-product', args)
  if (draft.kind === 'service') return go('stores', args)
  if (draft.kind === 'job') return go('store-jobs', args)
  if (draft.kind === 'post') return go('feed', { mode: 'write', ...args })
  return go('stories', { mode: 'write', ...args })
}

export function formatDraftTime(iso: string) {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const diffMin = Math.floor((Date.now() - ts) / 60000)
  if (diffMin < 1) return '刚刚保存'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour} 小时前`
  const d = new Date(ts)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${m}-${day} ${hh}:${mm}`
}
