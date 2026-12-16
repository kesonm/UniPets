<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Delete, Plus } from '@element-plus/icons-vue'
import { h5Areas } from '../../shared/h5-areas.mjs'
import type { ServiceCategory } from '../../shared/h5-discovery.mjs'
import { api, ApiError, apiUrl } from '../lib/api'
import AdminHomePromotion from './AdminHomePromotion.vue'
import { detailTitle, genderNames, kinds, listingGroups, speciesNames, type AdminRecord, type Section, type Store } from './admin'

const props = defineProps<{ section: Section; record?: AdminRecord }>()
const emit = defineEmits<{ saved: []; close: []; stale: [] }>()
const record = props.record
const account = record && 'username' in record ? record : undefined
const pet = record && 'owner' in record ? record : undefined
const item = record && 'storeId' in record ? record : undefined
const content = record && 'hidden' in record ? record : undefined
const product = props.section === 'products'
const busy = ref(false)
const error = ref('')
const detail = ref<{ body?: string; scenes?: string[]; hasImage: boolean | number }>()
const name = ref(account?.displayName ?? '')
const petForm = reactive({
  name: pet?.name ?? '',
  species: pet?.species ?? 'other',
  breed: pet?.breed ?? '',
  gender: pet?.gender ?? 'unknown',
  birthday: pet?.birthday ?? '',
  notes: pet?.notes ?? '',
})

function shanghaiInput(value?: string | null) {
  return value ? new Date(new Date(value).getTime() + 8 * 3600_000).toISOString().slice(0, 16) : ''
}
function scheduledAt(value: string, previous?: string | null) {
  if (!value) return null
  return previous && shanghaiInput(previous) === value ? previous : new Date(value + '+08:00').toISOString()
}
const module = item?.module ?? (product ? 'shop' : 'medical')
const listing = reactive({
  module,
  category: item?.category ?? listingGroups[module].categories[0].id,
  kind: item?.kind ?? (product ? 'product' : 'article'),
  title: item?.title ?? '',
  provider: item?.provider ?? '',
  description: item?.description ?? '',
  area: item?.area ?? '',
  venue: item?.venue ?? '',
  storeId: item?.storeId ?? '',
  startsAt: shanghaiInput(item?.startsAt),
  closesAt: shanghaiInput(item?.closesAt),
  externalUrl: item?.externalUrl ?? '',
  price: item?.priceCents != null ? (item.priceCents / 100).toFixed(2) : '',
  stock: item?.stock != null ? String(item.stock) : '',
  published: Boolean(item?.published),
})
const moduleOptions = (Object.keys(listingGroups) as (keyof typeof listingGroups)[]).filter(
  (group) => group !== 'friends' && (product || group !== 'shop') && (product || group !== 'services' || item?.module === 'services'),
)
const localCategories = ref<ServiceCategory[]>([])
const categoryError = ref('')
const usesServiceCategories = computed(() => !product && listing.module === 'services')
const listingCategories = computed(() => {
  if (usesServiceCategories.value) return localCategories.value
  const choices = [...listingGroups[listing.module].categories]
  return choices.some((choice) => choice.id === listing.category) ? choices : [...choices, { id: listing.category, label: listing.category }]
})
function resetCategory() {
  listing.category = listingCategories.value[0]?.id ?? ''
}
async function readServiceCategories() {
  categoryError.value = ''
  try {
    localCategories.value = (await api<{ items: ServiceCategory[] }>('/admin/service-categories')).items
    if (!usesServiceCategories.value) return
    if (listing.category === 'self-service') listing.category = 'grooming'
    if (!localCategories.value.some((category) => category.id === listing.category)) {
      listing.category = item ? 'other' : localCategories.value[0]?.id ?? ''
    }
  } catch (cause) {
    categoryError.value = cause instanceof Error ? cause.message : '分类读取失败'
  }
}
const serviceKinds = ['appointment', 'enrollment', 'article', 'link'] as const
type StoreChoice = Pick<Store, 'id' | 'name' | 'enabled'>
const stores = ref<StoreChoice[]>([])
const selectedStore = ref<StoreChoice | null>(
  item?.storeId ? { id: item.storeId, name: item.storeName ?? '已关联门店', enabled: item.storeEnabled ?? true } : null,
)
const storeOptions = computed(() =>
  selectedStore.value && !stores.value.some((option) => option.id === selectedStore.value?.id) ? [selectedStore.value, ...stores.value] : stores.value,
)
const storeBusy = ref(false)
const storeError = ref('')
let storeRevision = 0

async function findStores(q = '') {
  const current = ++storeRevision
  storeBusy.value = true
  storeError.value = ''
  try {
    const result = await api<{ items: StoreChoice[] }>('/admin/stores?' + new URLSearchParams({ q }))
    if (current === storeRevision) stores.value = result.items
  } catch (cause) {
    if (current === storeRevision) storeError.value = cause instanceof Error ? cause.message : '门店读取失败'
  } finally {
    if (current === storeRevision) storeBusy.value = false
  }
}

function selectStore(id: string) {
  selectedStore.value = storeOptions.value.find((option) => option.id === id) ?? null
}

// P0-2: 商品主图(1-5)、详情图(1-10)与多规格 SKU 编辑器
interface ImageDraft {
  key: string
  preview: string
  keepPosition?: number
  dataUrl?: string
}
interface SkuDraft {
  key: string
  id?: string
  name: string
  price: string
  stock: string
  hasImage: boolean
  keepImage: boolean
  imagePreview: string
  dataUrl?: string
}
const mainImages = ref<ImageDraft[]>([])
const detailImages = ref<ImageDraft[]>([])
const skus = ref<SkuDraft[]>([])
const mediaDirty = ref(false)
const mediaLoading = ref(false)
let mediaKeySeq = 0

const skuSummary = computed(() => {
  if (!skus.value.length) return null
  const prices = skus.value.map((s) => Number(s.price)).filter((n) => Number.isFinite(n) && n > 0)
  const stocks = skus.value.map((s) => Number(s.stock)).filter((n) => Number.isFinite(n) && n >= 0)
  return {
    minPrice: prices.length ? Math.min(...prices).toFixed(2) : '',
    totalStock: stocks.reduce((a, b) => a + Math.floor(b), 0),
  }
})

async function loadProductMedia() {
  if (!product || !item) return
  mediaLoading.value = true
  try {
    const data = await api<{
      mainPositions: number[]
      detailPositions: number[]
      skus: { id: string; name: string; priceCents: number; stock: number; hasImage: boolean }[]
    }>('/admin/products/' + item.id + '/media')
    const bust = '?t=' + Date.now()
    mainImages.value = data.mainPositions.map((pos) => ({
      key: 'm-' + ++mediaKeySeq,
      keepPosition: pos,
      preview: apiUrl('/admin/products/' + item.id + '/images/main/' + pos + bust),
    }))
    detailImages.value = data.detailPositions.map((pos) => ({
      key: 'd-' + ++mediaKeySeq,
      keepPosition: pos,
      preview: apiUrl('/admin/products/' + item.id + '/images/detail/' + pos + bust),
    }))
    skus.value = data.skus.map((s) => ({
      key: 's-' + ++mediaKeySeq,
      id: s.id,
      name: s.name,
      price: (s.priceCents / 100).toFixed(2),
      stock: String(s.stock),
      hasImage: s.hasImage,
      keepImage: s.hasImage,
      imagePreview: s.hasImage ? apiUrl('/admin/products/' + item.id + '/skus/' + s.id + '/image' + bust) : '',
    }))
  } catch {
    // Non-blocking fallback
  } finally {
    mediaLoading.value = false
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 2 * 1024 * 1024) return reject(new Error('单张图片需小于 2 MB'))
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

async function onAddImages(slot: 'main' | 'detail', event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return
  const list = slot === 'main' ? mainImages : detailImages
  const limit = slot === 'main' ? 5 : 10
  const remaining = limit - list.value.length
  if (remaining <= 0) {
    error.value = slot === 'main' ? '商品主图最多 5 张' : '商品详情图最多 10 张'
    return
  }
  error.value = ''
  try {
    for (const file of files.slice(0, remaining)) {
      const dataUrl = await readFileAsDataUrl(file)
      list.value.push({ key: slot + '-' + ++mediaKeySeq, preview: dataUrl, dataUrl })
      mediaDirty.value = true
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '图片读取失败'
  }
}

function removeImage(slot: 'main' | 'detail', idx: number) {
  const list = slot === 'main' ? mainImages : detailImages
  list.value.splice(idx, 1)
  mediaDirty.value = true
}

function addSku() {
  skus.value.push({
    key: 's-' + ++mediaKeySeq,
    name: '',
    price: listing.price || '',
    stock: listing.stock || '10',
    hasImage: false,
    keepImage: false,
    imagePreview: '',
  })
  mediaDirty.value = true
}

function removeSku(idx: number) {
  skus.value.splice(idx, 1)
  mediaDirty.value = true
}

async function onSkuImage(sku: SkuDraft, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const dataUrl = await readFileAsDataUrl(file)
    sku.dataUrl = dataUrl
    sku.imagePreview = dataUrl
    sku.keepImage = false
    mediaDirty.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : '规格图片读取失败'
  }
}

async function readContent() {
  if (!content) return
  error.value = ''
  try {
    detail.value = (await api<{ record: NonNullable<typeof detail.value> }>('/admin/' + props.section + '/' + content.id)).record
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '内容读取失败'
  }
}
const media = computed(() => content && apiUrl('/admin/' + props.section + '/' + content.id + (props.section === 'posts' ? '/image' : '/cover')))

function formValues() {
  if (account) return { displayName: name.value }
  if (pet) return { ...petForm, birthday: petForm.birthday || null }
  const { price, stock, startsAt, closesAt, ...fields } = listing
  const effectivePrice = product && skuSummary.value?.minPrice ? skuSummary.value.minPrice : price
  const effectiveStock = product && skuSummary.value ? String(skuSummary.value.totalStock) : stock
  return {
    ...fields,
    area: fields.area || null,
    venue: fields.venue || null,
    storeId: fields.storeId || null,
    startsAt: scheduledAt(startsAt, item?.startsAt),
    closesAt: scheduledAt(closesAt, item?.closesAt),
    priceCents: effectivePrice === '' ? null : Math.round(Number(effectivePrice) * 100),
    stock: effectiveStock === '' ? null : Number(effectiveStock),
    externalUrl: fields.externalUrl || null,
    ...(item ? { updatedAt: item.updatedAt, expectedStock: item.stock } : {}),
  }
}

async function saveProductMedia(productId: string) {
  const payload = {
    mainImages: mainImages.value.map((m) => (m.dataUrl ? { dataUrl: m.dataUrl } : { keepPosition: m.keepPosition! })),
    detailImages: detailImages.value.map((d) => (d.dataUrl ? { dataUrl: d.dataUrl } : { keepPosition: d.keepPosition! })),
    skus: skus.value.map((s) => ({
      ...(s.id ? { id: s.id } : {}),
      name: s.name.trim(),
      priceCents: Math.round(Number(s.price) * 100),
      stock: Math.floor(Number(s.stock)),
      keepImage: s.keepImage,
      ...(s.dataUrl ? { image: s.dataUrl } : {}),
    })),
  }
  await api('/admin/products/' + productId + '/media', { method: 'PUT', body: payload })
}

async function save() {
  if (busy.value) return
  if (product && skus.value.length) {
    for (const s of skus.value) {
      if (!s.name.trim() || !(Number(s.price) > 0) || !(Number(s.stock) >= 0)) {
        error.value = '请完善所有商品规格的名称、价格和库存'
        return
      }
    }
  }
  busy.value = true
  error.value = ''
  const method = account ? 'PATCH' : record ? 'PUT' : 'POST'
  try {
    const res = await api<{ id?: string; ok?: boolean }>('/admin/' + props.section + (record ? '/' + record.id : ''), {
      method,
      body: formValues(),
    })
    const targetId = record?.id || res?.id
    if (product && targetId && (mediaDirty.value || (!record && (mainImages.value.length || detailImages.value.length || skus.value.length)))) {
      await saveProductMedia(targetId)
    }
    emit('saved')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存失败，请重试'
    if (cause instanceof ApiError && cause.status === 409) emit('stale')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  if (content) void readContent()
  if (props.section === 'products' || props.section === 'services') void findStores()
  if (props.section === 'services') void readServiceCategories()
  if (product && item) void loadProductMedia()
})
</script>

<template>
  <section v-if="content" class="admin-content-details">
    <div class="admin-content-meta"><span>{{ content.author }}</span><span>{{ content.petName }}</span><span v-if="content.hidden">已隐藏</span></div>
    <h2>{{ detailTitle(content) }}</h2>
    <div v-if="error" role="alert"><p class="admin-error">{{ error }}</p><button class="admin-button" type="button" @click="readContent">重试</button></div>
    <p v-else-if="!detail" role="status">正在读取内容…</p>
    <template v-else>
      <img v-if="detail.hasImage" :src="media" :alt="section === 'posts' ? '动态配图' : '作品封面'" class="admin-content-image">
      <p v-if="detail.body">{{ detail.body }}</p>
      <ol v-if="detail.scenes"><li v-for="(scene, index) in detail.scenes" :key="index">{{ scene }}</li></ol>
    </template>
  </section>

  <form v-else class="admin-editor" @submit.prevent="save">
    <template v-if="account">
      <div class="admin-record-identifier">{{ account.username }}</div>
      <label>昵称<input v-model.trim="name" maxlength="40" required></label>
    </template>
    <template v-else-if="pet">
      <div class="admin-record-identifier">{{ pet.owner }} · {{ pet.identityNumber ?? '未登记宠物编号' }}</div>
      <label>宠物名字<input v-model.trim="petForm.name" maxlength="40" required></label>
      <div class="admin-editor-pair">
        <label>种类<select v-model="petForm.species" :disabled="Boolean(pet.identityNumber)">
          <option v-for="(label, id) in speciesNames" :key="id" :value="id">{{ label }}</option>
        </select></label>
        <label>品种<input v-model.trim="petForm.breed" maxlength="80"></label>
        <label>生日<input v-model="petForm.birthday" type="date"></label>
        <label>性别<select v-model="petForm.gender"><option v-for="(label, id) in genderNames" :key="id" :value="id">{{ label }}</option></select></label>
      </div>
      <label>备注<textarea v-model="petForm.notes" rows="4" maxlength="2000"></textarea></label>
    </template>
    <template v-else>
      <p v-if="section === 'services' && !item" class="admin-muted">周边服务帖由绑定门店的小程序用户发布。</p>
      <label>{{ product ? '商品名称' : '服务名称' }}<input v-model.trim="listing.title" maxlength="120" required></label>
      <div class="admin-editor-pair">
        <label>目录<select v-model="listing.module" :disabled="!product && item?.module === 'services'" @change="resetCategory">
          <option v-for="group in moduleOptions" :key="group" :value="group">{{ listingGroups[group].title }}</option>
        </select></label>
        <label>分类<select v-model="listing.category" :disabled="usesServiceCategories && !localCategories.length">
          <option v-for="choice in listingCategories" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
        </select></label>
      </div>
      <p v-if="usesServiceCategories && categoryError" class="admin-error" role="alert">
        {{ categoryError }} <button class="admin-text-button" type="button" @click="readServiceCategories">重试</button>
      </p>
      <label v-if="!product">项目类型<select v-model="listing.kind">
        <option v-for="kind in serviceKinds" :key="kind" :value="kind">{{ kinds[kind] }}</option>
      </select></label>
      <label>关联门店
        <el-select
          v-model="listing.storeId"
          aria-label="关联门店"
          filterable
          remote
          clearable
          :value-on-clear="''"
          placeholder="搜索门店名称"
          :disabled="!product && item?.module === 'services'"
          :loading="storeBusy"
          :remote-method="findStores"
          @change="selectStore"
        >
          <el-option v-for="entry in storeOptions" :key="entry.id" :value="entry.id" :label="entry.name + (entry.enabled ? '' : '（已停用）')" />
        </el-select>
      </label>
      <p v-if="storeError" class="admin-error" role="alert">{{ storeError }} <button class="admin-text-button" type="button" @click="findStores()">重试</button></p>
      <label v-if="!listing.storeId">提供方<input v-model.trim="listing.provider" maxlength="120"></label>
      <label>详情<textarea v-model.trim="listing.description" rows="4" maxlength="5000" required></textarea></label>

      <div class="admin-editor-pair">
        <label>
          {{ product && skus.length ? '起售价（由规格自动汇总）' : '价格（元）' }}
          <input
            v-if="!product || !skus.length"
            v-model="listing.price"
            type="number"
            min="0.01"
            max="100000"
            step="0.01"
            :required="product"
          >
          <input v-else :value="skuSummary?.minPrice || '—'" disabled>
        </label>
        <label>
          {{ product ? (skus.length ? '总库存（由规格自动汇总）' : '库存') : '名额' }}
          <input
            v-if="!product || !skus.length"
            v-model="listing.stock"
            type="number"
            min="0"
            max="100000"
            step="1"
            :required="product"
          >
          <input v-else :value="skuSummary?.totalStock ?? 0" disabled>
        </label>
        <label>商圈<select v-model="listing.area">
          <option value="">{{ listing.storeId ? '使用门店商圈' : '未指定' }}</option>
          <option v-for="area in h5Areas" :key="area.id" :value="area.id">{{ area.label }}</option>
        </select></label>
        <label>地点<input v-model.trim="listing.venue" maxlength="160" :placeholder="listing.storeId ? '使用门店地址' : ''"></label>
        <template v-if="!product || listing.startsAt || listing.closesAt">
          <label>服务时间（北京时间）<input v-model="listing.startsAt" type="datetime-local" :required="listing.kind === 'appointment'"></label>
          <label>截止时间（北京时间）<input v-model="listing.closesAt" type="datetime-local"></label>
        </template>
      </div>

      <!-- P0-2: 商品图片与多规格 SKU 区块 -->
      <div v-if="product" class="media-sku-section">
        <div class="media-box">
          <div class="media-box-head">
            <strong>商品主图（{{ mainImages.length }}/5）</strong>
            <small>第 1 张自动作为商品封面，支持 JPG/PNG/WebP（≤ 2MB）</small>
          </div>
          <div class="thumb-grid">
            <div v-for="(img, idx) in mainImages" :key="img.key" class="thumb-item">
              <img :src="img.preview" alt="">
              <span v-if="idx === 0" class="cover-badge">封面</span>
              <button type="button" class="thumb-del" aria-label="删除主图" @click="removeImage('main', idx)">×</button>
            </div>
            <label v-if="mainImages.length < 5" class="thumb-upload">
              <el-icon><Plus /></el-icon>
              <span>传主图</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden @change="onAddImages('main', $event)">
            </label>
          </div>
        </div>

        <div class="media-box">
          <div class="media-box-head">
            <strong>商品详情图（{{ detailImages.length }}/10）</strong>
            <small>展示在小程序商品详情底部</small>
          </div>
          <div class="thumb-grid">
            <div v-for="(img, idx) in detailImages" :key="img.key" class="thumb-item">
              <img :src="img.preview" alt="">
              <button type="button" class="thumb-del" aria-label="删除详情图" @click="removeImage('detail', idx)">×</button>
            </div>
            <label v-if="detailImages.length < 10" class="thumb-upload">
              <el-icon><Plus /></el-icon>
              <span>传详情图</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden @change="onAddImages('detail', $event)">
            </label>
          </div>
        </div>

        <div class="media-box">
          <div class="media-box-head">
            <strong>多规格 SKU（{{ skus.length }}）</strong>
            <button type="button" class="admin-text-button" :disabled="skus.length >= 20" @click="addSku">+ 添加规格</button>
          </div>
          <p v-if="mediaLoading" class="admin-muted">正在读取规格与图片…</p>
          <p v-else-if="!skus.length" class="sku-empty-tip">未配置多规格时将使用上方单一价格和库存；点击「添加规格」可配置不同重量/口味/颜色的独立价格和库存。</p>
          <div v-else class="sku-editor-list">
            <div v-for="(sku, idx) in skus" :key="sku.key" class="sku-editor-row">
              <label class="sku-thumb-btn" title="上传规格图">
                <img v-if="sku.imagePreview" :src="sku.imagePreview" alt="">
                <span v-else>+图</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden @change="onSkuImage(sku, $event)">
              </label>
              <input v-model.trim="sku.name" placeholder="规格名（如 2kg装）" maxlength="80" @input="mediaDirty = true">
              <input v-model="sku.price" type="number" min="0.01" max="100000" step="0.01" placeholder="元" class="sku-num" @input="mediaDirty = true">
              <input v-model="sku.stock" type="number" min="0" max="100000" step="1" placeholder="库存" class="sku-num" @input="mediaDirty = true">
              <button type="button" class="sku-del-btn" aria-label="删除规格" @click="removeSku(idx)">
                <el-icon><Delete /></el-icon>
              </button>
            </div>
          </div>
        </div>
      </div>

      <label>官方链接<input v-model.trim="listing.externalUrl" type="url" maxlength="500" placeholder="https://" :required="listing.kind === 'link'"></label>
      <label v-if="!item" class="admin-check"><input v-model="listing.published" type="checkbox"> 保存后上架</label>
    </template>
    <p v-if="error" class="admin-error" role="alert">{{ error }}</p>
    <footer class="admin-editor-actions">
      <button class="admin-button" type="button" :disabled="busy" @click="emit('close')">取消</button>
      <button class="admin-button admin-primary" type="submit" :disabled="busy || (usesServiceCategories && !localCategories.length)">
        {{ busy ? '正在保存…' : '保存' }}
      </button>
    </footer>
  </form>
  <AdminHomePromotion v-if="item && (product || (item.module === 'services' && item.storeId))" :key="item.id" :item-id="item.id" />
</template>

<style scoped>
.media-sku-section { display: grid; gap: 14px; padding: 14px; border-radius: 12px; background: #f7faf8; border: 1px solid #e4ece7; }
.media-box { display: grid; gap: 8px; }
.media-box-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.media-box-head strong { font-size: 13px; color: #192d24; }
.media-box-head small { font-size: 11px; color: #6e8176; }
.thumb-grid { display: flex; flex-wrap: wrap; gap: 8px; }
.thumb-item { position: relative; width: 68px; height: 68px; border-radius: 9px; overflow: hidden; border: 1px solid #dce6e0; background: #fff; }
.thumb-item img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cover-badge { position: absolute; left: 0; bottom: 0; right: 0; text-align: center; font-size: 10px; background: rgba(20, 74, 52, 0.85); color: #fff; padding: 1px 0; }
.thumb-del { position: absolute; top: 2px; right: 2px; width: 18px; height: 18px; border-radius: 50%; border: 0; background: rgba(0, 0, 0, 0.58); color: #fff; font-size: 12px; line-height: 1; cursor: pointer; display: grid; place-items: center; }
.thumb-upload { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; width: 68px; height: 68px; border-radius: 9px; border: 1px dashed #b9ccc0; background: #fff; color: #4e695a; font-size: 11px; cursor: pointer; }
.thumb-upload:hover { border-color: #1d6449; color: #1d6449; background: #eef6f1; }
.sku-empty-tip { margin: 0; font-size: 12px; color: #6e8176; line-height: 1.5; }
.sku-editor-list { display: grid; gap: 8px; }
.sku-editor-row { display: grid; grid-template-columns: 36px minmax(0, 1.3fr) 74px 66px 28px; gap: 6px; align-items: center; }
.sku-editor-row input { min-height: 34px; padding: 0 8px; border: 1px solid #d9e3dd; border-radius: 7px; font: inherit; font-size: 12px; background: #fff; }
.sku-thumb-btn { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 7px; border: 1px dashed #b9ccc0; background: #fff; color: #5b7265; font-size: 11px; overflow: hidden; cursor: pointer; }
.sku-thumb-btn img { width: 100%; height: 100%; object-fit: cover; }
.sku-del-btn { display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: #b83b2c; cursor: pointer; }
.sku-del-btn:hover { background: #fdece9; }
</style>
