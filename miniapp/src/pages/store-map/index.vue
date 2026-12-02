<script setup lang="ts">
import { computed, getCurrentInstance, ref } from 'vue'
import { onLoad, onShareAppMessage } from '@dcloudio/uni-app'
import type { PublicStore } from '../../../../src/h5/types'
import { jobCityLabel } from '../../../../shared/h5-jobs.mjs'
import UiIcon from '../../components/UiIcon.vue'
import { api, go, toast } from '../../lib/client'
import { selectedLocation } from '../../lib/location'
import { useMenuLayout } from '../../lib/tab-page'

type WeChatMapContext = UniApp.MapContext & {
  openMapApp?: (options: {
    latitude: number
    longitude: number
    destination: string
    success?: () => void
    fail?: (err: { errMsg?: string }) => void
  }) => void
}

const layout = useMenuLayout()
const instance = getCurrentInstance()

const storeId = ref('')
const name = ref('')
const address = ref('')
const cityCode = ref('')
const latitude = ref<number | null>(null)
const longitude = ref<number | null>(null)
const scale = ref(16)
const loading = ref(false)

const fullAddress = computed(() => {
  const city = cityCode.value ? jobCityLabel(cityCode.value) : ''
  if (city && address.value && !address.value.includes(city)) return `${city}${address.value}`
  return address.value || city || '门店位置'
})

const hasCoords = computed(() =>
  typeof latitude.value === 'number' &&
  typeof longitude.value === 'number' &&
  Number.isFinite(latitude.value) &&
  Number.isFinite(longitude.value),
)

const distanceLabel = computed(() => {
  const origin = selectedLocation.value?.coordinates
  if (!origin || !hasCoords.value) return ''
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const lat1 = toRad(origin.latitude)
  const lat2 = toRad(latitude.value!)
  const dLat = lat2 - lat1
  const dLng = toRad(longitude.value! - origin.longitude)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  if (km < 1) return `距你约 ${Math.max(50, Math.round(km * 1000))} 米`
  return `距你约 ${km < 10 ? km.toFixed(1) : Math.round(km)} 公里`
})

const markers = computed(() => {
  if (!hasCoords.value) return []
  return [
    {
      id: 1,
      latitude: latitude.value!,
      longitude: longitude.value!,
      title: name.value || '门店位置',
      width: 28,
      height: 36,
      callout: {
        content: name.value || '门店位置',
        display: 'BYCLICK',
        borderRadius: 8,
        padding: 6,
        bgColor: '#ffffff',
        color: '#262422',
        fontSize: 12,
      },
    },
  ]
})

function safeDecode(value?: string) {
  if (!value) return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

onLoad(async options => {
  storeId.value = options?.id || ''
  name.value = safeDecode(options?.name)
  address.value = safeDecode(options?.address)
  cityCode.value = safeDecode(options?.cityCode)
  const lat = Number(options?.lat)
  const lng = Number(options?.lng)
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    latitude.value = lat
    longitude.value = lng
  }
  if (storeId.value && (!name.value || !hasCoords.value)) {
    loading.value = true
    try {
      const result = await api<{ store: PublicStore }>('/h5/catalog/storefront/' + encodeURIComponent(storeId.value) + '?page=1')
      name.value = name.value || result.store.name
      address.value = address.value || result.store.address
      cityCode.value = cityCode.value || result.store.cityCode || ''
      if (!hasCoords.value && result.store.location) {
        latitude.value = result.store.location.latitude
        longitude.value = result.store.location.longitude
      }
    } catch {
      /* keep passed query fields */
    } finally {
      loading.value = false
    }
  }
})

onShareAppMessage(() => {
  const entries: [string, string][] = []
  if (storeId.value) entries.push(['id', storeId.value])
  if (name.value) entries.push(['name', name.value])
  if (address.value) entries.push(['address', address.value])
  if (cityCode.value) entries.push(['cityCode', cityCode.value])
  if (hasCoords.value) {
    entries.push(['lat', String(latitude.value)])
    entries.push(['lng', String(longitude.value)])
  }
  const query = entries.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&')
  return {
    title: `${name.value || '门店位置'} · ${fullAddress.value}`,
    path: '/pages/store-map/index' + (query ? '?' + query : ''),
  }
})

function back() {
  uni.navigateBack({ fail: () => go('home') })
}

function recenter() {
  if (!hasCoords.value) return
  const ctx = uni.createMapContext('store-location-map', instance?.proxy)
  ctx.moveToLocation?.({
    latitude: latitude.value!,
    longitude: longitude.value!,
  })
}

function openNavigation() {
  if (!hasCoords.value) {
    toast('该门店暂未设置地图坐标')
    return
  }
  const lat = Number(latitude.value)
  const lng = Number(longitude.value)
  const destination = name.value || fullAddress.value
  const ctx = uni.createMapContext('store-location-map', instance?.proxy) as WeChatMapContext
  if (typeof ctx.openMapApp === 'function') {
    ctx.openMapApp({
      latitude: lat,
      longitude: lng,
      destination,
      fail(err) {
        if (err?.errMsg?.includes('cancel')) return
        // DevTools simulator does not support openMapApp; fall back to native openLocation.
        uni.openLocation({
          latitude: lat,
          longitude: lng,
          name: destination,
          address: fullAddress.value,
          scale: 16,
        })
      },
    })
    return
  }
  uni.openLocation({
    latitude: lat,
    longitude: lng,
    name: destination,
    address: fullAddress.value,
    scale: 16,
  })
}

function copyAddress() {
  const text = [name.value, fullAddress.value].filter(Boolean).join('\n')
  uni.setClipboardData({
    data: text,
    success: () => toast('已复制位置信息'),
  })
}
</script>

<template>
  <view class="store-map-page" :style="layout">
    <view class="map-viewport">
      <map
        v-if="hasCoords"
        id="store-location-map"
        class="store-map"
        :latitude="latitude!"
        :longitude="longitude!"
        :scale="scale"
        :markers="markers"
        :show-location="true"
        :enable-zoom="true"
        :enable-scroll="true"
      />
      <view v-else class="map-empty">
        <text>{{ loading ? '正在加载门店位置…' : '该门店暂未设置精准坐标' }}</text>
      </view>

      <button class="map-back-btn" aria-label="返回" @tap="back">
        <view class="map-back-chevron" />
      </button>

      <button v-if="hasCoords" class="map-recenter-btn" aria-label="回到门店位置" @tap="recenter">
        <view class="recenter-icon">
          <view class="recenter-ring"><view class="recenter-dot" /></view>
          <view class="recenter-tick top" />
          <view class="recenter-tick bottom" />
          <view class="recenter-tick left" />
          <view class="recenter-tick right" />
        </view>
      </button>
    </view>

    <view class="map-sheet">
      <view class="sheet-handle" />

      <view class="sheet-header">
        <view class="sheet-title-row">
          <text class="sheet-title">{{ name || '门店位置' }}</text>
          <text v-if="distanceLabel" class="sheet-distance-pill">{{ distanceLabel }}</text>
        </view>
        <view class="sheet-address-row">
          <view class="sheet-address-pin">
            <UiIcon name="location" :size="13" />
          </view>
          <text class="sheet-address">{{ fullAddress }}</text>
        </view>
      </view>

      <view class="sheet-actions">
        <button
          id="store-map-navigate"
          class="sheet-action-btn primary"
          :disabled="!hasCoords"
          @tap="openNavigation"
        >
          <view class="action-icon icon-nav" />
          <text class="action-label">导航</text>
        </button>

        <button id="store-map-share" class="sheet-action-btn secondary" open-type="share">
          <view class="action-icon icon-share" />
          <text class="action-label">转发</text>
        </button>

        <button id="store-map-copy" class="sheet-action-btn secondary" @tap="copyAddress">
          <view class="action-icon icon-copy" />
          <text class="action-label">复制位置</text>
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.store-map-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  background: var(--canvas);
}
.map-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  width: 100%;
}
.store-map {
  width: 100%;
  height: 100%;
}
.map-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: var(--muted);
  font-size: 14px;
}

.map-back-btn {
  position: absolute;
  top: var(--tab-start, 44px);
  left: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 1px solid rgba(38, 36, 34, 0.06);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 4px 14px rgba(38, 51, 36, 0.14);
}
.map-back-chevron {
  width: 9px;
  height: 9px;
  margin-left: 3px;
  border-left: 2px solid var(--ink);
  border-bottom: 2px solid var(--ink);
  transform: rotate(45deg);
}

.map-recenter-btn {
  position: absolute;
  right: 14px;
  bottom: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid rgba(38, 36, 34, 0.06);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 4px 14px rgba(38, 51, 36, 0.14);
}
.recenter-icon {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
}
.recenter-ring {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border: 1.8px solid var(--ink);
  border-radius: 50%;
}
.recenter-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--ink);
}
.recenter-tick {
  position: absolute;
  background: var(--ink);
  border-radius: 1px;
}
.recenter-tick.top { top: 0; left: 10px; width: 2px; height: 4px; }
.recenter-tick.bottom { bottom: 0; left: 10px; width: 2px; height: 4px; }
.recenter-tick.left { left: 0; top: 10px; width: 4px; height: 2px; }
.recenter-tick.right { right: 0; top: 10px; width: 4px; height: 2px; }

.map-sheet {
  position: relative;
  z-index: 10;
  margin-top: -18px;
  padding: 10px 18px calc(18px + env(safe-area-inset-bottom, 0px));
  border-radius: 24px 24px 0 0;
  background: #ffffff;
  box-shadow: 0 -8px 24px rgba(38, 51, 36, 0.09);
}
.sheet-handle {
  width: 34px;
  height: 4px;
  margin: 0 auto 14px;
  border-radius: 999px;
  background: var(--accent-edge);
}
.sheet-header {
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}
.sheet-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.sheet-title {
  flex: 1;
  min-width: 0;
  color: #1f1d1a;
  font-size: 20px;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.sheet-distance-pill {
  flex: none;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}
.sheet-address-row {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: 8px;
}
.sheet-address-pin {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  border-radius: 6px;
  background: var(--accent-soft);
}
.sheet-address {
  flex: 1;
  min-width: 0;
  color: #5b554b;
  font-size: 13.5px;
  line-height: 1.48;
  overflow-wrap: anywhere;
}

.sheet-actions {
  display: grid;
  grid-template-columns: 1.2fr 1fr 1fr;
  gap: 10px;
  margin-top: 16px;
}
.sheet-action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 46px;
  min-height: 46px;
  padding: 0 8px;
  border-radius: 14px;
  font-size: 13.5px;
  line-height: 1;
  transition: transform 0.12s ease, opacity 0.12s ease;
}
.sheet-action-btn:active {
  transform: scale(0.98);
  opacity: 0.88;
}
.sheet-action-btn.primary {
  border: 0;
  background: linear-gradient(180deg, var(--accent-header) 0%, var(--accent) 100%);
  box-shadow: 0 4px 12px rgba(53, 78, 44, 0.28);
  color: var(--ink);
  font-weight: 800;
}
.sheet-action-btn.secondary {
  border: 1px solid var(--border);
  background: var(--accent-wash);
  color: #2c2924;
  font-weight: 700;
}
.action-label {
  white-space: nowrap;
}
.action-icon {
  flex: none;
  width: 16px;
  height: 16px;
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
}
.icon-nav {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23263324'%3E%3Cpath d='M21.4 2.6a1 1 0 0 0-1.05-.24l-18 6.5a1 1 0 0 0 .06 1.9l7.46 2.13 2.13 7.46a1 1 0 0 0 .92.72h.04a1 1 0 0 0 .94-.66l6.5-18a1 1 0 0 0-.24-1.05Z'/%3E%3C/svg%3E");
}
.icon-share {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%232c2924' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7'/%3E%3Cpolyline points='16 6 12 2 8 6'/%3E%3Cline x1='12' y1='2' x2='12' y2='15'/%3E%3C/svg%3E");
}
.icon-copy {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%232c2924' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='9' y='9' width='11' height='11' rx='2'/%3E%3Cpath d='M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'/%3E%3C/svg%3E");
}
</style>
