import { Document, Goods, Grid, Setting, Shop, Stamp, Star, User, Wallet } from '@element-plus/icons-vue'
import type { Component } from 'vue'

export const roleNames = {
  admin: '超级管理员',
  operations: '运营',
  reviewer: '审核员',
  finance: '财务',
  support: '客服',
}
export type Role = keyof typeof roleNames
export type Screen = 'normal' | 'system' | 'review' | 'commerce' | 'partner' | 'home'

export interface Link {
  id: string
  title: string
  screen: Screen
  roles: Role[]
  channel?: string
  description?: string
  badgeKey?: string
  keywords?: string[]
}

export interface NavModule {
  id: string
  title: string
  description: string
  icon: Component
  links: Link[]
}

export interface ReviewChannel {
  id: string
  hashId: string
  label: string
  group: string
  keywords: string[]
}

export interface SearchEntry {
  key: string
  hash: string
  title: string
  moduleTitle: string
  description: string
  badgeKey?: string
  searchText: string
}

const ops: Role[] = ['operations']
const review: Role[] = ['operations', 'reviewer']
const service: Role[] = ['operations', 'support']
const finance: Role[] = ['finance']

const nav = (
  id: string,
  title: string,
  screen: Screen = 'normal',
  roles: Role[] = ops,
  extra: Partial<Omit<Link, 'id' | 'title' | 'screen' | 'roles'>> = {},
): Link => ({ id, title, screen, roles, ...extra })

const commerce = (
  id: string,
  title: string,
  roles: Role[] = service,
  extra: Partial<Omit<Link, 'id' | 'title' | 'screen' | 'roles'>> = {},
): Link => nav(id, title, 'commerce', roles, extra)

export const reviewChannels: ReviewChannel[] = [
  { id: '', hashId: 'reviews', label: '全部频道', group: '全部', keywords: ['全部待审', '综合审核', '审核队列'] },
  { id: 'social', hashId: 'social', label: '社交动态与交友', group: '社区', keywords: ['动态', '发帖', '交友', '种草', '科普'] },
  { id: 'works', hashId: 'works', label: '图文与视频', group: '社区', keywords: ['创作', '作品', '视频', '分镜'] },
  { id: 'meetups', hashId: 'meetups', label: '宠友拼玩', group: '社区', keywords: ['拼玩', '组局', '同城聚会'] },
  { id: 'comments', hashId: 'comments', label: '评论与社群', group: '社区', keywords: ['评论', '留言', '社群'] },
  { id: 'ratings', hashId: 'ratings', label: '商品与门店评价', group: '社区', keywords: ['评价', '评分', '口碑'] },
  { id: 'products', hashId: 'goods-review', label: '商品图文与规格', group: '商品服务', keywords: ['商品审核', '规格', 'SKU'] },
  { id: 'services', hashId: 'nearby-review', label: '门店服务帖', group: '商品服务', keywords: ['服务帖', '养护服务', '门店内容'] },
  { id: 'immortality', hashId: 'immortality', label: '数字永生', group: '业务频道', keywords: ['永生', '纪念空间', '临终关怀'] },
  { id: 'medical', hashId: 'medical', label: '医疗医药', group: '业务频道', keywords: ['医院', '疫苗', '问诊', '医药'] },
  { id: 'charity', hashId: 'charity', label: '公益慈善', group: '业务频道', keywords: ['救助', '领养', '捐赠', '公益'] },
  { id: 'travel', hashId: 'travel', label: '旅游出行', group: '业务频道', keywords: ['托运', '专线', '酒店', '出行'] },
  { id: 'activities', hashId: 'activities', label: '同城活动与赛事', group: '业务频道', keywords: ['线下活动', '走秀', '比赛', '演出', '展览'] },
  { id: 'education', hashId: 'education', label: '课程与招生', group: '业务频道', keywords: ['升学', '培训', '考证', '招生'] },
  { id: 'tasks', hashId: 'tasks', label: '学习任务', group: '业务频道', keywords: ['训练任务', '宠物任务', '主人任务'] },
  { id: 'jobs', hashId: 'jobs-review', label: '招聘内容', group: '业务频道', keywords: ['招聘审核', '岗位审核'] },
]

export const navigation: NavModule[] = [
  {
    id: 'workbench',
    title: '工作台',
    description: '总览运营核心数据、待办提醒与全站功能入口',
    icon: Grid,
    links: [
      nav('dashboard', '工作台', 'system', Object.keys(roleNames) as Role[], {
        description: '核心概览、待办事项与快捷导航',
        keywords: ['首页', '概览', '统计', '待办', '数据看板'],
      }),
    ],
  },
  {
    id: 'review-center',
    title: '审核中心',
    description: '按频道统一审核平台内容、处理用户举报及配置审核规则',
    icon: Stamp,
    links: [
      nav('reviews', '内容审核', 'review', review, {
        badgeKey: 'pending',
        description: '支持按全部频道或单个业务频道快速筛选待审内容',
        keywords: ['待审核', '内容队列', '发帖审核', '帖子', '动态审核', '频道审核'],
      }),
      nav('reports', '举报处理', 'review', review, {
        badgeKey: 'reports',
        description: '查看并处置用户提交的违规内容举报',
        keywords: ['投诉', '违规', '举报列表'],
      }),
      nav('ratings-board', '5维评分看板', 'normal', review, {
        description: '按门店和商品汇总 5 维均分、差评预警与评价明细',
        keywords: ['评价看板', '5维评价', '差评预警', '门店评分', '商品评分', '口碑'],
      }),
      nav('history', '审核记录', 'review', review, {
        description: '回溯已通过、驳回及平台下架的历史审核动作',
        keywords: ['审核历史', '操作记录', '已通过', '驳回'],
      }),
      nav('rules', '审核规则', 'review', ops, {
        description: '配置各类内容提交走人工审核或文字筛查',
        keywords: ['自动审核', '文字筛查', '人工审核', '风控'],
      }),
    ],
  },
  {
    id: 'fulfillment',
    title: '订单与履约',
    description: '集中处理商品订单、售后退款、出行预订、活动报名、领养与课程履约',
    icon: Document,
    links: [
      commerce('orders', '商品订单', [...service, ...finance], {
        badgeKey: 'orders',
        description: '查看并确认商城订单与履约状态',
        keywords: ['商城订单', '发货', '待确认', '订单管理'],
      }),
      commerce('support-orders', '售后处理', [...service, ...finance], {
        description: '处理商品售后工单与退款协调',
        keywords: ['售后', '退货', '换货', '维权'],
      }),
      commerce('travel-orders', '出行与酒店', service, {
        description: '管理宠物托运专线、出游与宠物酒店预订',
        keywords: ['宠物物流', '托运', '专线', '酒店入住', '旅游预订'],
      }),
      commerce('signups', '活动报名核销', service, {
        description: '核验同城线下活动、演出与赛事报名名单',
        keywords: ['活动报名', '核销', '走秀', '比赛', '演出'],
      }),
      commerce('adoptions', '领养申请', service, {
        description: '跟进公益领养申请审核与回访状态',
        keywords: ['公益领养', '救助领养', '猫狗领养'],
      }),
      commerce('courses', '课程报名与证书', service, {
        description: '管理宠物升学、主人培训报名及结业证书发放',
        keywords: ['升学教育', '培训', '考证', '结业证书'],
      }),
      commerce('checkins', '学习打卡', service, {
        description: '查看宠物训练任务与学习打卡记录',
        keywords: ['训练打卡', '学习进度', '任务打卡'],
      }),
      commerce('engagements', '预约与报名', service, {
        description: '汇总管理门店服务预约与通用项目报名',
        keywords: ['门店预约', '服务预约', '通用预约'],
      }),
    ],
  },
  {
    id: 'stores-partners',
    title: '门店与合作',
    description: '管理入驻门店、机构资质认证、主理人权益、达人招商与招聘岗位',
    icon: Shop,
    links: [
      nav('stores', '门店列表', 'normal', ops, {
        description: '查看已登记门店详情、地区及营业状态',
        keywords: ['商家', '店铺', '门店管理', '营业状态'],
      }),
      nav('stores/institutions', '资质审核', 'normal', review, {
        badgeKey: 'qualifications',
        description: '审核医疗、救助、学校及门店机构的认证资质',
        keywords: ['机构资质', '资质认证', '医院认证', '学校认证'],
      }),
      nav('hosts', '主理人管理', 'partner', ops, {
        badgeKey: 'hosts',
        description: '审核主理人入驻申请、交付礼包并配置等级折扣',
        keywords: ['星级主理人', '白金主理人', '钻石主理人', '礼包', '折扣'],
      }),
      nav('partners', '达人与招商', 'partner', ops, {
        badgeKey: 'partners',
        description: '审核达人入驻与招商加盟合作申请',
        keywords: ['达人入驻', '招商加盟', '合作申请', '商务合作'],
      }),
      nav('jobs', '招聘岗位', 'normal', review, {
        description: '管理门店与机构发布的宠物行业招聘岗位',
        keywords: ['求职招聘', '宠物人才', '岗位管理'],
      }),
      nav('stores/permissions', '发布权限', 'normal', [], {
        description: '配置不同资质机构在各频道的发布与展示权限',
        keywords: ['权限矩阵', '发帖权限', '栏目权限'],
      }),
      nav('stores/history', '资质变更记录', 'normal', review, {
        description: '查询门店与机构资质的历史审核与变更日志',
        keywords: ['资质历史', '变更日志'],
      }),
    ],
  },
  {
    id: 'catalog',
    title: '商品与服务',
    description: '维护线上超市商品、宠物养护服务目录、服务分类及积分兑换',
    icon: Goods,
    links: [
      nav('products', '商品管理', 'normal', ops, {
        description: '新增、编辑并上下架线上超市商品与库存',
        keywords: ['线上超市', '商品目录', '货架', 'SKU', '库存', '上下架'],
      }),
      nav('services', '服务管理', 'normal', ops, {
        description: '维护宠物洗护、修剪、寄养等养护服务项目',
        keywords: ['养护服务', '周边服务', '洗护', '修剪', '美容', '寄养'],
      }),
      nav('service-categories', '服务分类', 'normal', ops, {
        description: '统一维护养护服务类目名称与排序',
        keywords: ['分类管理', '服务类目', '类目'],
      }),
      nav('points', '积分与兑换', 'partner', ops, {
        description: '配置每日签到积分规则、查看流水与积分兑换商品',
        keywords: ['签到积分', '积分流水', '兑换商品', '小猫签到'],
      }),
    ],
  },
  {
    id: 'finance',
    title: '财务管理',
    description: '核对微信支付交易流水、审核原路退款与财务对账',
    icon: Wallet,
    links: [
      commerce('payments', '微信支付流水', finance, {
        description: '查询微信支付入账记录与商户订单号',
        keywords: ['支付记录', '交易流水', '收款', '账单'],
      }),
      commerce('refunds', '退款与对账', finance, {
        badgeKey: 'refundAlerts',
        description: '审批退款申请并核对微信原路退款与异常状态',
        keywords: ['退款审核', '退款异常', '对账', '原路退回'],
      }),
    ],
  },
  {
    id: 'home-ops',
    title: '首页运营',
    description: '编排小程序首页板块、活动轮播、今日特惠爆品与推荐标签',
    icon: Star,
    links: [
      nav('home-settings', '板块与轮播', 'home', ops, {
        description: '配置首页服务入口、Banner 轮播及模块顺序',
        keywords: ['首页配置', '轮播图', 'Banner', '金刚区', '宫格'],
      }),
      nav('home-promotions', '今日特惠与爆品', 'normal', ops, {
        description: '挑选首页「今日特惠」与「今日爆品」推荐位商品/服务',
        keywords: ['首页推荐', '特惠', '爆款', '爆品', '促销'],
      }),
      nav('labels', '推荐标签', 'normal', ops, {
        description: '维护内容和商品的推荐运营标签',
        keywords: ['标签管理', '推荐标签', '精选标签'],
      }),
    ],
  },
  {
    id: 'users-pets',
    title: '用户与宠物',
    description: '检索注册用户账号状态与宠物身份证档案信息',
    icon: User,
    links: [
      nav('users', '用户管理', 'normal', ops, {
        description: '查看用户资料、登录方式并启停违规账号',
        keywords: ['账号管理', '会员', '停用账号', '用户详情'],
      }),
      nav('pets', '宠物管理', 'normal', ops, {
        description: '查看用户建档的宠物身份证与品种信息',
        keywords: ['宠物档案', '宠物证', '猫', '狗', '宠物编号'],
      }),
    ],
  },
  {
    id: 'support-system',
    title: '客服与系统',
    description: '响应在线客服对话、配置管理员岗位角色与审计后台操作日志',
    icon: Setting,
    links: [
      nav('support', '客服消息', 'normal', service, {
        badgeKey: 'support',
        description: '查看并实时回复小程序用户发送的在线客服消息',
        keywords: ['在线客服', '消息回复', '对话', '工单'],
      }),
      nav('staff', '管理员与角色', 'system', [], {
        description: '为网页账号分配或撤销运营、审核、财务、客服岗位',
        keywords: ['权限分配', '员工管理', '角色配置', '账号权限'],
      }),
      nav('audit', '操作日志', 'system', [], {
        description: '审计后台管理员的所有增删改操作记录',
        keywords: ['审计日志', '后台日志', '操作记录'],
      }),
    ],
  },
]

export const links = navigation.flatMap((g) => g.links)

export const allowed = (role: Role) => links.filter((l) => role === 'admin' || l.roles.includes(role))

export const allowedModules = (role: Role) =>
  navigation
    .map((m) => ({
      ...m,
      links: m.links.filter((l) => role === 'admin' || l.roles.includes(role)),
    }))
    .filter((m) => m.links.length > 0)

export const channelName = (id: string) =>
  ({ 'goods-review': 'products', 'nearby-review': 'services', 'travel-orders': 'travel', 'jobs-review': 'jobs' } as Record<string, string>)[id] ?? id

const legacyHashMap: Record<string, string> = {
  posts: 'social',
  stories: 'works',
}

export function resolveRoute(role: Role, rawHash: string): { link: Link; reviewChannel: string } {
  const normalized = legacyHashMap[rawHash] ?? rawHash
  const permitted = allowed(role)
  const direct = permitted.find((l) => l.id === normalized)
  if (direct) return { link: direct, reviewChannel: '' }

  // Match any legacy/specific review channel hash (e.g. #social, #travel, #goods-review)
  const channel = reviewChannels.find((c) => c.id && (c.hashId === normalized || c.id === normalized))
  if (channel) {
    const reviewsLink = permitted.find((l) => l.id === 'reviews')
    if (reviewsLink) return { link: reviewsLink, reviewChannel: channel.id }
  }

  return { link: permitted[0] ?? links[0], reviewChannel: '' }
}

export const resolveLink = (role: Role, id: string) => resolveRoute(role, id).link

export function searchEntries(role: Role, query: string): SearchEntry[] {
  const mods = allowedModules(role)
  const items: SearchEntry[] = []

  for (const mod of mods) {
    for (const link of mod.links) {
      items.push({
        key: link.id,
        hash: link.id,
        title: link.title,
        moduleTitle: mod.title,
        description: link.description || mod.description,
        badgeKey: link.badgeKey,
        searchText: [link.title, mod.title, link.description || '', ...(link.keywords || []), link.id].join(' ').toLowerCase(),
      })
    }
  }

  // Also include specific review channels for instant 1-click jump from global search
  if (allowed(role).some((l) => l.id === 'reviews')) {
    for (const ch of reviewChannels) {
      if (!ch.id) continue
      items.push({
        key: 'review-ch-' + ch.id,
        hash: ch.hashId,
        title: ch.label + '（内容审核）',
        moduleTitle: '审核中心 · 频道筛选',
        description: `直达「${ch.label}」待审核内容列表`,
        searchText: [ch.label, ch.group, '审核', '内容审核', ...ch.keywords, ch.id, ch.hashId].join(' ').toLowerCase(),
      })
    }
  }

  const q = query.trim().toLowerCase()
  if (!q) return items.filter((i) => !i.key.startsWith('review-ch-')).slice(0, 12)

  const tokens = q.split(/\s+/).filter(Boolean)
  return items
    .filter((item) => tokens.every((t) => item.searchText.includes(t)))
    .sort((a, b) => {
      const aTitle = a.title.toLowerCase()
      const bTitle = b.title.toLowerCase()
      const aScore = aTitle === q ? 0 : aTitle.startsWith(q) ? 1 : aTitle.includes(q) ? 2 : 3
      const bScore = bTitle === q ? 0 : bTitle.startsWith(q) ? 1 : bTitle.includes(q) ? 2 : 3
      return aScore - bScore
    })
    .slice(0, 12)
}
