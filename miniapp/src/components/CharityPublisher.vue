<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { institutionContent, institutionPermissions, institutionTypes, type ContentType, type InstitutionApplication } from '../../../shared/institutions.mjs'
import { go, user } from '../lib/client'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ publishers: InstitutionApplication[] }>()
const postTypes = [
  { id: 'adoption', description: '为待领养的宠物寻找新家' },
  { id: 'volunteer', description: '招募志愿者并开放活动报名' },
  { id: 'rescueNews', description: '记录救助经过和宠物近况' },
  { id: 'project', description: '介绍公益项目和参与方式' },
  { id: 'projectNews', description: '公示项目进度和物资使用情况' },
] as const satisfies readonly { id: ContentType; description: string }[]

const choices = computed(() => postTypes.map(option => ({
  ...option,
  publishers: props.publishers.filter(grant => institutionPermissions[grant.type].includes(option.id)),
})).filter(option => option.publishers.length))

const step = ref<'types' | typeof postTypes[number]['id']>()
const selected = computed(() => choices.value.find(option => option.id === step.value))
const heading = computed(() => selected.value ? '选择发布机构' : '选择帖子类型')
const rows = computed(() => selected.value
  ? selected.value.publishers.map(grant => ({ id: grant.id, label: grant.subjectName || grant.name, detail: institutionTypes[grant.type] }))
  : choices.value.map(option => ({ id: option.id, label: institutionContent[option.id].label, detail: option.description })))

function close() {
  step.value = undefined
}
watch([() => props.publishers, () => user.value?.id], close, { flush: 'sync' })

function choose(id: string) {
  if (!step.value || !user.value) return
  const pickingType = step.value === 'types'
  const option = pickingType ? choices.value.find(item => item.id === id) : selected.value
  if (!option) return
  if (pickingType && option.publishers.length > 1) {
    step.value = option.id
    return
  }
  const grant = pickingType ? option.publishers[0] : option.publishers.find(item => item.id === id)
  if (!grant) return
  close()
  go('institution-publish', { id: grant.id, type: option.id })
}
</script>

<template>
  <view v-if="choices.length" class="publish-space">
    <button id="charity-publish" class="publish-button" hover-class="publish-pressed" @tap="step = 'types'">
      <text class="publish-plus" aria-hidden="true">+</text><text>发布公益帖</text>
    </button>
    <view v-if="step" class="modal-scrim choice-scrim">
      <view class="choice-backdrop" @tap="close" @touchmove.stop.prevent />
      <view class="modal-panel choice-panel" role="dialog" :aria-label="heading">
        <view class="choice-header">
          <view>
            <text class="choice-heading">{{ heading }}</text>
            <button v-if="selected" id="charity-change-type" class="text-button change-type" @tap="step = 'types'">
              {{ institutionContent[selected.id].label }} · 更换类型
            </button>
          </view>
          <button id="charity-cancel" class="text-button choice-cancel" @tap="close">取消</button>
        </view>
        <scroll-view :key="step" scroll-y class="choice-list" :style="{ height: rows.length * 60 + 'px' }">
          <button v-for="row in rows" :id="'charity-option-' + row.id" :key="row.id"
            class="choice-row" hover-class="choice-pressed" @tap="choose(row.id)">
            <view class="choice-copy">
              <text class="choice-label">{{ row.label }}</text>
              <text class="choice-detail">{{ row.detail }}</text>
            </view>
            <UiIcon name="right" :size="12" />
          </button>
        </scroll-view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.publish-space { height: 48px; }
.publish-button {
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
  margin: 0;
  padding: 8px 20px;
  border: 0;
  border-radius: 999px;
  background: #994331;
  color: #fffaf4;
  box-shadow: 0 4px 12px rgba(100, 54, 37, .22);
  font-size: 15px;
}
.publish-plus { font-size: 20px; font-weight: 500; line-height: 1; }
.publish-pressed { background: #7e3729; }
.choice-scrim { align-items: flex-end; padding: 0; }
.choice-backdrop { position: absolute; inset: 0; }
.choice-panel { position: relative; padding: 6px 18px calc(10px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: #fffdfa; }
.choice-header, .choice-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.choice-header { min-height: 54px; padding: 5px 0; }
.choice-heading { display: block; color: #32271f; font-size: 17px; font-weight: 750; }
.change-type, .choice-cancel { color: #834431; }
.choice-cancel { min-width: 44px; min-height: 44px; }
.choice-list { max-height: 56vh; }
.choice-row { width: 100%; height: 60px; padding: 6px 2px; border: 0; border-top: 1px solid #eee4db; border-radius: 0; background: transparent; text-align: left; }
.choice-pressed { background: #f7eee6; }
.choice-copy { flex: 1; min-width: 0; }
.choice-label { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #32271f; font-size: 15px; }
.choice-detail { display: block; color: #776759; font-size: 12px; font-weight: 400; }
</style>
