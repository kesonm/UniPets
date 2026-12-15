<script setup lang="ts">
import { computed } from 'vue'
import { openPublicationForm } from '../lib/stores'
import { user } from '../lib/client'
import { storePublicationOptions, publicationLabel, type PublicationAction, type StorePublisher } from '../lib/qualification-home'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ section: { actions: PublicationAction[] }; publisher: StorePublisher }>()
const actions = computed(() => storePublicationOptions(props.publisher)
  .map(option => option.action)
  .filter(action => props.section.actions.includes(action)))
function choose() {
  const choices = actions.value
  if (choices.length === 1) return openPublicationForm(props.publisher, choices[0])
  const owner = user.value?.id, storeId = props.publisher.storeId
  if (choices.length) uni.showActionSheet({
    itemList: choices.map(publicationLabel),
    success: ({tapIndex}) => {
      if (owner === user.value?.id && storeId === props.publisher.storeId && choices[tapIndex]) openPublicationForm(props.publisher, choices[tapIndex])
    },
  })
}
</script>
<template>
  <button v-if="actions.length" id="section-publish" class="publish" @tap="choose">
    <UiIcon name="plus" :size="12" />
    <text>{{ actions.length === 1 ? '发布' + publicationLabel(actions[0]) : '发布内容' }}</text>
  </button>
</template>
<style scoped>
.publish { display:flex; align-items:center; gap:4px; min-height:38px; padding:6px 14px; border:0; border-radius:20px; background:var(--accent); color:var(--ink); font-size:13px; font-weight:650; }
</style>
