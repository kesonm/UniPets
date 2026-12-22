<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Camera } from '@element-plus/icons-vue'
import { api, ApiError, fileData } from '../lib/api'
import type { Pet } from '../lib/types'

type Species='dog'|'cat'
type Models={species:Species[];scanVersion:2;legacyPetIds:string[]}
type Session={scanId:string;requiredFrames:number;expiresAt:string}
type Progress={accepted:number;requiredFrames:number;ready:boolean;feedback?:string}
type Match={id:string;name:string;identityNumber:string}
type Result=
  | {status:'enrolled'|'upgraded'|'identified'|'verified';message:string;pet:Match}
  | {status:'duplicate'|'no_match'|'ambiguous'|'recapture';message:string}

const props=defineProps<{pet?:Pet;pets:Pet[]}>()
const emit=defineEmits<{close:[];matched:[pet:Match]}>()
const titles={enroll:'登记宠物身份',upgrade:'补录宠物特征',verify:'核验宠物身份',identify:'识别我的宠物'}
const species=ref<Species>(props.pet?.species==='dog'?'dog':'cat')
const models=ref<Models>()
const mode=computed(()=>{
  if (!props.pet) return 'identify'
  if (!props.pet.identityNumber) return 'enroll'
  return models.value?.legacyPetIds.includes(props.pet.id)?'upgrade':'verify'
})
const available=computed(()=>{
  const service=models.value
  if (!service) return []
  return service.species.filter(kind=>
    props.pet ? props.pet.species===kind : props.pets.some(pet=>
      pet.species===kind && pet.identityNumber && !service.legacyPetIds.includes(pet.id)),
  )
})
const video=ref<HTMLVideoElement>()
const picker=ref<HTMLInputElement>()
const hasCamera=Boolean(navigator.mediaDevices?.getUserMedia)
const live=ref(false)
const busy=ref(false)
const finishing=ref(false)
const error=ref('')
const session=ref<Session>()
const accepted=ref(0)
const required=computed(()=>session.value?.requiredFrames ??
  (mode.value==='verify' || mode.value==='identify'?2:species.value==='dog'?5:3))
const success=ref<{message:string;pet:Match}>()
const scans='/pets/identity/scans'
let stream:MediaStream|undefined
let closed=false

onMounted(async()=>{
  document.addEventListener('visibilitychange',pauseIfHidden)
  try {
    const result=await api<Models>('/pets/identity')
    if (result.scanVersion!==2) throw new Error('当前服务还不支持多张照片扫描，请更新服务后再试')
    models.value=result
    if (available.value.length) species.value=available.value[0]
  } catch(problem) {
    error.value=problem instanceof Error?problem.message:'暂时无法读取识别服务状态'
  }
})

function stopCamera() {
  stream?.getTracks().forEach(track=>track.stop())
  stream=undefined
  if (video.value) video.value.srcObject=null
  live.value=false
}
function pauseIfHidden() {
  if (document.hidden) stopCamera()
}
async function openCamera() {
  try {
    stream=await navigator.mediaDevices.getUserMedia({
      audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}},
    })
    if (closed || document.hidden || !video.value) return
    live.value=true
    video.value.srcObject=stream
    await video.value.play()
  } catch {
    throw new Error('无法打开相机，请检查相机权限，或选择多张照片')
  }
}
function snapshot() {
  const source=video.value!
  if (source.readyState<2 || !source.videoWidth || !source.videoHeight || stream?.active!==true) {
    throw new Error('画面中断，请重新打开相机')
  }
  const canvas=document.createElement('canvas')
  canvas.width=source.videoWidth
  canvas.height=source.videoHeight
  const context=canvas.getContext('2d')
  if (!context) throw new Error('当前浏览器无法拍摄，请选择多张照片')
  context.drawImage(source,0,0)
  return canvas.toDataURL('image/jpeg',0.93)
}

function discard() {
  if (!session.value) return
  void api(`${scans}/${session.value.scanId}`,{method:'DELETE',body:{}}).catch(()=>{})
  session.value=undefined
  accepted.value=0
}
onBeforeUnmount(()=>{
  closed=true
  document.removeEventListener('visibilitychange',pauseIfHidden)
  stopCamera()
  // A busy scan can only be cancelled once the current request returns.
  if (!busy.value) discard()
})

async function submitFrame(nosePrintImage:string) {
  const path=`${scans}/${session.value!.scanId}`
  const frame=await api<Progress>(`${path}/frames`,{method:'POST',body:{nosePrintImage}})
  if (closed) return
  accepted.value=frame.accepted
  error.value=frame.feedback??''
  if (!frame.ready) return
  stopCamera()
  finishing.value=true
  const result=await api<Result>(`${path}/finish`,{method:'POST',body:{}})
  session.value=undefined
  accepted.value=0
  if (closed) return
  if ('pet' in result) {
    success.value=result
    emit('matched',result.pet)
  } else error.value=result.message
}

async function capture(files?:File[]) {
  if (busy.value || !available.value.includes(species.value)) return
  busy.value=true
  error.value=''
  try {
    if (!files) await openCamera()
    if (closed || (!files && !live.value)) return
    if (!session.value) {
      session.value=await api<Session>(scans,{
        method:'POST',body:{mode:mode.value,species:species.value,petId:props.pet?.id},
      })
    }
    // Wait for each quality check before capturing the next frame.
    let misses=0
    for (let i=0;!closed && session.value;i++) {
      if (files) {
        if (i>=files.length) break
        const data=await fileData(files[i])
        if (!closed) await submitFrame(data)
      } else {
        await new Promise(resolve=>setTimeout(resolve,i===0?1300:900))
        if (!live.value || closed) break
        await submitFrame(snapshot())
        misses=error.value?misses+1:0
        if (misses>=5) break
      }
    }
  } catch(problem) {
    if (problem instanceof ApiError) discard()
    error.value=problem instanceof Error?problem.message:'扫描失败，请重试'
  } finally {
    stopCamera()
    busy.value=false
    finishing.value=false
    if (closed) discard()
  }
}

function choosePhotos(event:Event) {
  const input=event.target as HTMLInputElement
  const files=Array.from(input.files??[])
  input.value=''
  if (files.length) void capture(files)
}
</script>

<template>
  <el-dialog :model-value="true" :title="success?'扫描结果':titles[mode]" class="h5-dialog" width="min(460px, 92vw)" append-to-body
    :close-on-click-modal="!busy" :close-on-press-escape="!finishing" :show-close="!finishing" @close="emit('close')">
    <div class="h5-form h5-scan">
      <template v-if="success">
        <strong role="status">{{ success.message }}</strong>
        <p>{{ success.pet.name }} · 身份证号 {{ success.pet.identityNumber }}</p>
        <button type="button" class="h5-primary" @click="emit('close')">查看宠物身份证</button>
      </template>
      <template v-else>
        <p v-if="pet"><strong>{{ pet.name }}</strong> · {{ pet.species==='cat'?'猫咪':'狗狗' }}</p>
        <p v-if="mode==='enroll'" class="h5-muted">档案已保存。采集完成后会检查重复登记，稍后也可以从档案继续登记。</p>
        <p v-else-if="mode==='upgrade'" class="h5-muted">这份档案只登记过一张照片。请先补录多张照片再核验，原证号会保留。</p>
        <p v-if="!models && !error" role="status">正在检查识别服务…</p>
        <p v-else-if="models && !available.length" role="status">
          {{ pet || !models.species.length?'当前类型的识别服务暂未启用':'暂无可识别的档案，请先在宠物身份证上登记或补录。' }}
        </p>
        <template v-else-if="available.length">
          <label v-if="!pet">宠物类型
            <select v-model="species" :disabled="busy || Boolean(session)" @change="error=''">
              <option v-for="kind in available" :key="kind" :value="kind">{{ kind==='dog'?'狗狗':'猫咪' }}</option>
            </select>
          </label>
          <div class="h5-scan-guide">
            <strong>{{ species==='cat'?'猫咪 · 面部和鼻纹':'狗狗 · 鼻纹' }}</strong>
            <p>{{ species==='cat'?'正面近拍，让双眼、鼻子和整张脸入镜。':'靠近鼻子，完整拍到鼻尖和两侧鼻孔。' }}对准鼻尖对焦，避开反光，稍微变换角度。</p>
          </div>
          <p class="h5-muted">拍摄或选择的照片会上传到服务器，用于提取和比对宠物身份特征。</p>
          <video ref="video" v-show="live" muted playsinline aria-label="实时扫描画面"></video>
          <p role="status">{{ finishing?'正在比对身份…':busy?(live?'自动采集中':'正在准备照片…'):'合格照片' }} {{ accepted }} / {{ required }} 张</p>
          <progress :value="accepted" :max="required" aria-label="采集进度"></progress>
        </template>
        <p v-if="error" class="h5-form-error" role="alert">{{ error }}</p>
        <template v-if="available.length && !busy">
          <button v-if="hasCamera" class="h5-primary" type="button" @click="capture()">
            <el-icon aria-hidden="true"><Camera /></el-icon>{{ accepted?'继续自动采集':'打开相机自动采集' }}
          </button>
          <p v-else class="h5-muted">当前浏览器无法直接使用相机，请选择多张不同的清晰近照。</p>
          <button type="button" class="h5-secondary" @click="picker?.click()">选择多张照片</button>
          <input ref="picker" hidden type="file" multiple accept="image/jpeg,image/png,image/webp" @change="choosePhotos">
          <button v-if="session" type="button" class="h5-text-button" @click="discard();error=''">清空本次采集</button>
        </template>
        <button v-else-if="!finishing" type="button" class="h5-secondary" @click="emit('close')">{{ busy?'取消扫描':'关闭' }}</button>
      </template>
    </div>
  </el-dialog>
</template>

<style scoped>
.h5-scan p { margin: 0; overflow-wrap: anywhere; }
.h5-scan-guide { padding: 12px; border: 1px solid #ebdfbc; border-radius: 10px; background: #fffaf0; font-size: 13px; line-height: 1.6; }
.h5-scan video { display: block; width: 100%; max-height: 39dvh; border-radius: 12px; background: #161615; object-fit: contain; }
.h5-scan progress { width: 100%; height: 8px; accent-color: #bd9000; }
.h5-scan input[hidden] { display: none; }
</style>
