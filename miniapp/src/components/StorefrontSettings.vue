<script setup lang="ts">
import type { BoundStore } from '../../../src/h5/types'
import { go } from '../lib/client'
import UiIcon from './UiIcon.vue'

defineProps<{ store: BoundStore; canRecruit?: boolean; canPublish?: boolean; draftCount?: number; jobSummary?: string; editLabel?: string }>()
defineEmits<{ edit: []; display: []; published: [] }>()

</script>

<template>
  <view class="card settings-card">
    <view class="settings-head">
      <text class="settings-title">门店设置</text>
      <button v-if="draftCount !== undefined" id="manage-open-drafts" class="drafts" @tap="go('store-drafts', { storeId: store.id })">
        草稿箱<text v-if="draftCount" class="badge">{{ draftCount }}</text><UiIcon name="right" :size="10" />
      </button>
    </view>
    <button id="manage-qualifications" class="settings-row" @tap="go('institution-hub',{mode:'qualifications'})">
      <view class="row-icon mint"><UiIcon name="entry-education" :size="17" /></view><text class="row-copy">资质管理</text><UiIcon name="right" :size="12" />
    </button>
    <button v-if="canPublish" id="manage-publish" class="settings-row" @tap="go('institution-hub',{mode:'publish'})">
      <view class="row-icon gold"><UiIcon name="entry-stories" :size="17" /></view><text class="row-copy">发布内容</text><UiIcon name="right" :size="12" />
    </button>
    <button v-if="store.enabled" id="manage-published" class="settings-row" @tap="$emit('published')">
      <view class="row-icon mint"><UiIcon name="account-published" :size="17"/></view><text class="row-copy">已发布内容</text><UiIcon name="right" :size="12"/>
    </button>
    <button v-if="store.enabled" id="manage-display" class="settings-row" @tap="$emit('display')">
      <view class="row-icon gold"><UiIcon name="entry-shop" :size="17"/></view><text class="row-copy">首页展示</text><UiIcon name="right" :size="12"/>
    </button>
    <button id="manage-home-profile" class="settings-row" @tap="go('publisher-tools', { storeId:store.id, mode:'profile' })">
      <view class="row-icon mint"><UiIcon name="account-settings" :size="17" /></view>
      <text class="row-copy">各项业务资料</text><UiIcon name="right" :size="12" />
    </button>
    <button id="manage-edit-store" class="settings-row" @tap="$emit('edit')">
      <view class="row-icon gold"><UiIcon name="account-settings" :size="17" /></view>
      <view class="row-copy">
        <text>{{ editLabel || '门店资料' }}</text>
        <text v-if="store.phone" class="sub">电话 {{ store.phone }}</text>
      </view>
      <text class="row-action">编辑</text><UiIcon name="right" :size="12" />
    </button>
    <button v-if="canRecruit" id="manage-jobs" class="settings-row" @tap="go('store-jobs', { storeId: store.id })">
      <view class="row-icon violet"><UiIcon name="entry-jobs" :size="17" /></view>
      <view class="row-copy"><text>招聘岗位管理</text><text v-if="jobSummary" class="sub">{{ jobSummary }}</text></view>
      <UiIcon name="right" :size="12" />
    </button>
  </view>
</template>

<style scoped>
.settings-card { padding: 14px 14px 4px; }
.settings-head, .settings-row, .drafts, .row-icon { display: flex; align-items: center; }
.settings-head { justify-content: space-between; min-height: 28px; padding-bottom: 10px; }
.settings-title { color: var(--ink); font-size: 15px; font-weight: 800; }
.drafts { gap: 4px; min-height: 28px; padding: 2px 10px; border: 1px solid var(--accent-edge); border-radius: 18px; background: var(--accent-wash); color: var(--accent-ink); font-size: 12px; }
.badge { padding: 1px 5px; border-radius: 10px; background: var(--accent); }
.settings-row { gap: 11px; width: 100%; min-height: 55px; padding: 9px 0; border: 0; border-top: 1px solid var(--border); border-radius: 0; background: transparent; text-align: left; }
.row-icon { flex: none; justify-content: center; width: 34px; height: 34px; border-radius: 11px; }
.gold { background: var(--accent-soft); }
.violet { background: #ece2ff; }
.mint { background: #e2f3e7; }
.row-copy { flex: 1; min-width: 0; color: var(--ink); font-size: 14px; font-weight: 700; }
.row-copy .sub { display: block; margin-top: 2px; font-weight: 400; }
.row-action { color: var(--accent-ink); font-size: 12px; }
</style>
