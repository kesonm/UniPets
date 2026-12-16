<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { servicePhone } from '../../../../shared/h5-discovery.mjs'
import { employmentTypes, jobCategories, jobCategoryLabel, jobCategoryMaxLength, jobCityLabel, jobStatuses, type StoreJob } from '../../../../shared/h5-jobs.mjs'
import { requireStorePublisher } from '../../lib/stores'
import { usePublicationKey } from '../../lib/publication-key'
import LoadState from '../../components/LoadState.vue'
import FloatingDeskPet from '../../components/FloatingDeskPet.vue'
import LoginCard from '../../components/LoginCard.vue'
import PostPhotoPicker from '../../components/PostPhotoPicker.vue'
import UiIcon from '../../components/UiIcon.vue'
import { api, confirm, downloadJobImage, message, toast, user } from '../../lib/client'
import { deleteStoreDraft, getStoreDraft, restoreDraftImages, saveStoreDraft } from '../../lib/drafts'
import { pageLoad, submitAction } from '../../lib/page'
import { postPhotoLimitMb, readPhoto } from '../../lib/photo'

type Store = {name:string;address:string;phone:string;cityCode:string|null;enabled:boolean;storeId:string}
const storeId = ref('')
const draftId = ref('')
const draftHydrated = ref(false)
const openWriteOnLoad = ref(false)
const endpoint = computed(() => '/h5/jobs/mine/' + encodeURIComponent(storeId.value))
const store = ref<Store>()
const jobs = ref<StoreJob[]>([])
const showForm = ref(false)
const categoryOptions = [{id:'',label:'选择常用类别'}, ...Object.entries(jobCategories).map(([id,label]) => ({id,label}))]
const typeOptions = Object.entries(employmentTypes).map(([id,label]) => ({id,label}))
const emptyForm = () => ({title:'',category:'',employmentType:'',salary:'',description:''})
const form = reactive(emptyForm())
const categoryIndex = computed(() => Math.max(0, categoryOptions.findIndex(option => option.id && option.label === form.category.trim())))
const photos = ref<string[]>([])
const choosingPhoto = ref(false)
const storeReady = computed(() => Boolean(store.value?.enabled && servicePhone(store.value.phone) &&
  store.value.address.trim() && jobCityLabel(store.value.cityCode)))
const requestKey = usePublicationKey(() => [storeId.value, form, photos.value])
const hasJobDraft = computed(() => Boolean(
  form.title.trim() || form.category.trim() || form.employmentType || form.salary.trim() || form.description.trim() || photos.value.length,
))
const canSubmit = computed(() => storeReady.value && form.title.trim() && form.category.trim() &&
  form.employmentType && form.salary.trim() && form.description.trim())
const page = ref(1)
const hasMore = ref(false)
const paging = ref(false)
let revision = 0

onLoad(options => {
  storeId.value = options?.storeId || ''
  draftId.value = options?.draftId || ''
  openWriteOnLoad.value = Boolean(options?.draftId || options?.mode === 'write')
})

async function loadJobs(next: number) {
  const current = ++revision
  const result = await api<{store:Store;items:StoreJob[];hasMore:boolean}>(endpoint.value+'?page='+next)
  if (current !== revision) return
  store.value = result.store
  const existing = new Set(jobs.value.map(job => job.id))
  jobs.value = next === 1 ? result.items : [...jobs.value,...result.items.filter(job => !existing.has(job.id))]
  page.value = next
  hasMore.value = result.hasMore
}

const {loading,error,refresh} = pageLoad(async () => {
  if (!user.value) return
  const publisher = await requireStorePublisher('job', storeId.value)
  storeId.value = publisher.storeId
  if (showForm.value && store.value) return
  await loadJobs(1)
  if (draftId.value && !draftHydrated.value && storeReady.value) {
    const draft = await getStoreDraft(draftId.value)
    if (draft.kind !== 'job' || draft.storeId !== storeId.value) throw new Error('这份草稿不属于当前门店')
    const p = draft.payload
    form.title = typeof p.title === 'string' ? p.title : ''
    form.category = typeof p.category === 'string' ? p.category : ''
    form.employmentType = typeof p.employmentType === 'string' ? p.employmentType : ''
    form.salary = typeof p.salary === 'string' ? p.salary : ''
    form.description = typeof p.description === 'string' ? p.description : ''
    photos.value = draft.imageCount > 0 ? await restoreDraftImages(draft.id, draft.imageCount) : []
    showForm.value = true
    draftHydrated.value = true
  } else if (openWriteOnLoad.value && !draftHydrated.value && storeReady.value) {
    showForm.value = true
    draftHydrated.value = true
  }
}, () => {
  revision++
  store.value = undefined
  jobs.value = []
  hasMore.value = false
  showForm.value = false
  draftHydrated.value = false
  photos.value = []
  Object.assign(form,emptyForm())
})

const {run,busy,error:actionError} = submitAction()

function startJob() {
  draftId.value = ''
  Object.assign(form,emptyForm())
  photos.value = []
  actionError.value = ''
  showForm.value = true
}

function chooseCategory(event: {detail:{value:number|string}}) {
  const option = categoryOptions[Number(event.detail.value)]
  if (option?.id) form.category = option.label
}

function viewPhotos(job: StoreJob) {
  void run(async () => {
    const urls = await Promise.all(Array.from({length:job.imageCount}, (_,index) => downloadJobImage(endpoint.value, job.id, index+1)))
    uni.previewImage({urls})
  })
}

function saveJobDraft() {
  const draftStore = storeId.value
  if (choosingPhoto.value || !draftStore) return
  if (!hasJobDraft.value) {
    toast('请先填写部分岗位信息再存草稿')
    return
  }
  void run(async () => {
    const typeLabel = form.employmentType === 'part-time' ? '兼职' : form.employmentType === 'full-time' ? '长期' : ''
    const saved = await saveStoreDraft({
      draftId: draftId.value || undefined,
      storeId: draftStore,
      kind: 'job',
      title: form.title || '未命名招聘岗位',
      excerpt: [form.category.trim(), typeLabel, form.salary.trim(), form.description.trim()].filter(Boolean).join(' · '),
      payload: {
        title: form.title,
        category: form.category,
        employmentType: form.employmentType,
        salary: form.salary,
        description: form.description,
      },
      photoPaths: photos.value,
    })
    draftId.value = saved.id
    toast('已保存到草稿箱')
  })
}

function submit() {
  if (!canSubmit.value || choosingPhoto.value || loading.value || error.value) return
  void run(async () => {
    const owner = user.value?.id
    const selected = categoryOptions[categoryIndex.value]
    const payload = { ...form, category: selected.id || 'other',
      ...(selected.id ? {} : {customCategory: form.category.trim()}) }
    const images = await Promise.all(photos.value.map(path => readPhoto(path,postPhotoLimitMb)))
    if (!owner || user.value?.id !== owner) return
    await api(endpoint.value,'POST',{...payload,images,requestKey:requestKey()},35000)
    if (user.value?.id !== owner) return
    if (draftId.value) {
      await deleteStoreDraft(draftId.value).catch(() => {})
      draftId.value = ''
    }
    Object.assign(form,emptyForm())
    photos.value = []
    showForm.value = false
    toast('岗位已提交审核')
    await refresh()
  })
}

function closeJob(job: StoreJob) {
  const pending = job.status === 'pending'
  const label = pending ? '撤回' : '关闭招聘'
  void run(async () => {
    const owner = user.value?.id
    if (!await confirm(label,'确认'+label+'「'+job.title+'」？') || !owner || user.value?.id !== owner) return
    await api(endpoint.value+'/'+job.id+'/close','PUT',{})
    if (user.value?.id !== owner) return
    toast(pending ? '已撤回' : '招聘已关闭')
    await refresh()
  })
}

async function more() {
  if (paging.value || loading.value || !hasMore.value) return
  paging.value = true
  try {
    await loadJobs(page.value+1)
  } catch (cause) {
    toast(message(cause))
  } finally {
    paging.value = false
  }
}
</script>

<template>
  <view :class="showForm && storeReady && !error ? 'pub-page' : 'screen recruiting-page'">
    <LoginCard v-if="!user" />
    <template v-else>
      <LoadState :loading="loading" :error="error" @retry="refresh" />
      <template v-if="store && !error">
        <view v-if="!showForm || !storeReady" class="store-recruiting-summary">
          <view class="store-summary-main">
            <text class="store-summary-name grow">{{ store.name }}</text>
            <button v-if="storeReady && !showForm" id="new-store-job" class="small primary start-job" :disabled="busy || loading" @tap="startJob">
              <UiIcon name="plus" :size="13" />发布岗位
            </button>
          </view>
          <view v-if="store.cityCode || store.address" class="store-summary-address">
            <UiIcon name="location" :size="13" /><text>{{ [jobCityLabel(store.cityCode),store.address].filter(Boolean).join(' · ') }}</text>
          </view>
          <text v-if="store.phone" class="store-summary-phone">{{ store.phone }}</text>
          <text v-if="!storeReady" class="sub">{{ !store.enabled ? '当前门店暂不可招聘' : '请先完善门店城市、地址和联系电话' }}</text>
        </view>
        <template v-if="showForm && storeReady">
          <view class="pub-byline">
            <UiIcon name="channel-jobs" :size="24" />
            <text class="pub-name">{{ store.name }}</text>
            <text class="pub-note">{{ draftId ? '编辑草稿' : '门店招聘' }}</text>
          </view>
          <view class="pub-section">
            <PostPhotoPicker v-model="photos" v-model:choosing="choosingPhoto" label="招聘配图" appearance="publish" :disabled="busy" />
          </view>
          <view class="pub-section">
            <view class="pub-head">
              <text class="pub-title">岗位信息</text>
              <text class="pub-note">以下均为必填</text>
            </view>
            <label for="store-job-title" class="pub-label">岗位名称</label>
            <input id="store-job-title" class="pub-input" v-model="form.title" :always-embed="true" maxlength="80"
              placeholder="例如 宠物美容师" :disabled="busy" />

            <label for="store-job-category" class="pub-label">岗位类别</label>
            <view class="category-entry">
              <input id="store-job-category" class="pub-input" v-model="form.category" :always-embed="true" :maxlength="jobCategoryMaxLength"
                placeholder="输入或选择类别" :disabled="busy" />
              <picker id="store-job-category-picker" mode="selector" :range="categoryOptions" range-key="label"
                :value="categoryIndex" :disabled="busy" aria-label="选择常用岗位类别" @change="chooseCategory">
                <view class="category-trigger">常用类别 <UiIcon name="down" :size="12" /></view>
              </picker>
            </view>

            <text class="pub-label">用工类型</text>
            <view class="pub-tags employment-options" role="group" aria-label="用工类型">
              <button v-for="option in typeOptions" :id="'store-job-type-'+option.id" :key="option.id"
                class="pub-chip" :class="{ selected: form.employmentType === option.id }"
                :aria-pressed="form.employmentType === option.id" :disabled="busy" @tap="form.employmentType = option.id">
                {{ option.label }}
              </button>
            </view>

            <label for="store-job-salary" class="pub-label">薪资待遇</label>
            <input id="store-job-salary" class="pub-input" v-model="form.salary" :always-embed="true" maxlength="40"
              :placeholder="form.employmentType === 'part-time' ? '例如 30 元/小时' : '例如 5000–7000 元/月'" :disabled="busy" />
            <label for="store-job-description" class="pub-label">岗位职责与要求</label>
            <textarea id="store-job-description" class="pub-area" v-model="form.description" maxlength="2000" :cursor-spacing="96"
              placeholder="介绍工作内容、任职要求和工作时间" :disabled="busy" />
            <text class="pub-count field-count">{{ form.description.length }} / 2000</text>
          </view>

          <view class="pub-section">
            <view class="pub-head">
              <text class="pub-title">工作地点与电话</text>
              <text class="pub-note">来自门店资料</text>
            </view>
            <view class="pub-row job-detail">
              <UiIcon name="location" :size="14" />
              <text>{{ [jobCityLabel(store.cityCode), store.address].filter(Boolean).join(' · ') }}</text>
            </view>
            <view class="pub-row job-detail">
              <UiIcon name="account-help" :size="14" /><text>{{ store.phone }}</text>
            </view>
          </view>
          <view class="pub-footer">
            <text v-if="actionError" class="pub-error">{{ actionError }}</text>
            <button class="text-button job-form-cancel" :disabled="busy || choosingPhoto" @tap="showForm=false">取消</button>
            <button id="save-job-draft" class="pub-secondary" :disabled="busy || loading || choosingPhoto || !hasJobDraft" @tap="saveJobDraft">存草稿</button>
            <button id="submit-store-job" class="pub-primary" :disabled="busy || loading || choosingPhoto || !canSubmit" :loading="busy" @tap="submit">提交审核</button>
          </view>
        </template>
        <template v-else>
          <text v-if="actionError" class="error">{{ actionError }}</text>
          <view v-for="job in jobs" :key="job.id" class="recruiting-job">
            <view class="spread">
              <text class="heading grow">{{ job.title }}</text>
              <text :class="['recruiting-status',job.status]">{{ job.internalDemo ? '内部演示' : jobStatuses[job.status] }}</text>
            </view>
            <text class="sub">{{ jobCategoryLabel(job) }} · {{ employmentTypes[job.employmentType] }} · {{ job.salary }}</text>
            <view v-if="job.imageCount || job.status==='pending' || job.status==='published'" class="recruiting-job-actions">
              <button v-if="job.imageCount" class="text-button" :disabled="busy" @tap="viewPhotos(job)">查看配图（{{ job.imageCount }}）</button>
              <button v-if="job.status==='pending' || job.status==='published'" class="text-button" :disabled="busy || loading" @tap="closeJob(job)">
                {{ job.status==='pending' ? '撤回' : '关闭招聘' }}
              </button>
            </view>
          </view>
          <view v-if="!jobs.length && !loading && !error" class="recruiting-empty">还没有发布招聘岗位</view>
          <button v-if="hasMore" class="text-button store-jobs-more" :loading="paging" :disabled="loading || paging" @tap="more">加载更多岗位</button>
        </template>
      </template>
    </template>
    <FloatingDeskPet v-if="!showForm" />
  </view>
</template>

<style>
page { background: #fff; }
</style>

<style scoped>
.field-count { display: block; text-align: right; margin-top: 4px }
.recruiting-page { padding: 14px 20px calc(22px + env(safe-area-inset-bottom, 0px)); }
.store-recruiting-summary { padding-bottom: 14px; border-bottom: 1px solid var(--border); }
.store-summary-main, .store-summary-address { display: flex; align-items: center; gap: 6px; }
.store-summary-name { display: block; overflow-wrap: anywhere; font-size: 18px; font-weight: 800; }
.store-summary-phone, .store-summary-address { color: var(--muted); font-size: 12px; }
.store-summary-address { align-items: flex-start; margin-top: 6px; }
.store-summary-address text { overflow-wrap: anywhere; }
.store-summary-phone { display: block; margin-top: 3px; }
.store-recruiting-summary .sub { margin-top: 6px; }
.start-job { display: flex; align-items: center; gap: 4px; flex: none; }

.category-entry {
  display: flex;
  align-items: center;
  background: #f5f7f3;
  border-radius: 12px;
}
.category-entry .pub-input { flex: 1; width: 0; min-width: 0; padding-right: 4px }
.category-trigger {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 12px;
  height: 44px;
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 650;
}
.category-trigger::before { content: ''; height: 18px; border-left: 1px solid var(--border); margin-right: 7px }
.employment-options .pub-chip { flex: 1 }
.job-detail { color: var(--muted); font-size: 13px; overflow-wrap: anywhere }
.job-detail + .job-detail { margin-top: 8px }
.job-form-cancel { flex: none; padding: 0 9px; min-height: 44px; color: var(--muted) }

.recruiting-job { padding: 13px 0; border-bottom: 1px solid var(--border); }
.recruiting-job .heading { margin: 0; font-size: 16px; overflow-wrap: anywhere; }
.recruiting-job .sub { margin-top: 5px; }
.recruiting-status { flex: none; color: var(--muted); font-size: 12px; }
.recruiting-status.pending { color: var(--accent-ink); }
.recruiting-status.published { color: #2d6949; }
.recruiting-status.rejected { color: #9c473c; }
.recruiting-job-actions { display: flex; flex-wrap: wrap; gap: 6px 12px; margin-top: 4px; }
.recruiting-job-actions button { padding-left: 0; }
.recruiting-empty { padding: 36px 0; text-align: center; color: var(--muted); }
.store-jobs-more { display: flex; margin: 8px auto 0; }
</style>
