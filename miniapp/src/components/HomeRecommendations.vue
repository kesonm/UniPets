<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { H5Post, Recommendation } from '../../../src/h5/types'
import { postPetTypeLabels, serviceCategories } from '../../../shared/h5-discovery.mjs'
import { jobCategoryLabel } from '../../../shared/h5-jobs.mjs'
import { defaultRecommendationLabels, type RecommendationLabels } from '../../../shared/h5-recommendation-labels.mjs'
import { money } from '../lib/cart'
import { api, go, message, productCover, publicImage, servicePostImage, user } from '../lib/client'
import { browseDistrict } from '../lib/location'
import { recentInterest, recommendationSeed } from '../lib/home'
import { usePostLikes } from '../lib/post-likes'
import StoreLink from './StoreLink.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ active: boolean }>()
const items = ref<Recommendation[]>([])
const labels = ref<RecommendationLabels>(defaultRecommendationLabels)
const loading = ref(false)
const error = ref('')
const retry = ref(0)
const shuffleSalt = ref(0)
const currentIndex = ref(0)

const { liked, like } = usePostLikes(
  () => props.active,
  (id, likes) => {
    items.value = items.value.map(item =>
      item.kind === 'post' && item.post.id === id ? { ...item, post: { ...item.post, likes } } : item,
    )
  },
)

watch(
  [() => props.active, () => user.value?.id, () => browseDistrict.value?.id, retry, shuffleSalt],
  async ([active, , area, , salt], _, onCleanup) => {
    if (!active) return
    let current = true
    onCleanup(() => {
      current = false
    })
    error.value = ''
    if (!items.value.length) loading.value = true
    try {
      const interest = recentInterest(user.value?.id)
      const seed = `${recommendationSeed}${salt ? '-' + salt : ''}`
      const query =
        '?scope=all&catalog=1&seed=' +
        encodeURIComponent(seed) +
        (interest ? '&interest=' + interest : '') +
        (area ? '&district=' + encodeURIComponent(area) : '')
      const result = await api<{ items: Recommendation[]; labels?: RecommendationLabels }>(
        '/h5/posts/recommendations' + query,
      )
      if (current) {
        items.value = result.items
        if (result.labels) labels.value = result.labels
        if (currentIndex.value >= result.items.length) currentIndex.value = 0
      }
    } catch (cause) {
      if (current) error.value = message(cause)
    } finally {
      if (current) loading.value = false
    }
  },
  { immediate: true },
)

type OtherRecommendation = Exclude<Recommendation, { kind: 'post' }>

const kindInfo = {
  service: { icon: 'entry-services', page: 'services', pillBg: 'rgba(205, 134, 62, 0.88)' },
  product: { icon: 'entry-shop', page: 'directory', pillBg: 'rgba(220, 118, 28, 0.88)' },
  job: { icon: 'entry-jobs', page: 'jobs', pillBg: 'rgba(84, 96, 206, 0.88)' },
  story: { icon: 'entry-stories', page: 'stories', pillBg: 'rgba(210, 74, 114, 0.88)' },
  adoption: { icon: 'entry-charity', page: 'directory', pillBg: 'rgba(212, 92, 62, 0.88)' },
  course: { icon: 'entry-education', page: 'directory', pillBg: 'rgba(32, 60, 104, 0.88)' },
  outing: { icon: 'entry-travel', page: 'directory', pillBg: 'rgba(30, 128, 168, 0.88)' },
} as const

function whenStarts(value: string) {
  const date = new Date(new Date(value).valueOf() + 8 * 3600000)
  return date.getUTCMonth() + 1 + '月' + date.getUTCDate() + '日开始'
}

function whenPost(value: string) {
  const date = new Date(value)
  const elapsed = Date.now() - date.getTime()
  if (!Number.isFinite(elapsed)) return ''
  if (elapsed < 3_600_000) return '刚刚'
  if (elapsed < 86_400_000) return Math.floor(elapsed / 3_600_000) + '小时前'
  const chinaDate = new Date(date.getTime() + 8 * 3_600_000)
  return chinaDate.getUTCMonth() + 1 + '月' + chinaDate.getUTCDate() + '日'
}

function otherTile(item: OtherRecommendation) {
  switch (item.kind) {
    case 'service': {
      const post = item.post
      return {
        image: post.imageCount ? servicePostImage(post.id) : '',
        name: post.provider,
        amount: post.priceCents ? money(post.priceCents).replace(/\.00$/, '') : '',
        detail:
          post.categoryLabel ||
          serviceCategories.find(category => category.id === post.category)?.label ||
          '门店服务',
      }
    }
    case 'product':
      return {
        image: item.post.hasCover ? productCover(item.post.id) : '',
        name: item.post.provider,
        amount: money(item.post.priceCents).replace(/\.00$/, ''),
        detail: item.post.stock === 0 ? '暂无库存' : '品牌好物',
      }
    case 'job':
      return {
        image: item.post.imageCount ? publicImage('/h5/jobs/' + item.post.id + '/images/1') : '',
        name: item.post.storeName,
        amount: item.post.salary,
        detail: jobCategoryLabel(item.post),
      }
    case 'adoption':
    case 'course':
    case 'outing': {
      const post = item.post
      return {
        image: post.hasCover ? publicImage('/h5/catalog/institutions/items/' + post.id + '/images/1') : '',
        name: post.provider,
        amount: post.priceCents ? money(post.priceCents).replace(/\.00$/, '') : '',
        detail:
          item.kind === 'adoption'
            ? post.city || '同城待领养'
            : post.startsAt
              ? whenStarts(post.startsAt)
              : '精选推荐',
      }
    }
    case 'story':
      return {
        image: item.post.hasCover ? publicImage('/h5/stories/' + item.post.id + '/cover') : '',
        name: item.post.storeName || item.post.author,
        amount: '',
        detail: item.post.sceneCount + ' 幕短剧',
      }
  }
}

const cards = computed(() =>
  items.value.map(item => {
    if (item.kind === 'post') {
      const p = item.post
      return {
        key: 'post-' + p.id,
        raw: item,
        kind: 'post' as const,
        post: p,
        image: p.exampleImage
          ? '/static/' + p.id + '.jpg'
          : p.hasImage
            ? publicImage('/h5/posts/' + p.id + '/image')
            : '',
        tagText: p.exampleImage ? '示例动态' : '宠友动态',
        tagBg: 'rgba(47, 78, 37, 0.86)',
        title: p.title,
        subtitle:
          postPetTypeLabels[p.petType || p.species] +
          (!p.exampleImage && p.createdAt ? ' · ' + whenPost(p.createdAt) : ''),
        provider: p.storeName || p.petName,
        storeId: p.storeId || null,
        institutionId: null as string | null,
        qualificationId: null,
        amount: '',
        fallbackIcon: 'picture',
      }
    }
    const tile = otherTile(item)
    const badge = labels.value[item.kind] ?? defaultRecommendationLabels[item.kind]
    return {
      key: item.kind + '-' + item.post.id,
      raw: item,
      kind: item.kind,
      post: null as H5Post | null,
      image: tile.image,
      tagText: badge.text,
      tagBg: kindInfo[item.kind].pillBg,
      title: item.post.title,
      subtitle: tile.detail,
      provider: tile.name,
      storeId: item.post.storeId || null,
      institutionId: 'institutionId' in item.post ? item.post.institutionId || null : null,
      qualificationId: item.kind === 'job' ? item.post.qualificationId : null,
      amount: tile.amount,
      fallbackIcon: kindInfo[item.kind].icon,
    }
  }),
)

const progressStyle = computed(() => {
  const total = cards.value.length
  if (total <= 1) return { width: '100%', transform: 'translateX(0%)' }
  const ratio = Math.max(22, Math.round(100 / total))
  const offset = (currentIndex.value / (total - 1)) * (100 - ratio)
  return {
    width: ratio + '%',
    left: offset + '%',
  }
})

function onSwiperChange(e: { detail: { current: number } }) {
  currentIndex.value = e.detail.current
}

function openCard(card: (typeof cards.value)[number]) {
  if (card.raw.kind === 'post') {
    go('feed', { id: card.raw.post.id })
    return
  }
  const item = card.raw
  const args = {
    id: item.post.id,
    ...(item.kind === 'product'
      ? { module: 'shop' }
      : 'module' in item.post
        ? { module: item.post.module }
        : {}),
  }
  go(kindInfo[item.kind].page, args)
}

function refreshBatch() {
  shuffleSalt.value++
  currentIndex.value = 0
}
</script>

<template>
  <view class="rec-section">
    <view class="rec-head">
      <view class="rec-head-left">
        <view class="rec-bar" />
        <text class="rec-title">为你推荐</text>
        <text class="rec-sub">滑一滑发现精选好内容</text>
      </view>
      <view class="rec-head-right">
        <text v-if="cards.length" class="rec-counter">
          {{ String(currentIndex + 1).padStart(2, '0') }}/{{ String(cards.length).padStart(2, '0') }}
        </text>
        <button class="rec-shuffle" @tap="refreshBatch">
          <text>换一批 ↻</text>
        </button>
      </view>
    </view>

    <view v-if="cards.length" class="rec-stage">
      <swiper
        class="rec-swiper"
        :current="Math.min(currentIndex, Math.max(0, cards.length - 1))"
        :circular="cards.length > 2"
        :duration="380"
        previous-margin="14px"
        next-margin="118px"
        @change="onSwiperChange"
      >
        <swiper-item v-for="(card, idx) in cards" :key="card.key" class="rec-slide">
          <view class="rec-card" :class="currentIndex === idx ? 'is-lead' : 'is-peek'">
            <button class="rec-open" :aria-label="'查看 ' + card.title" @tap="openCard(card)">
              <view class="rec-media">
                <image v-if="card.image" class="rec-img" :src="card.image" mode="aspectFill" lazy-load />
                <view v-else class="rec-img rec-img-empty">
                  <UiIcon :name="card.fallbackIcon" :size="30" />
                </view>
                <text class="rec-tag" :style="{ backgroundColor: card.tagBg }">{{ card.tagText }}</text>
                <text v-if="card.amount" class="rec-price-pill">{{ card.amount }}</text>
              </view>

              <view class="rec-body">
                <text class="rec-card-title">{{ card.title }}</text>
                <text v-if="card.subtitle" class="rec-card-sub">{{ card.subtitle }}</text>
              </view>
            </button>

            <view class="rec-foot">
              <view class="rec-provider">
                <button v-if="card.qualificationId" class="rec-org-btn" @tap="go('qualification', { id: card.qualificationId })">{{ card.provider }} ›</button>
                <StoreLink v-else-if="card.storeId" :store-id="card.storeId" :name="card.provider" />
                <button
                  v-else-if="card.institutionId"
                  class="rec-org-btn"
                  @tap="go('institution', { id: card.institutionId })"
                >
                  {{ card.provider }} ›
                </button>
                <view v-else class="rec-author">
                  <UiIcon name="post-author" :size="11" />
                  <text class="rec-author-name">{{ card.provider }}</text>
                </view>
              </view>

              <button
                v-if="card.post && !card.post.exampleImage"
                class="rec-like"
                :class="{ active: liked.includes(card.post.id) }"
                :aria-label="'点赞 ' + card.title"
                :aria-pressed="liked.includes(card.post.id)"
                @tap="like(card.post)"
              >
                <UiIcon :name="liked.includes(card.post.id) ? 'star-active' : 'star'" :size="12" />
                <text>{{ card.post.likes }}</text>
              </button>
              <text v-else class="rec-go" @tap="openCard(card)">去看看 ›</text>
            </view>
          </view>
        </swiper-item>
      </swiper>

      <!-- 极简横向滑条指示器 -->
      <view v-if="cards.length > 1" class="rec-track">
        <view class="rec-track-thumb" :style="progressStyle" />
      </view>
    </view>

    <view v-else class="rec-empty-wrap">
      <view class="card empty-card" role="status">
        <text>{{ error || (loading ? '正在加载推荐…' : '暂无推荐内容') }}</text>
        <button v-if="error" class="text-button" @tap="retry++">重试</button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.rec-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 14px;
}
.rec-head-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.rec-bar {
  width: 4px;
  height: 15px;
  border-radius: 999px;
  background: linear-gradient(180deg, #3a5d2e, #98bf72);
}
.rec-title {
  color: #21301e;
  font-size: 16px;
  font-weight: 800;
  white-space: nowrap;
}
.rec-sub {
  overflow: hidden;
  color: #7c8778;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rec-head-right {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}
.rec-counter {
  color: #828e7e;
  font-size: 11px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.rec-shuffle {
  display: inline-flex;
  align-items: center;
  height: 25px;
  margin: 0;
  padding: 0 10px;
  border: 1px solid #d5e0cc;
  border-radius: 999px;
  background: #fff;
  color: #3a5730;
  font-size: 11px;
  font-weight: 650;
}

.rec-stage {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.rec-swiper {
  height: 276px;
}
.rec-slide {
  padding: 2px 10px 14px 0;
  box-sizing: border-box;
}
.rec-card {
  display: flex;
  flex-direction: column;
  height: 260px;
  overflow: hidden;
  border: 1px solid rgba(215, 226, 205, 0.9);
  border-radius: 18px;
  background: #fff;
  transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease, box-shadow 0.3s ease;
}
.rec-card.is-lead {
  transform: scale(1);
  opacity: 1;
  box-shadow: 0 12px 24px -15px rgba(34, 56, 28, 0.24);
}
.rec-card.is-peek {
  transform: scale(0.96);
  transform-origin: left center;
  opacity: 0.9;
  box-shadow: 0 6px 16px -12px rgba(34, 56, 28, 0.14);
}

.rec-open {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
}
.rec-open::after {
  border: 0;
}

.rec-media {
  position: relative;
  width: 100%;
  height: 146px;
  background: #edf2e6;
}
.rec-img {
  display: block;
  width: 100%;
  height: 100%;
}
.rec-img-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #eef4e7, #f8faf4);
}
.rec-tag {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 2px 9px;
  border-radius: 999px;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.2px;
  backdrop-filter: blur(6px);
}
.rec-price-pill {
  position: absolute;
  right: 10px;
  bottom: 10px;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  color: #a95218;
  font-size: 12px;
  font-weight: 800;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.12);
}

.rec-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 5px;
  padding: 10px 12px 6px;
}
.rec-card-title {
  display: -webkit-box;
  overflow: hidden;
  color: #1f2d1c;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.38;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.rec-card-sub {
  overflow: hidden;
  color: #7d8979;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rec-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 12px 10px;
  border-top: 1px dashed #ebf0e5;
}
.rec-provider {
  flex: 1;
  min-width: 0;
  overflow: hidden;
}
.rec-org-btn {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: #54664f;
  font-size: 11.5px;
  font-weight: 600;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rec-org-btn::after {
  border: 0;
}
.rec-author {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  color: #606d5c;
  font-size: 11.5px;
}
.rec-author-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rec-like {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  margin: 0;
  padding: 3px 8px;
  border: 1px solid #e2eadb;
  border-radius: 999px;
  background: #f7faf3;
  color: #5b6957;
  font-size: 11px;
  font-weight: 650;
}
.rec-like::after {
  border: 0;
}
.rec-like.active {
  border-color: #d6c58b;
  background: #fdf7e3;
  color: #966614;
}
.rec-go {
  flex: none;
  color: #36542c;
  font-size: 11.5px;
  font-weight: 700;
}

.rec-track {
  position: relative;
  width: 56px;
  height: 4px;
  margin: 0 auto;
  overflow: hidden;
  border-radius: 999px;
  background: #dfe7d7;
}
.rec-track-thumb {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 999px;
  background: linear-gradient(90deg, #3c5d30, #7ca358);
  transition: left 0.25s ease, width 0.25s ease;
}

.rec-empty-wrap {
  padding: 0 14px;
}
</style>
