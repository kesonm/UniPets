<script setup lang="ts">
import { computed } from 'vue'
import { institutionContent, institutionPermissions, type InstitutionApplication } from '../../../shared/institutions.mjs'
import { go, user } from '../lib/client'
import { activityPublisherTypes } from '../lib/activities'
import { hasStoreProductEditor, type HomeSection, type PublicationAction } from '../lib/qualification-home'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ section: HomeSection; grant: InstitutionApplication }>()
const retailPages = { post: 'feed', job: 'store-jobs', story: 'stories' } as const
const specialLabels = {
  goods: '商品',
  nearby: '周边服务',
  post: '门店动态',
  job: '招聘岗位',
  story: '宠物创作',
  eduTask: '学习任务',
  offlineActivity: '线下活动',
} as const

function permitted(action: PublicationAction) {
  const grant = props.grant
  if (grant.status !== 'approved' || !grant.available) return false
  if (action === 'nearby') return grant.type === 'serviceAgency' && !!grant.storeId
  if (action === 'post' || action === 'job' || action === 'story') return grant.type === 'petStore' && !!grant.storeId
  if (action === 'eduTask') return grant.type === 'petSchool' || grant.type === 'training'
  if (action === 'offlineActivity') return activityPublisherTypes.has(grant.type)
  return institutionPermissions[grant.type].includes(action)
}
const actions = computed(() => props.section.actions.filter(permitted))
function label(action: PublicationAction) {
  return action in specialLabels ? specialLabels[action as keyof typeof specialLabels] : institutionContent[action as keyof typeof institutionContent].label
}
function publish(action: PublicationAction) {
  if (!user.value || !permitted(action)) return
  const { storeId, id } = props.grant
  if (storeId && action === 'nearby') go('stores', {storeId})
  else if (storeId && action === 'goods' && hasStoreProductEditor) go('store-product', {storeId})
  else if (storeId && (action === 'post' || action === 'job' || action === 'story')) go(retailPages[action], {storeId, mode: 'write'})
  else if (action === 'eduTask') go('education-task-edit', { id, track: props.grant.type === 'petSchool' ? 'pet' : 'owner' })
  else if (action === 'offlineActivity') go('activity-edit', { id })
  else go('institution-publish', {id, type: action})
}
function choose() {
  const choices = actions.value
  if (choices.length === 1) return publish(choices[0])
  const owner = user.value?.id, grantId = props.grant.id
  if (choices.length) uni.showActionSheet({
    itemList: choices.map(label),
    success: ({tapIndex}) => {
      if (owner === user.value?.id && grantId === props.grant.id && choices[tapIndex]) publish(choices[tapIndex])
    },
  })
}
</script>
<template>
  <button v-if="actions.length" id="qualification-publish" class="publish" @tap="choose">
    <UiIcon name="plus" :size="12" />
    <text>{{ actions.length === 1 ? '发布' + label(actions[0]) : '发布内容' }}</text>
  </button>
</template>
<style scoped>
.publish { display:flex; align-items:center; gap:4px; min-height:38px; padding:6px 14px; border:0; border-radius:20px; background:var(--accent); color:var(--ink); font-size:13px; font-weight:650; }
</style>
