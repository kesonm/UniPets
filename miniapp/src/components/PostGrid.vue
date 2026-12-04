<script setup lang="ts">
import { computed } from 'vue'
import type { H5Post, Recommendation } from '../../../src/h5/types'
import { areaLabel } from '../../../src/h5/business'
import { postPetTypeLabels, serviceCategories } from '../../../shared/h5-discovery.mjs'
import { jobCategoryLabel } from '../../../shared/h5-jobs.mjs'
import { defaultRecommendationLabels, type RecommendationLabels } from '../../../shared/h5-recommendation-labels.mjs'
import { money } from '../lib/cart'
import { go, productCover, publicImage, servicePostImage } from '../lib/client'
import StoreLink from './StoreLink.vue'
import UiIcon from './UiIcon.vue'

const props = withDefaults(defineProps<{ posts?: readonly H5Post[]; recommendations?: readonly Recommendation[]; labels?: RecommendationLabels; showBreed?: boolean; liked?: string[]; showArea?: boolean; showPetType?: boolean; reactions?: boolean }>(), {
  posts: () => [],
  labels: () => defaultRecommendationLabels,
  liked: () => [],
  showBreed: true,
})
const emit = defineEmits<{ view: [post: H5Post]; like: [post: H5Post] }>()

type OtherRecommendation = Exclude<Recommendation,{kind:'post'}>
const kindInfo = {
  service:{icon:'entry-services',page:'services'},
  product:{icon:'entry-shop',page:'directory'},
  job:{icon:'entry-jobs',page:'jobs'},
  story:{icon:'entry-stories',page:'stories'},
  adoption:{icon:'entry-charity',page:'directory'},
  course:{icon:'entry-education',page:'directory'},
  outing:{icon:'entry-travel',page:'directory'},
}

function recommendationTile(item: OtherRecommendation) {
  switch (item.kind) {
    case 'service': {
      const post = item.post
      return {image:post.imageCount ? servicePostImage(post.id) : '', name:post.provider,
        amount:post.priceCents ? money(post.priceCents) : '',
        detail:post.categoryLabel || serviceCategories.find(category => category.id === post.category)?.label || '其他服务'}
    }
    case 'product':
      return {image:item.post.hasCover ? productCover(item.post.id) : '', name:item.post.provider, amount:money(item.post.priceCents),
        detail:item.post.stock === 0 ? '暂无库存' : ''}
    case 'job':
      return {image:item.post.imageCount ? publicImage('/h5/jobs/'+item.post.id+'/images/1') : '',
        name:item.post.storeName, amount:item.post.salary, detail:jobCategoryLabel(item.post)}
    case 'adoption':
    case 'course':
    case 'outing': {
      const post = item.post
      return { image:post.hasCover ? publicImage('/h5/catalog/institutions/items/'+post.id+'/images/1') : '',
        name:post.provider, amount:post.priceCents ? money(post.priceCents) : '',
        detail:item.kind === 'adoption' ? (post.city || '待领养') : (post.startsAt ? whenStarts(post.startsAt) : '') }
    }
    case 'story':
      return {image:item.post.hasCover ? publicImage('/h5/stories/'+item.post.id+'/cover') : '',
        name:item.post.storeName || item.post.author, amount:'', detail:item.post.sceneCount+' 幕'}
  }
}

function whenStarts(value: string) {
  const date = new Date(new Date(value).valueOf()+8*3600000)
  return (date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日开始'
}
const entries = computed(() => {
  const content = props.recommendations ?? props.posts.map(post => ({kind:'post' as const, post}))
  return content.map(item => item.kind === 'post' ? item : {...item, tile:recommendationTile(item), badge:props.labels[item.kind] ?? defaultRecommendationLabels[item.kind]})
})

function openRecommendation(item: OtherRecommendation) {
  const args = { id:item.post.id, ...(item.kind === 'product' ? {module:'shop'} : 'module' in item.post ? {module:item.post.module} : {}) }
  go(kindInfo[item.kind].page,args)
}

function when(value: string) {
  const date = new Date(value)
  const elapsed = Date.now() - date.getTime()
  if (!Number.isFinite(elapsed)) return ''
  if (elapsed < 3_600_000) return ' · 刚刚'
  if (elapsed < 86_400_000) return ' · ' + Math.floor(elapsed / 3_600_000) + ' 小时前'
  const chinaDate = new Date(date.getTime() + 8 * 3_600_000)
  return ' · ' + (chinaDate.getUTCMonth() + 1) + '月' + chinaDate.getUTCDate() + '日'
}
</script>

<template>
  <view class="post-grid">
    <template v-for="entry in entries" :key="entry.kind + '-' + entry.post.id">
      <view v-if="entry.kind!=='post'" class="post">
        <button class="post-open" :aria-label="'查看' + defaultRecommendationLabels[entry.kind].text + ' ' + entry.post.title" @tap="openRecommendation(entry)">
          <view class="post-cover" :class="entry.kind+'-cover'">
            <image v-if="entry.tile.image" :src="entry.tile.image" mode="aspectFill" lazy-load />
            <UiIcon v-else :name="kindInfo[entry.kind].icon" :size="30" />
            <text class="recommendation-label" :style="{color:entry.badge.textColor,backgroundColor:entry.badge.backgroundColor}">{{ entry.badge.text }}</text>
          </view>
          <text class="post-title">{{ entry.post.title }}</text>
        </button>
        <view class="post-footer">
          <StoreLink v-if="entry.post.storeId" :store-id="entry.post.storeId" :name="entry.tile.name" />
          <button v-else-if="entry.kind==='job' && entry.post.qualificationId" class="text-button post-author" @tap="go('qualification',{id:entry.post.qualificationId})">{{ entry.tile.name }} ›</button>
          <button v-else-if="'institutionId' in entry.post && entry.post.institutionId" class="text-button post-author" @tap="go('institution',{id:entry.post.institutionId})">{{ entry.tile.name }} ›</button>
          <view v-else-if="entry.tile.name" class="post-author">
            <UiIcon :name="entry.kind==='story' ? 'post-author' : 'location'" :size="11" />
            <text>{{ entry.tile.name }}</text>
          </view>
          <text v-if="entry.tile.amount" class="post-amount">{{ entry.tile.amount }}</text>
        </view>
        <text v-if="entry.tile.detail" class="post-type">{{ entry.tile.detail }}</text>
      </view>
      <view v-else class="post">
        <button class="post-open" :aria-label="'查看动态 ' + entry.post.title" @tap="emit('view', entry.post)">
          <view class="post-cover">
            <image v-if="entry.post.exampleImage" :src="'/static/' + entry.post.id + '.jpg'" mode="aspectFill" />
            <image v-else-if="entry.post.hasImage" :src="publicImage('/h5/posts/' + entry.post.id + '/image')" mode="aspectFill" lazy-load />
            <UiIcon v-else name="picture" :size="26" />
            <text v-if="entry.post.exampleImage" class="post-example">示例动态</text>
            <text v-else-if="entry.post.hidden" class="post-example">已隐藏</text>
          </view>
          <text class="post-title">{{ entry.post.title }}</text>
        </button>
        <view class="post-footer">
          <view class="post-author">
            <UiIcon name="post-author" :size="11" />
            <text>{{ entry.post.storeName || entry.post.author || entry.post.petName }}<text v-if="!entry.post.exampleImage" class="post-date">{{ when(entry.post.createdAt) }}</text></text>
          </view>
          <button
            v-if="reactions && !entry.post.exampleImage"
            class="post-like"
            :aria-label="'点赞 ' + entry.post.title"
            :aria-pressed="liked.includes(entry.post.id)"
            @tap="emit('like', entry.post)"
          >
            <UiIcon :name="liked.includes(entry.post.id) ? 'star-active' : 'star'" :size="12" />
            <text>{{ entry.post.likes }}</text>
          </button>
        </view>
        <view v-if="entry.post.storeId" class="post-store">
          <StoreLink :store-id="entry.post.storeId" :name="entry.post.storeName" />
        </view>
        <text v-if="showPetType && (entry.post.petType || entry.post.species)" class="post-type">{{ postPetTypeLabels[entry.post.petType || entry.post.species] }}{{ showBreed && entry.post.breed ? ' · ' + entry.post.breed : '' }}</text>
        <view v-if="showArea && entry.post.area" class="post-area">
          <UiIcon name="post-location" :size="11" />
          <text>{{ areaLabel(entry.post.area, entry.post.district) }}</text>
        </view>
      </view>
    </template>
  </view>
</template>

<style src="../../../shared/recommendation-label.css"></style>
<style scoped>
.post-store { padding: 0 9px; }
.post-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.post { min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: 13px; background: #fff; }
.post-open {
  display: block;
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  text-align: left;
  background: transparent;
  color: var(--ink);
}
.post-cover {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 1.28;
  overflow: hidden;
  background: var(--accent-soft);
}
.post-cover > image { position: absolute; inset: 0; width: 100%; height: 100%; }
.service-cover { background: #edf6e9; }
.product-cover { background: #fff3e8; }
.job-cover { background: #edf4fc; }
.story-cover { background: #f4effb; }
.post-amount { flex: 0 1 auto; min-width: 0; margin-left: 4px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--amount-ink); font-weight: 700; }
.post-example {
  position: absolute;
  left: 7px;
  top: 7px;
  padding: 3px 6px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.35;
}
.post-title { display: block; padding: 8px 9px 2px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 14px; }
.post-footer { display: flex; justify-content: space-between; align-items: center; min-height: 28px; padding: 1px 8px 7px; color: var(--muted); font-size: 11px; }
.post-author { display: flex; align-items: center; gap: 4px; min-width: 0; }
.post-author > text { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.post-date { color: #776d59; font-size: 10px; }
.post-type { display: block; margin: -1px 8px 7px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #776d59; font-size: 11px; }
.post-like { display: flex; align-items: center; gap: 3px; min-height: 25px; padding: 0 2px; border: 0; background: transparent; color: var(--muted); font-size: 11px; }
.post-area { display: flex; align-items: center; gap: 3px; padding: 0 8px 7px; color: var(--muted); font-size: 10px; }
</style>
