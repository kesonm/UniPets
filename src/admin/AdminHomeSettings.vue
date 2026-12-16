<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue'
import { defaultHomeLayout, homeBlocks, homeEntries, type HomeLayout } from '../../shared/home-layout.mjs'
import { api } from '../lib/api'

const icons = import.meta.glob<string>('../../miniapp/src/static/icons/channel-*.png', {
  eager: true,
  query: '?url',
  import: 'default',
})
const icon = (id: string) => icons['../../miniapp/src/static/icons/channel-' + id + '.png']
const labels = { deal: '今日特惠', hot: '今日爆品' }
const channels = Object.keys(labels) as Array<keyof typeof labels>
const names = Object.fromEntries(homeEntries.map((e) => [e.id, e.label]))
const layout = ref(defaultHomeLayout())
const revision = ref(0)
const last = ref('')
const loading = ref(false)
const savedAt = ref('')
const error = ref('')
const visible = computed(() => layout.value.blocks.filter((b) => b.enabled))
const entries = computed(() => layout.value.entries.filter((e) => e.enabled))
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
    layout.value = data.layout
    revision.value = data.revision
    savedAt.value = data.updatedAt ? new Date(data.updatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : ''
    last.value = JSON.stringify(data.layout)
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
function canLeave() {
  return !modified.value || window.confirm('首页设置尚未保存，确定放弃修改？')
}
defineExpose({ canLeave })
onMounted(load)
</script>
<template>
  <div v-if="error" role="alert">{{ error }} <button class="admin-button" @click="load">重试</button></div>
  <div v-else-if="!revision" class="admin-empty">读取首页设置…</div>
  <form v-else class="layout-form" @submit.prevent="save">
    <div class="settings">
      <section class="admin-panel">
        <h2>首页板块</h2>
        <p>关闭只影响首页展示，用户仍可通过分享链接访问。</p>
        <div v-for="(b, i) in layout.blocks" :key="b.id" class="row">
          <el-switch v-model="b.enabled" :aria-label="homeBlocks[b.id]" />
          <strong>{{ homeBlocks[b.id] }}</strong>
          <button
            class="arrow"
            :aria-label="'上移' + homeBlocks[b.id]"
            type="button"
            :disabled="!i"
            @click="move(layout.blocks, i, -1)"
          >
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
      <section class="admin-panel">
        <h2>轮播设置</h2>
        <p>在 <a href="#home-promotions">首页推荐</a> 中添加、替换或移除轮播商品和服务。</p>
        <div v-for="key in channels" :key="key" class="row lane">
          <el-switch v-model="layout.lanes[key].enabled" :aria-label="labels[key]" /><strong>{{ labels[key] }}</strong>
          <label><input v-model="layout.lanes[key].autoplay" type="checkbox" />自动播放</label>
          <label
            >切换间隔
            <input v-model.number="layout.lanes[key].interval" type="number" min="1500" max="30000" required /> 毫秒</label
          >
        </div>
      </section>
      <section class="admin-panel">
        <h2>服务入口</h2>
        <p>已显示 {{ entries.length }} 个入口，每行 5 个。可调整顺序和名称，原有跳转目标保留。</p>
        <div v-for="(entry, i) in layout.entries" :key="entry.id" class="row entry">
          <el-switch v-model="entry.enabled" :aria-label="names[entry.id]" />
          <img :src="icon(entry.id)" alt="" /><strong>{{ names[entry.id] }}</strong>
          <input v-model.trim="entry.label" :aria-label="names[entry.id] + '显示名称'" maxlength="5" required />
          <button
            class="arrow"
            :aria-label="'上移' + entry.label"
            type="button"
            :disabled="!i"
            @click="move(layout.entries, i, -1)"
          >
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
      <section class="admin-panel">
        <h2>首页预览</h2>
        <div class="preview">
          <strong>拼宠宠</strong>
          <div v-for="block in visible" :key="block.id" :class="'block ' + block.id">
            <template v-if="block.id === 'directory'"
              ><strong>全部服务</strong>
              <div class="grid">
                <span v-for="e in entries" :key="e.id"><img :src="icon(e.id)" alt="" />{{ e.label }}</span>
              </div>
            </template>
            <template v-else-if="block.id === 'offers'"
              ><span v-if="layout.lanes.deal.enabled">今日特惠</span
              ><span v-if="layout.lanes.hot.enabled">今日爆品</span></template
            >
            <strong v-else>主理人入驻</strong>
          </div>
        </div>
        <p>{{ modified ? '有未保存的更改' : savedAt ? '更新于 ' + savedAt : '首页使用默认布局' }}</p>
        <div class="actions">
          <button class="admin-button" type="button" :disabled="loading" @click="layout = defaultHomeLayout()">
            恢复默认
          </button>
          <button class="admin-button" type="button" :disabled="loading" @click="canLeave() && load()">刷新</button>
          <button class="admin-button admin-primary" :disabled="!modified || loading">保存设置</button>
        </div>
      </section>
    </aside>
  </form>
</template>
<style scoped>
.layout-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 364px;
  align-items: start;
  gap: 18px;
  font-size: 14px;
  --el-color-primary: #3b7049;
}
.layout-form section {
  padding: 18px;
}
.settings {
  display: grid;
  gap: 14px;
}
h2 {
  margin: 0;
  font-size: 16px;
}
p {
  font-size: 13px;
  color: var(--admin-muted);
  line-height: 1.55;
}
a {
  color: #3f7037;
  text-decoration: underline;
}
.row,
.actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.row {
  padding: 7px 0;
  border-top: 1px solid #ebede8;
}
.row strong {
  margin-right: auto;
  font-weight: 600;
}
input:not([type='checkbox']) {
  box-sizing: border-box;
  width: 112px;
  border-radius: 8px;
  border: 1px solid #d7dfd4;
  background: white;
  padding: 8px 10px;
}
.arrow {
  font-size: 15px;
  padding: 7px;
  width: 31px;
  height: 31px;
  cursor: pointer;
  background: #f3f6f0;
  border: 0;
  border-radius: 7px;
  color: #315239;
}
.arrow:disabled {
  opacity: 0.35;
  cursor: default;
}
aside {
  position: sticky;
  top: 16px;
}
.preview {
  margin-top: 16px;
  background: #fbf9f0;
  padding: 13px 8px;
  border-radius: 14px;
}
.block {
  margin-top: 10px;
  border-radius: 13px;
  background: #fff;
  padding: 12px 7px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px 0;
  margin-top: 10px;
}
.grid span {
  text-align: center;
  font-size: 11px;
}
.grid img,
.entry img {
  display: block;
  width: 32px;
  height: 32px;
}
.grid img {
  margin: 0 auto 3px;
}
.offers,
.partner {
  display: flex;
  justify-content: space-around;
  align-items: center;
  min-height: 68px;
}
.offers {
  background: linear-gradient(105deg, #ffe9c5, #dceede);
}
.partner {
  background: #334f42;
  color: white;
}
.actions {
  gap: 6px;
}
.actions .admin-primary {
  margin-left: auto;
}
@media (max-width: 1130px) {
  .layout-form {
    grid-template-columns: 1fr;
  }
  aside {
    position: static;
  }
  .preview {
    max-width: 330px;
  }
}
@media (max-width: 600px) {
  .row {
    gap: 6px;
  }
  .entry strong {
    display: none;
  }
  .entry input {
    max-width: 90px;
  }
  .layout-form section {
    padding: 11px;
  }
}
</style>
