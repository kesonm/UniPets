<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { productCategoryList, type ProductPrimaryCategory } from '../../../../src/h5/catalog'
import { requireStorePublisher } from '../../lib/stores'
import { usePublicationKey } from '../../lib/publication-key'
import type { StorePublisher } from '../../lib/qualification-home'
import type { StoreProductCategoryGroup } from '../../../../src/h5/types'
import ChoiceField from '../../components/ChoiceField.vue'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'
import UiIcon from '../../components/UiIcon.vue'
import { api, message, toast, user } from '../../lib/client'
import {
  deleteStoreDraft,
  getStoreDraft,
  restoreDraftSkuImages,
  restoreDraftSlotImages,
  saveStoreDraft,
  syncDraftSkuImages,
  syncDraftSlotImages,
} from '../../lib/drafts'
import { pageLoad, submitAction } from '../../lib/page'
import { choosePhotoPath, choosePhotoPaths, postPhotoLimitMb, readPhoto } from '../../lib/photo'

interface DraftSkuRow {
  uid: number
  name: string
  price: string
  stock: string
  imagePath: string
}

const primaryCategories = productCategoryList.map(item => ({ id: item.id, label: item.label }))

const MAX_MAIN_IMAGES = 5
const MAX_DETAIL_IMAGES = 10
const MAX_SKUS = 20

let nextSkuUid = 1
function createSku(name = '', price = '', stock = '20', imagePath = ''): DraftSkuRow {
  return { uid: nextSkuUid++, name, price, stock, imagePath }
}

const storeId = ref('')
const draftId = ref('')
const store = ref<StorePublisher>()
const category = ref<ProductPrimaryCategory>('food')
const storeCategory = ref('')
const categoryTree = ref<Record<string, StoreProductCategoryGroup>>({})
const title = ref('')

const currentCategoryLabel = computed(
  () => primaryCategories.find(item => item.id === category.value)?.label ?? '当前分类',
)
const existingSubcategories = computed(() => categoryTree.value[category.value]?.subcategories ?? [])
const description = ref('')
const mainImages = ref<string[]>([])
const detailImages = ref<string[]>([])
const skus = ref<DraftSkuRow[]>([createSku('标准规格', '', '20')])
const choosingPhoto = ref(false)
const uploadStatus = ref('')
const hydrated = ref(false)
const requestKey = usePublicationKey(() => [
  storeId.value, category.value, storeCategory.value, title.value, description.value,
  skus.value, mainImages.value, detailImages.value,
])

const pricePreview = computed(() => {
  const validPrices = skus.value
    .map(s => Number(s.price.trim()))
    .filter(n => Number.isFinite(n) && n > 0)
  const totalStock = skus.value.reduce((sum, s) => {
    const n = Number(s.stock.trim())
    return sum + (Number.isInteger(n) && n >= 0 ? n : 0)
  }, 0)
  if (!validPrices.length) return `共 ${skus.value.length} 个规格 · 总库存 ${totalStock} 件`
  const min = Math.min(...validPrices)
  const max = Math.max(...validPrices)
  const priceText = min === max ? `¥${min.toFixed(2)}` : `¥${min.toFixed(2)} ~ ¥${max.toFixed(2)}`
  return `${priceText} · 总库存 ${totalStock} 件`
})

const hasDraftContent = computed(() =>
  Boolean(
    storeCategory.value.trim() ||
      title.value.trim() ||
      description.value.trim() ||
      mainImages.value.length ||
      detailImages.value.length ||
      skus.value.some(s => s.price.trim() || s.imagePath || (s.name.trim() && s.name.trim() !== '标准规格')),
  ),
)

const canPublish = computed(() =>
  Boolean(
    store.value?.enabled &&
      title.value.trim() &&
      description.value.trim() &&
      mainImages.value.length >= 1 &&
      mainImages.value.length <= MAX_MAIN_IMAGES &&
      detailImages.value.length >= 1 &&
      detailImages.value.length <= MAX_DETAIL_IMAGES &&
      skus.value.length >= 1 &&
      skus.value.every(s => s.name.trim() && s.price.trim() && s.stock.trim()),
  ),
)

onLoad(options => {
  storeId.value = options?.storeId || ''
  draftId.value = options?.draftId || ''
  if (draftId.value) uni.setNavigationBarTitle({ title: '编辑商品草稿' })
})

const { loading, error, refresh } = pageLoad(
  async () => {
    if (!user.value) return
    const matched = await requireStorePublisher('goods', storeId.value)
    storeId.value = matched.storeId
    store.value = matched
    if (hydrated.value) return
    try {
      const sf = await api<{ productCategoryTree?: Record<string, StoreProductCategoryGroup> }>(
        `/h5/catalog/storefront/${encodeURIComponent(matched.storeId)}?kind=product&page=1`,
      )
      categoryTree.value = sf.productCategoryTree || {}
    } catch {
      categoryTree.value = {}
    }

    if (draftId.value) {
      const draft = await getStoreDraft(draftId.value)
      if (draft.storeId !== matched.storeId || draft.kind !== 'product') throw new Error('商品草稿与当前门店不匹配')
      const p = draft.payload
      if (typeof p.category === 'string' && primaryCategories.some(c => c.id === p.category)) {
        category.value = p.category as ProductPrimaryCategory
      }
      if (typeof p.storeCategory === 'string') {
        storeCategory.value = p.storeCategory
      }
      if (typeof p.title === 'string') title.value = p.title
      if (typeof p.description === 'string') description.value = p.description
      if (Array.isArray(p.skus) && p.skus.length) {
        const rawSkus = p.skus.slice(0, MAX_SKUS).map(raw =>
          raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {},
        )
        const skuFlags = rawSkus.map(row => Boolean(row.hasImage))
        const restoredSkuImgs = skuFlags.some(Boolean)
          ? await restoreDraftSkuImages(draft.id, skuFlags)
          : []
        skus.value = rawSkus.map((row, idx) =>
          createSku(
            typeof row.name === 'string' ? row.name : '',
            typeof row.price === 'string' ? row.price : '',
            typeof row.stock === 'string' ? row.stock : '0',
            restoredSkuImgs[idx] || '',
          ),
        )
      } else if (typeof p.price === 'string' || typeof p.stock === 'string') {
        skus.value = [
          createSku(
            '标准规格',
            typeof p.price === 'string' ? p.price : '',
            typeof p.stock === 'string' ? p.stock : '20',
          ),
        ]
      }
      const mainCount = draft.mainImageCount ?? draft.imageCount ?? 0
      const detailCount = draft.detailImageCount ?? 0
      const [restoredMain, restoredDetail] = await Promise.all([
        restoreDraftSlotImages(draft.id, 'main', mainCount),
        restoreDraftSlotImages(draft.id, 'detail', detailCount),
      ])
      mainImages.value = restoredMain
      detailImages.value = restoredDetail
    }
    hydrated.value = true
  },
  () => {
    store.value = undefined
    hydrated.value = false
    title.value = description.value = storeCategory.value = ''
    mainImages.value = []
    detailImages.value = []
    skus.value = [createSku('标准规格', '', '20')]
  },
)

const { run, busy, error: actionError } = submitAction()

async function pickImages(slot: 'main' | 'detail') {
  if (busy.value || choosingPhoto.value) return
  const target = slot === 'main' ? mainImages : detailImages
  const max = slot === 'main' ? MAX_MAIN_IMAGES : MAX_DETAIL_IMAGES
  const remaining = max - target.value.length
  if (remaining <= 0) return
  choosingPhoto.value = true
  try {
    const picked = await choosePhotoPaths(remaining, ['album', 'camera'], postPhotoLimitMb)
    if (picked.length) target.value = [...target.value, ...picked].slice(0, max)
  } catch (cause) {
    toast(message(cause))
  } finally {
    choosingPhoto.value = false
  }
}

function previewSlot(slot: 'main' | 'detail', index: number) {
  const urls = slot === 'main' ? mainImages.value : detailImages.value
  if (urls[index]) uni.previewImage({ urls, current: urls[index] })
}

function removeImage(slot: 'main' | 'detail', index: number) {
  const target = slot === 'main' ? mainImages : detailImages
  target.value = target.value.filter((_, idx) => idx !== index)
}

function makeMainCover(index: number) {
  if (index <= 0 || index >= mainImages.value.length) return
  const list = mainImages.value.slice()
  const [picked] = list.splice(index, 1)
  list.unshift(picked)
  mainImages.value = list
}

function addSku() {
  if (skus.value.length >= MAX_SKUS) return
  skus.value.push(createSku('', skus.value[0]?.price || '', '20', ''))
}

function removeSku(index: number) {
  if (skus.value.length <= 1) return
  skus.value.splice(index, 1)
}

async function pickSkuImage(index: number) {
  if (busy.value || choosingPhoto.value) return
  const row = skus.value[index]
  if (!row) return
  choosingPhoto.value = true
  try {
    const path = await choosePhotoPath(['album', 'camera'], postPhotoLimitMb)
    if (path) row.imagePath = path
  } catch (cause) {
    toast(message(cause))
  } finally {
    choosingPhoto.value = false
  }
}

function previewSkuImage(path: string) {
  if (path) uni.previewImage({ urls: [path] })
}

function validateSkus() {
  if (!skus.value.length) throw new Error('请至少设置 1 个商品规格')
  const seen = new Set<string>()
  return skus.value.map((row, index) => {
    const name = row.name.trim()
    if (!name) throw new Error(`请填写第 ${index + 1} 个规格名称`)
    const key = name.toLowerCase()
    if (seen.has(key)) throw new Error(`规格「${name}」名称重复，请修改`)
    seen.add(key)

    const amount = row.price.trim()
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number(amount) > 100000) {
      throw new Error(`请填写「${name}」正确的售价（0.01 ~ 100000 元）`)
    }
    const stockText = row.stock.trim()
    if (!/^\d+$/.test(stockText) || Number(stockText) > 100000) {
      throw new Error(`请填写「${name}」正确的库存（0 ~ 100000 件）`)
    }
    return {
      name,
      priceCents: Math.round(Number(amount) * 100),
      stock: Number(stockText),
    }
  })
}

function saveDraft() {
  if (loading.value || error.value || choosingPhoto.value || !storeId.value) return
  if (!hasDraftContent.value) {
    toast('请先填写部分商品信息再存草稿')
    return
  }
  return run(async () => {
    uploadStatus.value = '正在保存草稿…'
    try {
      const firstPrice = skus.value.map(s => s.price.trim()).find(Boolean)
      const saved = await saveStoreDraft({
        draftId: draftId.value || undefined,
        storeId: storeId.value,
        kind: 'product',
        title: title.value || '未命名商品',
        excerpt: [
          firstPrice ? `¥${firstPrice}` : '',
          skus.value.length > 1 ? `${skus.value.length} 个规格` : '',
          description.value.trim(),
        ]
          .filter(Boolean)
          .join(' · '),
        payload: {
          category: category.value,
          storeCategory: storeCategory.value.trim(),
          title: title.value,
          description: description.value,
          skus: skus.value.map(({ name, price, stock, imagePath }) => ({
            name,
            price,
            stock,
            hasImage: Boolean(imagePath),
          })),
        },
        photoPaths: [],
      })
      draftId.value = saved.id
      if (mainImages.value.length || detailImages.value.length || skus.value.some(s => s.imagePath)) {
        uploadStatus.value = '正在同步草稿图片…'
      }
      await syncDraftSlotImages(saved.id, 'main', mainImages.value)
      await syncDraftSlotImages(saved.id, 'detail', detailImages.value)
      await syncDraftSkuImages(saved.id, skus.value.map(s => s.imagePath))
      toast('已保存到云端草稿箱')
    } finally {
      uploadStatus.value = ''
    }
  })
}

async function uploadProductImages(itemId: string, slot: 'main' | 'detail', paths: string[]) {
  const label = slot === 'main' ? '主图' : '详情图'
  for (let i = 0; i < paths.length; i += 3) {
    const chunk = paths.slice(i, i + 3)
    uploadStatus.value = `上传${label} ${Math.min(i + chunk.length, paths.length)}/${paths.length}…`
    await Promise.all(
      chunk.map(async (path, offset) => {
        const position = i + offset + 1
        const image = await readPhoto(path, postPhotoLimitMb)
        await api(
          `/h5/catalog/store-products/${encodeURIComponent(itemId)}/images/${slot}/${position}`,
          'PUT',
          { image },
          35000,
        )
      }),
    )
  }
}

async function uploadSkuImages(itemId: string, skuIds: string[]) {
  const entries = skus.value
    .map((row, idx) => ({ skuId: skuIds[idx], path: row.imagePath }))
    .filter((entry): entry is { skuId: string; path: string } => Boolean(entry.skuId && entry.path))
  if (!entries.length) return
  for (let i = 0; i < entries.length; i += 3) {
    const chunk = entries.slice(i, i + 3)
    uploadStatus.value = `上传规格图 ${Math.min(i + chunk.length, entries.length)}/${entries.length}…`
    await Promise.all(
      chunk.map(async entry => {
        const image = await readPhoto(entry.path, postPhotoLimitMb)
        await api(
          `/h5/catalog/store-products/${encodeURIComponent(itemId)}/skus/${encodeURIComponent(entry.skuId)}/image`,
          'PUT',
          { image },
          35000,
        )
      }),
    )
  }
}

function publish() {
  if (loading.value || error.value || choosingPhoto.value || !store.value?.enabled) return
  return run(async () => {
    const owner = user.value?.id
    if (mainImages.value.length < 1 || mainImages.value.length > MAX_MAIN_IMAGES) {
      throw new Error('请上传 1～5 张商品主图')
    }
    if (detailImages.value.length < 1 || detailImages.value.length > MAX_DETAIL_IMAGES) {
      throw new Error('请上传 1～10 张商品详情图')
    }
    const parsedSkus = validateSkus()
    if (!owner || user.value?.id !== owner) return

    uploadStatus.value = '正在创建商品…'
    try {
      const { id, skuIds, published } = await api<{ id: string; skuIds: string[]; published?: boolean }>(
        '/h5/catalog/store-products',
        'POST',
        {
          storeId: storeId.value,
          requestKey: requestKey(),
          category: category.value,
          storeCategory: storeCategory.value.trim() || null,
          title: title.value.trim(),
          description: description.value.trim(),
          skus: parsedSkus,
          pendingMedia: true,
        },
        35000,
      )
      if (owner !== user.value?.id) return
      // A lost final response may mean the original item is already on sale.
      if (!published) {
        if (skuIds?.length !== parsedSkus.length) throw new Error('未能获取商品规格，请重试')
        await uploadProductImages(id, 'main', mainImages.value)
        await uploadProductImages(id, 'detail', detailImages.value)
        await uploadSkuImages(id, skuIds)
        if (owner !== user.value?.id) return
        uploadStatus.value = '正在上架发布…'
        await api(`/h5/catalog/store-products/${encodeURIComponent(id)}/publish`, 'POST', {})
      }
      if (owner !== user.value?.id) return
      if (draftId.value) {
        await deleteStoreDraft(draftId.value).catch(() => {})
      }
      toast('商品已上架发布')
      uni.redirectTo({ url: '/pages/directory/index?module=shop&id=' + encodeURIComponent(id) })
    } finally {
      uploadStatus.value = ''
    }
  })
}
</script>

<template>
  <view class="screen product-publish-page">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading && !hydrated" :error="error" @retry="refresh" />

      <template v-if="store && hydrated && !error">
        <view class="publish-store-bar">
          <view class="publish-store-badge"><UiIcon name="entry-shop" :size="15" /></view>
          <text class="publish-store-name">{{ store.storeName }}</text>
          <text v-if="draftId" class="publish-draft-tag">草稿编辑中</text>
        </view>

        <!-- 1. 主图（1-5 张） -->
        <view class="card media-card">
          <view class="section-head">
            <view class="section-title-wrap">
              <text class="section-label">商品主图</text>
              <text class="required-dot">*</text>
              <text class="count-pill">{{ mainImages.length }} / {{ MAX_MAIN_IMAGES }}</text>
            </view>
            <text class="section-hint">必填 1～5 张，首张为封面图</text>
          </view>
          <view class="media-grid">
            <view v-for="(path, idx) in mainImages" :key="'main-' + idx" class="media-tile">
              <image class="media-img" :src="path" mode="aspectFill" @tap="previewSlot('main', idx)" />
              <text v-if="idx === 0" class="cover-badge">封面</text>
              <button
                v-else
                class="set-cover-btn"
                :disabled="busy || choosingPhoto"
                @tap.stop="makeMainCover(idx)"
              >
                设封面
              </button>
              <button
                class="media-remove-btn"
                :aria-label="'移除主图 ' + (idx + 1)"
                :disabled="busy || choosingPhoto"
                @tap.stop="removeImage('main', idx)"
              >
                ×
              </button>
            </view>
            <button
              v-if="mainImages.length < MAX_MAIN_IMAGES"
              id="product-pick-main"
              class="media-add-tile"
              :disabled="busy || choosingPhoto"
              @tap="pickImages('main')"
            >
              <UiIcon name="picture" :size="22" />
              <text class="media-add-text">添加主图</text>
            </button>
          </view>
        </view>

        <!-- 2. 基础信息 -->
        <view class="card product-form-card">
          <view class="form-row">
            <text class="field-label">商品分类 <text class="required-dot">*</text></text>
            <ChoiceField v-model="category" :options="primaryCategories" :disabled="busy" placeholder="选择商品大类" />
          </view>

          <view class="form-row">
            <text class="field-label">店铺子分类（选填）</text>
            <input
              id="product-category"
              v-model="storeCategory"
              class="field-input"
              :always-embed="true"
              maxlength="24"
              :placeholder="`在「${currentCategoryLabel}」下新建或选择子分类（仅店内筛选）`"
              :disabled="busy"
            />
            <view v-if="existingSubcategories.length" class="existing-cats">
              <text class="existing-cats-label">已有子分类：</text>
              <button
                v-for="cat in existingSubcategories"
                :key="cat"
                :class="['existing-cat-chip', { active: storeCategory.trim() === cat }]"
                :disabled="busy"
                @tap="storeCategory = cat"
              >
                {{ cat }}
              </button>
            </view>
          </view>

          <view class="form-row">
            <text class="field-label">商品名称 <text class="required-dot">*</text></text>
            <input
              id="product-title"
              v-model="title"
              class="field-input"
              :always-embed="true"
              maxlength="120"
              placeholder="例如 冻干鸡胸肉小零食（猫狗通用）"
              :disabled="busy"
            />
          </view>

          <view class="form-row last">
            <text class="field-label">商品卖点与说明 <text class="required-dot">*</text></text>
            <textarea
              id="product-description"
              v-model="description"
              class="field-textarea"
              maxlength="5000"
              placeholder="介绍原料成分、适用宠物品种、发货及售后说明"
              :disabled="busy"
            />
          </view>
        </view>

        <!-- 3. SKU 规格与价格设置 -->
        <view class="card sku-card">
          <view class="section-head sku-head">
            <view class="section-title-wrap">
              <text class="section-label">规格与价格（SKU）</text>
              <text class="required-dot">*</text>
            </view>
            <text class="sku-preview-text">{{ pricePreview }}</text>
          </view>

          <view class="sku-list">
            <view v-for="(sku, index) in skus" :key="sku.uid" class="sku-item">
              <view class="sku-item-head">
                <text class="sku-index">规格 {{ index + 1 }}</text>
                <button
                  v-if="skus.length > 1"
                  class="sku-remove-btn"
                  :disabled="busy"
                  @tap="removeSku(index)"
                >
                  删除
                </button>
              </view>
              <view class="sku-top-row">
                <view v-if="sku.imagePath" class="sku-photo-box">
                  <image
                    class="sku-photo-img"
                    :src="sku.imagePath"
                    mode="aspectFill"
                    @tap="previewSkuImage(sku.imagePath)"
                  />
                  <button
                    class="sku-photo-remove"
                    aria-label="移除规格图"
                    :disabled="busy || choosingPhoto"
                    @tap.stop="sku.imagePath = ''"
                  >
                    ×
                  </button>
                </view>
                <button
                  v-else
                  :id="'sku-pick-img-' + index"
                  class="sku-photo-pick"
                  :disabled="busy || choosingPhoto"
                  @tap="pickSkuImage(index)"
                >
                  <UiIcon name="picture" :size="16" />
                  <text>规格图</text>
                </button>
                <view class="sku-name-col">
                  <input
                    :id="'sku-name-' + index"
                    v-model="sku.name"
                    class="field-input sku-name-input"
                    :always-embed="true"
                    maxlength="80"
                    placeholder="规格名称，如 500g 尝鲜装 / 粉色 M 码"
                    :disabled="busy"
                  />
                  <button
                    v-if="sku.imagePath"
                    class="sku-change-img-btn"
                    :disabled="busy || choosingPhoto"
                    @tap="pickSkuImage(index)"
                  >
                    更换规格图
                  </button>
                  <text v-else class="sku-img-opt-hint">规格图选填</text>
                </view>
              </view>
              <view class="sku-num-row">
                <view class="sku-num-col">
                  <text class="sku-num-label">售价（元）</text>
                  <input
                    :id="'sku-price-' + index"
                    v-model="sku.price"
                    class="field-input"
                    :always-embed="true"
                    type="digit"
                    maxlength="9"
                    placeholder="29.90"
                    :disabled="busy"
                  />
                </view>
                <view class="sku-num-col">
                  <text class="sku-num-label">库存（件）</text>
                  <input
                    :id="'sku-stock-' + index"
                    v-model="sku.stock"
                    class="field-input"
                    :always-embed="true"
                    type="number"
                    maxlength="6"
                    placeholder="20"
                    :disabled="busy"
                  />
                </view>
              </view>
            </view>
          </view>

          <button
            v-if="skus.length < MAX_SKUS"
            id="add-product-sku"
            class="sku-add-btn"
            :disabled="busy"
            @tap="addSku"
          >
            <UiIcon name="plus" :size="13" />
            <text>添加新规格（SKU）</text>
          </button>
        </view>

        <!-- 4. 详情图（1-10 张） -->
        <view class="card media-card">
          <view class="section-head">
            <view class="section-title-wrap">
              <text class="section-label">商品详情图</text>
              <text class="required-dot">*</text>
              <text class="count-pill">{{ detailImages.length }} / {{ MAX_DETAIL_IMAGES }}</text>
            </view>
            <text class="section-hint">至少 1 张，最多 10 张，详情页按顺序展示</text>
          </view>
          <view class="media-grid">
            <view v-for="(path, idx) in detailImages" :key="'detail-' + idx" class="media-tile">
              <image class="media-img" :src="path" mode="aspectFill" @tap="previewSlot('detail', idx)" />
              <text class="order-badge">{{ idx + 1 }}</text>
              <button
                class="media-remove-btn"
                :aria-label="'移除详情图 ' + (idx + 1)"
                :disabled="busy || choosingPhoto"
                @tap.stop="removeImage('detail', idx)"
              >
                ×
              </button>
            </view>
            <button
              v-if="detailImages.length < MAX_DETAIL_IMAGES"
              id="product-pick-detail"
              class="media-add-tile"
              :disabled="busy || choosingPhoto"
              @tap="pickImages('detail')"
            >
              <UiIcon name="picture" :size="22" />
              <text class="media-add-text">添加详情图</text>
            </button>
          </view>
        </view>

        <text v-if="uploadStatus" class="upload-progress">{{ uploadStatus }}</text>
        <text v-if="actionError" class="error">{{ actionError }}</text>

        <view class="dual-submit-bar">
          <button
            id="save-product-draft"
            class="draft-btn"
            :disabled="busy || choosingPhoto || !hasDraftContent"
            @tap="saveDraft"
          >
            存草稿
          </button>
          <button
            id="publish-store-product"
            class="primary publish-btn"
            :loading="busy"
            :disabled="busy || loading || choosingPhoto || !canPublish"
            @tap="publish"
          >
            立即上架发布
          </button>
        </view>
      </template>
    </template>
  </view>
</template>

<style scoped>
.product-publish-page {
  padding-bottom: calc(32px + env(safe-area-inset-bottom, 0px));
}
.publish-store-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding: 10px 13px;
  border-radius: 14px;
  background: var(--accent-wash);
  border: 1px solid var(--accent-edge);
}
.publish-store-badge {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--accent-soft);
}
.publish-store-name {
  flex: 1;
  min-width: 0;
  color: var(--ink);
  font-size: 14px;
  font-weight: 750;
}
.publish-draft-tag {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
}

.media-card,
.sku-card {
  padding: 14px;
}
.section-head {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-bottom: 11px;
}
.sku-head {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}
.section-title-wrap {
  display: flex;
  align-items: center;
  gap: 5px;
}
.section-label {
  color: var(--ink);
  font-size: 14.5px;
  font-weight: 800;
}
.required-dot {
  color: #d64b3a;
  font-size: 13px;
  font-weight: 800;
}
.count-pill {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 750;
}
.section-hint {
  color: var(--muted);
  font-size: 11.5px;
}
.sku-preview-text {
  color: #b44c1d;
  font-size: 12px;
  font-weight: 750;
}

.media-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.media-tile {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
}
.media-img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 12px;
  border: 1px solid var(--border);
}
.cover-badge,
.order-badge {
  position: absolute;
  left: 4px;
  bottom: 4px;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(38, 51, 36, 0.72);
  color: var(--accent);
  font-size: 10px;
  font-weight: 750;
}
.order-badge {
  color: #fff;
}
.set-cover-btn {
  position: absolute;
  left: 4px;
  bottom: 4px;
  padding: 2px 5px;
  border: 0;
  border-radius: 6px;
  background: rgba(38, 51, 36, 0.62);
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.2;
}
.media-remove-btn {
  position: absolute;
  top: -5px;
  right: -5px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 21px;
  height: 21px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(34, 30, 24, 0.8);
  color: #fff;
  font-size: 13px;
  line-height: 1;
}
.media-add-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  border: 1.5px dashed var(--border);
  border-radius: 12px;
  background: var(--accent-wash);
  color: var(--accent-ink);
}
.media-add-text {
  font-size: 11px;
  font-weight: 700;
}

.product-form-card {
  padding: 6px 14px;
}
.form-row {
  padding: 11px 0;
  border-bottom: 1px solid var(--border);
}
.form-row.last {
  border-bottom: 0;
}
.field-label {
  display: block;
  margin-bottom: 6px;
  color: #4f4a40;
  font-size: 12.5px;
  font-weight: 750;
}
.field-input {
  width: 100%;
  min-height: 40px;
  padding: 8px 11px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: var(--accent-wash);
  color: var(--ink);
  font-size: 14px;
}
.existing-cats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.existing-cats-label {
  color: var(--muted);
  font-size: 11.5px;
}
.existing-cat-chip {
  min-height: 26px;
  padding: 2px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 700;
}
.existing-cat-chip.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}
.field-textarea {
  width: 100%;
  min-height: 98px;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: var(--accent-wash);
  color: var(--ink);
  font-size: 14px;
  line-height: 1.5;
}

.sku-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sku-item {
  padding: 11px 12px;
  border: 1px solid var(--border);
  border-radius: 13px;
  background: var(--paper);
}
.sku-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.sku-index {
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 800;
}
.sku-remove-btn {
  min-height: 24px;
  padding: 1px 8px;
  border: 0;
  border-radius: 999px;
  background: #faeae4;
  color: #a63d30;
  font-size: 11px;
  font-weight: 700;
}
.sku-top-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.sku-photo-box {
  position: relative;
  width: 56px;
  height: 56px;
  flex: none;
}
.sku-photo-img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 10px;
  border: 1px solid var(--border);
}
.sku-photo-remove {
  position: absolute;
  top: -5px;
  right: -5px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 19px;
  height: 19px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(34, 30, 24, 0.78);
  color: #fff;
  font-size: 12px;
  line-height: 1;
}
.sku-photo-pick {
  display: flex;
  flex-direction: column;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 2px;
  width: 56px;
  height: 56px;
  padding: 0;
  border: 1.5px dashed var(--border);
  border-radius: 10px;
  background: #ffffff;
  color: var(--accent-ink);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.2;
}
.sku-name-col {
  flex: 1;
  min-width: 0;
}
.sku-name-input {
  margin-bottom: 4px;
  background: #ffffff;
}
.sku-img-opt-hint {
  display: block;
  color: #9c9485;
  font-size: 11px;
}
.sku-change-img-btn {
  display: inline-block;
  min-height: 22px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
}
.sku-num-row {
  display: flex;
  gap: 10px;
}
.sku-num-col {
  flex: 1;
  min-width: 0;
}
.sku-num-label {
  display: block;
  margin-bottom: 4px;
  color: var(--muted);
  font-size: 11.5px;
  font-weight: 650;
}
.sku-num-col .field-input {
  background: #ffffff;
}
.sku-add-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 100%;
  min-height: 40px;
  margin-top: 10px;
  border: 1.5px dashed var(--accent-edge);
  border-radius: 12px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 750;
}

.upload-progress {
  display: block;
  margin-top: 8px;
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
  text-align: center;
}

.dual-submit-bar {
  display: flex;
  align-items: stretch;
  gap: 10px;
  margin-top: 14px;
}
.draft-btn {
  flex: 1;
  min-height: 46px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: #ffffff;
  color: #4e4637;
  font-size: 14px;
  font-weight: 750;
}
.publish-btn {
  flex: 1.85;
  min-height: 46px;
  border-radius: 14px;
  font-size: 15px;
  font-weight: 800;
}
</style>
