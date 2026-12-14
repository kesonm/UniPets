<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { Listing } from '../../../src/h5/business'
import type { Pet } from '../../../src/lib/types'
import { api, user, toast } from '../lib/client'
import { listPets } from '../lib/pets'
import { submitAction } from '../lib/page'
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
type Status = 'requested' | 'accepted' | 'started' | 'completed' | 'cancelled'
interface Booking {
  id: string
  petName: string
  travelDay: string
  checkoutDay: string | null
  phone: string
  details: string
  status: Status
  mine: boolean
}
const bookings = ref<Booking[]>([]),
  manages = ref(false)
const labels = computed(() => ({
  requested: '待受理',
  accepted: '已受理',
  started: hotel.value ? '已入住' : '运输中',
  completed: hotel.value ? '已退房' : '已签收',
  cancelled: '已取消',
}))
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
  petId.value = list.some((p) => p.id === previousPet) ? previousPet : list[0]?.id || ''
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
    void load().catch((e) => (error.value = e.message))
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
    toast('预约已提交')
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
  <view v-else class="card">
    <text class="heading">{{ hotel ? '预约携宠入住' : '活体托运申请' }}</text>
    <PetPicker v-model="petId" :pets="pets" />
    <picker mode="date" :value="day" @change="day = $event.detail.value">
      <view class="line">{{ hotel ? '入住日期' : '出发日期' }}　{{ day || '请选择' }}</view>
    </picker>
    <picker v-if="hotel" mode="date" :value="checkout" @change="checkout = $event.detail.value">
      <view class="line">退房日期　{{ checkout || '请选择' }}</view>
    </picker>
    <input v-model="phone" maxlength="32" placeholder="联系电话" />
    <textarea
      v-model="details"
      maxlength="500"
      :placeholder="hotel ? '房型、宠物体型和入住要求' : '宠物体重、运输箱、接送地点和交接要求'"
    />
    <button
      :disabled="busy || !petId || !day || (hotel && !checkout) || !phone || !details.trim()"
      @tap="book"
    >
      提交预约
    </button>
    <text v-if="error" class="error">{{ error }}</text>
    <view v-for="b in bookings" :key="b.id" class="card">
      <text class="heading">{{ b.petName }} · {{ labels[b.status] }}</text>
      <text class="line">{{ b.travelDay }} {{ b.checkoutDay ? '至 ' + b.checkoutDay : '' }}</text>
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
</template>
