<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { Listing } from '../../../src/h5/business'
import type { Pet } from '../../../src/lib/types'
import { api, petsTab, user, toast } from '../lib/client'
import { listPets } from '../lib/pets'
import { submitAction } from '../lib/page'
import { bookingLabel, type BookingStatus as Status } from '../lib/travel'
import PetPicker from './PetPicker.vue'
import LoginCard from './LoginCard.vue'

const props = defineProps<{ item: Listing }>()
const path = computed(() => '/h5/catalog/travel-bookings/' + props.item.id)
const hotel = computed(() => props.item.category === 'hotels')
const pets = ref<Pet[]>([]),
  petId = ref(''),
  day = ref(''),
  checkout = ref(''),
  phone = ref(''),
  details = ref('')

interface Booking {
  id: string
  petId?: string
  petName: string
  petIdentityNumber?: string | null
  travelDay: string
  checkoutDay: string | null
  phone: string
  details: string
  status: Status
  mine: boolean
}
const bookings = ref<Booking[]>([]),
  manages = ref(false)
const { run, busy, error } = submitAction()
let seq = 0

async function load() {
  const revision = ++seq
  const previousPet = petId.value
  bookings.value = []
  manages.value = false
  pets.value = []
  petId.value = ''
  if (!user.value) return
  const [list, result] = await Promise.all([
    listPets(),
    api<{ bookings: Booking[]; manages: boolean }>(path.value),
  ])
  if (revision !== seq) return
  pets.value = list
  petId.value = list.some(p => p.id === previousPet) ? previousPet : list[0]?.id || ''
  bookings.value = result.bookings
  manages.value = result.manages
}

watch(
  [() => user.value?.id, () => props.item],
  ([owner, item], old) => {
    if (owner !== old?.[0] || item.id !== old?.[1]?.id) {
      phone.value = ''
      details.value = ''
      day.value = ''
      checkout.value = ''
      petId.value = ''
    }
    void load().catch(e => (error.value = e.message))
  },
  { immediate: true },
)

function book() {
  return run(async () => {
    await api(path.value, 'POST', {
      petId: petId.value,
      travelDay: day.value,
      checkoutDay: hotel.value ? checkout.value : undefined,
      phone: phone.value,
      details: details.value,
    })
    toast(hotel.value ? '入住预约已同步至宠物身份证' : '购票预约已同步至宠物身份证')
    await load()
  })
}

function advance(id: string, status: Status) {
  return run(async () => {
    await api(path.value + '/' + id + '/status', 'POST', { status })
    await load()
  })
}
</script>

<template>
  <LoginCard v-if="!user" />
  <view v-else class="card travel-booking-card">
    <view class="tb-head">
      <text class="heading">{{ hotel ? '预约携宠入住' : '宠物专线购票 / 托运预约' }}</text>
      <text class="tb-sub">购票需绑定宠物身份证，记录将自动同步至宠物身份证页</text>
    </view>

    <PetPicker v-model="petId" :pets="pets" identity />

    <picker mode="date" :value="day" @change="day = $event.detail.value">
      <view class="line tb-picker-row">
        <text>{{ hotel ? '入住日期' : '出发日期' }}</text>
        <text class="tb-picker-val">{{ day || '请选择 ›' }}</text>
      </view>
    </picker>
    <picker v-if="hotel" mode="date" :value="checkout" @change="checkout = $event.detail.value">
      <view class="line tb-picker-row">
        <text>退房日期</text>
        <text class="tb-picker-val">{{ checkout || '请选择 ›' }}</text>
      </view>
    </picker>

    <input v-model="phone" maxlength="32" placeholder="联系电话" />
    <textarea
      v-model="details"
      maxlength="500"
      :placeholder="hotel ? '房型、宠物体型和入住要求' : '宠物体重、航空箱/运输箱、接送地点和交接要求'"
    />
    <button
      class="primary tb-submit"
      :disabled="busy || !petId || !day || (hotel && !checkout) || !phone || !details.trim()"
      @tap="book"
    >
      {{ hotel ? '绑定宠物身份证并提交预约' : '绑定宠物身份证并提交购票' }}
    </button>
    <text v-if="error" class="error">{{ error }}</text>

    <view v-if="bookings.length" class="tb-list">
      <view class="tb-list-head">
        <text class="tb-list-title">{{ hotel ? '已提交入住预约' : '已购票 / 预约记录' }}</text>
        <button class="tb-id-link" @tap="petsTab()">在宠物身份证查看 ›</button>
      </view>
      <view v-for="b in bookings" :key="b.id" class="tb-ticket">
        <view class="tb-ticket-top">
          <text class="tb-ticket-pet">{{ b.petName }}</text>
          <text :class="['tb-ticket-status', b.status]">{{ bookingLabel(b.status, hotel) }}</text>
        </view>
        <text v-if="b.petIdentityNumber" class="tb-ticket-id">宠物身份证号：{{ b.petIdentityNumber }}</text>
        <text class="line">日期：{{ b.travelDay }} {{ b.checkoutDay ? '至 ' + b.checkoutDay : '' }}</text>
        <text class="sub">{{ b.phone }} · {{ b.details }}</text>
        <view class="actions">
          <button v-if="manages && b.status === 'requested'" :disabled="busy" @tap="advance(b.id, 'accepted')">
            受理
          </button>
          <button v-if="manages && b.status === 'accepted'" :disabled="busy" @tap="advance(b.id, 'started')">
            {{ hotel ? '确认入住' : '交接起运' }}
          </button>
          <button v-if="manages && b.status === 'started'" :disabled="busy" @tap="advance(b.id, 'completed')">
            {{ hotel ? '完成退房' : '确认签收' }}
          </button>
          <button
            v-if="(manages || b.mine) && ['requested', 'accepted'].includes(b.status)"
            :disabled="busy"
            @tap="advance(b.id, 'cancelled')"
          >
            取消预约
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.tb-head {
  margin-bottom: 10px;
}
.tb-sub {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  color: #6b766c;
}
.tb-picker-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  margin: 6px 0;
  border-radius: 10px;
  background: #f6f8f3;
}
.tb-picker-val {
  color: #255a3e;
  font-weight: 650;
}
.tb-submit {
  width: 100%;
  margin-top: 10px;
}
.tb-list {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid #e6eadf;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tb-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.tb-list-title {
  font-size: 13.5px;
  font-weight: 750;
  color: #253b2f;
}
.tb-id-link {
  margin: 0;
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: #276346;
  font-size: 12px;
  font-weight: 650;
}
.tb-id-link::after { border: 0; }
.tb-ticket {
  padding: 12px;
  border: 1px solid #dfe7dc;
  border-radius: 14px;
  background: #fbfcf9;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tb-ticket-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.tb-ticket-pet {
  font-size: 15px;
  font-weight: 800;
  color: #1f3529;
}
.tb-ticket-status {
  padding: 2px 8px;
  border-radius: 999px;
  background: #e9f4ee;
  color: #1f5f40;
  font-size: 11px;
  font-weight: 700;
}
.tb-ticket-status.cancelled {
  background: #f3ecea;
  color: #8d4b3a;
}
.tb-ticket-id {
  font-size: 12px;
  font-weight: 700;
  color: #2b6548;
  font-variant-numeric: tabular-nums;
}
</style>
