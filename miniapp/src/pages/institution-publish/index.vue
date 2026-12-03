<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import {
  institutionContent, isClinical,
  institutionPermissions,
  institutionTypes,
  type ContentType,
  type InstitutionApplication,
} from '../../../../shared/institutions.mjs'
import { businessModules } from '../../../../src/h5/business'
import { transportVenue } from '../../../../src/h5/transport-routes'
import { categories } from '../../../../src/h5/catalog'
import { api, message, toast, user } from '../../lib/client'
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
const fixedType = ref<ContentType>()
const petType = ref('')
const petName = ref('')
const city = ref('')
const originCity = ref('')
const destinationCity = ref('')
const routeVenue = computed(() => transportVenue(originCity.value, destinationCity.value))
const requirements = ref('')
const petOptions = [{id:'cat',label:'猫'},{id:'dog',label:'狗'},{id:'rabbit',label:'兔'},{id:'other',label:'其他'}]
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
  [type, title, description, venue, originCity, destinationCity, date, time, price, seats, productCategory, stock, images, point, petType, petName, city, requirements],
  () => {
    requestKey = ''
  },
  { deep: true }
)
const productOptions = categories.filter((option) => ['food', 'care', 'toys', 'culture'].includes(option.id))
onLoad((o) => {
  id.value = o?.id || ''
  if(o?.type && Object.prototype.hasOwnProperty.call(institutionContent,o.type)) fixedType.value = type.value = o.type as ContentType
})
const { busy, run, error: actionError } = submitAction()
const { error, loading, refresh } = pageLoad(
  async () => {
    if (!user.value) return
    const { items } = await api<{ items: InstitutionApplication[] }>(institutionsPath + '/workspace')
    application.value = items.find((a) => a.id === id.value && a.status === 'approved' && a.available)
    if (!application.value) throw new Error('此项资质暂不可用于发布，请在「我的」查看对应资质')
    if (fixedType.value && !options.value.some(o => o.id === fixedType.value)) throw new Error('当前资质没有这项发布权限')
    if (!options.value.some((o) => o.id === type.value)) type.value = options.value[0]?.id
  },
  () => {
    application.value = undefined
    title.value = ''
    description.value = ''
    images.value = []
    petName.value = petType.value = city.value = requirements.value = ''
    venue.value = ''
    originCity.value = destinationCity.value = ''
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
    if (type.value === 'place' && !routeVenue.value) throw new Error('请填写两个不同的城市作为起点和终点')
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
    if (type.value === 'adoption' && (!petType.value || !city.value.trim() || !requirements.value.trim())) throw new Error('请补齐宠物类型、城市和领养条件')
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
        ...(type.value === 'adoption' ? {adoption:{ petName:petName.value, petType:petType.value, city:city.value, requirements:requirements.value }} : {}),
        title: title.value,
        description: description.value,
        venue: type.value === 'place' ? routeVenue.value : venue.value,
        location: type.value === 'place' ? undefined : point.value,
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
    const showDetail = () => uni.redirectTo({
      url:
        '/pages/directory/index?module=' +
        encodeURIComponent(result.module) +
        '&id=' +
        encodeURIComponent(result.id),
    })
    const pages = getCurrentPages()
    if (pages[pages.length - 2]?.route === 'pages/immortality-list/index') {
      uni.navigateBack({ fail: showDetail })
    } else {
      showDetail()
    }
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
          <text class="heading">发布到 · {{ application.subjectName || application.storeName || application.name }}</text>
          <text class="sub">
            {{ institutionTypes[application.type] }}
          </text>
        </view>
        <view class="card">
          <text class="label">发布类型</text>
          <text v-if="fixedType" class="line">{{ template.label }}</text>
          <ChoiceField v-else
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
          <template v-if="type === 'adoption'">
            <text class="label">宠物类型</text><ChoiceField v-model="petType" :options="petOptions" placeholder="选择宠物类型" />
            <text class="label">宠物名字（选填）</text><input v-model="petName" :always-embed="true" maxlength="60" placeholder="这只宠物叫什么" />
            <text class="label">所在城市</text><input v-model="city" :always-embed="true" maxlength="60" placeholder="例如 南昌市" />
            <text class="label">领养条件</text><textarea v-model="requirements" maxlength="500" placeholder="说明饲养条件、交接和回访安排" />
          </template>
          <text class="label">标题</text>
          <input v-model="title" :always-embed="true" maxlength="120" placeholder="填写内容名称" />
          <text class="label">详情</text>
          <textarea v-model="description" maxlength="5000" placeholder="说明具体内容、适用对象和参与方式" />
          <template v-if="type === 'place'">
            <text class="label">出发城市</text>
            <input id="route-origin" aria-label="出发城市" v-model="originCity" :always-embed="true" maxlength="32" placeholder="如 南昌市" />
            <text class="label">到达城市</text>
            <input id="route-destination" aria-label="到达城市" v-model="destinationCity" :always-embed="true" maxlength="32" placeholder="如 上海市" />
            <text v-if="originCity.trim() && destinationCity.trim() && !routeVenue" class="error">请分别填写两个不同的城市</text>
          </template>
          <template v-else>
            <text class="label">地点</text>
            <text v-if="isClinical(application.type)" class="line">{{ application.siteAddress }}</text>
            <button v-else class="small" @tap="chooseVenue">
              {{ venue || application.siteAddress || '地图选择地点（选填）' }}
            </button>
          </template>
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
              (type === 'place' && !routeVenue) ||
              (type === 'adoption' && (!petType || !city.trim() || !requirements.trim())) ||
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
