export const homeEntries = [
  { id: 'services', label: '养护服务', page: 'services' },
  { id: 'shop', label: '线上超市', page: 'directory', params: { module: 'shop' } },
  { id: 'medical', label: '医疗医药', page: 'directory', params: { module: 'medical' } },
  { id: 'travel', label: '旅游出行', page: 'travel' },
  { id: 'logistics', label: '宠物物流', page: 'travel-list', params: { category: 'places', channel: 'logistics' } },
  { id: 'activities', label: '活动交友', page: 'activities' },
  { id: 'feed', label: '种草科普', page: 'feed' },
  { id: 'performances', label: '演出比赛', page: 'performances' },
  { id: 'education', label: '升学教育', page: 'education' },
  { id: 'charity', label: '公益慈善', page: 'charity' },
  { id: 'immortality', label: '数字永生', page: 'stories' },
  { id: 'care', label: '临终关怀', page: 'immortality' },
  { id: 'jobs', label: '求职招聘', page: 'jobs' },
  { id: 'franchise', label: '招商加盟', page: 'partner', params: { type: 'franchise' } },
  { id: 'creator', label: '达人入驻', page: 'partner', params: { type: 'creator' } },
]

export const homeRoutePresets = [
  { id: '', label: '不跳转（仅展示）', summary: '仅展示海报或公告内容，点击不跳转页面', page: '' },
  { id: 'services', label: '养护服务', summary: '附近宠物门店洗护、美容修剪、寄养等团购服务列表', page: 'services' },
  { id: 'shop', label: '线上超市', summary: '宠物主粮、零食、玩具与日常用品线上商城', page: 'directory', params: { module: 'shop' } },
  { id: 'medical', label: '医疗医药', summary: '合作宠物医院、疫苗驱虫、体检及医疗服务', page: 'directory', params: { module: 'medical' } },
  { id: 'travel', label: '旅游出行', summary: '宠物友好酒店入住、带宠出游组队与出行服务', page: 'travel' },
  { id: 'logistics', label: '宠物物流', summary: '活体宠物城际托运专线查询与预订', page: 'travel-list', params: { category: 'places', channel: 'logistics' } },
  { id: 'activities', label: '活动交友', summary: '同城线下宠物活动报名、宠友拼玩与交友社群', page: 'activities' },
  { id: 'feed', label: '种草科普', summary: '宠友图文/视频动态、好物种草与养宠科普内容流', page: 'feed' },
  { id: 'performances', label: '演出比赛', summary: '宠物走秀、专业赛事、表演与主题展览购票报名', page: 'performances' },
  { id: 'education', label: '升学教育', summary: '宠物升学三阶段课程、主人培训考证与训练打卡', page: 'education' },
  { id: 'charity', label: '公益慈善', summary: '流浪动物救助、领养申请、公益捐赠与志愿者招募', page: 'charity' },
  { id: 'immortality', label: '数字永生', summary: '宠物成长故事、数字记忆空间与互动内容', page: 'stories' },
  { id: 'care', label: '临终关怀', summary: '宠物温暖告别、善终关怀与纪念衍生服务', page: 'immortality' },
  { id: 'jobs', label: '求职招聘', summary: '宠物门店、医院与培训机构的行业岗位招聘', page: 'jobs' },
  { id: 'host', label: '主理人入驻', summary: '星级/白金/钻石主理人礼包详情与购物专属折扣权益', page: 'partner', params: { type: 'host' } },
  { id: 'franchise', label: '招商加盟', summary: '城市合伙人与品牌门店招商加盟提交页', page: 'partner', params: { type: 'franchise' } },
  { id: 'creator', label: '达人入驻', summary: '小红书/抖音等宠物博主与内容达人合作入驻页', page: 'partner', params: { type: 'creator' } },
  { id: 'checkin', label: '每日签到与积分兑换', summary: '悬浮小猫签到领积分及积分商城兑换商品页', page: 'points' },
]

export const homeBlocks = {
  banners: '活动海报轮播',
  directory: '全部服务',
  offers: '特惠和爆款轮播',
  partner: '主理人入驻',
}

export function defaultHomeLayout() {
  return {
    blocks: Object.keys(homeBlocks).map((id) => ({ id, enabled: true })),
    entries: homeEntries.map(({ id, label }) => ({ id, label, enabled: true })),
    lanes: {
      deal: { enabled: true, autoplay: true, interval: 3600 },
      hot: { enabled: true, autoplay: true, interval: 4200 },
    },
    banners: [],
    announcement: { enabled: false, text: '', routeId: '' },
  }
}

export function normalizeHomeLayout(raw) {
  const base = defaultHomeLayout()
  if (!raw || typeof raw !== 'object') return base
  const rawBlocks = Array.isArray(raw.blocks) ? raw.blocks : []
  const seenBlocks = new Set()
  const blocks = []
  for (const b of rawBlocks) {
    if (b && typeof b.id === 'string' && Object.hasOwn(homeBlocks, b.id) && !seenBlocks.has(b.id)) {
      seenBlocks.add(b.id)
      blocks.push({ id: b.id, enabled: Boolean(b.enabled) })
    }
  }
  for (const id of Object.keys(homeBlocks)) {
    if (!seenBlocks.has(id)) blocks.unshift({ id, enabled: true })
  }
  const rawEntries = Array.isArray(raw.entries) ? raw.entries : base.entries
  const lanes = raw.lanes && typeof raw.lanes === 'object' ? raw.lanes : base.lanes
  const banners = Array.isArray(raw.banners) ? raw.banners : []
  const announcement =
    raw.announcement && typeof raw.announcement === 'object'
      ? {
          enabled: Boolean(raw.announcement.enabled),
          text: String(raw.announcement.text || ''),
          routeId: String(raw.announcement.routeId || ''),
        }
      : base.announcement
  return { blocks, entries: rawEntries, lanes, banners, announcement }
}
