<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import type { Pet } from '../../../../src/lib/types'
import { api, genderNames, go, toast, user } from '../../lib/client'
import { listPets, scanPetIdentity } from '../../lib/pets'
import { pageLoad, submitAction } from '../../lib/page'
import { useTabPage } from '../../lib/tab-page'
import LoginCard from '../../components/LoginCard.vue'
import LoadState from '../../components/LoadState.vue'
import PetImage from '../../components/PetImage.vue'
import PetIdentityCodes from '../../components/PetIdentityCodes.vue'
import UiIcon from '../../components/UiIcon.vue'

const tabLayout = useTabPage('pages/pets/index')
const pets = ref<Pet[]>([])
const selectedId = ref('')
const selected = computed(() => pets.value.find(pet => pet.id === selectedId.value))
const speciesNames = { cat: '猫咪', dog: '狗狗', other: '其他宠物' }
const shortcuts = [
  { tab: '相册', label: '相册', icon: 'picture' },
  { tab: '成长记忆', label: '成长记忆', icon: 'account-pets' },
  { tab: '健康', label: '健康记录', icon: 'entry-medical' },
]
const models = ref<string[] | null>(null)
const sheet = ref<'pets' | 'codes' | null>(null)
const { busy, run, error: enrollmentError } = submitAction()
const scanTarget = ref('')
const registration = computed(() => {
  const pet = selected.value
  if (pet?.identityNumber) return 'issued'
  if (!pet || pet.species === 'other') return 'unavailable'
  if (models.value === null) return 'unknown'
  return models.value.includes(pet.species) ? 'available' : 'unavailable'
})

let loadVersion = 0
async function load() {
  const version = ++loadVersion
  const owner = user.value?.id
  if (!owner) return
  const owned = await listPets()
  if (version !== loadVersion || user.value?.id !== owner) return
  pets.value = owned
  if (!owned.some(pet => pet.id === selectedId.value)) selectedId.value = owned[0]?.id || ''
  if (!owned.some(pet => !pet.identityNumber && pet.species !== 'other')) return
  try {
    const result = await api<{ species: string[] }>('/pets/identity')
    if (version === loadVersion && user.value?.id === owner) models.value = result.species
  } catch (error) {
    if (version === loadVersion && user.value?.id === owner) models.value = null
    throw error
  }
}
const { loading, error, refresh } = pageLoad(load, () => {
  ++loadVersion
  sheet.value = null
  pets.value = []
  selectedId.value = ''
  models.value = null
  scanTarget.value = ''
  enrollmentError.value = ''
})
watch(selectedId, () => {
  sheet.value = null
  enrollmentError.value = ''
})
watch(sheet, (open, _, onCleanup) => {
  // #ifdef MP-WEIXIN
  if (!open) return
  const pages = getCurrentPages<{ getTabBar?(): { setData(data: { overlayOpen: boolean }): void } }>()
  const bar = pages[pages.length - 1]?.getTabBar?.()
  bar?.setData({ overlayOpen: true })
  onCleanup(() => bar?.setData({ overlayOpen: false }))
  // #endif
}, { flush: 'sync' })
onHide(() => { sheet.value = null })

function choosePet(id: string) {
  selectedId.value = id
  sheet.value = null
}
function createPet() {
  const owner = user.value?.id
  if (!owner || pets.value.length >= 3) return
  uni.navigateTo({
    url: '/pages/pet-edit/index',
    events: {
      petCreated(id: string) {
        if (user.value?.id === owner) selectedId.value = id
      },
    },
  })
}
function openArchive(tab = '资料') {
  if (selected.value) go('pet', { id: selected.value.id, tab })
}
function copyNumber() {
  const number = selected.value?.identityNumber
  if (number) uni.setClipboardData({ data: number, fail: () => toast('请长按证号复制') })
}
function enroll() {
  const pet = selected.value
  if (!pet || registration.value !== 'available') return
  return run(async () => {
    scanTarget.value = pet.id
    const updated = await scanPetIdentity(pet.id)
    if (!updated) return
    pets.value = pets.value.map(item => item.id === updated.id ? updated : item)
    await refresh()
  })
}
</script>

<template>
  <view class="screen tab-screen identity-page" :style="tabLayout">
    <view v-if="!user" class="guest-state"><LoginCard /></view>
    <template v-else>
      <view v-if="selected" class="passport">
        <view class="passport-head">
          <UiIcon name="identity-card" :size="18" />
          <text>{{ selected.identityNumber ? '宠物身份证' : '宠物档案' }}</text>
        </view>
        <view class="pet-overview">
          <view class="portrait"><PetImage :key="selected.id" :asset-id="selected.avatarAssetId" :size="100" /></view>
          <view class="pet-bio">
            <view class="pet-name-row">
              <text class="pet-name">{{ selected.name }}</text>
              <button v-if="pets.length > 1" id="switch-pet" class="text-button switch-pet" :disabled="busy"
                :aria-label="'切换宠物，当前是' + selected.name" @tap="sheet = 'pets'">切换<UiIcon name="down" :size="11" /></button>
            </view>
            <text class="pet-kind">{{ speciesNames[selected.species] }}{{ selected.breed ? ' · ' + selected.breed : '' }}</text>
            <view v-if="selected.gender !== 'unknown' || selected.birthday" class="pet-facts">
              <text v-if="selected.gender !== 'unknown'">{{ genderNames[selected.gender] }}</text>
              <text v-if="selected.birthday">{{ selected.birthday }} 生</text>
            </view>
            <text v-if="registration === 'issued' || registration === 'available'" class="registration-status">
              {{ registration === 'issued' ? '已生成宠物证' : '待登记鼻纹' }}
            </text>
          </view>
        </view>
        <view v-if="selected.identityNumber" class="identity-number-row">
          <text class="number-label">证号</text><text class="identity-number" user-select>{{ selected.identityNumber }}</text>
          <button id="copy-pet-number" class="text-button copy-number" aria-label="复制宠物证号" @tap="copyNumber">复制</button>
        </view>
        <text v-else-if="registration === 'unavailable'" class="registration-note">这类宠物暂未开放鼻纹登记。</text>
        <text v-if="enrollmentError && scanTarget === selected.id" class="error" role="alert">{{ enrollmentError }}</text>
        <button v-if="registration === 'issued'" id="show-pet-pass" class="primary passport-action" @tap="sheet = 'codes'">出示宠物证</button>
        <button v-else-if="registration === 'available'" id="scan-nose" class="primary passport-action" :disabled="busy" @tap="enroll">
          {{ busy ? '正在识别鼻纹…' : '扫描鼻纹生成宠物证' }}
        </button>
        <button v-else-if="registration === 'unknown' && loading" class="primary passport-action" disabled>正在查询登记状态…</button>
        <button v-else id="open-pet-archive" class="primary passport-action" @tap="openArchive()">查看完整档案</button>
      </view>
      <view v-else-if="!loading && !error" class="passport empty-passport">
        <view class="passport-head"><UiIcon name="identity-card" :size="18" /><text>宠物档案</text></view>
        <view class="empty-body">
          <text class="empty-title">还没有宠物档案</text>
          <text class="sub">先填写宠物的名字和种类，照片可以稍后补充。</text>
        </view>
        <button id="create-first-pet" class="primary passport-action" @tap="createPet">创建第一份宠物档案</button>
      </view>

      <view v-if="error || (!selected && loading)" :class="{ 'initial-state': !selected }">
        <LoadState :error="error" :loading="loading" @retry="refresh" />
      </view>
      <template v-if="selected">
        <view class="pet-shortcuts">
          <button v-for="item in shortcuts" :key="item.tab" class="pet-shortcut" @tap="openArchive(item.tab)">
            <view class="shortcut-icon"><UiIcon :name="item.icon" :size="20" /></view>
            <text>{{ item.label }}</text>
          </button>
        </view>
        <view class="archive-links">
          <button v-if="pets.length < 3" id="create-pet" class="text-button" @tap="createPet"><UiIcon name="plus" :size="14" />新建档案</button>
          <button v-if="registration === 'available' || registration === 'issued'" id="archive-link" class="text-button archive-link" @tap="openArchive()">
            查看完整档案<UiIcon name="right" :size="12" />
          </button>
        </view>
      </template>

      <view v-if="selected && (sheet === 'pets' || (sheet === 'codes' && selected.identityNumber))" class="identity-overlay">
        <view class="overlay-backdrop" @tap="sheet = null" @touchmove.stop.prevent />
        <view class="identity-dialog" role="dialog" :aria-label="sheet === 'pets' ? '切换宠物' : '出示宠物证'">
          <view class="dialog-head">
            <text class="dialog-title">{{ sheet === 'pets' ? '切换宠物' : selected.name + '的宠物证' }}</text>
            <button class="text-button dialog-close" aria-label="关闭弹窗" @tap="sheet = null">关闭</button>
          </view>
          <template v-if="sheet === 'pets'">
            <button v-for="pet in pets" :key="pet.id" :id="'choose-' + pet.id" class="pet-option" :aria-pressed="pet.id === selectedId" @tap="choosePet(pet.id)">
              <PetImage :asset-id="pet.avatarAssetId" :size="44" :previewable="false" />
              <view class="option-text"><text class="option-name">{{ pet.name }}</text><text class="sub">{{ speciesNames[pet.species] }}{{ pet.breed ? ' · ' + pet.breed : '' }}</text></view>
              <text v-if="pet.id === selectedId" class="current-option">当前</text>
            </button>
          </template>
          <template v-else-if="selected.identityNumber">
            <text class="dialog-number" user-select>证号 {{ selected.identityNumber }}</text>
            <PetIdentityCodes :key="selected.id" :pet-id="selected.id" :number="selected.identityNumber" switchable />
          </template>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.guest-state, .initial-state { padding-top: var(--tab-row-height, 40px); }
.passport {
  padding: 0 17px 17px;
  border: 1px solid var(--accent-edge);
  border-radius: 22px;
  background: linear-gradient(135deg, #f7faef, #e9f0de 65%, #deebcf);
  box-shadow: 0 4px 14px rgba(55, 79, 42, .06);
}
.passport-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: var(--tab-row-height, 40px);
  margin-right: max(0px, calc(var(--tab-clearance, 0px) - 32px));
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
}
.pet-overview { display: flex; align-items: center; gap: 15px; margin: 5px 0 16px; }
.portrait { display: flex; flex: none; overflow: hidden; padding: 3px; border-radius: 17px; background: var(--paper); line-height: 0; }
.pet-bio, .option-text { flex: 1; min-width: 0; }
.pet-name-row { display: flex; align-items: center; flex-wrap: wrap; gap: 0 6px; }
.pet-name, .dialog-title, .option-name { overflow-wrap: anywhere; }
.pet-name { max-width: 100%; font-size: 24px; font-weight: 800; line-height: 1.2; }
button.switch-pet { flex: none; min-height: 34px; padding: 4px; font-size: 12px; }
.pet-kind { display: block; margin-top: 5px; overflow-wrap: anywhere; font-size: 14px; }
.pet-facts { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-top: 3px; color: var(--muted); font-size: 12px; }
.registration-status { display: inline-block; margin-top: 9px; padding: 2px 8px; border-radius: 6px; background: #f8fbf4; color: var(--accent-ink); font-size: 12px; font-weight: 650; }
.registration-note { display: block; margin: -3px 0 11px; color: var(--muted); font-size: 12px; }
.identity-number-row { display: flex; align-items: center; gap: 9px; margin: -2px 0 9px; border-top: 1px solid var(--accent-edge); }
.number-label, .dialog-number { color: var(--muted); font-size: 12px; }
.identity-number { font-size: 17px; font-weight: 750; letter-spacing: .08em; font-variant-numeric: tabular-nums; }
button.copy-number { margin-left: auto; min-height: 37px; font-size: 12px; }
button.passport-action { width: 100%; min-height: 44px; border-radius: 12px; font-size: 15px; }
.empty-body { padding: 15px 0 19px; }
.empty-title { display: block; margin-bottom: 5px; font-size: 21px; font-weight: 750; }
.pet-shortcuts { display: flex; margin-top: 14px; padding: 9px 0; border: 1px solid var(--border); border-radius: 18px; background: var(--paper); }
button.pet-shortcut { flex: 1; display: flex; align-items: center; flex-direction: column; gap: 6px; padding: 5px 2px; border: 0; border-radius: 0; background: transparent; font-weight: 600; }
.pet-shortcut + .pet-shortcut { border-left: 1px solid var(--border); }
.shortcut-icon { display: flex; align-items: center; justify-content: center; width: 33px; height: 33px; border-radius: 11px; background: var(--accent-wash); }
.archive-links { display: flex; align-items: center; gap: 8px; margin: 5px 2px 0; }
.archive-links button { min-height: 40px; font-size: 12px; font-weight: 600; }
.archive-link { margin-left: auto; }
.identity-overlay { position: fixed; z-index: 100; inset: 0; display: flex; align-items: center; justify-content: center; padding: var(--tab-start, 24px) 20px max(16px, env(safe-area-inset-bottom)); }
.overlay-backdrop { position: absolute; inset: 0; background: rgba(28, 41, 26, .48); }
.identity-dialog { position: relative; width: 100%; max-width: 350px; max-height: 100%; overflow-y: auto; padding: 16px 18px 18px; border-radius: 22px; background: var(--paper); box-shadow: 0 12px 35px rgba(24, 43, 26, .14); }
.dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 7px; }
.dialog-title { min-width: 0; font-size: 17px; font-weight: 750; }
button.dialog-close { flex: none; min-height: 36px; font-size: 13px; }
.dialog-number { display: block; font-variant-numeric: tabular-nums; }
button.pet-option { display: flex; align-items: center; gap: 11px; width: 100%; min-height: 61px; margin-top: 4px; padding: 6px 3px; border: 0; border-top: 1px solid var(--border); border-radius: 0; text-align: left; }
.option-name { display: block; font-weight: 700; }
.current-option { flex: none; color: var(--accent-ink); font-size: 12px; }
</style>
