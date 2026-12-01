<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { findTransportCity, searchTransportCities, transportCityGroups, type RouteEndpoints } from '../../../src/h5/transport-routes'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ filter: RouteEndpoints }>()
const emit = defineEmits<{ search: [endpoints: RouteEndpoints] }>()
const draft = ref({ ...props.filter })
const active = ref<keyof RouteEndpoints | null>(null)
const keyword = ref('')
const provinceId = ref(transportCityGroups[0].id)
const province = computed(() => transportCityGroups.find(group => group.id === provinceId.value)!)
const searching = computed(() => !!keyword.value.trim())
const options = computed(() => searching.value ? searchTransportCities(keyword.value) : province.value.cities)
const selected = computed(() => active.value ? findTransportCity(draft.value[active.value]) : undefined)

watch([() => props.filter.from, () => props.filter.to], ([from, to]) => {
  draft.value = { from, to }
  close()
})
function close() {
  active.value = null
  keyword.value = ''
}
function open(side: keyof RouteEndpoints) {
  if (active.value === side) return close()
  active.value = side
  keyword.value = ''
  provinceId.value = selected.value?.provinceId || transportCityGroups[0].id
}
function selectCity(name: string) {
  if (!active.value) return
  draft.value[active.value] = name
  close()
}
function search() {
  close()
  emit('search', { ...draft.value })
}
function swap() {
  draft.value = { from: draft.value.to, to: draft.value.from }
  search()
}
</script>

<template>
  <view class="city-filter">
    <view v-if="active" class="city-backdrop" aria-hidden="true" @tap="close" />
    <view :class="{ 'city-open': active }">
      <view class="route-controls">
        <button id="route-origin" class="route-field" :class="{ expanded: active === 'from' }"
          :aria-label="'选择出发城市，' + (draft.from || '不限')" :aria-expanded="active === 'from'" @tap="open('from')">
          <text class="field-label">出发城市</text>
          <view class="field-value"><text class="city-name">{{ draft.from || '不限' }}</text><view class="caret" /></view>
        </button>
        <button class="route-swap" aria-label="交换起点和终点" @tap="swap">⇄</button>
        <button id="route-destination" class="route-field" :class="{ expanded: active === 'to' }"
          :aria-label="'选择到达城市，' + (draft.to || '不限')" :aria-expanded="active === 'to'" @tap="open('to')">
          <text class="field-label">到达城市</text>
          <view class="field-value"><text class="city-name">{{ draft.to || '不限' }}</text><view class="caret" /></view>
        </button>
        <button class="route-query-btn" @tap="search">查专线</button>
      </view>

      <view v-if="active" class="city-panel">
        <view class="lookup-row">
          <view class="lookup-field">
            <UiIcon name="search" :size="14" />
            <input id="route-city-search" v-model="keyword" class="lookup-input" :always-embed="true"
              confirm-type="search" :cursor-spacing="100" maxlength="32" placeholder="搜索城市名称" aria-label="搜索城市名称" />
          </view>
          <button class="close-picker" @tap="close">收起</button>
        </view>
        <button id="route-city-any" class="any-city" @tap="selectCity('')">
          {{ active === 'from' ? '不限出发地' : '不限目的地' }}
        </button>
        <view class="city-columns">
          <scroll-view v-if="!searching" scroll-y class="province-list" :scroll-into-view="'province-' + provinceId">
            <button v-for="group in transportCityGroups" :id="'province-' + group.id" :key="group.id"
              class="province-option" :class="{ chosen: provinceId === group.id }" @tap="provinceId = group.id">
              {{ group.label }}
            </button>
          </scroll-view>
          <scroll-view :key="searching ? keyword : provinceId" scroll-y class="city-list">
            <button v-for="city in options" :id="'route-city-' + city.id" :key="city.id"
              class="city-option" :class="{ chosen: selected?.id === city.id }" @tap="selectCity(city.label)">
              <text>{{ city.label }}</text>
              <text v-if="searching && city.province !== city.label" class="province-name">{{ city.province }}</text>
            </button>
            <text v-if="!options.length" class="no-city">未找到匹配的城市</text>
          </scroll-view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.city-backdrop { position: fixed; inset: 0; z-index: 70; }
.city-open { position: relative; z-index: 71; border-radius: 10px; background: #fff; }
.route-controls, .field-value, .lookup-row, .lookup-field, .city-columns { display: flex; align-items: center; }
.route-controls, .lookup-row { gap: 7px; }
.route-field {
  flex: 1; min-width: 0; min-height: 44px; margin: 0; padding: 5px 8px; border: 1px solid transparent;
  border-radius: 10px; background: #f4f8f5; color: #193026; text-align: left; line-height: 1.4;
}
.route-field.expanded { border-color: #7cad96; background: #edf5f0; }
.field-label { display: block; color: #597466; font-size: 10px; font-weight: 550; }
.field-value { gap: 5px; justify-content: space-between; margin-top: 2px; }
.city-name { overflow: hidden; font-size: 14px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.caret { flex: none; width: 5px; height: 5px; margin: 0 2px 3px 0; border: solid #658274; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.expanded .caret { margin-top: 4px; transform: rotate(225deg); }
.route-swap, .route-query-btn { flex: none; display: flex; align-items: center; justify-content: center; margin: 0; }
.route-swap { width: 30px; height: 30px; padding: 0; border: 1px solid #d4e4da; border-radius: 50%; background: #eef6f1; color: #207050; font-size: 16px; }
.route-query-btn { height: 44px; padding: 0 12px; border: 0; border-radius: 11px; background: #216f51; color: #fff; font-size: 12px; }
.city-panel { padding-top: 9px; margin-top: 9px; border-top: 1px solid #e6eee9; }
.lookup-field { flex: 1; min-width: 0; gap: 7px; padding-left: 10px; border-radius: 9px; background: #f2f5f3; }
.lookup-input { flex: 1; min-width: 0; height: 38px; min-height: 38px; padding: 0 8px 0 0; border: 0; background: transparent; color: #193026; font-size: 14px; }
.close-picker, .any-city, .province-option, .city-option { margin: 0; border: 0; background: transparent; font-size: 13px; line-height: 1.4; }
.close-picker, .any-city { padding: 8px 5px; color: #216f51; }
.any-city { display: block; min-height: 38px; text-align: left; }
.city-columns { align-items: stretch; border-top: 1px solid #e6eee9; }
.province-list, .city-list { height: 200px; max-height: 30vh; }
.province-list { flex: 0 0 34%; width: 34%; border-radius: 8px; background: #f4f7f5; }
.city-list { flex: 1; min-width: 0; }
.province-option, .city-option { width: 100%; min-height: 38px; padding: 9px 10px; border-radius: 0; color: #344c40; text-align: left; font-weight: 500; }
.province-option.chosen { background: #e3f0e8; color: #1b6246; font-weight: 700; }
.city-option { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.city-option.chosen { color: #1b6246; font-weight: 750; }
.city-option.chosen::after { content: '✓'; position: static; width: auto; height: auto; transform: none; }
.province-name { flex: none; color: #677b71; font-size: 11px; font-weight: 400; }
.no-city { display: block; padding: 21px 10px; color: #677b71; text-align: center; font-size: 13px; }
</style>
