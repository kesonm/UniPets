<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { servicePhone } from '../../../shared/h5-discovery.mjs'
import { serviceRegions } from '../../../shared/h5-service-regions.mjs'
import type { BoundStore, District, MerchantStoreProfile } from '../../../src/h5/types'
import { api, storeLogo } from '../lib/client'
import { chooseNativeLocation } from '../lib/district'
import { submitAction } from '../lib/page'
import { choosePhotoPath, readPhoto } from '../lib/photo'
import ChoiceField from './ChoiceField.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{store?:BoundStore;busy:boolean;error:string}>()
const emit = defineEmits<{save:[profile:MerchantStoreProfile];cancel:[]}>()
const name = ref(props.store?.name ?? '')
const address = ref(props.store?.address ?? '')
const phone = ref(props.store?.phone ?? '')
const point = ref(props.store?.location ?? null)
const city = ref(props.store?.cityCode ?? '')
const detectedCity = ref(city.value)
const district = ref<District|null>(null)
const province = ref('')
const logoPath = ref('')
const provinces = [...serviceRegions]
const cities = computed(() => {
  const region = provinces.find(item => item.id === province.value)
  return region?.cities.length ? [...region.cities] : region ? [region] : []
})
const placeLabel = computed(() => {
  if (district.value) return [...new Set([district.value.city,district.value.name].filter(Boolean))].join(' · ')
  return provinces.flatMap(region => [region,...region.cities]).find(item => item.id === city.value)?.label ?? ''
})
const currentLogoSrc = computed(() =>
  logoPath.value || (props.store ? storeLogo(props.store.id, props.store.logoVersion) : ''),
)
const canSave = computed(() => point.value && city.value && name.value.trim() && address.value.trim() && servicePhone(phone.value))

const {run,busy:choosing,error:formError} = submitAction()
let active = true
onBeforeUnmount(() => { active = false })

function chooseLogo() {
  if (props.busy || choosing.value) return
  void run(async () => {
    const chosen = await choosePhotoPath(['album', 'camera'])
    if (active && chosen) logoPath.value = chosen
  })
}

function openMap() {
  if (props.busy || choosing.value) return
  void run(async () => {
    const place = await chooseNativeLocation(point.value, () => active)
    if (!active || !place) return

    const position = {latitude:place.latitude,longitude:place.longitude}
    const result = await api<{district:District|null}>('/h5/catalog/stores/location','POST',position)
    if (!active) return

    point.value = position
    district.value = result.district
    detectedCity.value = result.district?.serviceCityCode ?? ''
    city.value = detectedCity.value
    province.value = ''
    if (!name.value.trim() && place.name) name.value = place.name.trim().slice(0,120)
    if (!address.value.trim() && place.address) address.value = place.address.trim().slice(0,160)
  })
}

function selectProvince(value: string) {
  province.value = value
  city.value = cities.value.length === 1 ? cities.value[0].id : ''
}

function save() {
  if (!canSave.value || !point.value || props.busy || choosing.value) return
  const targetPoint = point.value
  const pendingLogo = logoPath.value
  if (!pendingLogo) {
    emit('save',{name:name.value,address:address.value,phone:phone.value,location:targetPoint,cityCode:city.value})
    return
  }
  void run(async () => {
    const logoImage = await readPhoto(pendingLogo)
    if (!active) return
    emit('save',{name:name.value,address:address.value,phone:phone.value,location:targetPoint,cityCode:city.value,logoImage})
  })
}
</script>

<template>
  <view class="merchant-editor">
    <view class="card merchant-hero-card">
      <view class="spread merchant-editor-head">
        <text class="heading merchant-editor-title">{{ store ? '编辑门店资料' : '填写门店资料' }}</text>
        <button class="text-button merchant-cancel-top" :disabled="busy || choosing" @tap="emit('cancel')">取消</button>
      </view>
      <button
        id="choose-store-logo"
        class="merchant-logo-trigger"
        :disabled="busy || choosing"
        @tap="chooseLogo"
      >
        <view class="merchant-logo-frame">
          <image v-if="currentLogoSrc" class="merchant-logo-img" :src="currentLogoSrc" mode="aspectFill" />
          <UiIcon v-else name="entry-shop" :size="30" />
          <view class="merchant-logo-corner"><UiIcon name="picture" :size="12" /></view>
        </view>
        <text class="merchant-logo-label">{{ currentLogoSrc ? '更换门店 Logo' : '上传门店 Logo' }}</text>
      </button>
    </view>

    <view class="card merchant-fields-card">
      <view class="merchant-row">
        <text class="merchant-row-label">门店名称</text>
        <input
          id="merchant-store-name"
          v-model="name"
          class="merchant-row-input"
          :always-embed="true"
          maxlength="120"
          placeholder="填写门店名称"
          :disabled="busy || choosing"
        />
      </view>

      <view class="merchant-row">
        <text class="merchant-row-label">联系电话</text>
        <input
          id="merchant-store-phone"
          v-model="phone"
          class="merchant-row-input"
          :always-embed="true"
          maxlength="40"
          placeholder="填写手机号或座机"
          :disabled="busy || choosing"
        />
      </view>

      <button
        id="open-merchant-store-map"
        class="merchant-row merchant-row-button"
        :disabled="busy || choosing"
        @tap="openMap"
      >
        <text class="merchant-row-label">门店位置</text>
        <view class="merchant-location-value">
          <UiIcon name="location" :size="14" />
          <text id="merchant-store-place" :class="['merchant-location-text', { placeholder: !point }]">
            {{ point ? (placeLabel || '已选择地图位置') : '点击地图定位' }}
          </text>
          <text class="merchant-location-cta">{{ choosing ? '定位中…' : point ? '重选' : '定位' }}</text>
          <UiIcon name="right" :size="12" />
        </view>
      </button>

      <template v-if="point && !detectedCity">
        <view class="merchant-row merchant-row-stack">
          <text class="merchant-row-label">所在城市</text>
          <view class="merchant-city-pickers">
            <ChoiceField :model-value="province" :options="provinces" placeholder="请选择省份" @update:model-value="selectProvince" />
            <ChoiceField v-if="cities.length > 1" v-model="city" :options="cities" placeholder="请选择城市" />
          </view>
        </view>
      </template>

      <view class="merchant-row merchant-row-address">
        <text class="merchant-row-label">详细地址</text>
        <input
          id="merchant-store-address"
          v-model="address"
          class="merchant-row-input"
          :always-embed="true"
          maxlength="160"
          placeholder="街道、楼栋、门牌号"
          :disabled="busy || choosing"
        />
      </view>
    </view>

    <text v-if="formError || error" class="error merchant-form-error" role="status">{{ formError || error }}</text>

    <view class="merchant-form-actions">
      <button class="merchant-secondary-action" :disabled="busy || choosing" @tap="emit('cancel')">取消</button>
      <button
        id="save-merchant-store"
        class="primary merchant-primary-action"
        :loading="busy || choosing"
        :disabled="busy || choosing || !canSave"
        @tap="save"
      >
        {{ store ? '保存修改' : '确认绑定' }}
      </button>
    </view>
  </view>
</template>

<style scoped>
.merchant-editor { display: flex; flex-direction: column; }
.merchant-hero-card { padding: 14px 16px 16px; }
.merchant-editor-head { margin-bottom: 10px; }
.merchant-editor-title { margin: 0; font-size: 17px; }
.merchant-cancel-top { min-height: 28px; padding: 2px 4px; color: var(--muted); font-size: 13px; font-weight: 600; }

.merchant-logo-trigger {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin: 0 auto;
  padding: 4px 16px;
  border: 0;
  background: transparent;
}
.merchant-logo-frame {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 78px;
  height: 78px;
  border-radius: 20px;
  background: var(--accent-soft);
  box-shadow: 0 6px 18px rgba(53, 78, 44, 0.12);
}
.merchant-logo-img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 20px;
}
.merchant-logo-corner {
  position: absolute;
  right: -4px;
  bottom: -4px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 2px 6px rgba(38, 51, 36, 0.16);
}
.merchant-logo-label { color: var(--accent-ink); font-size: 13px; font-weight: 700; }

.merchant-fields-card { padding: 4px 15px; }
.merchant-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 50px;
  padding: 6px 0;
  border-bottom: 1px solid var(--border);
}
.merchant-row:last-child { border-bottom: 0; }
.merchant-row-label {
  flex: none;
  width: 64px;
  color: #5c5446;
  font-size: 13px;
  font-weight: 650;
  text-align: left;
}
.merchant-row-input {
  flex: 1;
  min-width: 0;
  height: 36px;
  min-height: 36px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
}
.merchant-row-button {
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--border);
  border-radius: 0;
  background: transparent;
  text-align: left;
}
.merchant-location-value {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: 5px;
}
.merchant-location-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
}
.merchant-location-text.placeholder { color: #9a9182; font-weight: 500; }
.merchant-location-cta {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
}
.merchant-row-stack { align-items: flex-start; padding-block: 10px; }
.merchant-city-pickers { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }

.merchant-form-error { margin: 2px 4px 4px; }

.merchant-form-actions {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 10px;
  margin-top: 8px;
}
.merchant-secondary-action,
.merchant-primary-action {
  min-height: 44px;
  border-radius: 22px;
  font-size: 14px;
  font-weight: 750;
}
.merchant-secondary-action {
  border: 1px solid var(--border);
  background: #fff;
  color: var(--muted);
}
.merchant-primary-action {
  box-shadow: 0 6px 14px rgba(53, 78, 44, 0.28);
}
</style>
