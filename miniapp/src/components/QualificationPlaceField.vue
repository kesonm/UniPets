<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { serviceRegions } from '../../../shared/h5-service-regions.mjs'
import type { District } from '../../../src/h5/types'
import { api } from '../lib/client'
import { chooseNativeLocation } from '../lib/district'
import { submitAction } from '../lib/page'
import type { QualificationPlace } from '../lib/qualifications'
import ChoiceField from './ChoiceField.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ modelValue: QualificationPlace; commercial: boolean; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [place: QualificationPlace]; 'update:choosing': [busy: boolean] }>()
const province = ref('')
const manualCity = ref(Boolean(props.commercial && props.modelValue.location && !props.modelValue.cityCode))
const provinces = [...serviceRegions]
const cities = computed(() => provinces.find(p => p.id === province.value)?.cities || [])
const {busy, error, run} = submitAction()
let active = true
onBeforeUnmount(() => { active = false })

function update(fields: Partial<QualificationPlace>) {
  emit('update:modelValue', {...props.modelValue,...fields})
}
const address = computed({get:() => props.modelValue.address,set:(value:string) => update({address:value})})
function selectProvince(value: string) {
  province.value = value
  update({cityCode:cities.value.length > 1 ? '' : cities.value[0]?.id || value})
}
async function choose() {
  if (busy.value || props.disabled) return
  emit('update:choosing',true)
  try {
    await run(async () => {
      const result = await chooseNativeLocation(props.modelValue.location,() => active)
      if (!active || !result) return
      const location = {latitude:result.latitude,longitude:result.longitude}
      const address = (result.address || result.name || '').trim().slice(0,160)
      const place = {address, location, cityCode:''}
      emit('update:modelValue',place)
      province.value = ''
      manualCity.value = props.commercial
      if (!props.commercial) return
      const region = await api<{district:District|null}>('/h5/catalog/stores/location','POST',location)
      if (active && region.district?.serviceCityCode) {
        emit('update:modelValue',{...place,cityCode:region.district.serviceCityCode})
        manualCity.value = false
      }
    })
  } finally { if (active) emit('update:choosing',false) }
}
</script>
<template>
  <button id="qualification-location" class="map-picker" :disabled="busy || disabled" @tap="choose">
    <UiIcon name="location" :size="17" />
    <text>{{ busy ? '正在定位…' : modelValue.location ? '重新定位' : '从微信地图选择位置' }}</text>
    <UiIcon name="right" :size="12" />
  </button>
  <input v-if="modelValue.location" id="qualification-address" v-model="address" class="address-input"
    :always-embed="true" :cursor-spacing="24" maxlength="160" :disabled="busy || disabled" aria-label="详细地址"
    placeholder="街道、楼栋、门牌号" />
  <text v-else-if="modelValue.address" class="saved-address">{{ modelValue.address }}</text>
  <view v-if="manualCity && !busy" class="city-options">
    <ChoiceField :model-value="province" :options="provinces" placeholder="选择省份" @update:model-value="selectProvince" />
    <ChoiceField v-if="cities.length > 1" :model-value="modelValue.cityCode" :options="[...cities]" placeholder="选择城市" @update:model-value="update({cityCode:$event})" />
  </view>
  <text v-if="error" class="error" role="alert">{{ error }}</text>
</template>
<style scoped>
.map-picker { width:100%; min-height:42px; display:flex; align-items:center; gap:7px; border:0; padding:6px 0; background:transparent; color:var(--accent-ink); font-size:14px; text-align:left; }
.map-picker text { flex:1; }
.address-input { width:100%; height:46px; min-height:46px; padding:0 2px; line-height:22px; border:0; border-bottom:1px solid var(--border); border-radius:0; background:#fff; }
.saved-address { font-size:13px; color:var(--muted); }
.city-options { display:flex; gap:8px; margin-top:10px; }
</style>
