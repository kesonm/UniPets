<script setup lang="ts">
import ContentReport from '../../components/ContentReport.vue'
import { publicShare } from '../../lib/public-share'
import TimelineShare from '../../components/TimelineShare.vue'
import { computed, ref } from 'vue'
import { institutionContent } from '../../../../shared/institutions.mjs'
import { institutionImage } from '../../lib/institutions'
import { onHide, onLoad, onPageScroll, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { businessModules, isBusinessModule, type Listing } from '../../../../src/h5/business'
import { transportRouteFor } from '../../../../src/h5/transport-routes'
import type { H5Event, H5EventRegistration, H5TrainingCourse } from '../../../../src/h5/types'
import type { Pet } from '../../../../src/lib/types'
import { api, user, go, productCover, servicePostImage, toast } from '../../lib/client'
import { pagePath } from '../../lib/routes'
import { listPets } from '../../lib/pets'
import { money } from '../../lib/cart'
import { recordInstitutionVisit } from '../../lib/home'
import { searchListings } from '../../lib/directory'
import { pageLoad, submitAction } from '../../lib/page'
import { isPublicationChannel } from '../../lib/publication-channels'
import { useStorePublisher } from '../../lib/stores'
import { selectedLocation } from '../../lib/location'
import { useMenuLayout } from '../../lib/tab-page'
import BrowseLocation from '../../components/BrowseLocation.vue'
import BrowseToolbar from '../../components/BrowseToolbar.vue'
import ChannelPublisher from '../../components/ChannelPublisher.vue'
import CharityChannel from '../../components/CharityChannel.vue'
import ChoiceField from '../../components/ChoiceField.vue'
import AdoptionPanel from '../../components/AdoptionPanel.vue'
import DirectoryListing from '../../components/DirectoryListing.vue'
import EducationChannel from '../../components/EducationChannel.vue'
import LoginCard from '../../components/LoginCard.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'
import MedicalChannel from '../../components/MedicalChannel.vue'
import MedicalProjectDetail from '../../components/MedicalProjectDetail.vue'
import MemorialServiceDetail from '../../components/MemorialServiceDetail.vue'
import ProductDetail from '../../components/ProductDetail.vue'
import StoreLink from '../../components/StoreLink.vue'
import LoadState from '../../components/LoadState.vue'
import PetPicker from '../../components/PetPicker.vue'
import TravelBookingPanel from '../../components/TravelBookingPanel.vue'
import ShopShelf from '../../components/ShopShelf.vue'
import TravelChannel from '../../components/TravelChannel.vue'
const layout = useMenuLayout()
const names: Record<string, string> = {
  events: '宠物赛事',
  training: '宠物培训与考证',
  friends: '宠友社群',
  shop: '线上超市',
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
const publicationChannel = computed(() => !forwarding.value && browse.value && isPublicationChannel(section.value) ? section.value : undefined)
const publisher = useStorePublisher(undefined, () => !!publicationChannel.value)
const medicalList = computed(() => browse.value && section.value === 'medical')
const medicalProject = computed(() => item.value?.module === 'medical' && item.value.kind !== 'product' ? item.value : null)
const memorialService = computed(() => item.value?.module === 'immortality' && item.value.kind !== 'product' ? item.value : null)
const memorialScreen = computed(() => !!memorialService.value || (!item.value && !!id.value && section.value === 'immortality'))
const productScreen = computed(() => item.value?.kind === 'product')
const detailTitle = computed(() => {
  if (item.value?.kind === 'product') return '商品详情'
  if (memorialScreen.value) return names.immortality
  return section.value === 'medical' ? '项目详情' : names[section.value]
})
const deskPetExpanded = ref(false)
const pageScrollTop = ref(0)
function dockDeskPet() { deskPetExpanded.value = false }
onPageScroll((e) => {
  dockDeskPet()
  pageScrollTop.value = e?.scrollTop ?? 0
})
onHide(dockDeskPet)
const customChannel = computed(() => browse.value && ['charity', 'medical', 'travel', 'education'].includes(section.value))
const searchPlaceholder = computed(() => {
  if (section.value === 'shop') return '搜索商品或商家'
  if (section.value === 'charity') return '搜索领养毛孩子、救助进展或公益活动'
  if (section.value === 'medical') return '搜项目或医院'
  if (section.value === 'travel') return '搜索宠物专线、出游活动或攻略'
  if (section.value === 'education') return '搜索训练课、宠主课堂或职业班'
  return '搜索名称、机构或地点'
})
const freightRoute = computed(() => item.value ? transportRouteFor(item.value) : null)
const categories = computed(() => isBusinessModule(section.value)
  ? [{id:'',label:'全部类型'}, ...businessModules[section.value].categories] : [])
let listRequest = 0
const needsPet = computed(
  () => !!event.value || (item.value?.institutionContent ? Boolean(institutionContent[item.value.institutionContent].pet) : item.value?.kind !== 'group' && item.value?.module !== 'charity'),
)
const charityAction = computed(() => {
  const labels:Record<string,string>={donation:'登记捐赠物资',petition:'支持这份请愿',recruitment:'报名志愿者',charityBundle:'申领公益套餐'}
  return labels[item.value?.institutionContent || ''] || '报名活动'
})
const participate = computed(
  () => !!item.value && !freightRoute.value && item.value.category !== 'hotels' && ['appointment', 'enrollment', 'group'].includes(item.value.kind),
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
  if ((section.value === 'immortality' || section.value === 'travel' || section.value === 'charity' || section.value === 'education') && !id.value) {
    forwarding.value = true
    uni.redirectTo({
      url: pagePath(section.value),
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

const canShareDetail = computed(() => {
  if (!id.value || forwarding.value || loading.value || error.value) return false
  if (section.value === 'events') return event.value?.id === id.value
  const listing = item.value
  if (!listing || listing.id !== id.value) return false
  if (['product', 'appointment', 'enrollment'].includes(listing.kind)) return true
  if (listing.kind !== 'article') return false
  return ['medical', 'immortality'].includes(listing.module)
    || (listing.module === 'travel' && ['places', 'hotels', 'packages', 'ecology'].includes(listing.category))
    || (listing.module === 'education' && ['online', 'training', 'vocational'].includes(listing.category))
    || (listing.module === 'charity' && ['activity', 'adoption', 'bundles'].includes(listing.category))
})
const canShareTimeline = computed(() => {
  if (forwarding.value || loading.value || error.value) return false
  if (!id.value) return true
  return canShareDetail.value
})
function detailShareImage() {
  const listing = item.value
  if (!listing || !id.value) return undefined
  if (listing.institutionImageCount) return institutionImage(listing.id, 1)
  if (listing.hasServiceCover) return servicePostImage(listing.id)
  if (listing.hasCover) return productCover(listing.id)
  return undefined
}
const share = publicShare('directory', () => ({
  title: item.value?.title || event.value?.title || names[section.value],
  params: { module: item.value?.kind === 'product' ? 'shop' : item.value?.module || section.value, id: item.value?.id || event.value?.id },
  imageUrl: detailShareImage(),
}), { timeline: canShareTimeline })
onShareAppMessage(share.friend)
onShareTimeline(share.timeline)
</script>
<template>
  <view v-if="!forwarding" class="screen menu-screen" :style="layout"
    :class="[
      section === 'medical' ? 'medical-screen' : browse ? 'channel-bg-' + section : '',
      {
        'memorial-screen': memorialScreen,
        'memorial-with-contact': memorialService?.institutionPhone,
        'product-screen': productScreen,
      },
    ]">
    <BrowseToolbar v-if="browse" v-model="q"
      :placeholder="searchPlaceholder" @search="search" />
    <BrowseToolbar v-else-if="!productScreen" :title="detailTitle" />
    <TimelineShare v-if="!browse && !productScreen && canShareTimeline" :tone="memorialScreen ? 'dark' : 'light'" />

    <view v-if="browse && categories.length && !customChannel" class="browse-filters">
      <ChoiceField :model-value="category" :options="categories" appearance="filter" @update:model-value="chooseCategory" />
      <BrowseLocation @change="refresh" />
    </view>
    <LoadState v-if="!medicalList && (section !== 'shop' || id)" :loading="loading && !memorialService" :error="error" @retry="refresh" />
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
      <CharityChannel
        v-else-if="section === 'charity'"
        :items="items"
        :category="category"
        :loading="loading"
        :error="error"
        @update:category="chooseCategory"
        @location-change="refresh"
      />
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
      <EducationChannel
        v-else-if="section === 'education'"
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
    <template v-else-if="item?.kind === 'product'">
      <ProductDetail :item="item" :scroll-top="pageScrollTop" :can-share-timeline="canShareTimeline" />
    </template>
    <template v-else-if="event || item">
      <MedicalProjectDetail v-if="medicalProject" :item="medicalProject" :photos="institutionPhotos" :start="institutionStart"
        @preview="previewPhoto" @call="callInstitution" @copy="copyLink" />
      <MemorialServiceDetail v-else-if="memorialService" id="memorial-detail" :key="memorialService.id"
        :item="memorialService" :photos="institutionPhotos" :start="institutionStart" @call="callInstitution" @copy="copyLink" />
      <view v-else class="card">
        <text class="title">{{ event?.title || item?.title }}</text>
        <StoreLink v-if="item?.storeId" :store-id="item.storeId" :name="item.provider" />
        <button v-else-if="item?.qualificationId" class="text-button" @tap="go('qualification',{id:item.qualificationId})">{{ item.provider }} · 门店主页 ›</button>
        <button v-else-if="item?.institutionId && !item.storeId" class="text-button" @tap="go('institution',{id:item.institutionId})">{{ item.provider }} · 门店主页 ›</button>
        <text v-else class="sub">{{ event?.organizer || item?.provider }}</text>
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
        <ContentReport v-if="item?.storeId && item.kind !== 'group'" kind="catalog" :source-id="item.id" />
        <text v-if="item?.priceCents" class="heading">{{ money(item.priceCents) }}</text>
        <button v-if="item?.institutionPhone" class="small" @tap="callInstitution">电话咨询</button>
        <button v-if="item?.externalUrl" class="small" @tap="copyLink">复制官方链接</button>
      </view>
      <TravelBookingPanel v-if="item && (freightRoute || (item.module === 'travel' && item.category === 'hotels'))" :item="item" />
      <AdoptionPanel v-if="item?.institutionContent === 'adoption'" :id="item.id" :updated="adoptionRefresh" />
      <LoginCard v-if="!user && (event || participate)" />
      <view v-if="user && (event || participate)" class="card">
        <PetPicker
          v-if="needsPet"
          v-model="petId"
          :pets="pets"
          :identity="item?.module === 'travel' || item?.module === 'medical'"
        />
        <template v-if="item">
          <text class="label">{{item.institutionContent === 'donation' ? '捐赠物资、数量及交接方式' : '备注（选填）'}}</text>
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
                  : item?.institutionContent ? (item.module==='education' ? '报名课程' : charityAction) : '提交预约或报名'
            }}
          </button>
          <button v-if="!event" class="small" @tap="go('activity')">我的参与</button>
        </view>
        <text v-for="r in registrations" :key="r.petId" class="line">{{ r.petName }} 已报名</text>
      </view>
    </template>
    <ChannelPublisher v-if="publicationChannel" :id="publicationChannel + '-publisher'" :channel="publicationChannel" :publisher="publisher" />
    <FloatingDeskPet :docked="(medicalList || memorialScreen || productScreen) && !deskPetExpanded" @expand="deskPetExpanded = true" />
  </view>
</template>
<style scoped>
.product-screen {
  min-height: 100vh;
  padding: 0;
  background: #f7f4ec;
}
.memorial-screen { min-height: 100vh; background: #faf8f3; --ink: #263041; }
.memorial-with-contact { padding-bottom: calc(86px + env(safe-area-inset-bottom, 0px)); }
.channel-bg-charity { background: linear-gradient(180deg, #fdf0ea 0%, var(--canvas) 220px); }
.medical-screen {
  min-height: 100vh;
  background: linear-gradient(180deg, #ebf6f1 0%, #f4f8f6 180px, #f6f8f7 100%);
  --browse-search-bg: #ffffff;
  --browse-search-border: #d8e8e0;
  --browse-search-button: #1b7653;
  --browse-search-ink: #fff;
  --browse-location-ink: #1d6a4c;
}
.channel-bg-travel { background: linear-gradient(180deg, #ebf4fc 0%, var(--canvas) 220px); }
.channel-bg-education { background: linear-gradient(180deg, var(--accent-soft) 0%, var(--canvas) 220px); }
.channel-bg-shop { background: linear-gradient(180deg, var(--accent-wash) 0%, var(--canvas) 200px); }
.institution-photo { display:block; width:100%; height:auto; margin:8px 0; border-radius:10px; }
</style>
