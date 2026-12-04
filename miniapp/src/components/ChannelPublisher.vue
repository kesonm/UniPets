<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { institutionTypes, type InstitutionApplication } from '../../../shared/institutions.mjs'
import { user } from '../lib/client'
import type { EducationStage } from '../lib/education'
import { publicationChannels, type ChannelPostType, type PublicationChannel } from '../lib/publication-channels'
import { canPublish, openPublicationForm, publicationLabel } from '../lib/qualification-home'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ channel: PublicationChannel; publishers: InstitutionApplication[]; stage?: EducationStage }>()
const config = computed(() => publicationChannels[props.channel])
type Choice = {id:ChannelPostType;key:string;grants:InstitutionApplication[];label:string;detail:string}
const choices = computed(() => config.value.types.flatMap<Choice>(option => {
  const matches = props.publishers.filter(grant => canPublish(grant,option.id))
  if(option.id==='eduTask') return matches.map(grant=>({
    id:option.id, key:option.id+'-'+grant.type, grants:[grant], label:grant.type==='petSchool'?'宠物学习任务':'主人学习任务',detail:option.description,
  }))
  return matches.length?[{id:option.id,key:option.id,grants:matches,label:publicationLabel(option.id),detail:option.description}]:[]
}))
const choosing = ref(false)
const picked = ref('')
const shared = computed(()=>choices.value.find(item=>item.key===picked.value))
function close() { choosing.value=false; picked.value='' }
watch([() => props.publishers, () => props.channel, () => user.value?.id], close, {flush:'sync'})
function choose(key:string) {
  const option=choices.value.find(item=>item.key===key)
  if (!option || !user.value) return
  if(option.grants.length>1){picked.value=option.key;choosing.value=true;return}
  close()
  openPublicationForm(option.grants[0],option.id,props.stage)
}
function chooseGrant(grant:InstitutionApplication) {
  const option=shared.value
  if(!option || !option.grants.some(item=>item.id===grant.id))return
  close();openPublicationForm(grant,option.id,props.stage)
}
</script>

<template>
  <view v-if="choices.length" class="publish-space" :class="'theme-' + channel">
    <button :id="channel + '-publish'" class="publish-button" hover-class="publish-pressed" @tap="choices.length===1 ? choose(choices[0].key) : choosing=true">
      <text class="publish-plus" aria-hidden="true">+</text><text>{{ config.button }}</text>
    </button>
    <view v-if="choosing" class="modal-scrim choice-scrim">
      <view class="choice-backdrop" @tap="close" @touchmove.stop.prevent />
      <view class="modal-panel choice-panel" role="dialog" aria-label="选择帖子类型">
        <view class="choice-header">
          <view>
            <text class="choice-heading">{{shared?'选择发布资质':'选择帖子类型'}}</text>

          </view>
          <button :id="channel + '-cancel'" class="text-button choice-cancel" @tap="close">取消</button>
        </view>
        <scroll-view v-if="shared" scroll-y class="choice-list" :style="{height:shared.grants.length*60+'px'}">
          <button v-for="grant in shared.grants" :key="grant.id" class="choice-row" @tap="chooseGrant(grant)">{{institutionTypes[grant.type]}}<UiIcon name="right" :size="12"/></button>
        </scroll-view>
        <scroll-view v-else scroll-y class="choice-list" :style="{ height: choices.length * 60 + 'px' }">
          <button v-for="row in choices" :id="channel + '-option-' + row.key" :key="row.key"
            class="choice-row" hover-class="choice-pressed" @tap="choose(row.key)">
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
.publish-space { height: calc(48px + env(safe-area-inset-bottom, 0px)); --publish-ink: var(--accent-strong); }
.theme-charity { --publish-ink: #994331; }
.theme-medical { --publish-ink: #1b7653; }
.theme-travel { --publish-ink: #28624c; }
.theme-education { --publish-ink: #263f64; }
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
  background: var(--publish-ink);
  color: #fffaf4;
  box-shadow: 0 4px 12px rgba(32, 44, 31, .22);
  font-size: 15px;
}
.publish-plus { font-size: 20px; font-weight: 500; line-height: 1; }
.publish-pressed { opacity: .88; }
.choice-scrim { align-items: flex-end; padding: 0; }
.choice-backdrop { position: absolute; inset: 0; }
.choice-panel { position: relative; padding: 6px 18px calc(10px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: #fffdfa; }
.choice-header, .choice-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.choice-header { min-height: 54px; padding: 5px 0; }
.choice-heading { display: block; color: #32271f; font-size: 17px; font-weight: 750; }
.change-type, .choice-cancel { color: var(--publish-ink); }
.choice-cancel { min-width: 44px; min-height: 44px; }
.choice-list { max-height: 56vh; }
.choice-row { width: 100%; height: 60px; padding: 6px 2px; border: 0; border-top: 1px solid #eee4db; border-radius: 0; background: transparent; text-align: left; }
.choice-pressed { background: #f7eee6; }
.choice-copy { flex: 1; min-width: 0; }
.choice-label { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #32271f; font-size: 15px; }
.choice-detail { display: block; color: #776759; font-size: 12px; font-weight: 400; }
</style>
