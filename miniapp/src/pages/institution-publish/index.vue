<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { institutionContent, type ContentType } from '../../../../shared/institutions.mjs'
import { businessModules } from '../../../../src/h5/business'
import { transportVenue } from '../../../../src/h5/transport-routes'
import { api, message, toast, user } from '../../lib/client'
import { chooseNativeLocation } from '../../lib/district'
import { requireStorePublisher } from '../../lib/stores'
import { usePublicationKey } from '../../lib/publication-key'
import type { StorePublisher } from '../../lib/qualification-home'
import { pageLoad, submitAction } from '../../lib/page'
import { postPhotoLimitMb, readPhoto } from '../../lib/photo'
import ChoiceField from '../../components/ChoiceField.vue'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import PostPhotoPicker from '../../components/PostPhotoPicker.vue'

const storeId = ref('')
const publisher = ref<StorePublisher>()
const type = ref<ContentType>(),
  title = ref(''),
  description = ref(''),
  venue = ref('')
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
const template = computed(() => (type.value ? institutionContent[type.value] : undefined))
const enrollment = computed(() => template.value?.kind === 'enrollment')
const storeAddress = computed(() => template.value?.module === 'medical' || type.value === 'hospice')
const requestKey = usePublicationKey(() => [
  storeId.value, type.value, title.value, description.value, venue.value, originCity.value,
  destinationCity.value, date.value, time.value, price.value, seats.value, images.value, point.value,
  petType.value, petName.value, city.value, requirements.value,
])
onLoad(o => {
  storeId.value = o?.storeId || ''
  if (o?.type && Object.prototype.hasOwnProperty.call(institutionContent, o.type)) type.value = o.type as ContentType
  else uni.redirectTo({ url: '/pages/institution-hub/index?mode=publish' })
})
const { busy, run, error: actionError } = submitAction()
const { error, loading, refresh } = pageLoad(
  async () => {
    if (!user.value || !type.value) return
    const current = await requireStorePublisher(type.value, storeId.value)
    storeId.value = current.storeId
    if (type.value === 'goods') {
      uni.redirectTo({ url: '/pages/store-product/index?storeId=' + encodeURIComponent(current.storeId) })
      return
    }
    publisher.value = current
  },
  () => {
    publisher.value = undefined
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
  const owner = user.value?.id
  if (!owner || !template.value || !publisher.value || loading.value || error.value) return
  return run(async () => {
    const amount = price.value.trim(),
      count = seats.value.trim()
    if (type.value === 'place' && !routeVenue.value) throw new Error('请填写两个不同的城市作为起点和终点')
    if (amount && (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) > 100000))
      throw new Error('请输入有效的价格，最多两位小数')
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
    if (owner !== user.value?.id) return
    const result = await api<{ id: string; module: string }>(
      '/h5/stores/mine/publications',
      'POST',
      {
        storeId: storeId.value,
        requestKey: requestKey(),
        type: type.value,
        ...(type.value === 'adoption' ? {adoption:{ petName:petName.value, petType:petType.value, city:city.value, requirements:requirements.value }} : {}),
        title: title.value,
        description: description.value,
        venue: type.value === 'place' ? routeVenue.value : venue.value,
        location: type.value === 'place' ? undefined : point.value,
        startsAt,
        stock: enrollment.value && count ? Number(count) : null,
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
      <template v-if="publisher && template && !error">
        <view class="card">
          <text class="heading">发布到 · {{ publisher.storeName }}</text>
        </view>
        <view class="card">
          <text class="label">发布类型</text>
          <text class="line">{{ template.label }}</text>
          <text v-if="template.module !== 'shop'" class="sub">展示于门店主页和「{{ businessModules[template.module].title }}」</text>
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
            <text v-if="storeAddress" class="line">{{ publisher.address || '使用门店地址' }}</text>
            <button v-else class="small" @tap="chooseVenue">
              {{ venue || publisher.address || '地图选择地点（选填）' }}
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
            <text class="label">价格（元，选填）</text>
            <input v-model="price" :always-embed="true" type="digit" maxlength="9" placeholder="例如 59.90" />
          </template>
          <PostPhotoPicker
            v-model="images"
            v-model:choosing="choosing"
            label="内容配图"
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
