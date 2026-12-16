<script setup lang="ts">
import { ref, watch } from 'vue'
import { api } from '../lib/api'
import {
  applicationStatuses,
  institutionTypes,
  type QualificationType,
  type ApplicationStatus,
} from '../../shared/institutions.mjs'
import { hostPlans } from '../../shared/partners.mjs'

const props = defineProps<{ kind: 'users' | 'stores' | 'pets'; id: string }>()
defineEmits<{ close: [] }>()
const titles = { users: '用户详情', stores: '门店详情', pets: '宠物证与鼻纹登记' }
const kinds = { host: '主理人', franchise: '招商加盟', creator: '达人' }
const states = { approved: '已通过', paused: '已暂停', revoked: '已撤销', pending: '待审核', rejected: '已退回' }
const orders = { submitted: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消' }
const species = { dog: '犬', cat: '猫', other: '其他' }
const money = (n: number) => '¥' + (Number(n) / 100).toFixed(2)
const date = (s: string) => (s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—')
interface Details {
  record: Record<string, string>
  summary: { orderCount: number; spend: number; savings: number }
  pets: { name: string; identityNumber: string; species: keyof typeof species }[]
  partners: { kind: keyof typeof kinds; status: keyof typeof states; tier: string; percent: number }[]
  ledger: { label: string; quantity: number; createdAt: string }[]
  orders: {
    id: string
    title: string
    status: keyof typeof orders
    pointsSpent: number
    totalCents: number
    createdAt: string
  }[]
  qualifications: {
    type: QualificationType
    status: ApplicationStatus
    submittedAt: string
    expiresAt: string
    reason: string
  }[]
}
const info = ref<Details>()
const error = ref('')
let seq = 0
async function load() {
  const n = ++seq
  error.value = ''
  info.value = undefined
  try {
    const result = await api<Details>('/admin/members/' + props.kind + '/' + props.id)
    if (n === seq) info.value = result
  } catch (e) {
    if (n === seq) error.value = e instanceof Error ? e.message : '读取失败'
  }
}
watch(() => [props.kind, props.id], load, { immediate: true })
</script>
<template>
  <el-drawer :model-value="true" :title="titles[kind]" class="admin-drawer" size="min(540px,100%)" @close="$emit('close')">
    <p v-if="error" role="alert">{{ error }} <button class="admin-text-button" @click="load">重试</button></p>
    <p v-else-if="!info">正在读取…</p>
    <div v-else class="member">
      <header>
        <strong>{{ info.record.name }}</strong
        ><span>{{ info.record.publicId || '暂未签发宠物证' }}</span>
      </header>
      <p>
        登记时间 <span>{{ date(info.record.createdAt) }}</span>
      </p>
      <template v-if="kind === 'users'">
        <p>
          账号 <span>{{ info.record.username }} · {{ info.record.disabledAt ? '已停用' : '正常' }}</span>
        </p>
        <p>
          门店 <span>{{ info.record.storeName || '暂无门店' }} {{ info.record.storeNumber }}</span>
        </p>
        <p>
          发布记录 <span>{{ info.record.posts }} 条动态 · {{ info.record.works }} 个作品</span>
        </p>
        <p v-for="a in info.partners" :key="a.kind">
          {{ kinds[a.kind] }} <span>{{ hostPlans.find((p) => p.id === a.tier)?.label }} {{ states[a.status] }}</span>
        </p>
        <h3>宠物档案 · {{ info.pets.length }}</h3>
        <p v-for="pet in info.pets" :key="pet.identityNumber || pet.name">
          {{ pet.name }} · {{ species[pet.species] }} <span>{{ pet.identityNumber || '暂未签发' }}</span>
        </p>
        <h3>商城订单 · {{ info.summary.orderCount }} 笔有效订单</h3>
        <p>
          消费 {{ money(info.summary.spend) }} <span>主理人优惠 {{ money(info.summary.savings) }}</span>
        </p>
        <p v-for="o in info.orders" :key="o.id">
          <span
            >{{ o.title }}<small>{{ date(o.createdAt) }}</small></span
          >
          <span
            >{{ o.pointsSpent ? o.pointsSpent + ' 积分' : money(o.totalCents) }}<small>{{ orders[o.status] }}</small></span
          >
        </p>
        <h3>积分余额 · {{ info.record.points }}</h3>
        <p v-for="(row, n) in info.ledger" :key="n">
          <span
            >{{ row.label }}<small>{{ date(row.createdAt) }}</small></span
          >
          <b>{{ row.quantity > 0 ? '+' : '' }}{{ row.quantity }}</b>
        </p>
        <small>订单和积分明细各展示最近 10 条。</small>
      </template>
      <template v-else-if="kind === 'stores'">
        <p>
          营业状态 <span>{{ info.record.enabled ? '营业中' : '已停用' }}</span>
        </p>
        <p>
          店主 <span>{{ info.record.owner || '未绑定' }} {{ info.record.ownerId }}</span>
        </p>
        <p>
          电话 <span>{{ info.record.phone }}</span>
        </p>
        <p>
          地址 <span>{{ info.record.address }}</span>
        </p>
        <p v-if="info.record.bio">
          简介 <span>{{ info.record.bio }}</span>
        </p>
        <h3>业务记录</h3>
        <p>
          商品 {{ info.record.products }} · 服务和项目 {{ info.record.projects }} · 同城活动 {{ info.record.activities }}
        </p>
        <p>招聘 {{ info.record.jobs }} · 学习任务 {{ info.record.tasks }} · 动态 {{ info.record.posts }}</p>
        <h3>资质申请 · {{ info.qualifications.length }}</h3>
        <p v-for="(q, n) in info.qualifications" :key="n">
          <span
            >{{ institutionTypes[q.type] }}<small>{{ date(q.submittedAt) }} 提交</small></span
          >
          <span
            >{{ applicationStatuses[q.status] }}<small v-if="q.expiresAt">到期 {{ date(q.expiresAt) }}</small
            ><small>{{ q.reason }}</small></span
          >
        </p>
      </template>
      <template v-else>
        <p>
          主人 <span>{{ info.record.owner }} {{ info.record.ownerId }}</span>
        </p>
        <p>
          品种 <span>{{ info.record.breed || '未填写' }}</span>
        </p>
        <p>
          生日 <span>{{ info.record.birthday || '未填写' }}</span>
        </p>
        <h3>身份核验</h3>
        <p>
          签发时间 <span>{{ date(info.record.issuedAt) }}</span>
        </p>
        <p>
          鼻纹登记 <span>{{ info.record.registration }}</span>
        </p>
        <p v-if="info.record.version">
          登记版本 <span>{{ info.record.version }}</span>
        </p>
      </template>
    </div>
  </el-drawer>
</template>
<style scoped>
.member {
  font-size: 14px;
  padding-bottom: 36px;
  color: var(--admin-ink);
}
.member header,
.member p {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 16px;
  line-height: 1.6;
}
.member header {
  background: #f1f6eb;
  border-radius: 12px;
  padding: 16px;
  color: #305236;
}
.member strong {
  font-size: 19px;
  overflow-wrap: anywhere;
}
.member p {
  padding: 11px 0;
  border-bottom: 1px solid #edf0ea;
  margin: 0;
}
.member p span {
  overflow-wrap: anywhere;
  max-width: 74%;
}
.member p span:last-child {
  text-align: right;
}
.member h3 {
  font-size: 15px;
  margin: 24px 0 4px;
}
.member small {
  display: block;
  color: #73806c;
  margin-top: 4px;
}
</style>
