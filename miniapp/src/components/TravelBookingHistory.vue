<script setup lang="ts">
import { ref } from 'vue'
import { api, confirm, go, message, toast, user } from '../lib/client'
import { bookingLabel, type TravelReservation } from '../lib/travel'

defineProps<{ records: TravelReservation[] }>()
const emit = defineEmits<{ cancelled: [id: string]; refresh: [] }>()
const saving = ref('')

async function cancel(record: TravelReservation) {
  const owner = user.value?.id
  if (!owner || saving.value) return
  saving.value = record.id
  try {
    if (!await confirm('取消预约', '确定取消「' + record.title + '」在 ' + record.travelDay + ' 的预约？')) return
    if (owner !== user.value?.id) return
    await api('/h5/catalog/travel-bookings/' + record.itemId + '/' + record.id + '/status', 'POST', { status: 'cancelled' })
    if (owner !== user.value?.id) return
    emit('cancelled', record.id)
    toast('预约已取消')
  } catch (error) {
    if (owner === user.value?.id) {
      toast(message(error))
      emit('refresh')
    }
  } finally {
    saving.value = ''
  }
}
</script>

<template>
  <view class="reservations">
    <view v-for="record in records" :key="record.id" class="reservation">
      <view class="reservation-head">
        <text>{{ record.category === 'hotels' ? '酒店入住' : '宠物托运' }}</text>
        <text class="reservation-status">{{ bookingLabel(record.status, record.category === 'hotels') }}</text>
      </view>
      <view @tap="record.available && go('directory', { module: 'travel', id: record.itemId })">
        <text class="reservation-title">{{ record.title }}{{ record.available ? ' ›' : '' }}</text>
        <text class="reservation-sub">
          {{ record.petName }} · {{ record.travelDay }}{{ record.checkoutDay ? ' 至 ' + record.checkoutDay : '' }}
        </text>
      </view>
      <view class="reservation-actions">
        <text v-if="!record.available" class="reservation-unavailable">项目已下架</text>
        <button
          v-if="record.status === 'requested' || record.status === 'accepted'"
          class="reservation-cancel"
          :loading="saving === record.id"
          :disabled="!!saving"
          @tap="cancel(record)"
        >取消预约</button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.reservations { display: flex; flex-direction: column; gap: 8px; }
.reservation { padding: 11px 12px; border: 1px solid #e6eee4; border-radius: 12px; background: #f9fbf8; }
.reservation-head, .reservation-actions { display: flex; align-items: center; justify-content: space-between; }
.reservation-head, .reservation-sub { color: #5e7165; font-size: 12px; }
.reservation-status { color: #266043; font-weight: 700; }
.reservation-title { display: block; margin: 5px 0 3px; color: #1c3127; font-size: 14px; font-weight: 700; }
.reservation-unavailable { margin-top: 9px; color: #886640; font-size: 12px; }
.reservation-cancel { margin: 9px 0 0 auto; padding: 6px 12px; border: 1px solid #dce5dd; border-radius: 20px; background: white; color: #354e36; font-size: 12px; line-height: 20px; }
.reservation-cancel::after { border: 0; }
</style>
