<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 16 })
</script>

<template>
  <image
    :class="['ui-icon', 'icon-' + name]"
    :src="'/static/icons/' + name + '.png'"
    :style="{ width: size + 'px', height: size + 'px' }"
    mode="aspectFit"
    aria-hidden="true"
  />
</template>

<style scoped>
.ui-icon { display: block; flex: none; }
.icon-account-appointments, .icon-account-assets, .icon-account-avatar, .icon-account-charity,
.icon-account-creator, .icon-account-favorites, .icon-account-help, .icon-account-ip,
.icon-account-learning, .icon-account-orders, .icon-account-pets, .icon-account-published, .icon-account-settings,
.icon-circle-plus, .icon-down, .icon-empty-cart, .icon-entry-education, .icon-entry-immortality,
.icon-identity-card, .icon-location, .icon-picture, .icon-plus, .icon-right, .icon-right-light {
  filter: hue-rotate(48deg) saturate(.65);
}
</style>
