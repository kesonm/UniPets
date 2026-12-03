<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide, onLoad, onShow } from '@dcloudio/uni-app'
import { servicePhone } from '../../../../shared/h5-discovery.mjs'
import { employmentTypes, jobCategories, jobCategoryLabel, jobCityLabel, type StoreJob } from '../../../../shared/h5-jobs.mjs'
import { serviceRegions } from '../../../../shared/h5-service-regions.mjs'
import { qualifications } from '../../../../shared/institutions.mjs'
import BrowseToolbar from '../../components/BrowseToolbar.vue'
import ChoiceField from '../../components/ChoiceField.vue'
import JobList from '../../components/JobList.vue'
import StoreLink from '../../components/StoreLink.vue'
import LoadState from '../../components/LoadState.vue'
import UiIcon from '../../components/UiIcon.vue'
import { api, go, publicImage } from '../../lib/client'
import { pageLoad } from '../../lib/page'
import { qualificationColors, useApprovedPublishers } from '../../lib/qualifications'
import { useMenuLayout } from '../../lib/tab-page'

const layout = useMenuLayout()
const endpoint = '/h5/jobs'
const provinces = [{id:'',label:'全国',cities:[]}, ...serviceRegions]
const categoryOptions = [{id:'',label:'全部岗位'}, ...Object.entries(jobCategories).map(([id,label]) => ({id,label}))]
const typeOptions = [{id:'',label:'用工类型'}, ...Object.entries(employmentTypes).map(([id,label]) => ({id,label}))]
const cityOptions = (province: number) => provinces[province].cities.length ? provinces[province].cities : [provinces[province]]
const cityIndex = ref<[number,number]>([0,0])
const cityDraft = ref<[number,number]>([0,0])
const cityColumns = computed(() => [provinces,cityOptions(cityDraft.value[0])])
const city = computed(() => cityOptions(cityIndex.value[0])[cityIndex.value[1]])
const category = ref('')
const type = ref('')
const id = ref('')
const active = ref(false)
const employers = useApprovedPublishers(() => !id.value)
const choosingEmployer = ref(false)
const input = ref('')
const query = ref('')
const filters = computed(() => ({city:city.value.id, category:category.value, type:type.value, q:query.value}))
const job = ref<StoreJob>()
const images = computed(() => Array.from({length:job.value?.imageCount || 0}, (_,index) =>
  publicImage(`/h5/jobs/${id.value}/images/${index+1}`)))

onLoad(options => {
  id.value = options?.id || ''
})
onShow(() => { active.value = true })
onHide(() => {
  active.value = false
  choosingEmployer.value = false
})
watch(employers, () => { choosingEmployer.value = false })

const {refresh,loading,error} = pageLoad(async () => {
  if (id.value) job.value = (await api<{job:StoreJob}>(endpoint+'/'+id.value)).job
})

function selectCity(event: {detail:{value:number[]}}) {
  const [province,municipality] = event.detail.value.map(Number)
  if (!provinces[province]) return
  cityIndex.value = [province,cityOptions(province)[municipality] ? municipality : 0]
  resetCityDraft()
}

function updateCityColumn(event: {detail:{column:number;value:number}}) {
  const {column,value} = event.detail
  cityDraft.value = column === 0 ? [Number(value),0] : [cityDraft.value[0],Number(value)]
}

function resetCityDraft() {
  cityDraft.value = [...cityIndex.value]
}

function publishJob(qualificationId: string) {
  if (!active.value || !employers.value.some(grant => grant.id === qualificationId)) return
  choosingEmployer.value = false
  go('store-jobs', { qualificationId, mode: 'write' })
}

function startRecruitment() {
  if (employers.value.length === 1) publishJob(employers.value[0].id)
  else choosingEmployer.value = employers.value.length > 1
}

function callStore() {
  const phone = servicePhone(job.value?.phone || '')
  if (phone) uni.makePhoneCall({phoneNumber:phone})
}

function previewImage(current: string) {
  uni.previewImage({urls:images.value,current})
}
</script>

<template>
  <view class="screen menu-screen" :class="{ 'has-job-publisher': employers.length > 0 }" :style="layout">
    <BrowseToolbar v-if="!id" v-model="input" placeholder="搜索岗位、类别或机构" @search="query = input.trim()" />
    <BrowseToolbar v-else title="岗位详情" />
    <view v-if="!id" class="browse-filters">
      <picker mode="multiSelector" :range="cityColumns" range-key="label" :value="cityDraft" aria-label="按城市筛选"
        @columnchange="updateCityColumn" @change="selectCity" @cancel="resetCityDraft">
        <view class="browse-filter-label"><text>{{ city.label }}</text><UiIcon name="down" :size="12" /></view>
      </picker>
      <ChoiceField v-model="category" :options="categoryOptions" appearance="filter" />
      <ChoiceField v-model="type" :options="typeOptions" appearance="filter" />
    </view>
    <JobList v-if="!id" :active="active" :filters="filters" />
    <LoadState v-else-if="loading || error" :loading="loading" :error="error" @retry="refresh" />
    <template v-else-if="job">
      <view class="card job-detail">
        <view class="job-card-heading">
          <text class="title job-title">{{ job.title }}</text>
          <text class="job-salary">{{ job.salary }}</text>
        </view>
        <view class="job-meta">
          <text>{{ jobCategoryLabel(job) }}</text><text>{{ employmentTypes[job.employmentType] }}</text>
        </view>
        <view v-if="images.length" class="job-detail-images">
          <image v-for="url in images" :key="url" :src="url" mode="aspectFill" @tap="previewImage(url)" />
        </view>
        <text class="label">岗位职责与要求</text>
        <text class="job-description">{{ job.description }}</text>
      </view>
      <view class="card job-detail">
        <button v-if="job.qualificationId" class="text-button" @tap="go('qualification', { id: job.qualificationId })">{{ job.storeName }} ›</button>
        <StoreLink v-else-if="job.storeId" :store-id="job.storeId" :name="job.storeName" />
        <view v-if="job.cityCode || job.address" class="job-detail-address">
          <UiIcon name="location" :size="15" />
          <text>{{ [jobCityLabel(job.cityCode),job.address].filter(Boolean).join(' · ') }}</text>
        </view>
        <button id="contact-job-store" class="primary job-contact" :disabled="!servicePhone(job.phone)" @tap="callStore">联系电话 {{ job.phone }}</button>
      </view>
    </template>
    <button v-if="employers.length" id="job-publish" class="job-publish" hover-class="job-publish-pressed" @tap="startRecruitment">
      <UiIcon name="plus" :size="15" />
      <text>发布招聘</text>
    </button>
    <view v-if="choosingEmployer && employers.length > 1" class="modal-scrim employer-scrim">
      <view class="employer-backdrop" @tap="choosingEmployer = false" @touchmove.stop.prevent />
      <view class="modal-panel employer-sheet" role="dialog" aria-label="选择发布机构">
        <view class="employer-header">
          <text class="employer-heading">选择发布机构</text>
          <button class="text-button employer-cancel" @tap="choosingEmployer = false">取消</button>
        </view>
        <scroll-view scroll-y class="employer-options" :style="{ height: employers.length * 60 + 'px' }">
          <button v-for="employer in employers" :id="'job-employer-' + employer.id" :key="employer.id"
            class="employer-option" hover-class="employer-option-pressed" @tap="publishJob(employer.id)">
            <view class="employer-icon" :style="{ backgroundColor: qualificationColors[employer.type].tint }">
              <UiIcon :name="qualifications[employer.type].icon" :size="19" />
            </view>
            <view class="employer-copy">
              <text class="employer-name">{{ employer.subjectName || employer.name }}</text>
              <text class="employer-type">{{ qualifications[employer.type].label }}</text>
            </view>
            <UiIcon name="right" :size="12" />
          </button>
        </scroll-view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.screen.has-job-publisher { padding-bottom: calc(76px + env(safe-area-inset-bottom, 0px)); }
.job-publish {
  position: fixed;
  z-index: 61;
  bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 22px;
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: var(--ink);
  font-size: 15px;
  box-shadow: 0 4px 12px rgba(47, 68, 39, .20);
}
.job-publish-pressed { background: #a4c183; }
.employer-scrim { align-items: flex-end; padding: 0; }
.employer-backdrop { position: absolute; inset: 0; }
.employer-sheet { position: relative; padding: 6px 16px calc(10px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; }
.employer-header { display: flex; align-items: center; justify-content: space-between; min-height: 52px; }
.employer-heading { font-size: 17px; font-weight: 750; }
.employer-cancel { min-width: 44px; min-height: 44px; }
.employer-options { max-height: 56vh; }
.employer-option {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 60px;
  padding: 6px 2px;
  border: 0;
  border-top: 1px solid var(--border);
  border-radius: 0;
  text-align: left;
}
.employer-option-pressed { background: var(--accent-wash); }
.employer-icon { display: flex; flex: none; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 11px; }
.employer-copy { flex: 1; min-width: 0; }
.employer-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.employer-type { display: block; color: var(--muted); font-size: 12px; font-weight: 400; }

.job-card-heading { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 3px 12px; }
.job-title { min-width: 0; overflow-wrap: anywhere; }
.job-salary { color: var(--amount-ink); font-weight: 750; font-size: 14px; overflow-wrap: anywhere; }
.job-meta { display: flex; flex-wrap: wrap; gap: 5px; margin: 8px 0 0; }
.job-meta text { padding: 2px 7px; border-radius: 5px; background: var(--accent-soft); color: var(--accent-ink); font-size: 11px; }
.job-detail-images { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 8px; margin-top: 12px; }
.job-detail-images image { display: block; width: 100%; height: 102px; border-radius: 8px; background: var(--canvas); }
.job-detail-images image:only-child { grid-column: 1 / -1; height: 180px; }
.job-description { display: block; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
.job-detail-address { display: flex; align-items: flex-start; gap: 6px; margin-top: 8px; }
.job-detail-address .ui-icon { margin-top: 2px; }
.job-contact { width: 100%; margin-top: 14px; }
</style>
