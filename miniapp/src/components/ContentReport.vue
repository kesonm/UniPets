<script setup lang="ts">
import { ref } from 'vue'
import { api, message, toast, user } from '../lib/client'

const props = defineProps<{ sourceId: string; kind: string; dark?: boolean }>()
const busy = ref(false)
const reasons = ['虚假或欺诈信息', '广告或垃圾内容', '不友善或侵权', '伤害动物', '其他问题']
function start() {
  if (busy.value) return
  if (!user.value) return toast('请先登录后举报')
  const { kind, sourceId } = props
  const reporter = user.value.id
  busy.value = true
  uni.showActionSheet({
    itemList: reasons,
    fail: () => { busy.value = false },
    success({ tapIndex }) {
      const label = reasons[tapIndex]
      uni.showModal({
        title: '举报 · ' + label,
        editable: true,
        placeholderText: tapIndex === reasons.length - 1 ? '请填写具体问题' : '补充说明（选填）',
        confirmText: '提交举报',
        confirmColor: '#49663c',
        fail: () => { busy.value = false },
        async success(result) {
          try {
            if (!result.confirm) return
            if (reporter !== user.value?.id) return toast('账号已切换，请重新操作')
            const detail = (result.content || '').trim()
            if (tapIndex === reasons.length - 1 && !detail) return toast('请填写具体问题')
            const reason = detail ? label + ' · ' + detail : label
            if (reason.length > 500) return toast('举报说明过长，请精简后重试')
            await api('/h5/moderation/report', 'POST', { kind, sourceId, reason })
            toast('举报已提交，平台将尽快核实')
          } catch (error) {
            toast(message(error))
          } finally {
            busy.value = false
          }
        },
      })
    },
  })
}
</script>

<template>
  <view v-if="sourceId" class="report-action" :class="{ dark }" aria-role="button" aria-label="举报内容" @tap.stop="start">
    {{ busy ? '处理中' : '举报' }}
  </view>
</template>

<style scoped>
.report-action { display: inline-flex; align-items: center; justify-content: center; padding: 0 5px; min-height: 30px; min-width: 36px; font-size: 12px; font-weight: 400; color: #70776d; line-height: 1.3; }
.report-action.dark { color: #b2bace; }
.report-action:active { opacity: .6; }
</style>
