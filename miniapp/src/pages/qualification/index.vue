<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { api, message } from '../../lib/client'
import LoadState from '../../components/LoadState.vue'
const id=ref(''), error=ref('')
async function open() {
  error.value=''
  try {
    const result=await api<{storeId:string}>('/h5/catalog/stores/resolve/qualification/'+encodeURIComponent(id.value))
    uni.redirectTo({url:'/pages/storefront/index?id='+encodeURIComponent(result.storeId)})
  } catch (cause) { error.value=message(cause) }
}
onLoad(o=>{
  if (!o?.id) {
    uni.redirectTo({url:'/pages/institution-hub/index?mode=qualifications'+(o?.type?'&type='+encodeURIComponent(o.type):'')})
    return
  }
  id.value=o.id
  void open()
})
</script>
<template><view class="screen"><LoadState :loading="!error" :error="error" @retry="open" /></view></template>
