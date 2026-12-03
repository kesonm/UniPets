<script setup lang="ts">
import { computed } from 'vue'
import type { InstitutionApplication } from '../../../shared/institutions.mjs'
import { user } from '../lib/client'
import { canPublish, openPublicationForm, publicationLabel, type HomeSection } from '../lib/qualification-home'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ section: HomeSection; grant: InstitutionApplication }>()
const actions = computed(() => props.section.actions.filter(action => canPublish(props.grant, action)))
function choose() {
  const choices = actions.value
  if (choices.length === 1) return openPublicationForm(props.grant, choices[0])
  const owner = user.value?.id, grantId = props.grant.id
  if (choices.length) uni.showActionSheet({
    itemList: choices.map(publicationLabel),
    success: ({tapIndex}) => {
      if (owner === user.value?.id && grantId === props.grant.id && choices[tapIndex]) openPublicationForm(props.grant, choices[tapIndex])
    },
  })
}
</script>
<template>
  <button v-if="actions.length" id="qualification-publish" class="publish" @tap="choose">
    <UiIcon name="plus" :size="12" />
    <text>{{ actions.length === 1 ? '发布' + publicationLabel(actions[0]) : '发布内容' }}</text>
  </button>
</template>
<style scoped>
.publish { display:flex; align-items:center; gap:4px; min-height:38px; padding:6px 14px; border:0; border-radius:20px; background:var(--accent); color:var(--ink); font-size:13px; font-weight:650; }
</style>
