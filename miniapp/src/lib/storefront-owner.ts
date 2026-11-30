import { computed, shallowRef, type Ref } from 'vue'
import type { BoundStore } from '../../../src/h5/types'
import { api, user } from './client'

export function useStorefrontOwner(storeId: Ref<string>) {
  const binding = shallowRef<{ userId: string; store: BoundStore }>()
  let revision = 0
  const ownedStore = computed(() => {
    const record = binding.value
    if (record && record.userId === user.value?.id && record.store.id === storeId.value) return record.store
  })

  function clearOwner() {
    revision++
    binding.value = undefined
  }

  async function loadOwner(required: boolean) {
    const version = ++revision
    const account = user.value?.id
    const target = storeId.value
    if (!account) {
      binding.value = undefined
      if (required) throw new Error('请先登录门店所属账号')
      return
    }
    try {
      const { stores } = await api<{ stores: BoundStore[] }>('/h5/catalog/stores/mine')
      if (version !== revision || account !== user.value?.id || target !== storeId.value) return
      const store = stores.find(item => item.id === target)
      binding.value = store ? { userId: account, store } : undefined
      if (required && !store) throw new Error('仅店主可查看这家门店的设置')
      return store
    } catch (error) {
      if (version !== revision) return
      binding.value = undefined
      if (required) throw error
    }
  }
  return { ownedStore, clearOwner, loadOwner }
}
