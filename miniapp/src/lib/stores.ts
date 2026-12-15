import { computed, shallowRef } from 'vue'
import { api, go, user } from './client'
import { pageLoad } from './page'
import {
  canPublish, identityOptions, publicationRoute,
  type ContentAction, type PublicationAction, type StorePermissions, type StorePublisher,
} from './qualification-home'
import type { EducationStage } from './education'

export async function loadStorePermissions() {
  const owner = user.value?.id
  if (!owner) return
  const store = await api<StorePermissions>('/h5/stores/mine/permissions')
  if (owner !== user.value?.id) return
  if (!store || !Array.isArray(store.permissions)) throw new Error('门店权限暂时无法加载')
  if (store.enabled && store.storeId) {
    return { ...store, storeId: store.storeId }
  }
}

export async function requireStorePublisher(action: PublicationAction, storeId: string) {
  const store = await loadStorePermissions()
  if (!canPublish(store, action) || (storeId && storeId !== store.storeId)) throw new Error('当前门店没有这项发布权限')
  return store
}

export function useStorePublisher(action?: () => PublicationAction, enabled = () => true) {
  const record = shallowRef<{ owner: string; store: StorePublisher }>()
  let version = 0
  pageLoad(async () => {
    const ticket = ++version
    const owner = user.value?.id
    record.value = undefined
    if (!owner || !enabled()) return
    const store = await loadStorePermissions()
    if (ticket === version && store) record.value = { owner, store }
  })
  return computed(() => {
    const current = record.value
    if (!current || current.owner !== user.value?.id || !enabled()) return
    if (!action || canPublish(current.store, action())) return current.store
  })
}

export function openPublicationForm(store: StorePublisher | undefined, action: PublicationAction, stage?: EducationStage, serviceCategory?: string) {
  const route = publicationRoute(store, action, stage, serviceCategory)
  if (route && user.value) go(route.page, route.params)
}

export async function publishingStoreOptions(action: ContentAction, selectedStoreId = '') {
  return identityOptions(await loadStorePermissions(), action, selectedStoreId)
}
