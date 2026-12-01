<script setup lang="ts">
import { computed, ref } from 'vue'
import { institutionContent } from '../../../../shared/institutions.mjs'
import { institutionImage } from '../../lib/institutions'
import { onHide, onLoad, onPageScroll } from '@dcloudio/uni-app'
import { businessModules, isBusinessModule, type Listing } from '../../../../src/h5/business'
import { transportRouteFor } from '../../../../src/h5/transport-routes'
import type { H5Event, H5EventRegistration, H5TrainingCourse } from '../../../../src/h5/types'
import type { Pet } from '../../../../src/lib/types'
import { api, user, go, productCover, toast } from '../../lib/client'
import { listPets } from '../../lib/pets'
import { addProduct, money } from '../../lib/cart'
import { recordInstitutionVisit } from '../../lib/home'
import { searchListings } from '../../lib/directory'
import { pageLoad, submitAction } from '../../lib/page'
import { selectedLocation } from '../../lib/location'
import { useMenuLayout } from '../../lib/tab-page'
import BrowseLocation from '../../components/BrowseLocation.vue'
import BrowseToolbar from '../../components/BrowseToolbar.vue'
import ChoiceField from '../../components/ChoiceField.vue'
import AdoptionPanel from '../../components/AdoptionPanel.vue'
import DirectoryListing from '../../components/DirectoryListing.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'
import MedicalChannel from '../../components/MedicalChannel.vue'
import MedicalProjectDetail from '../../components/MedicalProjectDetail.vue'
import LoginCard from '../../components/LoginCard.vue'
import StoreLink from '../../components/StoreLink.vue'
import LoadState from '../../components/LoadState.vue'
import PetPicker from '../../components/PetPicker.vue'
import ShopShelf from '../../components/ShopShelf.vue'
import TravelChannel from '../../components/TravelChannel.vue'
const layout = useMenuLayout()
const names: Record<string, string> = {
  events: '宠物赛事',
  training: '宠物培训与考证',
  friends: '宠友社群',
  shop: '宠物品牌超市',
  ...Object.fromEntries(Object.entries(businessModules).map(([id, module]) => [id, module.title])),
}
const adoptionRefresh = ref(0)
const eventStatus = { open: '报名中', closed: '报名结束', upcoming: '即将开放' }
const section = ref('services'),
  id = ref(''),
  q = ref(''),
  query = ref(''),
  note = ref(''),
  items = ref<Listing[]>([]),
  item = ref<Listing>()
const events = ref<H5Event[]>([]),
  event = ref<H5Event & { rules: string }>(),
  courses = ref<H5TrainingCourse[]>([]),
  registrations = ref<H5EventRegistration[]>([])
const pets = ref<Pet[]>([]),
  petId = ref('')
const category = ref('')
const forwarding = ref(false)
const browse = computed(() => !id.value && !['events','training'].includes(section.value))
const medicalList = computed(() => browse.value && section.value === 'medical')
const medicalProject = computed(() => item.value?.module === 'medical' && item.value.kind !== 'product' ? item.value : null)
const medicalPetExpanded = ref(false)
function dockMedicalPet() { medicalPetExpanded.value = false }
onPageScroll(dockMedicalPet)
onHide(dockMedicalPet)
const customChannel = computed(() => browse.value && (section.value === 'travel' || medicalList.value))
const searchPlaceholder = computed(() => {
  if (section.value === 'shop') return '搜索商品或商家'
  if (section.value === 'medical') return '搜项目或医院'
  if (section.value === 'travel') return '搜索宠物专线、出游活动或攻略'
  return '搜索名称、机构或地点'
})
const freightRoute = computed(() => item.value ? transportRouteFor(item.value) : null)
const categories = computed(() => isBusinessModule(section.value)
  ? [{id:'',label:'全部类型'}, ...businessModules[section.value].categories] : [])
let listRequest = 0
const needsPet = computed(
  () => !!event.value || (item.value?.institutionContent ? Boolean(institutionContent[item.value.institutionContent].pet) : item.value?.kind !== 'group' && item.value?.module !== 'charity'),
)
const participate = computed(
  () => !!item.value && ['appointment', 'enrollment', 'group'].includes(item.value.kind),
)
const date = (s?: string | null) => (s ? s.slice(0, 10) : '待公布')
onLoad((o) => {
  section.value = o?.module && names[o.module] ? o.module : 'services'
  id.value = o?.id || ''
  if (o?.module === 'services' || (section.value === 'services' && !id.value)) {
    forwarding.value = true
    uni.redirectTo({ url: '/pages/services/index' + (id.value ? '?id=' + encodeURIComponent(id.value) : '') })
    return
  }
  if ((section.value === 'immortality' || section.value === 'travel') && !id.value) {
    forwarding.value = true
    uni.redirectTo({
      url: '/pages/' + section.value + '/index',
      fail() {
        forwarding.value = false
        void refresh()
      },
    })
    return
  }
})
async function load() {
  if (forwarding.value) return
  if (section.value === 'events') {
    if (id.value) {
      event.value = (await api<{ event: H5Event & { rules: string } }>('/h5/events/' + id.value)).event
      if (user.value)
        registrations.value = (
          await api<{ registrations: H5EventRegistration[] }>('/h5/events/' + id.value + '/registrations')
        ).registrations
    } else events.value = (await api<{ events: H5Event[] }>('/h5/events')).events
  } else if (section.value === 'training')
    courses.value = (await api<{ courses: H5TrainingCourse[] }>('/h5/training')).courses
  else if (id.value) {
    const result = await api<{ listing: Listing }>('/h5/catalog/' + id.value)
    if (result.listing.module === 'services' && result.listing.kind !== 'product') {
      forwarding.value = true
      uni.redirectTo({ url: '/pages/services/index?id=' + encodeURIComponent(id.value) })
      return
    }
    item.value = result.listing
    recordInstitutionVisit(user.value?.id,item.value.id,item.value.institutionContent)
    if (item.value.institutionContent === 'adoption') adoptionRefresh.value++
  }
  else {
    const current = ++listRequest
    const district = selectedLocation.value?.district.id
    const listings = section.value === 'shop'
      ? (await api<{ listings: Listing[] }>('/h5/catalog?kind=product' + (district ? '&district=' + encodeURIComponent(district) : ''))).listings
      : await searchListings(section.value, query.value, district, {category: category.value, local: medicalList.value})
    if (current === listRequest) items.value = listings
  }
  if (user.value && id.value && needsPet.value) {
    pets.value = await listPets()
    if (!pets.value.some((p) => p.id === petId.value)) petId.value = pets.value[0]?.id || ''
  }
}
const { error, loading, refresh } = pageLoad(load, () => {
  pets.value = []
  registrations.value = []
  petId.value = ''
})
const { run, busy, error: actionError } = submitAction()
function open(key: string) {
  go('directory', { module: section.value, id: key })
}
function chooseCategory(value: string) {
  if (value === category.value) return
  category.value = value
  void refresh()
}

function search() {
  query.value = q.value.trim()
  if (section.value !== 'shop') void refresh()
}
function join() {
  return run(async () => {
    if (event.value) await api('/h5/events/' + id.value + '/registrations', 'POST', { petId: petId.value })
    else
      await api('/h5/catalog/' + id.value + '/participation', 'POST', {
        petId: needsPet.value ? petId.value : null,
        note: note.value,
      })
    await load()
    toast(event.value ? '报名成功' : '参与记录已保存')
  })
}
function add() {
  return run(async () => {
    if (item.value) {
      addProduct(item.value)
      toast('已加入购物车')
    }
  })
}
function copyLink() {
  if (item.value?.externalUrl) uni.setClipboardData({ data: item.value.externalUrl })
}
function callInstitution() {
  if (item.value?.institutionPhone) uni.makePhoneCall({phoneNumber:item.value.institutionPhone})
}
const institutionPhotos = computed(() => Array.from({length:item.value?.institutionImageCount || 0},(_,i) => institutionImage(item.value!.id,i+1)))
const institutionStart = computed(() => {
  if (!item.value?.institutionContent || !item.value.startsAt) return ''
  const beijing = new Date(Date.parse(item.value.startsAt) + 8 * 3600_000)
  return beijing.toISOString().slice(0,16).replace('T',' ')
})
function previewPhoto(current:string) { uni.previewImage({current,urls:institutionPhotos.value}) }
</script>
<template>
  <view v-if="!forwarding" class="screen menu-screen" :class="section === 'medical' ? 'medical-screen' : browse ? 'channel-bg-' + section : ''" :style="layout">
    <BrowseToolbar v-if="browse" v-model="q"
      :placeholder="searchPlaceholder" @search="search" />
    <BrowseToolbar v-else :title="section === 'medical' ? '项目详情' : names[section]" />
    <view v-if="browse && categories.length && !customChannel" class="browse-filters">
      <ChoiceField :model-value="category" :options="categories" appearance="filter" @update:model-value="chooseCategory" />
      <BrowseLocation @change="refresh" />
    </view>
    <LoadState v-if="!medicalList && (section !== 'shop' || id)" :loading="loading" :error="error" @retry="refresh" />
    <text v-if="actionError" class="error">{{ actionError }}</text>
    <template v-if="!id">
      <template v-if="section === 'events'">
        <view v-for="e in events" :key="e.id" class="card" @tap="open(e.id)">
          <text class="heading">{{ e.title }}</text>
          <text class="sub">
            {{ e.city }} · {{ date(e.startsAt) }} · {{ eventStatus[e.registrationStatus] }}
          </text>
        </view>
      </template>
      <template v-else-if="section === 'training'">
        <view v-for="c in courses" :key="c.id" class="card">
          <text class="heading">{{ c.title }}</text>
          <text class="line">{{ c.learningFormat }} · {{ date(c.startsAt) }}</text>
          <text class="body">{{ c.eligibility }}</text>
          <text class="sub">考期 {{ date(c.examAt) }}　{{ c.examLocation }}</text>
          <text class="sub">{{ c.credential }}　{{ c.issuer }}</text>
        </view>
      </template>
      <ShopShelf v-else-if="section === 'shop'" :listings="items" :query="query" filter
        :loading="loading" :error="error" @location-change="refresh" @retry="refresh" />
      <MedicalChannel
        v-else-if="medicalList"
        :items="items"
        :category="category"
        :query="query"
        :loading="loading"
        :error="error"
        @update:category="chooseCategory"
        @location-change="refresh"
        @retry="refresh"
      />
      <TravelChannel
        v-else-if="section === 'travel'"
        :items="items"
        :category="category"
        :loading="loading"
        :error="error"
        @update:category="chooseCategory"
        @location-change="refresh"
      />
      <view v-else-if="!loading && !error && items.length" class="browse-grid">
        <DirectoryListing v-for="entry in items" :key="entry.id" :listing="entry" />
      </view>
      <view v-if="section !== 'shop' && !customChannel && !loading && !error && !items.length && !events.length && !courses.length" class="card empty-card">
        当前分类暂无已发布的项目
      </view>
    </template>
    <template v-if="event || item">
      <MedicalProjectDetail v-if="medicalProject" :item="medicalProject" :photos="institutionPhotos" :start="institutionStart"
        @preview="previewPhoto" @call="callInstitution" @copy="copyLink" />
      <view v-else class="card">
        <text class="title">{{ event?.title || item?.title }}</text>
        <button v-if="item?.qualificationId" class="text-button" @tap="go('qualification',{id:item.qualificationId})">{{ item.provider }} · 机构主页 ›</button>
        <button v-else-if="item?.institutionId && !item.storeId" class="text-button" @tap="go('institution',{id:item.institutionId})">查看认证机构主页 ›</button>
        <StoreLink v-if="item?.storeId" :store-id="item.storeId" :name="item.provider" />
        <text v-else-if="!item?.institutionId" class="sub">{{ event?.organizer || item?.provider }}</text>
        <image v-if="item?.kind==='product' && item.hasCover && !item.institutionImageCount" class="product-detail-cover" :src="productCover(item.id)" mode="aspectFill" />
        <text v-if="event" class="line">
          {{ event.city }} · {{ event.venue }} · {{ date(event.startsAt) }}
        </text>
        <template v-if="freightRoute">
          <text class="line">出发城市　{{ freightRoute.from }}</text>
          <text class="line">到达城市　{{ freightRoute.to }}</text>
          <text class="sub">{{ freightRoute.mode }}</text>
        </template>
        <text v-else-if="item?.venue" class="line">{{ item.venue }}</text>
        <text v-if="institutionStart" class="sub">开始时间 {{ institutionStart }}（北京时间）</text>
        <image v-for="url in institutionPhotos" :key="url" class="institution-photo" :src="url" mode="widthFix" @tap="previewPhoto(url)" />
        <text class="body">{{ event?.rules || item?.description }}</text>
        <text v-if="item?.priceCents" class="heading">{{ money(item.priceCents) }}</text>
        <text v-if="item?.kind==='product' && item.stock===0" class="sub">暂无库存</text>
        <button v-if="item?.institutionPhone" class="small" @tap="callInstitution">电话咨询</button>
        <button v-if="item?.externalUrl" class="small" @tap="copyLink">复制官方链接</button>
      </view>
      <AdoptionPanel v-if="item?.institutionContent === 'adoption'" :id="item.id" :updated="adoptionRefresh" />
      <LoginCard v-if="!user && (event || participate || (item?.kind === 'product' && item.stock))" />
      <view v-if="user && (event || participate)" class="card">
        <PetPicker v-if="needsPet" v-model="petId" :pets="pets" />
        <template v-if="item">
          <text class="label">备注（选填）</text>
          <input v-model="note" :always-embed="true" maxlength="500" />
        </template>
        <view class="actions">
          <button
            class="primary"
            :disabled="busy || (needsPet && !petId) || (!!event && event.registrationStatus !== 'open')"
            @tap="join"
          >
            {{
              event
                ? eventStatus[event.registrationStatus]
                : item?.kind === 'group'
                  ? '加入社群'
                  : item?.institutionContent ? (item.module==='education' ? '报名课程' : '报名活动') : '提交预约或报名'
            }}
          </button>
          <button v-if="!event" class="small" @tap="go('activity')">我的参与</button>
        </view>
        <text v-for="r in registrations" :key="r.petId" class="line">{{ r.petName }} 已报名</text>
      </view>
      <view v-if="user && item?.kind === 'product'" class="actions">
        <button v-if="item.stock" class="primary" :disabled="busy" @tap="add">加入购物车</button>
        <button @tap="go('orders')">查看购物车</button>
      </view>
    </template>
    <FloatingDeskPet :docked="medicalList && !medicalPetExpanded" @expand="medicalPetExpanded = true" />
  </view>
</template>
<style scoped>
.medical-screen {
  min-height: 100vh;
  background: #fff;
  --browse-search-bg: #f3f7f4;
  --browse-search-border: #e0e9e3;
  --browse-search-button: #216b4d;
  --browse-search-ink: #fff;
  --browse-location-ink: #296348;
}
.channel-bg-travel { background: linear-gradient(180deg, #ebf4fc 0%, var(--canvas) 220px); }
.institution-photo { display:block; width:100%; height:auto; margin:8px 0; border-radius:10px; }
.product-detail-cover { display: block; width: 100%; height: min(83vw,360px); margin: 10px 0; border-radius: 12px; background: var(--canvas); }
</style>
