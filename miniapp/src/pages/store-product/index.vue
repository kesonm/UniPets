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
import { compactYuan, discountFoldText, saveAmountText, type Placement } from '../../lib/promotions'

interface DraftSkuRow {
  uid: number
  name: string
  price: string
  originalPrice: string
  stock: string
  imagePath: string
}

const primaryCategories = productCategoryList.map(item => ({ id: item.id, label: item.label }))
const promoOptions: { id: '' | Placement; label: string; tag: string; hint: string }[] = [
  { id: '', label: '普通上架', tag: '', hint: '填写原价后，商品详情将自动展示划线原价与折扣' },
  { id: 'deal', label: '今日特惠', tag: '特惠价', hint: '审核通过后自动加入「今日特惠」，首页自动汇总最低价与原价' },
  { id: 'hot', label: '今日爆款', tag: '爆款价', hint: '审核通过后自动加入「今日爆款」，首页自动汇总最低价与原价' },
]

const MAX_MAIN_IMAGES = 5
const MAX_DETAIL_IMAGES = 10
const MAX_SKUS = 20

let nextSkuUid = 1
function createSku(name = '', price = '', stock = '20', imagePath = '', originalPrice = ''): DraftSkuRow {
  return { uid: nextSkuUid++, name, price, originalPrice, stock, imagePath }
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
const imageGroups = computed(() => [
  { slot: 'main' as const, label: '商品主图', images: mainImages.value, limit: MAX_MAIN_IMAGES, hint: '首张为封面' },
  { slot: 'detail' as const, label: '商品详情图', images: detailImages.value, limit: MAX_DETAIL_IMAGES, hint: '按顺序展示' },
])
const skus = ref<DraftSkuRow[]>([createSku('标准规格', '', '20')])
const promotionPlacement = ref<'' | Placement>('')
const choosingPhoto = ref(false)
const uploadStatus = ref('')
const hydrated = ref(false)
const requestKey = usePublicationKey(() => [
  storeId.value, category.value, storeCategory.value, title.value, description.value,
  promotionPlacement.value, skus.value, mainImages.value, detailImages.value,
])

const activePromoOption = computed(
  () => promoOptions.find(opt => opt.id === promotionPlacement.value) ?? promoOptions[0],
)
const skuPriceLabel = computed(() => {
  if (promotionPlacement.value === 'deal') return '特惠价（元）'
  if (promotionPlacement.value === 'hot') return '爆款价（元）'
  return '售价（元）'
})

const promoPreview = computed(() => {
  const validRows = skus.value
    .map(s => {
      const p = Number(s.price.trim())
      const o = Number(s.originalPrice.trim())
      if (!Number.isFinite(p) || p <= 0) return null
      const priceCents = Math.round(p * 100)
      const originalCents = Number.isFinite(o) && o > p ? Math.round(o * 100) : null
      return { priceCents, originalCents }
    })
    .filter((v): v is { priceCents: number; originalCents: number | null } => v !== null)
  if (!validRows.length) return null
  const minPrice = Math.min(...validRows.map(v => v.priceCents))
  const lowestOriginals = validRows
    .filter(v => v.priceCents === minPrice && v.originalCents !== null)
    .map(v => v.originalCents as number)
  const originalCents = lowestOriginals.length ? Math.max(...lowestOriginals) : null
  const fold = discountFoldText(minPrice, originalCents)
  const save = saveAmountText(minPrice, originalCents)
  return {
    priceText: compactYuan(minPrice),
    originalText: originalCents ? compactYuan(originalCents) : '',
    badge: fold || save,
    saveText: fold && save ? save : '',
    tag: activePromoOption.value.tag || (originalCents ? '优惠价' : ''),
    hasMultiPrice: new Set(validRows.map(v => v.priceCents)).size > 1,
  }
})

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
      if (p.promotionPlacement === 'deal' || p.promotionPlacement === 'hot') {
        promotionPlacement.value = p.promotionPlacement
      }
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
            typeof row.originalPrice === 'string' ? row.originalPrice : '',
          ),
        )
      } else if (typeof p.price === 'string' || typeof p.stock === 'string') {
        skus.value = [
          createSku(
            '标准规格',
            typeof p.price === 'string' ? p.price : '',
            typeof p.stock === 'string' ? p.stock : '20',
            '',
            typeof p.originalPrice === 'string' ? p.originalPrice : '',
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
    promotionPlacement.value = ''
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
  skus.value.push(createSku('', skus.value[0]?.price || '', '20', '', skus.value[0]?.originalPrice || ''))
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
    const priceCents = Math.round(Number(amount) * 100)
    const originalText = row.originalPrice.trim()
    let originalPriceCents: number | null = null
    if (originalText) {
      if (!/^\d+(\.\d{1,2})?$/.test(originalText) || Number(originalText) <= 0 || Number(originalText) > 100000) {
        throw new Error(`请填写「${name}」正确的原价（0.01 ~ 100000 元）`)
      }
      originalPriceCents = Math.round(Number(originalText) * 100)
      if (originalPriceCents <= priceCents) {
        throw new Error(`「${name}」的原价应高于当前售价`)
      }
    }
    const stockText = row.stock.trim()
    if (!/^\d+$/.test(stockText) || Number(stockText) > 100000) {
      throw new Error(`请填写「${name}」正确的库存（0 ~ 100000 件）`)
    }
    return {
      name,
      priceCents,
      originalPriceCents,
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
          promotionPlacement: promotionPlacement.value || null,
          skus: skus.value.map(({ name, price, originalPrice, stock, imagePath }) => ({
            name,
            price,
            originalPrice,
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
      const { id, skuIds, published, reviewStatus:previousStatus } = await api<{ id: string; skuIds: string[]; published?: boolean; reviewStatus?:string }>(
        '/h5/catalog/store-products',
        'POST',
        {
          storeId: storeId.value,
          requestKey: requestKey(),
          category: category.value,
          storeCategory: storeCategory.value.trim() || null,
          title: title.value.trim(),
          description: description.value.trim(),
          promotionPlacement: promotionPlacement.value || null,
          skus: parsedSkus,
          pendingMedia: true,
        },
        35000,
      )
      if (owner !== user.value?.id) return
      // A lost final response may mean the original item is already on sale.
      let reviewStatus=previousStatus
      if (!published && !previousStatus) {
        if (skuIds?.length !== parsedSkus.length) throw new Error('未能获取商品规格，请重试')
        await uploadProductImages(id, 'main', mainImages.value)
        await uploadProductImages(id, 'detail', detailImages.value)
        await uploadSkuImages(id, skuIds)
        if (owner !== user.value?.id) return
        uploadStatus.value = '正在提交审核…'
        reviewStatus=(await api<{reviewStatus?:string}>(`/h5/catalog/store-products/${encodeURIComponent(id)}/publish`, 'POST', {})).reviewStatus
      }
      if (owner !== user.value?.id) return
      if (draftId.value) {
        await deleteStoreDraft(draftId.value).catch(() => {})
      }
      if (reviewStatus && reviewStatus!=='approved') {
      uni.redirectTo({url:'/pages/my-content/index?tab=reviews'})
      return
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
  <view class="pub-page">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading && !hydrated" :error="error" @retry="refresh" />
      <template v-if="store && hydrated && !error">
        <view class="pub-byline">
          <UiIcon name="entry-shop" :size="17" />
          <text class="pub-name">{{ store.storeName }}</text>
          <text v-if="draftId" class="pub-note">编辑草稿</text>
        </view>

        <view class="pub-section">
          <view class="pub-head">
            <text class="pub-title">商品图片</text>
            <text class="pub-note">主图和详情图各至少 1 张</text>
          </view>
          <view class="media-groups" :class="{ paired: !mainImages.length && !detailImages.length }">
            <view v-for="group in imageGroups" :key="group.slot">
              <view v-if="group.images.length" class="media-head">
                <text>{{ group.label }}</text>
                <text class="pub-count">{{ group.images.length }}/{{ group.limit }} · {{ group.hint }}</text>
              </view>
              <view class="media-grid" :class="{ 'media-empty': !group.images.length }">
                <view v-for="(path, idx) in group.images" :key="idx" class="media-tile">
                  <image class="media-img" :src="path" mode="aspectFill" @tap="previewSlot(group.slot, idx)" />
                  <text v-if="group.slot === 'detail'" class="media-badge">{{ idx + 1 }}</text>
                  <text v-else-if="idx === 0" class="media-badge cover">封面</text>
                  <button
                    v-else
                    class="media-badge"
                    :disabled="busy || choosingPhoto"
                    @tap.stop="makeMainCover(idx)"
                  >设封面</button>
                  <button
                    class="image-remove"
                    :aria-label="'移除' + group.label + (idx + 1)"
                    :disabled="busy || choosingPhoto"
                    @tap.stop="removeImage(group.slot, idx)"
                  >×</button>
                </view>
                <button
                  v-if="group.images.length < group.limit"
                  :id="group.slot === 'main' ? 'product-pick-main' : 'product-pick-detail'"
                  class="media-add"
                  :aria-label="'添加' + group.label"
                  :disabled="busy || choosingPhoto"
                  @tap="pickImages(group.slot)"
                >
                  <UiIcon :name="group.images.length ? 'plus' : 'picture'" :size="group.images.length ? 18 : 23" />
                  <text v-if="group.images.length">继续添加</text>
                  <template v-else>
                    <text class="media-label">添加{{ group.label }}</text>
                    <text class="pub-count">{{ group.hint }} · 最多 {{ group.limit }} 张</text>
                  </template>
                </button>
              </view>
            </view>
          </view>
        </view>

        <view class="pub-section">
          <view class="pub-head">
            <text class="pub-title">商品信息</text>
          </view>
          <view class="product-label">
            <text>商品名称</text>
            <text class="pub-count">{{ title.length }}/120</text>
          </view>
          <input
            id="product-title"
            v-model="title"
            class="pub-input"
            :always-embed="true"
            :cursor-spacing="90"
            maxlength="120"
            placeholder="例如 冻干鸡胸肉小零食（猫狗通用）"
            :disabled="busy"
          />
          <view class="product-label">
            <text>商品说明</text>
            <text class="pub-count">{{ description.length }}/5000</text>
          </view>
          <textarea
            id="product-description"
            v-model="description"
            class="pub-area"
            maxlength="5000"
            :cursor-spacing="90"
            placeholder="介绍商品特点、适用宠物、发货和售后说明"
            :disabled="busy"
          />
          <view class="pub-row">
            <view class="category-primary">
              <text class="pub-label">商品分类</text>
              <ChoiceField
                v-model="category"
                :options="primaryCategories"
                appearance="publish"
                :disabled="busy"
                placeholder="选择分类"
              />
            </view>
            <view class="pub-col">
              <text class="pub-label">店铺子分类 <text class="pub-count">选填</text></text>
              <input
                id="product-category"
                v-model="storeCategory"
                class="pub-input"
                :always-embed="true"
                :cursor-spacing="90"
                maxlength="24"
                :placeholder="'输入' + currentCategoryLabel + '子类'"
                :disabled="busy"
              />
            </view>
          </view>
          <view v-if="existingSubcategories.length" class="pub-tags existing-cats">
            <button
              v-for="cat in existingSubcategories"
              :key="cat"
              class="pub-chip existing-cat"
              :class="{ selected: storeCategory.trim() === cat }"
              :disabled="busy"
              @tap="storeCategory = cat"
            >{{ cat }}</button>
          </view>
        </view>

        <view class="pub-section">
          <view class="pub-head">
            <text class="pub-title">营销活动与价格展示</text>
            <text class="pub-note">可选</text>
          </view>
          <view class="promo-selector">
            <button
              v-for="opt in promoOptions"
              :key="opt.id || 'none'"
              :class="['promo-opt', opt.id || 'none', { active: promotionPlacement === opt.id }]"
              :disabled="busy"
              @tap="promotionPlacement = opt.id"
            >
              <text class="promo-opt-title">{{ opt.label }}</text>
              <text v-if="opt.tag" class="promo-opt-sub">{{ opt.tag }}</text>
            </button>
          </view>
          <text class="promo-hint">{{ activePromoOption.hint }}</text>
          <view v-if="promoPreview && (promoPreview.originalText || promotionPlacement)" :class="['promo-live-card', promotionPlacement || 'deal']">
            <text class="promo-live-caption">买家端展示预览</text>
            <view class="promo-live-row">
              <text v-if="promoPreview.tag" :class="['promo-live-tag', promotionPlacement || 'deal']">{{ promoPreview.tag }}</text>
              <text class="promo-live-yen">¥</text>
              <text class="promo-live-price">{{ promoPreview.priceText }}</text>
              <text v-if="promoPreview.hasMultiPrice" class="promo-live-unit">起</text>
              <text v-if="promoPreview.originalText" class="promo-live-orig">¥{{ promoPreview.originalText }}</text>
              <text v-if="promoPreview.badge" class="promo-live-badge">{{ promoPreview.badge }}</text>
            </view>
          </view>
        </view>

        <view class="pub-section">
          <view class="pub-head">
            <text class="pub-title">规格与库存</text>
            <text class="pub-count">{{ skus.length }}/{{ MAX_SKUS }}</text>
          </view>
          <text class="price-summary">{{ pricePreview }}</text>
          <view v-for="(sku, index) in skus" :key="sku.uid" class="sku-item">
            <view class="sku-heading">
              <text>规格 {{ index + 1 }}</text>
              <button
                v-if="skus.length > 1"
                class="remove-sku"
                :aria-label="'删除规格 ' + (index + 1)"
                :disabled="busy || choosingPhoto"
                @tap="removeSku(index)"
              >删除</button>
            </view>
            <view class="pub-row sku-row">
              <view v-if="sku.imagePath" class="sku-cover">
                <view class="media-tile">
                  <image
                    class="media-img"
                    :src="sku.imagePath"
                    mode="aspectFill"
                    @tap="previewSkuImage(sku.imagePath)"
                  />
                  <button
                    class="image-remove"
                    aria-label="移除规格图"
                    :disabled="busy || choosingPhoto"
                    @tap.stop="sku.imagePath = ''"
                  >×</button>
                </view>
                <button
                  class="change-sku-photo"
                  :disabled="busy || choosingPhoto"
                  @tap="pickSkuImage(index)"
                >更换图片</button>
              </view>
              <button
                v-else
                :id="'sku-pick-img-' + index"
                class="sku-cover sku-add-photo"
                :disabled="busy || choosingPhoto"
                @tap="pickSkuImage(index)"
              >
                <UiIcon name="picture" :size="18" />
                <text>规格图</text>
                <text class="pub-count">选填</text>
              </button>
              <view class="pub-col">
                <input
                  :id="'sku-name-' + index"
                  v-model="sku.name"
                  class="pub-input"
                  :always-embed="true"
                  :cursor-spacing="90"
                  maxlength="80"
                  placeholder="规格名称，如 500g 尝鲜装"
                  :disabled="busy"
                />
                <view class="pub-row">
                  <view class="pub-col">
                    <text class="sku-label">{{ skuPriceLabel }}</text>
                    <input
                      :id="'sku-price-' + index"
                      v-model="sku.price"
                      class="pub-input"
                      :always-embed="true"
                      :cursor-spacing="90"
                      type="digit"
                      maxlength="9"
                      placeholder="29.90"
                      :disabled="busy"
                    />
                  </view>
                  <view class="pub-col">
                    <text class="sku-label">原价/划线价 <text class="pub-count">选填</text></text>
                    <input
                      :id="'sku-original-price-' + index"
                      v-model="sku.originalPrice"
                      class="pub-input"
                      :always-embed="true"
                      :cursor-spacing="90"
                      type="digit"
                      maxlength="9"
                      placeholder="高于售价"
                      :disabled="busy"
                    />
                  </view>
                </view>
                <view class="sku-stock-row">
                  <text class="sku-label">库存（件）</text>
                  <input
                    :id="'sku-stock-' + index"
                    v-model="sku.stock"
                    class="pub-input sku-stock-input"
                    :always-embed="true"
                    :cursor-spacing="90"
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
            class="sku-add"
            :disabled="busy || choosingPhoto"
            @tap="addSku"
          >
            <UiIcon name="plus" :size="13" />
            <text>添加规格</text>
          </button>
        </view>

        <view class="pub-footer">
          <text v-if="uploadStatus" class="product-status">{{ uploadStatus }}</text>
          <text v-else-if="actionError" class="pub-error">{{ actionError }}</text>
          <button
            id="save-product-draft"
            class="pub-secondary"
            :disabled="busy || choosingPhoto || !hasDraftContent"
            @tap="saveDraft"
          >存草稿</button>
          <button
            id="publish-store-product"
            class="pub-primary"
            :loading="busy"
            :disabled="busy || loading || choosingPhoto || !canPublish"
            @tap="publish"
          >立即上架</button>
        </view>
      </template>
    </template>
  </view>
</template>

<style scoped>
.media-groups { display: grid; gap: 14px; }
.media-groups.paired { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.media-head, .product-label, .sku-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 7px;
  color: var(--ink);
  font-size: 13px;
  font-weight: 650;
}
.media-head { margin-bottom: 10px; }
.media-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
.media-empty { display: block; }
.media-tile { position: relative; width: 100%; padding-top: 100%; }
.media-img { position: absolute; top: 0; left: 0; width: 100%; height: 100%; border-radius: 12px; }
.media-badge {
  position: absolute;
  left: 3px;
  bottom: 3px;
  padding: 0 6px;
  border: 0;
  border-radius: 7px;
  background: rgba(22, 34, 24, .72);
  color: white;
  font-size: 11px;
  font-weight: 600;
  line-height: 23px;
}
.cover { background: #416438; }
.image-remove {
  position: absolute;
  top: -4px;
  right: -4px;
  width: 23px;
  height: 23px;
  padding: 0;
  border: 1px solid white;
  border-radius: 50%;
  background: rgba(22,34,24,.78);
  color: white;
  font-size: 15px;
  line-height: 20px;
}
.media-add, .sku-add-photo, .sku-add {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 4px;
  padding: 0;
  width: 100%;
  border: 0;
  border-radius: 12px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
}
.media-add, .sku-add-photo {
  border: 1px dashed #bacbb0;
  background: #f5f8f1;
  color: #48603d;
}
.media-add { aspect-ratio: 1; min-height: 60px; }
.media-empty .media-add {
  aspect-ratio: auto;
  flex-direction: row;
  gap: 8px;
}
.paired .media-add { min-height: 104px; flex-direction: column; gap: 5px; }
.media-label { font-size: 14px; font-weight: 700; }
.product-label { margin-top: 14px; }
.category-primary { width: 39%; }
.existing-cats { margin-top: 10px; }
button.existing-cat { max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
.price-summary {
  display: block;
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.sku-item { padding: 12px 0; }
.sku-item + .sku-item { border-top: 1px solid var(--border); }
.sku-heading { min-height: 28px; }
.remove-sku, .change-sku-photo {
  border: 0;
  background: transparent;
  padding: 3px 0;
  font-size: 12px;
  font-weight: 500;
  color: var(--accent-strong);
}
.remove-sku { color: #a74a39; min-height: 30px; padding-left: 12px; }
.sku-row { align-items: flex-start; }
.sku-cover { flex: none; width: 66px; }
.sku-add-photo { min-height: 82px; gap: 2px; }
.change-sku-photo { width: 100%; min-height: 34px; }
.sku-label { display: block; color: var(--muted); font-size: 12px; margin: 8px 0 4px; }
.sku-stock-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 8px; }
.sku-stock-row .sku-label { margin: 0; flex: none; }
.sku-stock-input { width: 120px; text-align: right; }
.promo-selector { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.promo-opt {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  min-height: 48px; margin: 0; padding: 6px 6px; border-radius: 12px;
  border: 1px solid #e3ded1; background: #faf8f2; color: #54594f;
}
.promo-opt::after { border: 0; }
.promo-opt-title { font-size: 13px; font-weight: 700; line-height: 18px; }
.promo-opt-sub { font-size: 10.5px; font-weight: 600; opacity: 0.78; line-height: 14px; }
.promo-opt.none.active { border-color: #2f5241; background: #eef4ef; color: #244535; }
.promo-opt.deal.active { border-color: #dc682c; background: linear-gradient(135deg, #fff3e8 0%, #ffe6d2 100%); color: #b54516; }
.promo-opt.hot.active { border-color: #267a54; background: linear-gradient(135deg, #ebf7f0 0%, #d8f0e2 100%); color: #195f3f; }
.promo-hint { display: block; margin-top: 8px; color: var(--muted); font-size: 12px; line-height: 1.45; }
.promo-live-card {
  margin-top: 10px; padding: 9px 12px; border-radius: 12px;
  border: 1px solid #f0d7c2; background: linear-gradient(135deg, #fff9f2 0%, #fff1e4 100%);
}
.promo-live-card.hot {
  border-color: #c8e5d5; background: linear-gradient(135deg, #f4fbf7 0%, #e7f6ee 100%);
}
.promo-live-caption { display: block; font-size: 11px; color: #7a6f62; margin-bottom: 4px; }
.promo-live-row { display: flex; align-items: baseline; flex-wrap: wrap; gap: 5px; }
.promo-live-tag {
  padding: 2px 6px; border-radius: 5px; color: #fff; font-size: 10.5px; font-weight: 800; line-height: 14px;
  background: linear-gradient(135deg, #e85d2a 0%, #c83d19 100%);
}
.promo-live-tag.hot { background: linear-gradient(135deg, #258057 0%, #175c3e 100%); }
.promo-live-yen { color: #c83b18; font-size: 12px; font-weight: 800; }
.promo-live-price { color: #c83b18; font-size: 20px; font-weight: 900; line-height: 1; }
.promo-live-unit { color: #b25236; font-size: 11px; font-weight: 700; }
.promo-live-orig { color: #92877a; font-size: 12px; text-decoration: line-through; }
.promo-live-badge {
  padding: 1px 6px; border-radius: 999px; border: 1px solid rgba(208, 68, 28, 0.28);
  background: #fff0ea; color: #c83b18; font-size: 10.5px; font-weight: 700;
}
.sku-add {
  flex-direction: row;
  gap: 6px;
  min-height: 42px;
  font-size: 14px;
  border-radius: 22px;
  background: var(--accent-soft);
}
.product-status {
  flex-basis: 100%;
  color: var(--accent-ink);
  font-size: 12px;
  text-align: center;
  overflow-wrap: anywhere;
}
@media (max-width: 345px) {
  .media-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sku-cover { width: 56px; }
  .sku-row .pub-input { padding: 0 8px; font-size: 13px; }
}
</style>
