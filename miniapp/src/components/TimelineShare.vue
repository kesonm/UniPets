<script setup lang="ts">
function explain() {
  uni.showModal({
    title: '分享到朋友圈',
    content: '点微信右上角「···」，选择「分享到朋友圈」，预览后即可发表。',
    showCancel: false, confirmText: '知道了',
  })
}
</script>
<template>
  <view class="timeline-tools">
    <button class="timeline-action" aria-label="分享到朋友圈" @tap="explain">发朋友圈 ↗</button>
  </view>
</template>
<style scoped>
.timeline-tools { display:flex; justify-content:flex-end; margin:4px 14px; }
.timeline-action { margin:0; padding:4px 10px; border:1px solid #d4decf; border-radius:16px; font-size:11px; line-height:18px; color:#3a543c; background:#f7faf4; }
.timeline-action::after { border:0; }
</style>
