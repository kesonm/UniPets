<script setup lang="ts">
import { computed, ref } from 'vue'
import { institutionTypes, type InstitutionApplication } from '../../../shared/institutions.mjs'
import { storeSections, storeSectionsOrder, type StoreChannel } from '../../../shared/storefront.mjs'
import { go, toast } from '../lib/client'
import {
  openPublicationForm,
  storePublicationOptions,
  type StorePublicationOption,
} from '../lib/qualification-home'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ storeId: string; records: InstitutionApplication[]; inline?: boolean }>()
const open = ref(false),
  group = ref<StoreChannel>(),
  selected = ref<StorePublicationOption>()
const category = ref('')
const options = computed(() =>
  storePublicationOptions(props.records.filter((item) => item.storeId === props.storeId)),
)
const groups = computed(() =>
  storeSectionsOrder.filter((key) => options.value.some((item) => item.section === key)),
)
const choices = computed(() => options.value.filter((item) => item.section === group.value))
const formats = [
  { key: 'social', label: '社交动态', page: 'feed' },
  { key: 'article', label: '图文创作', page: 'story-article' },
  { key: 'video', label: '视频创作', page: 'story-video' },
]
const rowCount = computed(() => {
  if (selected.value) return selected.value.grants.length
  if (group.value === 'content') return formats.length
  return group.value ? choices.value.length : groups.value.length + 1
})
function reset() {
  group.value = undefined
  selected.value = undefined
  category.value = ''
  open.value = false
}
function publishBase(page: string) {
  reset()
  go(page, { storeId: props.storeId, mode: 'write' })
}
function publish(option: StorePublicationOption, grant: InstitutionApplication) {
  const serviceCategory = category.value
  reset()
  openPublicationForm(grant, option.action, undefined, serviceCategory)
}
function choose(option: StorePublicationOption) {
  if (option.grants.length === 1) publish(option, option.grants[0])
  else selected.value = option
}
function start(key?: StoreChannel, subtype = '') {
  reset()
  open.value = true
  group.value = key
  if (key === 'content') {
    const format = formats.find((f) => f.key === subtype)
    if (format) publishBase(format.page)
    return
  }
  if (!key) return
  if (key === 'services') category.value = subtype
  const match = choices.value.find(
    (o) =>
      o.action === subtype ||
      (o.action === 'eduTask' && subtype === (o.grants[0].type === 'petSchool' ? 'petTask' : 'ownerTask')),
  )
  if (match) choose(match)
  else if (choices.value.length === 1) choose(choices.value[0])
  else if (!choices.value.length) {
    reset()
    toast('当前门店尚未开通此业务')
  }
}
defineExpose({ start })
</script>
<template>
  <view v-if="inline || open" :class="inline ? 'inline' : 'sheet'">
    <view v-if="!inline" class="backdrop" @tap="reset" @touchmove.stop.prevent />
    <view class="menu">
      <view class="menu-head">
        <text class="menu-title">{{
          selected
            ? '选择发布资质'
            : group === 'content'
              ? '发布门店内容'
              : group
                ? storeSections[group].label
                : '发布内容'
        }}</text>
        <button
          v-if="selected || group"
          class="minor"
          @tap="selected ? (selected = undefined) : (group = undefined)"
        >
          返回
        </button>
        <button v-if="!inline" class="minor" @tap="reset">关闭</button>
      </view>
      <scroll-view scroll-y class="choices" :style="{ height: rowCount * 48 + 'px' }">
        <template v-if="selected">
          <button
            v-for="grant in selected.grants"
            :key="grant.id"
            :id="'grant-' + grant.type"
            class="choice"
            @tap="publish(selected, grant)"
          >
            {{ institutionTypes[grant.type] }}<UiIcon name="right" :size="12" />
          </button>
        </template>
        <template v-else-if="group === 'content'">
          <button
            v-for="format in formats"
            :key="format.key"
            :id="'format-' + format.key"
            class="choice"
            @tap="publishBase(format.page)"
          >
            {{ format.label }}<UiIcon name="right" :size="12" />
          </button>
        </template>
        <template v-else-if="group">
          <button
            v-for="item in choices"
            :key="item.key"
            :id="'type-' + item.key"
            class="choice"
            @tap="choose(item)"
          >
            {{ item.label }}<UiIcon name="right" :size="12" />
          </button>
        </template>
        <template v-else>
          <button class="choice" @tap="start('content')">动态与创作<UiIcon name="right" :size="12" /></button>
          <button v-for="key in groups" :key="key" class="choice" @tap="start(key)">
            {{ storeSections[key].label }}<UiIcon name="right" :size="12" />
          </button>
        </template>
      </scroll-view>
    </view>
  </view>
</template>
<style scoped>
.sheet {
  position: fixed;
  inset: 0;
  z-index: 110;
  display: flex;
  align-items: flex-end;
  background: rgba(24, 35, 24, 0.34);
}
.menu {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  background: white;
  border-radius: 20px 20px 0 0;
  padding: 12px 18px calc(12px + env(safe-area-inset-bottom));
}
.backdrop {
  position: absolute;
  inset: 0;
}
.inline .menu {
  border-radius: 16px;
  padding-bottom: 12px;
}
.menu-head,
.choice {
  display: flex;
  align-items: center;
  gap: 10px;
}
.menu-head {
  min-height: 42px;
}
.menu-title {
  flex: 1;
  font-size: 17px;
  font-weight: 750;
}
.minor,
.choice {
  background: transparent;
  margin: 0;
  border: 0;
}
.minor {
  padding: 6px;
  color: var(--accent-ink);
  font-size: 13px;
}
.choices {
  max-height: 60vh;
}
.inline .choices {
  max-height: 75vh;
}
.choice {
  width: 100%;
  justify-content: space-between;
  min-height: 46px;
  padding: 9px 1px;
  border-top: 1px solid var(--border);
  border-radius: 0;
  text-align: left;
  font-size: 15px;
}
</style>
