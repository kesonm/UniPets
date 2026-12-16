<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ArrowDown, ArrowUp, Delete, Plus } from '@element-plus/icons-vue'
import {
  defaultHomeLayout,
  homeBlocks,
  homeEntries,
  homeRoutePresets,
  normalizeHomeLayout,
  type HomeLayout,
} from '../../shared/home-layout.mjs'
import { api, apiUrl } from '../lib/api'

const icons = import.meta.glob<string>('../../miniapp/src/static/icons/channel-*.png', {
  eager: true,
  query: '?url',
  import: 'default',
})
const icon = (id: string) => icons['../../miniapp/src/static/icons/channel-' + id + '.png']
const labels = { deal: '今日特惠', hot: '今日爆品' }
const channels = Object.keys(labels) as Array<keyof typeof labels>
const names = Object.fromEntries(homeEntries.map((e) => [e.id, e.label]))
const presetById = (id: string) => homeRoutePresets.find((p) => p.id === id) ?? homeRoutePresets[0]
const bannerSrc = (imageId: string) => apiUrl('/h5/home-settings/banners/' + imageId)

const layout = ref<HomeLayout>(defaultHomeLayout())
const revision = ref(0)
const last = ref('')
const loading = ref(false)
const uploading = ref(false)
const savedAt = ref('')
const error = ref('')
const visible = computed(() => layout.value.blocks.filter((b) => b.enabled))
const entries = computed(() => layout.value.entries.filter((e) => e.enabled))
const enabledBanners = computed(() => layout.value.banners.filter((b) => b.enabled))
const modified = computed(() => !!last.value && JSON.stringify(layout.value) !== last.value)
const apiPath = '/admin/home-settings'

function move<T>(items: T[], index: number, offset: number) {
  const next = index + offset
  if (next < 0 || next >= items.length) return
  items.splice(next, 0, ...items.splice(index, 1))
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const data = await api<{ layout: HomeLayout; revision: number; updatedAt: string }>(apiPath)
    layout.value = normalizeHomeLayout(data.layout)
    revision.value = data.revision
    savedAt.value = data.updatedAt ? new Date(data.updatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : ''
    last.value = JSON.stringify(layout.value)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '配置读取失败'
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!modified.value || loading.value) return
  loading.value = true
  try {
    await api(apiPath, { method: 'PUT', body: { layout: layout.value, revision: revision.value } })
    ElMessage.success('首页设置已更新')
    await load()
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '保存失败')
  } finally {
    loading.value = false
  }
}

function readFileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 6 * 1024 * 1024) return reject(new Error('海报图片需小于 6 MB'))
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

async function uploadBanner(event: Event, replaceIndex?: number) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || uploading.value) return
  uploading.value = true
  try {
    const dataUrl = await readFileDataUrl(file)
    const { id: imageId } = await api<{ id: string }>(apiPath + '/banner-image', {
      method: 'POST',
      body: { image: dataUrl },
    })
    if (replaceIndex !== undefined && layout.value.banners[replaceIndex]) {
      layout.value.banners[replaceIndex].imageId = imageId
    } else {
      layout.value.banners.push({
        id: 'bn-' + Date.now().toString(36),
        imageId,
        title: '',
        subtitle: '',
        routeId: 'activities',
        enabled: true,
      })
    }
    ElMessage.success('海报上传成功，记得点击右侧「保存设置」生效')
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '上传失败')
  } finally {
    uploading.value = false
  }
}

function removeBanner(index: number) {
  layout.value.banners.splice(index, 1)
}

function canLeave() {
  return !modified.value || window.confirm('首页设置尚未保存，确定放弃修改？')
}

defineExpose({ canLeave })
onMounted(load)
</script>

<template>
  <div v-if="error" class="admin-error" role="alert">{{ error }} <button class="admin-button" @click="load">重试</button></div>
  <div v-else-if="!revision" class="admin-empty">读取首页设置…</div>
  <form v-else class="layout-form" @submit.prevent="save">
    <div class="settings">
      <!-- 全站首页公告 -->
      <section class="admin-panel">
        <div class="sec-head">
          <div>
            <h2>首页公告栏</h2>
            <p>开启后会在小程序首页顶部展示一条醒目公告，可选择点击后跳转至任意小程序页面。</p>
          </div>
          <el-switch v-model="layout.announcement.enabled" aria-label="开启首页公告" />
        </div>
        <div v-if="layout.announcement.enabled" class="announce-fields">
          <label>
            公告内容（最多 80 字）
            <input v-model.trim="layout.announcement.text" maxlength="80" placeholder="例如：周末宠物嘉年华火热报名中，点击查看详情" required>
          </label>
          <label>
            点击跳转页面（仅从小程序已有页面选择）
            <select v-model="layout.announcement.routeId">
              <option v-for="preset in homeRoutePresets" :key="preset.id || 'none'" :value="preset.id">
                {{ preset.label }}
              </option>
            </select>
          </label>
          <p class="route-explain">
            <strong>页面说明：</strong>{{ presetById(layout.announcement.routeId).summary }}
          </p>
        </div>
      </section>

      <!-- 活动海报 Banner 轮播 -->
      <section class="admin-panel">
        <div class="sec-head">
          <div>
            <h2>活动海报轮播（{{ layout.banners.length }}/8）</h2>
            <p>上传横版活动海报（建议 16:7 比例），从下方已有页面中选择点击跳转目标，无需手填路径。</p>
          </div>
          <label v-if="layout.banners.length < 8" class="admin-button admin-primary upload-btn" :class="{ disabled: uploading }">
            <el-icon><Plus /></el-icon>{{ uploading ? '上传中…' : '上传海报' }}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden :disabled="uploading" @change="uploadBanner($event)">
          </label>
        </div>

        <p v-if="!layout.banners.length" class="banner-empty">暂未上传活动海报；未配置海报时小程序首页自动隐藏该轮播块。</p>
        <div v-else class="banner-list">
          <article v-for="(banner, i) in layout.banners" :key="banner.id" class="banner-card">
            <div class="banner-thumb-wrap">
              <img :src="bannerSrc(banner.imageId)" alt="活动海报预览" class="banner-thumb">
              <label class="replace-link">
                更换图片
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden :disabled="uploading" @change="uploadBanner($event, i)">
              </label>
            </div>
            <div class="banner-fields">
              <div class="banner-top-row">
                <el-switch v-model="banner.enabled" :aria-label="'启用海报 ' + (i + 1)" />
                <span class="banner-idx">海报 {{ i + 1 }}</span>
                <div class="banner-ops">
                  <button class="arrow" type="button" :disabled="!i" title="上移" @click="move(layout.banners, i, -1)"><el-icon><ArrowUp /></el-icon></button>
                  <button class="arrow" type="button" :disabled="i === layout.banners.length - 1" title="下移" @click="move(layout.banners, i, 1)"><el-icon><ArrowDown /></el-icon></button>
                  <button class="arrow danger" type="button" title="删除" @click="removeBanner(i)"><el-icon><Delete /></el-icon></button>
                </div>
              </div>
              <div class="banner-inputs">
                <input v-model.trim="banner.title" maxlength="30" placeholder="海报标题（选填，不填则纯图展示）">
                <input v-model.trim="banner.subtitle" maxlength="50" placeholder="副标题（选填）">
              </div>
              <div class="route-picker">
                <label>
                  <span>跳转目标</span>
                  <select v-model="banner.routeId">
                    <option v-for="preset in homeRoutePresets" :key="preset.id || 'none'" :value="preset.id">
                      {{ preset.label }}
                    </option>
                  </select>
                </label>
                <p class="route-explain">
                  <strong>页面内容：</strong>{{ presetById(banner.routeId).summary }}
                </p>
              </div>
            </div>
          </article>
        </div>
      </section>

      <!-- 首页板块开关与排序 -->
      <section class="admin-panel">
        <h2>首页板块排序</h2>
        <p>关闭只影响首页展示，用户仍可通过分享链接访问。</p>
        <div v-for="(b, i) in layout.blocks" :key="b.id" class="row">
          <el-switch v-model="b.enabled" :aria-label="homeBlocks[b.id]" />
          <strong>{{ homeBlocks[b.id] }}</strong>
          <button class="arrow" :aria-label="'上移' + homeBlocks[b.id]" type="button" :disabled="!i" @click="move(layout.blocks, i, -1)">
            <el-icon><ArrowUp /></el-icon>
          </button>
          <button
            class="arrow"
            :aria-label="'下移' + homeBlocks[b.id]"
            type="button"
            :disabled="i === layout.blocks.length - 1"
            @click="move(layout.blocks, i, 1)"
          >
            <el-icon><ArrowDown /></el-icon>
          </button>
        </div>
      </section>

      <!-- 特惠/爆品轮播设置 -->
      <section class="admin-panel">
        <h2>特惠与爆品轮播设置</h2>
        <p>在 <a href="#home-promotions">今日特惠与爆品</a> 中添加、替换或移除轮播商品和服务。</p>
        <div v-for="key in channels" :key="key" class="row lane">
          <el-switch v-model="layout.lanes[key].enabled" :aria-label="labels[key]" />
          <strong>{{ labels[key] }}</strong>
          <label class="inline-check"><input v-model="layout.lanes[key].autoplay" type="checkbox" />自动播放</label>
          <label class="inline-num">
            切换间隔
            <input v-model.number="layout.lanes[key].interval" type="number" min="1500" max="30000" required /> 毫秒
          </label>
        </div>
      </section>

      <!-- 15 宫格服务入口 -->
      <section class="admin-panel">
        <h2>服务入口（已显示 {{ entries.length }} 个）</h2>
        <p>每行 5 个。可调整顺序和显示名称，原有跳转目标保留。</p>
        <div v-for="(entry, i) in layout.entries" :key="entry.id" class="row entry">
          <el-switch v-model="entry.enabled" :aria-label="names[entry.id]" />
          <img :src="icon(entry.id)" alt="" />
          <strong>{{ names[entry.id] }}</strong>
          <input v-model.trim="entry.label" :aria-label="names[entry.id] + '显示名称'" maxlength="5" required />
          <button class="arrow" :aria-label="'上移' + entry.label" type="button" :disabled="!i" @click="move(layout.entries, i, -1)">
            <el-icon><ArrowUp /></el-icon>
          </button>
          <button
            class="arrow"
            :aria-label="'下移' + entry.label"
            type="button"
            :disabled="i === layout.entries.length - 1"
            @click="move(layout.entries, i, 1)"
          >
            <el-icon><ArrowDown /></el-icon>
          </button>
        </div>
      </section>
    </div>

    <aside>
      <section class="admin-panel preview-card">
        <h2>小程序首页实时预览</h2>
        <div class="preview">
          <strong>拼宠宠</strong>
          <div v-if="layout.announcement.enabled && layout.announcement.text" class="preview-announce">
            📢 {{ layout.announcement.text }}
          </div>
          <div v-for="block in visible" :key="block.id" :class="'block ' + block.id">
            <template v-if="block.id === 'banners'">
              <div v-if="enabledBanners.length" class="preview-banner">
                <img :src="bannerSrc(enabledBanners[0].imageId)" alt="">
                <span v-if="enabledBanners[0].title">{{ enabledBanners[0].title }}</span>
              </div>
              <small v-else class="preview-muted">活动海报（未上传时自动隐藏）</small>
            </template>
            <template v-else-if="block.id === 'directory'">
              <strong>全部服务</strong>
              <div class="grid">
                <span v-for="e in entries" :key="e.id"><img :src="icon(e.id)" alt="" />{{ e.label }}</span>
              </div>
            </template>
            <template v-else-if="block.id === 'offers'">
              <span v-if="layout.lanes.deal.enabled">今日特惠</span>
              <span v-if="layout.lanes.hot.enabled">今日爆品</span>
            </template>
            <strong v-else>主理人入驻</strong>
          </div>
        </div>
        <p class="save-meta">{{ modified ? '有未保存的更改' : savedAt ? '上次更新：' + savedAt : '首页使用默认布局' }}</p>
        <div class="actions">
          <button class="admin-button" type="button" :disabled="loading" @click="layout = defaultHomeLayout()">恢复默认</button>
          <button class="admin-button" type="button" :disabled="loading" @click="canLeave() && load()">刷新</button>
          <button class="admin-button admin-primary" :disabled="!modified || loading">保存设置</button>
        </div>
      </section>
    </aside>
  </form>
</template>

<style scoped>
.layout-form { display: grid; grid-template-columns: minmax(0, 1fr) 340px; align-items: start; gap: 18px; font-size: 14px; }
.layout-form section { padding: 18px 20px; }
.settings { display: grid; gap: 16px; }
.sec-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
h2 { margin: 0; font-size: 15px; font-weight: 700; color: #162820; }
p { font-size: 13px; color: var(--admin-muted); line-height: 1.55; margin: 5px 0 0; }
a { color: #1d6449; font-weight: 600; text-decoration: none; }
a:hover { text-decoration: underline; }

.announce-fields { display: grid; gap: 10px; margin-top: 14px; padding-top: 14px; border-top: 1px solid #eef2ef; }
.announce-fields label { display: grid; gap: 5px; font-size: 13px; font-weight: 560; color: #364a3f; }
.announce-fields input, .announce-fields select, .route-picker select, .banner-inputs input {
  width: 100%; box-sizing: border-box; min-height: 36px; padding: 0 11px;
  border-radius: 9px; border: 1px solid #d9e3dd; background: #fff; font: inherit; font-size: 13px;
}
.route-explain {
  margin: 0; padding: 8px 12px; border-radius: 8px;
  background: #f2f8f4; border: 1px solid #dfece4; color: #375746; font-size: 12px; line-height: 1.5;
}
.route-explain strong { color: #154e38; }

.upload-btn { cursor: pointer; flex-shrink: 0; }
.upload-btn.disabled { opacity: 0.6; pointer-events: none; }
.banner-empty { margin-top: 14px; padding: 18px; text-align: center; border-radius: 10px; background: #f8fbf9; border: 1px dashed #d6e2db; }
.banner-list { display: grid; gap: 12px; margin-top: 14px; }
.banner-card {
  display: grid; grid-template-columns: 168px minmax(0, 1fr); gap: 14px;
  padding: 13px; border-radius: 12px; border: 1px solid #e5ede8; background: #fbfdfb;
}
.banner-thumb-wrap { display: flex; flex-direction: column; gap: 6px; }
.banner-thumb { width: 100%; aspect-ratio: 16/7; object-fit: cover; border-radius: 8px; border: 1px solid #e0e8e3; background: #eef3f0; }
.replace-link { text-align: center; font-size: 12px; color: #1d6449; font-weight: 600; cursor: pointer; padding: 3px; border-radius: 6px; }
.replace-link:hover { background: #e9f4ee; }
.banner-fields { display: grid; gap: 9px; min-width: 0; }
.banner-top-row { display: flex; align-items: center; gap: 10px; }
.banner-idx { font-size: 13px; font-weight: 660; color: #182b22; }
.banner-ops { margin-left: auto; display: flex; gap: 6px; }
.banner-inputs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.route-picker { display: grid; gap: 6px; }
.route-picker label { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 560; color: #364a3f; }
.route-picker label span { flex: none; }

.row, .actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.row { padding: 9px 0; border-top: 1px solid #eff3f0; }
.row:first-of-type { margin-top: 12px; }
.row strong { margin-right: auto; font-weight: 600; font-size: 13px; }
.entry img { width: 28px; height: 28px; object-fit: contain; }
.entry input:not([type='checkbox']), .inline-num input {
  box-sizing: border-box; width: 108px; border-radius: 8px; border: 1px solid #d7e1db; background: #fff; padding: 6px 10px; font: inherit; font-size: 13px;
}
.inline-check, .inline-num { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: #4e6156; }
.arrow {
  display: grid; place-items: center; width: 30px; height: 30px; cursor: pointer;
  background: #f2f6f3; border: 1px solid #e1e9e4; border-radius: 7px; color: #2b4e3c;
}
.arrow:hover:not(:disabled) { background: #e5f1ea; border-color: #c5dbcd; }
.arrow.danger { color: #b83b2c; }
.arrow.danger:hover { background: #fdece9; border-color: #ecc0b8; }
.arrow:disabled { opacity: 0.35; cursor: default; }

aside { position: sticky; top: 76px; }
.preview { margin-top: 14px; background: #f7f5ec; padding: 12px 10px; border-radius: 16px; border: 1px solid #e6e3d8; }
.preview > strong { display: block; font-size: 14px; color: #193127; margin-bottom: 8px; }
.preview-announce { padding: 6px 9px; border-radius: 8px; background: #fff4df; color: #8c5211; font-size: 11px; margin-bottom: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.block { margin-top: 8px; border-radius: 11px; background: #fff; padding: 10px 8px; }
.preview-banner { position: relative; border-radius: 8px; overflow: hidden; }
.preview-banner img { display: block; width: 100%; aspect-ratio: 16/7; object-fit: cover; }
.preview-banner span { position: absolute; left: 8px; bottom: 6px; padding: 2px 7px; border-radius: 6px; background: rgba(0, 0, 0, 0.55); color: #fff; font-size: 11px; }
.preview-muted { font-size: 11px; color: #8b9a90; }
.grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px 0; margin-top: 8px; }
.grid span { text-align: center; font-size: 10px; color: #36473d; }
.grid img { display: block; width: 24px; height: 24px; margin: 0 auto 3px; object-fit: contain; }
.block.offers { display: flex; gap: 6px; }
.block.offers span { flex: 1; text-align: center; padding: 12px 4px; border-radius: 8px; background: #eef6f0; font-size: 12px; font-weight: 600; color: #1f543e; }
.block.partner { background: linear-gradient(135deg, #1b4d3a, #2b6850); color: #fff; text-align: center; font-size: 12px; }
.save-meta { margin: 12px 0 10px; font-size: 12px; }

@media (max-width: 1080px) {
  .layout-form { grid-template-columns: 1fr; }
  aside { position: static; }
  .banner-card { grid-template-columns: 1fr; }
  .banner-inputs { grid-template-columns: 1fr; }
}
</style>
