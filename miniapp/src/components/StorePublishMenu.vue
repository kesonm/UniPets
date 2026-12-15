<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeSections, storeSectionsOrder, type StoreChannel } from '../../../shared/storefront.mjs'
import { toast } from '../lib/client'
import { openPublicationForm } from '../lib/stores'
import { matchesSubtype, storePublicationOptions, type StorePublicationOption, type StorePublisher } from '../lib/qualification-home'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ publisher: StorePublisher; inline?: boolean }>()
const open = ref(false)
const group = ref<StoreChannel>()
const options = computed(() => storePublicationOptions(props.publisher))
const groups = computed(() => {
  const order: StoreChannel[] = ['content', ...storeSectionsOrder]
  return order.filter(key => options.value.some(item => item.section === key))
})
const choices = computed(() => options.value.filter(item => item.section === group.value))
const rowCount = computed(() => group.value ? choices.value.length : groups.value.length)
function reset() {
  group.value = undefined
  open.value = false
}
function choose(option: StorePublicationOption, category = '') {
  reset()
  openPublicationForm(props.publisher, option.action, undefined, category)
}
function start(key?: StoreChannel, subtype = '') {
  reset()
  open.value = true
  group.value = key
  if (!key) return
  const matches = choices.value.filter(item => matchesSubtype(item, subtype))
  if (matches.length === 1) choose(matches[0], key === 'services' ? subtype : '')
  else if (!matches.length) {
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
        <text class="menu-title">{{ group === 'content' ? '发布门店内容' : group ? storeSections[group].label : '发布内容' }}</text>
        <button v-if="group" class="minor" @tap="group = undefined">返回</button>
        <button v-if="!inline" class="minor" @tap="reset">关闭</button>
      </view>
      <scroll-view scroll-y class="choices" :style="{ height: rowCount * 48 + 'px' }">
        <template v-if="group">
          <button v-for="item in choices" :key="item.action" :id="'type-' + item.action" class="choice" @tap="choose(item)">
            {{ item.label }}<UiIcon name="right" :size="12" />
          </button>
        </template>
        <template v-else>
          <button v-for="key in groups" :key="key" class="choice" @tap="start(key)">
            {{ key === 'content' ? '动态与创作' : storeSections[key].label }}<UiIcon name="right" :size="12" />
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
