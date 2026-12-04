<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  normalizeProductCategory,
  productCategoryLabel,
  productCategoryList,
  type ProductPrimaryCategory,
} from '../../../src/h5/catalog'
import type { StoreContent, StoreProductCategoryGroup } from '../../../src/h5/types'
import { api, toast } from '../lib/client'
import { submitAction } from '../lib/page'
const props = defineProps<{
  categoryEditorEntry: StoreContent
  tree: Record<string, StoreProductCategoryGroup>
}>()
const emit = defineEmits<{ close: []; saved: [] }>()
const editPrimaryCategory = ref<ProductPrimaryCategory>('food'),
  editSubcategory = ref('')
const editSubcategoryOptions = computed(() => props.tree[editPrimaryCategory.value]?.subcategories || [])
const editPrimaryLabel = computed(() => productCategoryLabel(editPrimaryCategory.value))
const { run, busy: savingCategory, error: saveCategoryError } = submitAction()
watch(
  () => props.categoryEditorEntry,
  (item) => {
    editPrimaryCategory.value = normalizeProductCategory(item.category, item.module ?? undefined)
    editSubcategory.value = item.storeCategory || ''
  },
  { immediate: true },
)
function closeCategoryEditor() {
  if (!savingCategory.value) emit('close')
}
function saveProductCategory() {
  void run(async () => {
    await api('/h5/catalog/store-products/' + props.categoryEditorEntry.id + '/category', 'PUT', {
      category: editPrimaryCategory.value,
      storeCategory: editSubcategory.value.trim() || null,
    })
    toast('商品分类已更新')
    emit('saved')
  })
}
</script>
<template>
  <view v-if="categoryEditorEntry" class="modal-scrim" @tap="closeCategoryEditor" @touchmove.stop.prevent>
    <view class="modal-panel cat-edit-modal" role="dialog" aria-label="修改商品分类" @tap.stop>
      <view class="cat-edit-head">
        <view class="cat-edit-title-wrap">
          <text class="heading">设置商品分类</text>
          <text class="cat-edit-product">{{ categoryEditorEntry.title }}</text>
        </view>
        <button class="text-button" :disabled="savingCategory" @tap="closeCategoryEditor">关闭</button>
      </view>

      <text class="cat-edit-label">一级大类（固定 6 类）</text>
      <view class="cat-edit-grid">
        <button
          v-for="cat in productCategoryList"
          :key="cat.id"
          :class="['cat-edit-chip', { active: editPrimaryCategory === cat.id }]"
          :disabled="savingCategory"
          @tap="editPrimaryCategory = cat.id"
        >
          {{ cat.label }}
        </button>
      </view>

      <view class="cat-edit-sub-head">
        <text class="cat-edit-label">店铺子分类（选填）</text>
        <button
          v-if="editSubcategory.trim()"
          class="cat-clear-btn"
          :disabled="savingCategory"
          @tap="editSubcategory = ''"
        >
          清除子分类
        </button>
      </view>
      <input
        id="inline-edit-subcategory"
        v-model="editSubcategory"
        class="cat-edit-input"
        :always-embed="true"
        maxlength="24"
        :placeholder="`在「${editPrimaryLabel}」下新建或选择子分类`"
        :disabled="savingCategory"
      />
      <view v-if="editSubcategoryOptions.length" class="cat-edit-existing">
        <text class="cat-edit-existing-label">已有子分类：</text>
        <button
          v-for="sub in editSubcategoryOptions"
          :key="sub"
          :class="['cat-sub-chip', { active: editSubcategory.trim() === sub }]"
          :disabled="savingCategory"
          @tap="editSubcategory = sub"
        >
          {{ sub }}
        </button>
      </view>

      <text v-if="saveCategoryError" class="error">{{ saveCategoryError }}</text>

      <view class="cat-edit-actions">
        <button class="cat-cancel-btn" :disabled="savingCategory" @tap="closeCategoryEditor">取消</button>
        <button
          id="save-inline-product-category"
          class="primary cat-save-btn"
          :loading="savingCategory"
          :disabled="savingCategory"
          @tap="saveProductCategory"
        >
          保存分类
        </button>
      </view>
    </view>
  </view>
</template>
<style scoped>
.cat-edit-modal {
  max-width: 390px;
  padding: 16px;
  border-radius: 20px;
}

.cat-edit-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.cat-edit-title-wrap {
  flex: 1;
  min-width: 0;
}

.cat-edit-title-wrap .heading {
  margin: 0;
  font-size: 17px;
}

.cat-edit-product {
  display: block;
  margin-top: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
  font-size: 12px;
}

.cat-edit-label {
  display: block;
  margin-bottom: 7px;
  color: #4f483d;
  font-size: 12.5px;
  font-weight: 750;
}

.cat-edit-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 14px;
}

.cat-edit-chip {
  min-height: 36px;
  padding: 4px 6px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--accent-wash);
  color: #4c463b;
  font-size: 12.5px;
  font-weight: 700;
}

.cat-edit-chip.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}

.cat-edit-sub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cat-clear-btn {
  min-height: 22px;
  margin-bottom: 7px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 700;
}

.cat-edit-input {
  width: 100%;
  min-height: 40px;
  padding: 8px 11px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: var(--accent-wash);
  color: var(--ink);
  font-size: 13.5px;
}

.cat-edit-existing {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}

.cat-edit-existing-label {
  color: var(--muted);
  font-size: 11.5px;
}

.cat-sub-chip {
  min-height: 26px;
  padding: 2px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--accent-wash);
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 700;
}

.cat-sub-chip.active {
  border-color: transparent;
  background: var(--accent);
  color: var(--ink);
  font-weight: 800;
}

.cat-edit-actions {
  display: flex;
  gap: 10px;
  margin-top: 16px;
}

.cat-cancel-btn {
  flex: 1;
  min-height: 42px;
  border-radius: 12px;
}

.cat-save-btn {
  flex: 1.6;
  min-height: 42px;
  border-radius: 12px;
}
</style>
