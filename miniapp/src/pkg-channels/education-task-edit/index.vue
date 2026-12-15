<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { go, message, toast, user } from '../../lib/client'
import { createEducationTask, stagesForTrack, type EducationStage, type EducationTrack } from '../../lib/education'
import { choosePhotoPath, postPhotoLimitMb, readPhoto } from '../../lib/photo'
import { pageLoad, submitAction } from '../../lib/page'
import { requireStorePublisher } from '../../lib/stores'
import { usePublicationKey } from '../../lib/publication-key'
import type { StorePublisher } from '../../lib/qualification-home'
import LoadState from '../../components/LoadState.vue'
import LoginCard from '../../components/LoginCard.vue'

const storeId = ref('')
const publisher = ref<StorePublisher>()
const track = ref<EducationTrack>('pet')
const stage = ref<EducationStage>('kindergarten')
const title = ref('')
const summary = ref('')
const priceYuan = ref('198')
const durationLabel = ref('')
const certificateTitle = ref('')
const badgeName = ref('')
const coverPath = ref('')
const steps = ref([
  { title: '', tip: '' },
  { title: '', tip: '' },
  { title: '', tip: '' },
])

onLoad(o => {
  storeId.value = o?.storeId || ''
  track.value = o?.track === 'owner' ? 'owner' : 'pet'
  const stages = stagesForTrack(track.value)
  stage.value = stages.find(item => item.id === o?.stage)?.id ?? stages[0].id
})

const stageChoices = computed(() => stagesForTrack(track.value))

const { loading, error: loadError, refresh } = pageLoad(async () => {
  if (!user.value) return
  const store = await requireStorePublisher(track.value === 'pet' ? 'petTask' : 'ownerTask', storeId.value)
  storeId.value = store.storeId
  publisher.value = store
}, () => {
  publisher.value = undefined
  title.value = summary.value = durationLabel.value = certificateTitle.value = badgeName.value = coverPath.value = ''
  steps.value = Array.from({ length: 3 }, () => ({ title: '', tip: '' }))
})
const requestKey = usePublicationKey(() => [
  storeId.value, track.value, stage.value, title.value, summary.value, priceYuan.value, durationLabel.value,
  certificateTitle.value, badgeName.value, coverPath.value, steps.value,
])

const { run, busy, error } = submitAction()

async function pickCover() {
  try {
    const path = await choosePhotoPath(undefined, postPhotoLimitMb)
    if (path) coverPath.value = path
  } catch (e) {
    toast(message(e))
  }
}

function addStep() {
  if (steps.value.length >= 10) return
  steps.value.push({ title: '', tip: '' })
}

function removeStep(idx: number) {
  if (steps.value.length <= 2) return
  steps.value.splice(idx, 1)
}

function submit() {
  return run(async () => {
    const owner = user.value?.id
    if (!owner || !publisher.value || loading.value || loadError.value) return
    const cleanTitle = title.value.trim()
    const cleanBadge = badgeName.value.trim()
    const cleanDuration = durationLabel.value.trim()
    const cleanCertificate = certificateTitle.value.trim()
    const parsedYuan = Number(priceYuan.value.trim() || '0')
    if (!Number.isFinite(parsedYuan) || parsedYuan < 0 || parsedYuan > 100000) {
      throw new Error('请填写正确的课程学费（0 表示免费公开课）')
    }
    const priceCents = Math.round(parsedYuan * 100)
    const cleanSteps = steps.value
      .map(s => ({ title: s.title.trim(), tip: s.tip.trim() }))
      .filter(s => s.title.length > 0)
    if (cleanTitle.length < 2) throw new Error('请填写课程标题（至少 2 个字）')
    if (cleanBadge.length < 2) throw new Error('请填写结业徽章名称')
    if (cleanSteps.length < 2) throw new Error('请至少填写 2 项有效教学任务')
    const coverImage = coverPath.value ? await readPhoto(coverPath.value, postPhotoLimitMb) : null
    if (owner !== user.value?.id || !publisher.value) return
    const { id } = await createEducationTask({
      storeId: publisher.value.storeId,
      requestKey: requestKey(),
      track: track.value,
      stage: stage.value,
      title: cleanTitle,
      summary: summary.value.trim(),
      badgeName: cleanBadge,
      priceCents,
      durationLabel: cleanDuration,
      certificateTitle: cleanCertificate,
      steps: cleanSteps,
      coverImage,
    })
    toast('课程与教学任务已发布')
    uni.redirectTo({
      url: '/pkg-channels/education-task/index?id=' + encodeURIComponent(id),
      fail: () => go('education'),
    })
  })
}
</script>

<template>
  <view class="screen edit-screen">
    <LoginCard v-if="!user" />
    <LoadState v-else-if="!publisher || loadError" :loading="loading" :error="loadError" @retry="refresh" />
    <template v-else>
      <view class="card">
        <text class="heading">{{ track === 'pet' ? '发布宠物升学训练任务' : '发布主人学习打卡任务' }}</text>
        <text class="line">发布到 · {{ publisher.storeName }}</text>
        <text class="sub">设置阶梯式练习或学习步骤，宠主按步打卡完成后自动点亮结业徽章。</text>

        <text class="label">适用阶段</text>
        <view class="stage-row">
          <button
            v-for="item in stageChoices"
            :key="item.id"
            class="stage-opt"
            :class="{ active: stage === item.id }"
            @tap="stage = item.id"
          >{{ item.label }}</button>
        </view>

        <text class="label">任务封面（选填，最多 {{ postPhotoLimitMb }} MB）</text>
        <button class="cover-box" @tap="pickCover">
          <image v-if="coverPath" class="cover-preview" :src="coverPath" mode="aspectFill" />
          <text v-else class="cover-placeholder">+ 上传任务封面图</text>
        </button>

        <text class="label">课程标题 *</text>
        <input v-model="title" :always-embed="true" maxlength="120" placeholder="如：14天幼犬定点如厕与社会化启蒙" />

        <text class="label">课程简介</text>
        <textarea v-model="summary" class="edit-textarea" maxlength="500" placeholder="简要说明适用对象、教学目标与注意事项" />

        <text class="label">课程学费（元，填 0 为免费公开课）</text>
        <input v-model="priceYuan" type="digit" :always-embed="true" maxlength="8" placeholder="如：298" />

        <text class="label">课程时长</text>
        <input v-model="durationLabel" :always-embed="true" maxlength="40" placeholder="如：14天 · 共8课时" />

        <text class="label">结业证书名称（报名前供学员预览）</text>
        <input v-model="certificateTitle" :always-embed="true" maxlength="80" placeholder="如：《幼宠行为启蒙结业证书》" />

        <text class="label">结业徽章名称 *</text>
        <input v-model="badgeName" :always-embed="true" maxlength="60" placeholder="如：定点如厕小标兵 / 科学养猫入门认证" />
      </view>

      <view class="card">
        <view class="spread">
          <text class="heading">任务步骤（{{ steps.length }}/10）</text>
          <button v-if="steps.length < 10" class="text-button" @tap="addStep">+ 添加步骤</button>
        </view>

        <view v-for="(step, idx) in steps" :key="idx" class="step-box">
          <view class="spread">
            <text class="step-idx">第 {{ idx + 1 }} 步</text>
            <button v-if="steps.length > 2" class="text-button step-del" @tap="removeStep(idx)">删除</button>
          </view>
          <input v-model="step.title" :always-embed="true" maxlength="80" placeholder="步骤标题（如：准备固定如厕区并引导嗅闻）" />
          <textarea v-model="step.tip" class="step-tip-input" maxlength="260" placeholder="实操要点与提示（选填）" />
        </view>
      </view>

      <text v-if="error" class="error">{{ error }}</text>
      <button class="primary submit-btn" :disabled="busy || loading" :loading="busy" @tap="submit">发布学习任务</button>
    </template>
  </view>
</template>

<style scoped>
.edit-screen { padding-top: 12px; padding-bottom: 36px; gap: 12px; }
.stage-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.stage-opt {
  min-height: 32px;
  margin: 0;
  padding: 5px 14px;
  border: 1px solid #dcd8ce;
  border-radius: 999px;
  background: #faf9f5;
  color: #555;
  font-size: 12px;
  font-weight: 600;
}
.stage-opt.active { border-color: #213c63; background: #213c63; color: #fff; }
.cover-box {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 140px;
  margin: 6px 0 0;
  padding: 0;
  overflow: hidden;
  border: 1px dashed #d6cfc0;
  border-radius: 12px;
  background: #faf8f2;
}
.cover-preview { width: 100%; height: 100%; }
.cover-placeholder { color: #8c7d66; font-size: 13px; font-weight: 600; }
.edit-textarea { height: 76px; }
.step-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
  padding: 11px;
  border: 1px solid #ece8de;
  border-radius: 12px;
  background: #fcfbf8;
}
.step-idx { color: #213c63; font-size: 12px; font-weight: 750; }
.step-del { color: #b54236; font-size: 12px; }
.step-tip-input { height: 56px; }
.submit-btn { width: 100%; }
</style>
