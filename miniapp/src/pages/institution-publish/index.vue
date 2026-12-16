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
import UiIcon from '../../components/UiIcon.vue'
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
const descriptionHints: Partial<Record<ContentType, string>> = {
  adoption: '介绍宠物的年龄、性格、健康状况和生活习惯',
  rescueNews: '记录救助经过、目前状况和后续安排',
  projectNews: '说明项目进度、已完成事项和下一步计划',
  recruitment: '说明志愿服务分工、时间要求及报名条件',
  donation: '说明需要的物资、接收方式和用途',
  place: '说明发车时间、接送范围、托运要求和费用包含的项目',
  hotel: '介绍可入住房型、携宠要求及配套设施',
  guide: '分享行程、沿途停靠点和带宠注意事项',
  outing: '介绍行程安排、携宠要求和报名须知',
  specialty: '介绍专科方向、出诊时间和预约方式',
  sessions: '说明接诊时段、接诊范围和预约方式',
  admission: '说明招生对象、入学要求和报名方式',
  classNotice: '说明开班时间、上课安排和报名条件',
}
const detailHint = computed(() => {
  if (!type.value) return ''
  return descriptionHints[type.value] || ({
    charity: '介绍项目内容、参与方式和注意事项',
    education: '介绍适合对象、课程安排和学习目标',
    medical: '说明服务范围、适用对象和到店须知',
    immortality: '介绍服务流程、陪伴方式和预约须知',
    travel: '介绍行程和携宠注意事项',
    shop: '介绍商品特点和使用方法',
  })[institutionContent[type.value].module]
})
const requestKey = usePublicationKey(() => [
  storeId.value, type.value, title.value, description.value, venue.value, originCity.value,
  destinationCity.value, date.value, time.value, price.value, seats.value, images.value, point.value,
  petType.value, petName.value, city.value, requirements.value,
])
onLoad(o => {
  storeId.value = o?.storeId || ''
  if (o?.type && Object.prototype.hasOwnProperty.call(institutionContent, o.type)) {
    type.value = o.type as ContentType
    uni.setNavigationBarTitle({ title: '发布' + institutionContent[type.value].label })
  } else uni.redirectTo({ url: '/pages/institution-hub/index?mode=publish' })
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
    const result = await api<{ id: string; module: string;reviewStatus?:string }>(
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
    if (result.reviewStatus && result.reviewStatus!=='approved') {
      uni.redirectTo({url:'/pages/my-content/index?tab=reviews'})
      return
    }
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
  <view class="pub-page">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :error="error" :loading="loading" @retry="refresh" />
      <template v-if="publisher && template && !error">
        <view class="pub-byline">
          <UiIcon name="entry-shop" :size="17" />
          <text class="pub-name">{{ publisher.storeName }}</text>
          <text v-if="template.module !== 'shop'" class="pub-note">{{ businessModules[template.module].title }}</text>
        </view>
        <view class="pub-section">
          <PostPhotoPicker v-model="images" v-model:choosing="choosing" appearance="publish"
            :label="type === 'adoption' ? '宠物照片' : '内容配图'" :disabled="busy" />
        </view>
        <view v-if="type === 'adoption'" class="pub-section">
          <view class="pub-head"><text class="pub-title">待领养宠物</text></view>
          <view class="pub-tags">
            <button v-for="item in petOptions" :key="item.id" class="pub-chip pet-kind"
              :class="{ selected: petType === item.id }" :disabled="busy" @tap="petType = item.id">{{ item.label }}</button>
          </view>
          <view class="pub-row">
            <view class="pub-col">
              <text class="pub-label">宠物名字</text>
              <input v-model="petName" class="pub-input" :always-embed="true" maxlength="60" placeholder="昵称（选填）" />
            </view>
            <view class="pub-col">
              <text class="pub-label">所在城市</text>
              <input v-model="city" class="pub-input" :always-embed="true" maxlength="60" placeholder="如南昌市" />
            </view>
          </view>
          <text class="pub-label">领养条件</text>
          <textarea v-model="requirements" class="pub-area requirements" :cursor-spacing="90"
            maxlength="500" placeholder="写明饲养条件、交接和回访安排" />
        </view>
        <view v-if="type === 'place'" class="pub-section">
          <view class="pub-head"><text class="pub-title">托运路线</text></view>
          <view class="pub-row route">
            <view class="pub-col">
              <text class="pub-note">出发城市</text>
              <input id="route-origin" class="pub-input" aria-label="出发城市" v-model="originCity"
                :always-embed="true" maxlength="32" placeholder="如南昌市" />
            </view>
            <text class="arrow">→</text>
            <view class="pub-col">
              <text class="pub-note">到达城市</text>
              <input id="route-destination" class="pub-input" aria-label="到达城市" v-model="destinationCity"
                :always-embed="true" maxlength="32" placeholder="如上海市" />
            </view>
          </view>
          <text v-if="originCity.trim() && destinationCity.trim() && !routeVenue" class="pub-error">请分别填写两个不同的城市</text>
        </view>
        <view class="pub-section">
          <view class="pub-head">
            <text class="pub-title">{{ template.label }}</text><text class="pub-note">标题和详情必填</text>
          </view>
          <input v-model="title" class="pub-input" :always-embed="true" aria-label="标题" :cursor-spacing="90"
            maxlength="120" :placeholder="'填写' + template.label + '标题'" />
          <view class="pub-detail">
            <textarea v-model="description" class="pub-area" :cursor-spacing="90"
              aria-label="详情" maxlength="5000" :placeholder="detailHint" />
            <text class="pub-count">{{ description.length }} / 5000</text>
          </view>
        </view>
        <view v-if="enrollment" class="pub-section">
          <view class="pub-head">
            <text class="pub-title">报名安排</text><text class="pub-note">北京时间</text>
          </view>
          <view class="pub-row">
            <picker class="pub-col" mode="date" :value="date" @change="date = $event.detail.value">
              <view class="pub-pick"><text>{{ date || '开始日期' }}</text><UiIcon name="account-appointments" :size="15" /></view>
            </picker>
            <picker class="pub-col" mode="time" :value="time" @change="time = $event.detail.value">
              <view class="pub-pick"><text>{{ time || '开始时间' }}</text><UiIcon name="down" :size="12" /></view>
            </picker>
          </view>
          <view class="pub-row number-row">
            <text>报名名额</text>
            <input class="pub-input pub-col" v-model="seats" :always-embed="true" :cursor-spacing="90"
              type="number" maxlength="6" placeholder="留空表示不限名额" />
          </view>
        </view>
        <view class="pub-section">
          <template v-if="type !== 'place'">
            <view class="pub-head">
              <text class="pub-title">{{ storeAddress ? '服务地点' : '地点' }}</text>
              <text class="pub-note">{{ storeAddress ? '使用门店地址' : '选填' }}</text>
            </view>
            <view v-if="storeAddress" class="pub-row venue">
              <UiIcon name="location" :size="16" />
              <text class="pub-col">{{ publisher.address || publisher.storeName }}</text>
            </view>
            <button v-else class="pub-pick venue" :disabled="busy" @tap="chooseVenue">
              <UiIcon name="location" :size="16" />
              <text class="pub-col">{{ venue || publisher.address || '在地图上选择地点' }}</text>
              <UiIcon name="right" :size="12" />
            </button>
          </template>
          <view v-if="template.module !== 'charity'" class="pub-row number-row">
            <text>价格（元）</text>
            <input v-model="price" class="pub-input pub-col" :always-embed="true" :cursor-spacing="90"
              type="digit" maxlength="9" placeholder="选填，如 59.90" />
          </view>
        </view>
        <view class="pub-footer">
          <text v-if="actionError" class="pub-error">{{ actionError }}</text>
          <button class="pub-primary" :loading="busy"
            :disabled="busy || loading || choosing || !title.trim() || !description.trim() ||
              (type === 'place' && !routeVenue) ||
              (type === 'adoption' && (!petType || !city.trim() || !requirements.trim())) ||
              (enrollment && (!date || !time))"
            @tap="publish">发布{{ template.label }}</button>
        </view>
      </template>
    </template>
  </view>
</template>

<style scoped>
.pet-kind { flex: 1 }
.requirements { height: 88px }
.route { background: var(--pub-fill); border-radius: 14px; padding: 12px 14px 5px }
.route .pub-input { padding: 0; font-weight: 650; font-size: 16px }
.arrow { font-size: 22px; color: var(--pub-green); padding-right: 8px }
.venue { text-align: left; font-weight: 500; font-size: 14px; overflow-wrap: anywhere }
.number-row { margin-top: 14px; font-weight: 600; justify-content: space-between }
.number-row:first-child { margin-top: 0 }
.number-row .pub-input { text-align: right; max-width: 60%; font-weight: 500 }
</style>
