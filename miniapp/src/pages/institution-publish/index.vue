<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import {
  institutionContent,
  institutionPermissions,
  institutionTypes,
  type ContentType,
  type InstitutionApplication,
} from '../../../../shared/institutions.mjs'
import { businessModules } from '../../../../src/h5/business'
import { categories } from '../../../../src/h5/catalog'
import { api, go, message, toast, user } from '../../lib/client'
import { chooseNativeLocation } from '../../lib/district'
import { institutionsPath } from '../../lib/institutions'
import { pageLoad, submitAction } from '../../lib/page'
import { postPhotoLimitMb, readPhoto } from '../../lib/photo'
import ChoiceField from '../../components/ChoiceField.vue'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import PostPhotoPicker from '../../components/PostPhotoPicker.vue'

const id = ref(''),
  application = ref<InstitutionApplication>()
const type = ref<ContentType>(),
  title = ref(''),
  description = ref(''),
  venue = ref('')
const date = ref(''),
  time = ref(''),
  price = ref(''),
  seats = ref('')
const point = ref<{ latitude: number; longitude: number }>(),
  images = ref<string[]>([]),
  choosing = ref(false)
const options = computed(() =>
  application.value
    ? institutionPermissions[application.value.type].map((id) => ({
        id,
        label: institutionContent[id].label,
      }))
    : []
)
const template = computed(() => (type.value ? institutionContent[type.value] : undefined))
const enrollment = computed(() => template.value?.kind === 'enrollment')
const product = computed(() => template.value?.kind === 'product')
const productCategory = ref('food'),
  stock = ref('')
let requestKey = ''
watch(
  [type, title, description, venue, date, time, price, seats, productCategory, stock, images, point],
  () => {
    requestKey = ''
  },
  { deep: true }
)
const productOptions = categories.filter((option) => ['food', 'care', 'toys', 'culture'].includes(option.id))
onLoad((o) => {
  id.value = o?.id || ''
})
const { busy, run, error: actionError } = submitAction()
const { error, loading, refresh } = pageLoad(
  async () => {
    if (!user.value) return
    const { items } = await api<{ items: InstitutionApplication[] }>(institutionsPath + '/mine')
    application.value = items.find((a) => a.id === id.value && a.status === 'approved' && a.available)
    if (!application.value) throw new Error('此项认证暂不可用于发布，请查看机构入驻记录')
    if (!options.value.some((o) => o.id === type.value)) type.value = options.value[0]?.id
  },
  () => {
    application.value = undefined
    title.value = ''
    description.value = ''
    images.value = []
    venue.value = ''
    point.value = undefined
    price.value = ''
    date.value = ''
    time.value = ''
    seats.value = ''
  }
)
watch(type, () => {
  actionError.value = ''
})
async function chooseVenue() {
  const page = getCurrentPages().slice(-1)[0]
  try {
    const place = await chooseNativeLocation(point.value, () => getCurrentPages().includes(page))
    if (!place || !getCurrentPages().includes(page)) return
    point.value = { latitude: place.latitude, longitude: place.longitude }
    venue.value = [place.address, place.name].filter(Boolean).join(' ').slice(0, 160)
  } catch (err) {
    toast(message(err))
  }
}
function publish() {
  if (!template.value || !application.value) return
  return run(async () => {
    const amount = price.value.trim(),
      count = seats.value.trim()
    if (amount && (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) > 100000))
      throw new Error('请输入有效的价格，最多两位小数')
    if (
      product.value &&
      (!Number(amount) || !/^\d+$/.test(stock.value) || Number(stock.value) > 100000 || !images.value.length)
    )
      throw new Error('商品请填写价格、库存并上传主图')
    if (enrollment.value && count && (!/^\d+$/.test(count) || Number(count) < 1 || Number(count) > 100000))
      throw new Error('请填写 1 至 100000 的整数名额')
    let startsAt: string | null = null
    if (enrollment.value) {
      const start = Date.parse(date.value + 'T' + time.value + ':00+08:00')
      if (!Number.isFinite(start) || start <= Date.now()) throw new Error('请选择未来的开始日期和时间')
      startsAt = new Date(start).toISOString()
    }
    const photos = await Promise.all(images.value.map((path) => readPhoto(path, postPhotoLimitMb)))
    requestKey ||=
      Date.now().toString(36) +
      '-' +
      Math.random().toString(36).slice(2) +
      '-' +
      Math.random().toString(36).slice(2)
    const result = await api<{ id: string; module: string }>(
      institutionsPath + '/applications/' + id.value + '/publications',
      'POST',
      {
        requestKey,
        type: type.value,
        title: title.value,
        description: description.value,
        venue: venue.value,
        location: point.value,
        startsAt,
        stock: product.value ? Number(stock.value) : enrollment.value && count ? Number(count) : null,
        ...(product.value ? { productCategory: productCategory.value } : {}),
        priceCents:
          template.value?.module !== 'charity' && Number(amount) > 0
            ? Math.round(Number(amount) * 100)
            : null,
        images: photos,
      },
      45000
    )
    toast('已发布')
    uni.redirectTo({
      url:
        '/pages/directory/index?module=' +
        encodeURIComponent(result.module) +
        '&id=' +
        encodeURIComponent(result.id),
    })
  })
}
</script>
<template>
  <view class="screen org-publish">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :error="error" :loading="loading" @retry="refresh" />
      <template v-if="application && template && !error">
        <view class="card">
          <text class="heading">{{ application.name }}</text>
          <text class="sub">
            {{ institutionTypes[application.type] }} · {{ application.storeName || '独立机构' }}
          </text>
        </view>
        <view v-if="application.type === 'merchant' && application.storeId" class="card">
          <text class="label">门店商品与周边服务</text>
          <view class="actions">
            <button class="small" @tap="type = 'goods'">发布商品</button>
            <button class="small" @tap="go('stores', { storeId: application.storeId })">发布周边服务</button>
          </view>
          <text class="sub">该门店已上架的商品和周边服务会同步展示在机构主页。</text>
        </view>
        <view class="card">
          <text class="label">发布类型</text>
          <ChoiceField
            :model-value="type || ''"
            :options="options"
            @update:model-value="type = $event as ContentType"
          />
          <text class="sub">
            展示于机构主页和「{{
              template.module === 'shop' ? '宠物品牌超市' : businessModules[template.module].title
            }}」
          </text>
          <template v-if="product">
            <text class="label">商品分类</text>
            <ChoiceField v-model="productCategory" :options="productOptions" />
            <text class="label">库存</text>
            <input v-model="stock" :always-embed="true" type="number" maxlength="6" placeholder="可售数量" />
          </template>
          <text class="label">标题</text>
          <input v-model="title" :always-embed="true" maxlength="120" placeholder="填写内容名称" />
          <text class="label">详情</text>
          <textarea v-model="description" maxlength="5000" placeholder="说明具体内容、适用对象和参与方式" />
          <text class="label">地点</text>
          <text v-if="application.type === 'hospital'" class="line">{{ application.siteAddress }}</text>
          <button v-else class="small" @tap="chooseVenue">
            {{ venue || application.siteAddress || '地图选择地点（选填）' }}
          </button>
          <template v-if="enrollment">
            <text class="label">开始时间（北京时间）</text>
            <view class="actions">
              <picker mode="date" :value="date" @change="date = $event.detail.value">
                <view class="field">{{ date || '选择日期' }}</view>
              </picker>
              <picker mode="time" :value="time" @change="time = $event.detail.value">
                <view class="field">{{ time || '选择时间' }}</view>
              </picker>
            </view>
            <text class="label">名额（选填）</text>
            <input
              v-model="seats"
              :always-embed="true"
              type="number"
              maxlength="6"
              placeholder="留空表示不限名额"
            />
          </template>
          <template v-if="template.module !== 'charity'">
            <text class="label">{{ product ? '商品单价（元）' : '价格（元，选填）' }}</text>
            <input v-model="price" :always-embed="true" type="digit" maxlength="9" placeholder="例如 59.90" />
          </template>
          <PostPhotoPicker
            v-model="images"
            v-model:choosing="choosing"
            :label="product ? '商品图片（首张作为主图）' : '内容配图'"
            :required="product"
            :disabled="busy"
          />
          <text v-if="actionError" class="error">{{ actionError }}</text>
          <button
            class="primary publish-button"
            :loading="busy"
            :disabled="
              busy ||
              loading ||
              choosing ||
              !title.trim() ||
              !description.trim() ||
              (enrollment && (!date || !time))
            "
            @tap="publish"
          >
            发布
          </button>
        </view>
      </template>
    </template>
  </view>
</template>
<style scoped>
.org-publish .label {
  margin-top: 14px;
}
.org-publish .label:first-child {
  margin-top: 0;
}
.org-publish .sub {
  margin-top: 7px;
}
.publish-button {
  width: 100%;
  margin-top: 18px;
}
</style>
