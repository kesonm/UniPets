<script setup lang="ts">
import ContentReport from './ContentReport.vue'
import { computed, ref } from 'vue'
import { areaLabel, businessModules, type Listing } from '../../../src/h5/business'
import { go } from '../lib/client'
import { money } from '../lib/cart'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ item: Listing; photos: string[]; start: string }>()
const emit = defineEmits<{ call: []; copy: [] }>()
const category = computed(() => businessModules.immortality.categories.find(option => option.id === props.item.category)?.label)
const address = computed(() => props.item.venue || areaLabel(props.item.area, props.item.district))
const profile = computed(() => {
  const { storeId, qualificationId, institutionId } = props.item
  if (storeId) return { page: 'storefront', id: storeId, label: '门店主页' }
  if (qualificationId) return { page: 'qualification', id: qualificationId, label: '机构主页' }
  if (institutionId) return { page: 'institution', id: institutionId, label: '机构主页' }
  return null
})
function openProfile() {
  if (profile.value) go(profile.value.page, { id: profile.value.id })
}
function openLocation() {
  const { coordinates, provider } = props.item
  if (coordinates) uni.openLocation({ ...coordinates, name: provider, address: address.value, scale: 16 })
}

const activePhoto = ref(0)
const failedPhotos = ref<string[]>([])
const gallery = computed(() => props.photos.filter(url => !failedPhotos.value.includes(url)))
function hidePhoto(url: string) {
  if (failedPhotos.value.includes(url)) return
  const currentUrl = gallery.value[activePhoto.value]
  failedPhotos.value.push(url)
  const next = gallery.value.indexOf(currentUrl)
  activePhoto.value = next >= 0 ? next : Math.max(0, Math.min(activePhoto.value, gallery.value.length - 1))
}
function previewPhoto(url: string) {
  uni.previewImage({ current: url, urls: gallery.value })
}
</script>

<template>
  <view class="memorial-detail">
    <view class="memorial-hero">
      <view v-if="gallery.length" class="memorial-media">
        <swiper class="memorial-gallery" :current="activePhoto" @change="activePhoto = $event.detail.current">
          <swiper-item v-for="(url, index) in gallery" :key="url">
            <button class="photo-button" :aria-label="'查看第' + (index + 1) + '张服务图片'" @tap="previewPhoto(url)">
              <image class="memorial-photo" :src="url" mode="aspectFill" @error="hidePhoto(url)" />
            </button>
          </swiper-item>
        </swiper>
        <view class="photo-shade" />
        <text v-if="gallery.length > 1" class="photo-count">{{ activePhoto + 1 }} / {{ gallery.length }}</text>
      </view>
      <view class="memorial-heading">
        <view v-if="category" class="memorial-category"><view class="category-rule" /><text>{{ category }}</text></view>
        <text class="memorial-title">{{ item.title }}</text>
      </view>
    </view>

    <view class="memorial-content">
      <view v-if="item.description || start || item.externalUrl" class="memorial-description">
        <text class="section-title">服务说明</text>
        <text v-if="item.description" class="description-text" user-select>{{ item.description }}</text>
        <ContentReport v-if="item.storeId" dark kind="catalog" :source-id="item.id" />
        <text v-if="start" class="start-time">开始时间 {{ start }}（北京时间）</text>
        <button v-if="item.externalUrl" class="official-link" @tap="emit('copy')">复制官方链接</button>
      </view>
      <view v-if="item.provider || profile || address || item.coordinates" class="memorial-provider">
        <view v-if="item.provider || profile" class="provider-row">
          <view class="provider-icon"><UiIcon name="entry-shop" :size="21" /></view>
          <view class="provider-info">
            <text class="provider-label">服务机构</text>
            <button v-if="profile" class="provider-link" @tap="openProfile">
              <text class="provider-name">{{ item.provider || profile.label }}</text>
              <view class="provider-action"><text>{{ profile.label }}</text><view class="row-chevron" /></view>
            </button>
            <text v-else class="provider-name">{{ item.provider }}</text>
          </view>
        </view>
        <view v-if="address || item.coordinates" class="address-row">
          <UiIcon name="location" :size="14" />
          <text class="address-text">{{ address || '服务地点' }}</text>
          <button v-if="item.coordinates" class="map-link" @tap="openLocation">查看地图</button>
        </view>
      </view>
    </view>

    <view v-if="item.institutionPhone || item.priceCents != null" class="memorial-fee" :class="{ 'contact-bar': !!item.institutionPhone }">
      <view class="fee-info">
        <text class="fee-label">服务费用</text>
        <text v-if="item.priceCents != null" class="fee-value">{{ money(item.priceCents) }}</text>
        <text v-else class="fee-inquiry">请咨询机构</text>
      </view>
      <button v-if="item.institutionPhone" class="contact-button" hover-class="contact-pressed" @tap="emit('call')">
        <image class="contact-icon" src="/static/icons/account-help.png" mode="aspectFit" aria-hidden="true" />
        <text>电话咨询</text>
      </button>
    </view>
  </view>
</template>

<style scoped>
.memorial-detail { color: #263041; }
.memorial-hero { margin: 0 -14px; background: #1d2939; }
.memorial-media { position: relative; }
.memorial-gallery { height: 54vw; max-height: 255px; }
.photo-button, .memorial-photo { display: block; width: 100%; height: 100%; }
.photo-button { margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; }
.photo-shade { position: absolute; right: 0; bottom: 0; left: 0; height: 34%; background: linear-gradient(180deg, rgba(29, 41, 57, 0), #1d2939); pointer-events: none; }
.photo-count { position: absolute; right: 20px; bottom: 14px; padding: 3px 9px; border-radius: 20px; background: rgba(16, 23, 34, .76); color: #fff; font-size: 12px; font-variant-numeric: tabular-nums; pointer-events: none; }
.memorial-heading { padding: 21px 21px 23px; }
.memorial-media + .memorial-heading { padding-top: 3px; }
.memorial-category { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; color: #f0d4a0; font-size: 12px; font-weight: 650; letter-spacing: 1px; }
.category-rule { width: 21px; height: 2px; background: #d4ad72; }
.memorial-title { display: block; color: #fcf8f0; font-size: 23px; font-weight: 700; line-height: 1.45; overflow-wrap: anywhere; }
.memorial-content { padding: 0 6px; }
.memorial-description { padding: 20px 0 0; }
.section-title { display: block; margin-bottom: 7px; font-size: 16px; font-weight: 700; }
.description-text { display: block; color: #474b50; font-size: 15px; line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere; }
.start-time { display: block; margin-top: 10px; color: #68635b; font-size: 13px; }
.official-link { display: inline-flex; margin: 8px 0 0; padding: 6px 0; border: 0; background: transparent; color: #73552c; }
.memorial-provider { padding: 18px 0; }
.memorial-description + .memorial-provider { margin-top: 18px; border-top: 1px solid #e1dbcf; }
.provider-row, .address-row, .provider-action, .contact-button { display: flex; align-items: center; }
.provider-row { gap: 11px; }
.provider-icon { display: flex; flex: none; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 12px; background: #f2e8d6; }
.provider-info { flex: 1; min-width: 0; }
.provider-label, .fee-label { display: block; color: #6c685e; font-size: 12px; }
.provider-link { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; margin: 0; padding: 2px 0; border: 0; background: transparent; color: inherit; text-align: left; }
.provider-name { display: block; min-width: 0; color: #293343; font-size: 16px; font-weight: 650; overflow-wrap: anywhere; }
.provider-action { flex: none; gap: 6px; color: #79603a; font-size: 12px; font-weight: 550; }
.row-chevron { width: 6px; height: 6px; border-top: 1px solid currentColor; border-right: 1px solid currentColor; transform: rotate(45deg); }
.address-row { gap: 7px; margin-top: 8px; padding: 5px 0; color: #5f615e; }
.address-text { flex: 1; min-width: 0; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.map-link { flex: none; margin: 0; padding: 5px 0 5px 6px; border: 0; background: transparent; color: #705731; font-size: 12px; font-weight: 600; }
.memorial-fee { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 6px; }
.contact-bar { position: fixed; z-index: 65; right: 0; bottom: 0; left: 0; max-width: 500px; margin: 0 auto; padding: 10px 20px calc(10px + env(safe-area-inset-bottom, 0px)); border-top: 1px solid #dfd9cf; background: #fffcf6; }
.fee-value, .fee-inquiry { display: block; margin-top: 2px; color: #755331; font-weight: 700; line-height: 1.15; }
.fee-value { font-size: 23px; font-variant-numeric: tabular-nums; }
.fee-inquiry { font-size: 16px; }
.contact-button { flex: 0 1 54%; justify-content: center; gap: 8px; min-height: 45px; margin: 0; padding: 8px 12px; border: 0; border-radius: 24px; background: #26394b; color: #fffaf1; font-size: 15px; font-weight: 650; }
.contact-icon { width: 17px; height: 17px; filter: brightness(0) invert(1); }
.contact-pressed { background: #394f60; }
</style>
