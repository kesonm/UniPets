<script setup lang="ts">
import { computed } from 'vue'
import type { Pet } from '../../../src/lib/types'
import { go, petsTab, speciesNames } from '../lib/client'
import ChoiceField from './ChoiceField.vue'

const props = withDefaults(
  defineProps<{ pets: Pet[]; modelValue: string; identity?: boolean; label?: string }>(),
  { identity: false, label: '' },
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const options = computed(() =>
  props.pets.map(p => ({
    id: p.id,
    label: p.identityNumber ? `${p.name}（证号 ${p.identityNumber}）` : p.name,
  })),
)
const selectedPet = computed(() => props.pets.find(p => p.id === props.modelValue))
</script>

<template>
  <view v-if="identity" class="id-picker">
    <view class="id-picker-head">
      <text class="id-picker-title">{{ label || '选择宠物身份证' }}</text>
      <button class="id-picker-link" @tap="petsTab()">管理身份证 ›</button>
    </view>

    <view v-if="pets.length" class="id-card-list">
      <button
        v-for="p in pets"
        :key="p.id"
        :class="['id-card-opt', { selected: p.id === modelValue }]"
        :aria-pressed="p.id === modelValue"
        @tap="emit('update:modelValue', p.id)"
      >
        <view class="id-card-main">
          <view class="id-card-top">
            <text class="id-card-name">{{ p.name }}</text>
            <text class="id-card-species">{{ speciesNames[p.species] }}{{ p.breed ? ' · ' + p.breed : '' }}</text>
          </view>
          <text :class="['id-card-num', { empty: !p.identityNumber }]">
            {{ p.identityNumber ? '身份证号：' + p.identityNumber : '尚未签发证号（可先绑定档案）' }}
          </text>
        </view>
        <text v-if="p.id === modelValue" class="id-card-check" aria-hidden="true">✓</text>
      </button>
    </view>

    <view v-else class="id-picker-empty">
      <text class="id-empty-text">还没有宠物身份证档案，请先创建</text>
      <button class="id-create-btn" @tap="go('pet-edit')">先添加宠物档案</button>
    </view>

    <text v-if="selectedPet && !selectedPet.identityNumber" class="id-tip">
      购票记录将关联到「{{ selectedPet.name }}」的档案。{{ selectedPet.species !== 'other' ? '可前往「宠物身份证」页自动扫描登记，签发后即可查看专属证号。' : '' }}
    </text>
  </view>

  <view v-else>
    <text class="label">{{ label || '选择宠物' }}</text>
    <ChoiceField
      v-if="pets.length"
      :model-value="modelValue"
      :options="options"
      @update:model-value="$emit('update:modelValue', $event)"
    />
    <button v-else class="small" @tap="go('pet-edit')">先添加宠物档案</button>
  </view>
</template>

<style scoped>
.id-picker {
  margin: 4px 0 10px;
}
.id-picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.id-picker-title {
  font-size: 13.5px;
  font-weight: 750;
  color: #21382c;
}
.id-picker-link {
  margin: 0;
  padding: 2px 6px;
  border: 0;
  background: transparent;
  color: #2b6748;
  font-size: 12px;
  font-weight: 650;
  line-height: 18px;
}
.id-picker-link::after { border: 0; }

.id-card-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.id-card-opt {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 10px 12px;
  border: 1.5px solid #e2e5db;
  border-radius: 13px;
  background: #fafbf7;
  text-align: left;
  box-sizing: border-box;
}
.id-card-opt::after { border: 0; }
.id-card-opt.selected {
  border-color: #2d6a4c;
  background: linear-gradient(135deg, #f3faf5 0%, #e7f3eb 100%);
  box-shadow: 0 6px 14px -10px rgba(32, 84, 56, 0.35);
}
.id-card-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.id-card-top {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}
.id-card-name {
  font-size: 14.5px;
  font-weight: 800;
  color: #1c3227;
}
.id-card-species {
  font-size: 11.5px;
  color: #6a756c;
}
.id-card-num {
  font-size: 12px;
  font-weight: 700;
  color: #235c40;
  font-variant-numeric: tabular-nums;
}
.id-card-num.empty {
  font-weight: 500;
  color: #8a8679;
}
.id-card-check {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #276346;
  color: #ffffff;
  font-size: 11px;
  font-weight: 900;
}

.id-picker-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 12px;
  border: 1px dashed #cad4c4;
  border-radius: 12px;
  background: #f8faf5;
}
.id-empty-text {
  font-size: 12.5px;
  color: #6b7369;
}
.id-create-btn {
  margin: 0;
  padding: 6px 14px;
  border: 0;
  border-radius: 999px;
  background: #276346;
  color: #fff;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 18px;
}
.id-create-btn::after { border: 0; }
.id-tip {
  display: block;
  margin-top: 6px;
  font-size: 11px;
  line-height: 1.5;
  color: #7c7565;
}
</style>
