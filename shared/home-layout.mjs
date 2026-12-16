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

export const homeBlocks = {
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
  }
}
