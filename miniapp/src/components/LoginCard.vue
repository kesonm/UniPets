<script setup lang="ts">
import { ref } from 'vue'
import LoginDialog from './LoginDialog.vue'
import { loggingIn } from '../lib/client'

const dialog = ref(false)
</script>
<template>
  <view class="sheet">
    <text class="heading">登录拼宠宠</text>
    <text class="sub">用微信登录，查看自己的宠物档案。</text>
    <view class="actions">
      <button class="primary" :loading="loggingIn" :disabled="loggingIn" @tap="dialog = true">微信一键登录</button>
    </view>
    <LoginDialog v-if="dialog" @close="dialog = false" />
  </view>
</template>
