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
import UiIcon from '../../components/UiIcon.vue'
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
    const { id,reviewStatus } = await createEducationTask({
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
    if (reviewStatus && reviewStatus!=='approved') {
      uni.redirectTo({url:'/pages/my-content/index?tab=reviews'})
      return
    }
    toast('课程与教学任务已发布')
    uni.redirectTo({
      url: '/pkg-channels/education-task/index?id=' + encodeURIComponent(id),
      fail: () => go('education'),
    })
  })
}
</script>

<template>
  <view class="pub-page">
    <LoginCard v-if="!user" />
    <LoadState v-else-if="!publisher || loadError" :loading="loading" :error="loadError" @retry="refresh" />
    <template v-else>
      <view class="pub-byline">
        <UiIcon name="channel-education" :size="24" />
        <text class="pub-name">{{ publisher.storeName }}</text>
        <text class="pub-note">{{ track === 'pet' ? '宠物升学' : '主人学习' }}</text>
      </view>

      <view class="pub-section">
        <view class="pub-head">
          <text class="pub-title">课程封面</text>
          <text class="pub-note">选填，最多 {{ postPhotoLimitMb }} MB</text>
        </view>
        <button class="cover-box" :disabled="busy" @tap="pickCover">
          <image v-if="coverPath" class="cover-preview" :src="coverPath" mode="aspectFill" />
          <text v-if="coverPath" class="cover-change">更换封面</text>
          <template v-else>
            <UiIcon name="picture" :size="24" />
            <text>上传封面</text>
          </template>
        </button>
      </view>

      <view class="pub-section">
        <view class="pub-head">
          <text class="pub-title">课程信息</text>
          <text class="pub-note">学费填 0 表示免费</text>
        </view>
        <text class="pub-label">适用阶段</text>
        <view class="pub-tags stages">
          <button v-for="item in stageChoices" :key="item.id" class="pub-chip"
            :class="{ selected: stage === item.id }" :aria-pressed="stage === item.id"
            @tap="stage = item.id">{{ item.label }}</button>
        </view>
        <text class="pub-label">课程标题</text>
        <input v-model="title" class="pub-input" :always-embed="true" maxlength="120"
          :placeholder="track === 'pet' ? '例如 14 天幼犬社会化训练' : '例如 新手养猫入门课'" />
        <text class="pub-label">课程简介 <text class="pub-note">选填</text></text>
        <textarea v-model="summary" class="pub-area" maxlength="500" :cursor-spacing="96" placeholder="介绍适用对象、教学目标和注意事项" />
        <text class="pub-count field-count">{{ summary.length }} / 500</text>
        <view class="pub-row">
          <view class="pub-col">
            <text class="pub-label">学费（元）</text>
            <input v-model="priceYuan" class="pub-input" type="digit" :always-embed="true" maxlength="8" placeholder="0" />
          </view>
          <view class="pub-col">
            <text class="pub-label">课程时长 <text class="pub-note">选填</text></text>
            <input v-model="durationLabel" class="pub-input" :always-embed="true" maxlength="40" placeholder="14 天 · 8 课时" />
          </view>
        </view>
      </view>

      <view class="pub-section">
        <view class="pub-head">
          <text class="pub-title">打卡步骤</text>
          <text class="pub-note">至少 2 步 · {{ steps.length }} / 10</text>
        </view>
        <view v-for="(step, idx) in steps" :key="idx" class="step-box">
          <view class="pub-row">
            <text class="step-number">{{ idx + 1 }}</text>
            <input v-model="step.title" class="pub-input pub-col" :always-embed="true" maxlength="80" :cursor-spacing="96"
              :aria-label="'第 ' + (idx + 1) + ' 步标题'" placeholder="步骤标题，至少 2 个字" />
            <button v-if="steps.length > 2" class="text-button step-del" :aria-label="'删除第 ' + (idx + 1) + ' 步'" @tap="removeStep(idx)">删除</button>
          </view>
          <textarea v-model="step.tip" class="pub-area step-tip" :cursor-spacing="96" maxlength="260" placeholder="实操要点与提示（选填）" />
        </view>
        <button v-if="steps.length < 10" class="text-button step-add" @tap="addStep">＋ 添加步骤</button>
      </view>

      <view class="pub-section">
        <view class="pub-head"><text class="pub-title">结业奖励</text></view>
        <text class="pub-note">学员完成全部打卡步骤后，自动点亮徽章。</text>
        <text class="pub-label">徽章名称</text>
        <input v-model="badgeName" class="pub-input" :always-embed="true" maxlength="60" :cursor-spacing="96"
          :placeholder="track === 'pet' ? '例如 社交小明星' : '例如 养猫小能手'" />
        <text class="pub-label">证书名称 <text class="pub-note">选填</text></text>
        <input v-model="certificateTitle" class="pub-input" :always-embed="true" maxlength="80" :cursor-spacing="96"
          :placeholder="track === 'pet' ? '例如 幼犬行为启蒙结业证书' : '例如 科学养猫入门结业证书'" />
      </view>

      <view class="pub-footer">
        <text v-if="error" class="pub-error">{{ error }}</text>
        <button class="pub-primary" :disabled="busy || loading" :loading="busy" @tap="submit">发布学习任务</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.field-count { display: block; text-align: right; margin-top: 4px }
.cover-box {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 5px;
  width: 100%;
  height: 116px;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 14px;
  background: var(--accent-wash);
  font-size: 12px;
  color: var(--accent-ink);
}
.cover-preview { width: 100%; height: 100% }
.cover-change {
  position: absolute;
  right: 9px;
  bottom: 9px;
  padding: 5px 11px;
  border-radius: 16px;
  background: rgba(30, 46, 24, .74);
  color: #fff;
}
.stages .pub-chip { flex: 1; padding-left: 3px; padding-right: 3px }
.step-box { position: relative; padding-bottom: 14px }
.step-number {
  width: 24px;
  line-height: 24px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--accent-ink);
  text-align: center;
  font-size: 12px;
  font-weight: 750;
}
.step-box::before {
  content: '';
  position: absolute;
  left: 12px;
  top: 42px;
  bottom: 0;
  border-left: 1px dashed var(--accent-edge);
}
.step-box .step-del { font-size: 12px; color: #925348 }
.step-box .step-tip { margin: 7px 0 0 34px; height: 66px; width: calc(100% - 34px) }
button.step-add { display: flex; width: 100%; min-height: 40px; background: var(--accent-wash); border-radius: 16px }
</style>
