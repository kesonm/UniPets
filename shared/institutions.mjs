export const institutionTypes = {
  merchant: '门店与服务机构',
  hospital: '动物医院 / 诊所',
  rescue: '救助团队',
  charity: '慈善组织',
  school: '宠物学校 / 培训机构',
}
export const applicationStatuses = {
  pending: '待审核',
  approved: '已认证',
  rejected: '已驳回',
  revoked: '已撤销',
  withdrawn: '已撤回',
}

// These are publishing templates. The server derives the destination and participation rules.
export const institutionContent = {
  goods: { label: '门店商品', module: 'shop', category: 'food', kind: 'product' },
  place: { label: '宠物友好地点', module: 'travel', category: 'places', kind: 'article' },
  outing: { label: '带宠出游活动', module: 'travel', category: 'packages', kind: 'enrollment', pet: true },
  guide: { label: '带宠攻略', module: 'travel', category: 'guides', kind: 'article' },
  farewell: { label: '告别仪式', module: 'immortality', category: 'farewell', kind: 'article' },
  storage: { label: '骨灰存放', module: 'immortality', category: 'ashes-storage', kind: 'article' },
  hospice: { label: '临终关怀', module: 'immortality', category: 'care', kind: 'article' },
  clinic: { label: '诊疗服务', module: 'medical', category: 'hospital', kind: 'article' },
  senior: { label: '老年照护', module: 'medical', category: 'senior', kind: 'article' },
  adoption: { label: '同城领养', module: 'charity', category: 'adoption', kind: 'article' },
  volunteer: { label: '公益活动', module: 'charity', category: 'activity', kind: 'enrollment' },
  rescueNews: { label: '救助进展', module: 'charity', category: 'rescue', kind: 'article' },
  petClass: { label: '宠物训练课', module: 'education', category: 'training', kind: 'enrollment', pet: true },
  ownerClass: { label: '主人课堂', module: 'education', category: 'online', kind: 'enrollment' },
  careerClass: { label: '职业培训', module: 'education', category: 'vocational', kind: 'enrollment' },
}
export const institutionPermissions = {
  merchant: ['place', 'outing', 'guide', 'farewell', 'storage', 'goods'],
  hospital: ['clinic', 'senior', 'hospice'],
  rescue: ['adoption', 'volunteer', 'rescueNews'],
  charity: ['adoption', 'volunteer', 'rescueNews'],
  school: ['petClass', 'ownerClass', 'careerClass'],
}
