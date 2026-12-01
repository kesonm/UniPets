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
const dailyActions = [
  { page: 'feed', label: '门店动态' },
  { page: 'store-jobs', label: '提交招聘' },
  { page: 'stories', label: '宠物创作' },
] as const
const menu = computed(() => {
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
  const shortcuts = []
  const sections = []
  for (const group of groups) {
    const options = entries.get(group.id)
    if (!options?.length) continue
    const first = options[0]
    if (options.length === 1 && first.grants.length === 1 && (first.type === 'goods' || first.type === 'nearby')) {
      shortcuts.push({ id: group.id, entry: first })
    } else {
      sections.push({ ...group, entries: options })
    }
  }
  return { shortcuts, sections }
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
  <view v-if="!menu.shortcuts.length && !menu.sections.length" class="no-grants">
    <UiIcon name="identity-card" :size="30" />
    <text>暂无可用的发布资质</text>
    <button class="qualify-action" @tap="emit('qualify')">查看或申请资质</button>
  </view>
  <view v-else class="publication-menu">
    <view v-if="menu.shortcuts.length" class="shortcuts">
      <button
        v-for="quick in menu.shortcuts" :key="quick.entry.type" :id="'publish-'+quick.entry.type"
        class="shortcut" :class="'shortcut-'+quick.id" hover-class="pressed" @tap="open(quick.entry)"
      >
        <view class="shortcut-icon"><UiIcon :name="'entry-'+quick.id" :size="21" /></view>
        <text class="shortcut-title">{{ quick.entry.label }}</text>
        <view class="shortcut-arrow"><UiIcon name="right" :size="11" /></view>
      </button>
    </view>
    <view v-if="menu.sections.length || subject.kind === 'store'" class="section-list">
      <view v-for="group in menu.sections" :key="group.id" class="business-group">
        <view class="group-head">
          <view class="group-icon" :class="group.id"><UiIcon :name="'entry-'+group.id" :size="17" /></view>
          <text class="group-title">{{ group.label }}</text>
        </view>
        <view class="entries" :class="{ pairs: group.entries.length === 2 || group.entries.length === 4 }">
          <button
            v-for="entry in group.entries" :key="entry.type" :id="'publish-'+entry.type"
            class="entry" :class="{ selected: choosing === entry.type }" hover-class="pressed"
            :aria-expanded="entry.grants.length > 1 && choosing === entry.type" @tap="open(entry)"
          >{{ entry.label }}</button>
        </view>
        <template v-for="entry in group.entries" :key="entry.type">
          <view v-if="choosing === entry.type" class="signature">
            <text class="signature-title">选择「{{ entry.label }}」的署名资质</text>
            <view class="signature-options">
              <button
                v-for="grant in entry.grants" :key="grant.id" :id="'sign-'+grant.type"
                class="signature-action" hover-class="pressed" @tap="publish(entry,grant)"
              >{{ institutionTypes[grant.type] }}<UiIcon name="right" :size="10" /></button>
            </view>
          </view>
        </template>
      </view>
      <view v-if="subject.kind === 'store'" class="business-group">
        <view class="group-head">
          <view class="group-icon daily"><UiIcon name="account-published" :size="17" /></view>
          <text class="group-title">门店日常</text>
        </view>
        <view class="entries">
          <button
            v-for="action in dailyActions" :key="action.page" class="entry" hover-class="pressed"
            @tap="go(action.page, { mode: 'write', storeId: subject.id })"
          >{{ action.label }}</button>
        </view>
      </view>
    </view>
  </view>
</template>
<style scoped>
.publication-menu { display: grid; gap: 10px; }
.shortcuts { display: flex; gap: 9px; }
.shortcut {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 62px;
  padding: 10px;
  border: 0;
  border-radius: 14px;
  text-align: left;
}
.shortcut-shop { background: #fff0cb; color: #50360e; }
.shortcut-services { background: #e3f2ee; color: #224e48; }
.shortcut-icon, .group-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
}
.shortcut-icon { width: 32px; height: 32px; border-radius: 10px; background: rgba(255,255,255,.75); }
.shortcut-title { flex: 1; font-size: 15px; font-weight: 700; line-height: 1.35; }
.shortcut-arrow { flex: none; opacity: .65; }
.section-list { padding: 0 14px; border-radius: 16px; background: var(--paper); }
.business-group { padding: 14px 0; }
.business-group + .business-group { border-top: 1px solid #f0ede7; }
.group-head { display: flex; align-items: center; gap: 8px; margin-bottom: 9px; }
.group-icon { width: 27px; height: 27px; border-radius: 8px; background: #f6f0e2; }
.group-icon.medical { background: #e6f3e7; }
.group-icon.immortality { background: #fff3cc; }
.group-icon.charity { background: #fbece5; }
.group-icon.travel { background: #e8effd; }
.group-icon.education { background: #fbf1d7; }
.group-icon.daily { background: #f1ede7; }
.group-title { color: var(--ink); font-size: 15px; font-weight: 700; }
.entries { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.entries.pairs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.entry, .signature-action {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 42px;
  padding: 7px 4px;
  border: 0;
  border-radius: 8px;
  color: var(--ink);
  font-size: 13px;
  font-weight: 550;
  line-height: 1.4;
}
.entry { background: #f6f5f2; }
.entry.selected { background: #ffedab; color: #65490d; font-weight: 700; }
.signature { margin-top: 9px; padding: 10px; border-radius: 10px; background: #fffae8; }
.signature-title { display: block; margin-bottom: 7px; color: var(--gold-ink); font-size: 12px; }
.signature-options { display: flex; flex-wrap: wrap; gap: 6px; }
.signature-action { gap: 7px; padding: 7px 12px; background: #fff; font-weight: 650; }
.pressed { opacity: .72; }
.no-grants { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 28px 16px; border-radius: 16px; background: var(--paper); }
.qualify-action { padding: 8px 16px; border: 0; border-radius: 20px; background: var(--yellow); }
@media (max-width: 374px) {
  .shortcut { gap: 6px; }
  .shortcut-icon { width: 28px; height: 28px; }
  .shortcut-title { font-size: 14px; }
  .shortcut-arrow { display: none; }
}
@media (max-width: 350px) {
  .entries { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
