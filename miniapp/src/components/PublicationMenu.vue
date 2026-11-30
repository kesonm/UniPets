<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { institutionContent, institutionPermissions, institutionTypes, type ContentType, type InstitutionApplication } from '../../../shared/institutions.mjs'
import type { PublisherSubject } from '../lib/institutions'
import { go } from '../lib/client'
import pages from '../pages.json'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ subject: PublisherSubject; grants: InstitutionApplication[] }>()
const emit = defineEmits<{ qualify: [] }>()
const groups = [
  { id: 'shop', label: '门店商品' }, { id: 'services', label: '周边服务' },
  { id: 'medical', label: '医疗照护' }, { id: 'immortality', label: '告别纪念' },
  { id: 'charity', label: '领养与公益' }, { id: 'travel', label: '带宠出行' }, { id: 'education', label: '课程与招生' },
]
const hasProductEditor = pages.pages.some(p => p.path === 'pages/store-product/index')
type Entry = { type: ContentType | 'nearby'; label: string; grants: InstitutionApplication[] }
const sections = computed(() => {
  const entries = new Map<string, Entry[]>()
  function add(group: string, type: Entry['type'], label: string, grant: InstitutionApplication) {
    const list = entries.get(group) ?? []
    const entry = list.find(item => item.type === type)
    if (entry) entry.grants.push(grant)
    else list.push({ type, label, grants: [grant] })
    entries.set(group,list)
  }
  for (const grant of props.grants) {
    if (grant.type === 'serviceAgency' && grant.storeId) add('services','nearby','发布周边服务',grant)
    for (const type of institutionPermissions[grant.type]) {
      const template = institutionContent[type]
      add(template.module,type,type === 'goods' ? '发布商品' : template.label,grant)
    }
  }
  return groups.map(group => ({ ...group, entries: entries.get(group.id) ?? [] })).filter(group => group.entries.length)
})
const choosing = ref<Entry['type']>()
watch(() => props.subject.kind + ':' + props.subject.id, () => { choosing.value = undefined })

function publish(entry: Entry, grant: InstitutionApplication) {
  choosing.value = undefined
  if (entry.type === 'nearby' && grant.storeId) go('stores', {storeId:grant.storeId})
  else if (entry.type === 'goods' && hasProductEditor && grant.storeId) go('store-product', {storeId:grant.storeId})
  else go('institution-publish', {id:grant.id,type:entry.type})
}
function open(entry: Entry) {
  if (entry.grants.length === 1) publish(entry,entry.grants[0])
  else choosing.value = choosing.value === entry.type ? undefined : entry.type
}
</script>
<template>
  <view v-if="!sections.length" class="card no-grants">
    <text>该主体尚无可用的发布资质</text><button class="small" @tap="emit('qualify')">查看或申请资质</button>
  </view>
  <view v-for="group in sections" :key="group.id" class="card business-group">
    <text class="group-title">{{ group.label }}</text>
    <view class="entries">
      <button v-for="entry in group.entries" :id="'publish-'+entry.type" :key="entry.type" class="entry"
        :aria-expanded="entry.grants.length > 1 && choosing === entry.type" @tap="open(entry)">
        {{ entry.label }}<UiIcon name="right" :size="10" />
      </button>
    </view>
    <template v-for="entry in group.entries" :key="entry.type">
      <view v-if="choosing === entry.type" class="signature">
        <text class="sub">选择「{{ entry.label }}」的署名资质</text>
        <view class="entries">
          <button v-for="grant in entry.grants" :key="grant.id" :id="'sign-'+grant.type" class="small" @tap="publish(entry,grant)">{{ institutionTypes[grant.type] }}</button>
        </view>
      </view>
    </template>
  </view>
  <view v-if="sections.length && subject.kind === 'store'" class="card business-group">
    <text class="group-title">门店日常</text>
    <view class="entries">
      <button class="entry" @tap="go('feed',{mode:'write',storeId:subject.id})">门店动态</button>
      <button class="entry" @tap="go('store-jobs',{mode:'write',storeId:subject.id})">提交招聘</button>
      <button class="entry" @tap="go('stories',{mode:'write',storeId:subject.id})">宠物创作</button>
    </view>
  </view>
</template>
<style scoped>
.business-group + .business-group { margin-top: 10px; }
.group-title { display: block; margin-bottom: 10px; font-size: 15px; font-weight: 700; }
.entries, .no-grants { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.entry { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 34px; padding: 4px 12px; font-size: 13px; background: #fffaf0; color: var(--ink); }
.signature { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border); }
.signature .entries { margin-top: 8px; }
</style>
