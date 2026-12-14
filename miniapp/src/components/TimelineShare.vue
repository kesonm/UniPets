<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    inline?: boolean
    tone?: 'light' | 'dark' | 'glass'
    label?: string
    copyText?: string
  }>(),
  {
    inline: false,
    tone: 'light',
    label: '一键发圈 ↗',
    copyText: '',
  },
)

function explain() {
  if (props.copyText.trim()) {
    uni.showModal({
      title: '一键发朋友圈',
      content: '可先复制推荐文案，再点右上角「···」选择「分享到朋友圈」粘贴发表。',
      cancelText: '直接去发',
      confirmText: '复制文案',
      success: ({ confirm }) => {
        if (confirm) {
          uni.setClipboardData({
            data: props.copyText.trim(),
            success: () => uni.showToast({ title: '文案已复制，点右上角发圈', icon: 'none' }),
          })
        }
      },
    })
    return
  }
  uni.showModal({
    title: '一键发朋友圈',
    content: '点微信右上角「···」，选择「分享到朋友圈」，预览后即可一键发表。',
    showCancel: false,
    confirmText: '知道了',
  })
}
</script>
<template>
  <view :class="['timeline-tools', { inline: props.inline }]">
    <button
      :class="['timeline-action', 'tone-' + props.tone]"
      aria-label="分享到朋友圈"
      @tap.stop="explain"
    >
      {{ props.label }}
    </button>
  </view>
</template>
<style scoped>
.timeline-tools {
  display: flex;
  justify-content: flex-end;
  margin: 6px 14px;
}
.timeline-tools.inline {
  display: inline-flex;
  flex: none;
  margin: 0;
}
.timeline-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 28px;
  margin: 0;
  padding: 3px 11px;
  border: 1px solid #d4decf;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 650;
  line-height: 18px;
  color: #2f4d36;
  background: #f6faf3;
  white-space: nowrap;
}
.timeline-action::after {
  border: 0;
}
.timeline-action.tone-dark {
  border-color: rgba(232, 201, 138, 0.36);
  background: rgba(20, 30, 56, 0.72);
  color: #f4dca6;
}
.timeline-action.tone-glass {
  border-color: rgba(255, 255, 255, 0.42);
  background: rgba(20, 38, 34, 0.3);
  color: #ffffff;
}
</style>
