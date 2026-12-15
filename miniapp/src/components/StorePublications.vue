<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { StoreContent, StoreFacet, StoreProductCategoryGroup } from '../../../src/h5/types'
import { productCategoryLabel } from '../../../src/h5/catalog'
import { storeSubtypeLabels, type StoreChannel } from '../../../shared/storefront.mjs'
import { matchesSubtype, type StorePublicationOption } from '../lib/qualification-home'
import { api, message } from '../lib/client'
import StoreProductCategoryEditor from './StoreProductCategoryEditor.vue'
import StorePublicationCard from './StorePublicationCard.vue'
import LoadState from './LoadState.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{
  storeId: string
  group?: StoreChannel
  facets: StoreFacet[]
  query?: string
  owner?: boolean
  manage?: boolean
  publicationOptions?: StorePublicationOption[]
  initialType?: string
  legacyKind?: string
  featured?: StoreContent | null
  pinned?: boolean
  refreshKey?: number
  busy?: boolean
}>()
const emit = defineEmits<{ publish: [type: string]; recommend: [item: StoreContent | null]; changed: [] }>()
const subtype = ref(''),
  subcategory = ref(''),
  tree = ref<Record<string, StoreProductCategoryGroup>>({})
const rows = ref<StoreContent[]>([]),
  more = ref(false),
  loading = ref(false),
  error = ref(''),
  page = ref(0)
const edit = ref<StoreContent>()
const formatChanged = ref(false)
const canPublish = computed(() =>
  props.publicationOptions?.some(option => option.section === props.group && matchesSubtype(option, subtype.value)),
)
let generation = 0
const formats = [
  { id: '', label: '全部' },
  { id: 'social', label: '社交动态' },
  { id: 'article', label: '图文创作' },
  { id: 'video', label: '视频创作' },
]
const filters = computed(() => {
  if (props.group === 'content') return formats
  const values = props.facets
    .filter((f) => f.section === props.group)
    .map((f) => ({
      id: f.subtype,
      label:
        f.label ||
        (props.group === 'goods' ? productCategoryLabel(f.subtype) : storeSubtypeLabels[f.subtype]) ||
        '其他',
    }))
  return [{ id: '', label: '全部类型' }, ...values]
})
const subfilters = computed(() => {
  const group = tree.value[subtype.value]
  if (props.group !== 'goods' || !group?.subcategories.length) return []
  return [
    { id: '', label: '全部子分类' },
    ...group.subcategories.map((id) => ({ id, label: id })),
    ...(props.owner && group.hasUncategorized ? [{ id: '__uncategorized__', label: '未分小类' }] : []),
  ]
})
const filterIndex = computed(() =>
  Math.max(
    0,
    filters.value.findIndex((item) => item.id === subtype.value),
  ),
)
const subfilterIndex = computed(() =>
  Math.max(
    0,
    subfilters.value.findIndex((item) => item.id === subcategory.value),
  ),
)
const tile = computed(() => !props.manage && (props.group === 'content' || props.group === 'goods'))
watch(
  () => [props.group, props.initialType, props.storeId],
  () => {
    subtype.value = props.initialType || ''
    subcategory.value = ''
    tree.value = {}
    edit.value = undefined
  },
  { immediate: true },
)
function selectType(id: string) {
  formatChanged.value = true
  subtype.value = id
  subcategory.value = ''
}
function pathFor(pageNumber: number) {
  const pairs: Record<string, string> = { page: String(pageNumber) }
  if (props.group === 'content') pairs.kind = 'content'
  else if (props.group) pairs.section = props.group
  else if (!props.manage) pairs.kind = 'business'
  if (props.legacyKind && !formatChanged.value) pairs.kind = props.legacyKind
  if (subtype.value) pairs.subtype = subtype.value
  if (subcategory.value) pairs.subcategory = subcategory.value
  if (props.query) pairs.q = props.query
  const query = Object.entries(pairs)
    .map(([k, v]) => k + '=' + encodeURIComponent(v))
    .join('&')
  return '/h5/catalog/storefront/' + encodeURIComponent(props.storeId) + '?' + query
}
type PageResult = {
  items: StoreContent[]
  hasMore: boolean
  productCategoryTree?: Record<string, StoreProductCategoryGroup>
}
async function load(replace: boolean, retainPages = 1) {
  if (!replace && (loading.value || !more.value)) return
  const ticket = ++generation
  loading.value = true
  error.value = ''
  try {
    let current = replace ? 1 : page.value + 1
    const collected: StoreContent[] = replace ? [] : [...rows.value]
    let result: PageResult
    do {
      result = await api<PageResult>(pathFor(current))
      if (ticket !== generation) return
      collected.push(...result.items)
      if (result.productCategoryTree) tree.value = result.productCategoryTree
      if (!result.hasMore || current >= retainPages) break
      current++
    } while (true)
    const seen = new Set<string>()
    rows.value = collected.filter((item) => {
      const key = item.kind + item.id
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    page.value = current
    more.value = result.hasMore
  } catch (cause) {
    if (ticket === generation) error.value = message(cause)
  } finally {
    if (ticket === generation) loading.value = false
  }
}
watch(
  () => pathFor(1),
  () => {
    rows.value = []
    page.value = 0
    more.value = false
    void load(true)
  },
  { immediate: true },
)
watch(
  () => props.refreshKey,
  () => {
    void load(true, Math.max(1, page.value))
  },
)
onBeforeUnmount(() => {
  generation++
})
function loadMore() {
  void load(false)
}
function categorySaved() {
  edit.value = undefined
  emit('changed')
}
function retry() {
  if (!page.value) void load(true)
  else if (more.value) loadMore()
  else void load(true, page.value)
}
function pinnedItem(item: StoreContent) {
  return props.pinned && props.featured?.id === item.id && props.featured.kind === item.kind
}
defineExpose({ loadMore })
</script>
<template>
  <view>
    <view v-if="group || canPublish" class="tools">
      <view v-if="group === 'content'" class="formats">
        <button
          v-for="item in formats"
          :key="item.id"
          :class="{ on: subtype === item.id }"
          @tap="selectType(item.id)"
        >
          {{ item.label }}
        </button>
      </view>
      <picker
        v-else-if="filters.length > 1"
        mode="selector"
        :range="filters"
        range-key="label"
        :value="filterIndex"
        @change="selectType(filters[Number($event.detail.value)].id)"
      >
        <view class="pick"
          >{{ filters[filterIndex]?.label || '全部类型' }}<UiIcon name="down" :size="10"
        /></view>
      </picker>
      <picker
        v-if="subfilters.length"
        mode="selector"
        :range="subfilters"
        range-key="label"
        :value="subfilterIndex"
        @change="subcategory = subfilters[Number($event.detail.value)].id"
      >
        <view class="pick">{{ subfilters[subfilterIndex]?.label }}<UiIcon name="down" :size="10" /></view>
      </picker>
      <button v-if="canPublish" id="publish-here" class="publish" @tap="emit('publish', subtype)">
        <UiIcon name="plus" :size="12" />发布
      </button>
    </view>
    <view :class="['list', { tiles: tile }]">
      <view v-for="item in rows" :key="item.kind + item.id" class="entry">
        <StorePublicationCard :item="item" :tile="tile" />
        <view v-if="manage || (owner && group === 'goods' && item.kind === 'product')" class="row-actions">
          <button v-if="owner && item.kind === 'product'" @tap="edit = item">编辑分类</button>
          <button v-if="manage" :id="'recommend-' + item.id" :disabled="busy" @tap="emit('recommend', pinnedItem(item) ? null : item)">
            {{ pinnedItem(item) ? '取消首页推荐' : '设为首页推荐' }}
          </button>
        </view>
      </view>
    </view>
    <LoadState :error="error" :loading="loading" @retry="retry" />
    <view v-if="!loading && !error && !rows.length" class="empty-list">{{
      query ? '没有找到相关内容' : subtype ? '此类型暂无内容' : '暂无已发布内容'
    }}</view>
    <button v-if="more && !loading && !error" class="load-more" @tap="loadMore">加载更多</button>
    <StoreProductCategoryEditor
      v-if="edit && owner"
      :category-editor-entry="edit"
      :tree="tree"
      @close="edit = undefined"
      @saved="categorySaved"
    />
  </view>
</template>
<style scoped>
.tools,
.pick,
.formats,
.row-actions,
.publish {
  display: flex;
  align-items: center;
}
.tools {
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.pick {
  gap: 4px;
  min-height: 36px;
  font-size: 13px;
  font-weight: 650;
}
.formats {
  flex-wrap: wrap;
  gap: 4px;
}
.formats button,
.publish,
.row-actions button,
.load-more {
  margin: 0;
  background: transparent;
  border: 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.5;
}
.formats button {
  padding: 8px;
}
.formats .on {
  background: var(--accent-soft);
  color: var(--accent-ink);
  border-radius: 12px;
  font-weight: 700;
}
.publish {
  gap: 4px;
  margin-left: auto;
  padding: 7px 12px;
  background: var(--accent-wash);
  border-radius: 20px;
  color: var(--accent-ink);
  font-weight: 700;
}
.list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}
.tiles {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.entry {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.row-actions {
  justify-content: flex-end;
  gap: 12px;
}
.row-actions button,
.load-more {
  padding: 8px;
  color: var(--accent-ink);
}
.empty-list,
.load-more {
  display: block;
  padding: 32px 8px;
  text-align: center;
  color: var(--muted);
}
.load-more {
  width: 100%;
}
</style>
