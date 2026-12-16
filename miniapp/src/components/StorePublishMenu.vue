<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeSections, storeSectionsOrder, type StoreChannel } from '../../../shared/storefront.mjs'
import { toast } from '../lib/client'
import { openPublicationForm } from '../lib/stores'
import { channelIcons, publicationChannels } from '../lib/publication-channels'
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
const descriptions: Record<string, string> = {
  post: '分享门店日常，关联宠物或推荐商品',
  story: '用照片和文字讲述宠物故事',
  video: '上传短视频，记录精彩瞬间',
  hospice: '说明关怀流程与预约方式',
  farewell: '介绍告别仪式与纪念安排',
  storage: '介绍安放方式、环境和服务期限',
  blessing: '说明祈福安排和参与方式',
}
for (const channel of Object.values(publicationChannels)) {
  for (const item of channel.types) descriptions[item.id] = item.description
}
const menuHeight = computed(() => group.value
  ? choices.value.length * 68
  : Math.ceil(groups.value.length / 2) * 74)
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
        <button v-if="group" class="back" aria-label="返回发布分类" @tap="group = undefined">
          <UiIcon name="right" :size="16" />
        </button>
        <text class="menu-title">{{ group === 'content' ? '动态与创作' : group ? storeSections[group].label : '选择发布类型' }}</text>
        <button v-if="!inline" class="dismiss" aria-label="关闭" @tap="reset">×</button>
      </view>
      <scroll-view :key="group || 'all'" scroll-y class="choices" :style="{ height: menuHeight + 'px' }">
        <view v-if="group">
          <button v-for="item in choices" :key="item.action" :id="'type-' + item.action"
            class="choice" hover-class="pressed" @tap="choose(item)">
            <view class="choice-main">
              <text>{{ item.label }}</text>
              <text v-if="descriptions[item.action]" class="detail">{{ descriptions[item.action] }}</text>
            </view>
            <UiIcon name="right" :size="13" />
          </button>
        </view>
        <view v-else class="categories">
          <button v-for="key in groups" :key="key" class="category"
            hover-class="pressed" @tap="start(key)">
            <UiIcon :name="channelIcons[key]" :size="33" />
            <text>{{ key === 'content' ? '动态与创作' : storeSections[key].label }}</text>
          </button>
        </view>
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
}
.backdrop { position: absolute; inset: 0; background: rgba(18,31,17,.38) }
.menu {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  background: white;
  border-radius: 24px 24px 0 0;
  padding: 8px 18px calc(12px + env(safe-area-inset-bottom, 0px));
}
.inline .menu { border-radius: 18px; padding: 4px 12px 12px }
.menu-head, .choice, .category, .back, .dismiss { display: flex; align-items: center; gap: 10px }
.menu-head { min-height: 54px }
.menu-title { flex: 1; font-size: 17px; color: #22371e; font-weight: 750 }
.category, .choice, .dismiss, .back {
  background: transparent;
  border: 0;
  padding: 0;
  margin: 0;
  color: #263324;
  font-size: 14px;
  font-weight: 650;
}
.back, .dismiss { justify-content: center }
.back { width: 34px; height: 40px; margin-left: -8px; transform: rotate(180deg) }
.dismiss { width: 32px; height: 32px; border-radius: 50%; background: #f1f5ec; font-size: 21px; font-weight: 400 }
.choices { max-height: 60vh }
.inline .choices { max-height: 75vh }
.categories { display: grid; gap: 10px; grid-template-columns: repeat(2,minmax(0,1fr)) }
.category { width: 100%; padding: 0 14px; height: 64px; border-radius: 14px; background: #f5f7f3 }
.category:only-child { grid-column: 1 / -1 }
.choice {
  height: 68px;
  width: 100%;
  padding: 4px 0;
  border-radius: 0;
  border-top: 1px solid #e9eee5;
  font-size: 15px;
  line-height: 1.4;
  text-align: left;
}
.choice-main { flex: 1; min-width: 0 }
.detail { display: block; margin-top: 4px; color: #697666; font-size: 12px; font-weight: 400 }
.pressed { background: #e8f1df }
@media (max-width: 345px) {
  .category { gap: 7px; padding: 0 8px; font-size: 13px }
}
</style>
