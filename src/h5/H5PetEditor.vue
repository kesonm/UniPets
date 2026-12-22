<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../lib/api'
import type { Pet } from '../lib/types'

const open=defineModel<boolean>({required:true})
const props=defineProps<{pet:Pet|null;issueIdentity:boolean}>()
const emit=defineEmits<{saved:[pet:Pet,scan:boolean]}>()
const initial=()=>({name:'',species:'cat' as Pet['species'],breed:'',birthday:'',gender:'unknown' as Pet['gender'],notes:''})
const form=reactive(initial())
const saving=ref(false)
const error=ref('')
const includeScan=ref(false)
const offerScan=computed(()=>props.issueIdentity && !props.pet && form.species!=='other')
let revision=0

watch(open,value=>{
  revision++
  saving.value=false;error.value='';includeScan.value=false
  if(!value)return
  const pet=props.pet
  Object.assign(form,pet?{name:pet.name,species:pet.species,breed:pet.breed,birthday:pet.birthday??'',gender:pet.gender,notes:pet.notes}:initial())
})
onBeforeUnmount(()=>{revision++})

async function submit() {
  if (saving.value) return
  const current=revision
  saving.value=true;error.value=''
  const existing=props.pet
  const scan=offerScan.value && includeScan.value
  try {
    const record={...form,birthday:form.birthday||null,avatarAssetId:existing?.avatarAssetId??null}
    const endpoint=existing?`/pets/${existing.id}`:'/pets'
    const {pet}=await api<{pet:Pet}>(endpoint,{method:existing?'PATCH':'POST',body:record})
    if (current!==revision) return
    open.value=false
    emit('saved',pet,scan)
    if (!scan) ElMessage.success({message:'宠物档案已保存',placement:'bottom',offset:80,grouping:true,customClass:'h5-pet-save-notice'})
  } catch(problem) {
    if (current===revision) error.value=problem instanceof Error?problem.message:'保存档案失败'
  } finally {if (current===revision) saving.value=false}
}
</script>

<template>
  <el-dialog v-model="open" :title="pet?'编辑宠物档案':'新建宠物档案'"
    class="h5-dialog" width="min(460px, 92vw)" append-to-body destroy-on-close
    :close-on-click-modal="!saving" :close-on-press-escape="!saving" :show-close="!saving">
    <form class="h5-form" @submit.prevent="submit">
      <label>宠物名字<input v-model.trim="form.name" maxlength="40" required placeholder="例如 冬瓜" :disabled="saving"></label>
      <div class="h5-form-pair">
        <label>类型<select v-model="form.species" :disabled="saving || Boolean(pet?.identityNumber)">
          <option value="cat">猫咪</option>
          <option value="dog">狗狗</option>
          <option value="other">其他宠物</option>
        </select></label>
        <label>品种<input v-model.trim="form.breed" maxlength="80" placeholder="选填" :disabled="saving"></label>
      </div>
      <div class="h5-form-pair"><label>生日<input v-model="form.birthday" type="date" :disabled="saving"></label><label>性别<select v-model="form.gender" :disabled="saving"><option value="unknown">暂未填写</option><option value="male">男孩</option><option value="female">女孩</option></select></label></div>
      <label>备注<textarea v-model="form.notes" rows="2" maxlength="2000" placeholder="仅自己可见" :disabled="saving" /></label>
      <label v-if="offerScan" class="h5-check">
        <input v-model="includeScan" type="checkbox" :disabled="saving">
        保存后扫描{{ form.species==='cat'?'面部和鼻纹':'鼻纹' }}，登记宠物身份
      </label>
      <p v-if="error" class="h5-form-error" role="alert">{{ error }}</p>
      <button class="h5-primary" type="submit" :disabled="saving">
        {{ saving?'正在保存…':offerScan && includeScan?'保存档案并继续扫描':'保存宠物档案' }}
      </button>
    </form>
  </el-dialog>
</template>
