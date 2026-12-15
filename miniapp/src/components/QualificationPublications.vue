<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeActionSection, type StorePublicationAction } from '../../../shared/storefront.mjs'
import StorePublications from './StorePublications.vue'

// Older section views now browse the same store-wide list as the storefront.
const props = defineProps<{ storeId: string | null; section: { id: StorePublicationAction }; revision: number }>()
const group = computed(() => storeActionSection(props.section.id))
const list = ref<InstanceType<typeof StorePublications>>()
defineExpose({ loadMore: () => list.value?.loadMore() })
</script>
<template>
  <StorePublications v-if="storeId" ref="list" :store-id="storeId" :group="group" :facets="[]" :refresh-key="revision" />
</template>
