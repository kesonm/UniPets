export const qualifications = {
  petStore: {
    label: '宠物门店',
    icon: 'entry-shop',
    section: '商品分类与营业时间',
    reference: '统一社会信用代码',
    site: true,
  },
  serviceAgency: {
    label: '服务机构',
    icon: 'entry-services',
    section: '服务项目、价目与上门范围',
    reference: '经营或合作证明编号',
    site: true,
  },
  petHospital: {
    label: '宠物医院',
    icon: 'entry-medical',
    section: '科室、接诊时间与就诊方式',
    reference: '动物诊疗许可证编号',
    site: true,
  },
  petClinic: {
    label: '宠物诊所',
    icon: 'entry-medical',
    section: '诊疗范围与接诊时段',
    reference: '动物诊疗许可证编号',
    site: true,
  },
  rescue: {
    label: '救助团队',
    icon: 'entry-friends',
    section: '领养条件与救助地区',
    reference: '登记或合作机构编号',
    site: false,
  },
  charity: {
    label: '慈善组织',
    icon: 'entry-charity',
    section: '公益项目与参与方式',
    reference: '慈善组织登记编号',
    site: false,
  },
  petSchool: {
    label: '宠物学校',
    icon: 'entry-education',
    section: '招生对象、训练课程与校区',
    reference: '登记或办学证照编号',
    site: false,
  },
  training: {
    label: '培训机构',
    icon: 'entry-education',
    section: '讲师、班期与报名方式',
    reference: '登记或培训证明编号',
    site: false,
  },
}
export const qualificationIds = Object.keys(qualifications)
export const legacySplits = {
  merchant: ['petStore', 'serviceAgency'],
  hospital: ['petHospital', 'petClinic'],
  school: ['petSchool', 'training'],
}
export function isQualification(type) {
  return Object.prototype.hasOwnProperty.call(qualifications, type)
}
export function isClinical(type) {
  return ['hospital', 'petHospital', 'petClinic'].includes(type)
}
export const institutionTypes = {
  ...Object.fromEntries(Object.entries(qualifications).map(([key, value]) => [key, value.label])),
  merchant: '门店与服务机构（旧类）',
  hospital: '医院与诊所（旧类）',
  school: '学校与培训机构（旧类）',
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
  specialty: { label: '专科门诊安排', module: 'medical', category: 'hospital', kind: 'article' },
  sessions: { label: '接诊安排', module: 'medical', category: 'consultation', kind: 'article' },
  project: { label: '公益项目', module: 'charity', category: 'activity', kind: 'article' },
  projectNews: { label: '项目进展公示', module: 'charity', category: 'rescue', kind: 'article' },
  admission: { label: '招生信息', module: 'education', category: 'training', kind: 'article' },
  classNotice: { label: '开班信息', module: 'education', category: 'vocational', kind: 'article' },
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
  petStore: ['goods'],
  serviceAgency: ['place', 'outing', 'guide', 'farewell', 'storage'],
  petHospital: ['clinic', 'specialty', 'senior', 'hospice'],
  petClinic: ['clinic', 'sessions', 'senior'],
  petSchool: ['petClass', 'admission'],
  training: ['ownerClass', 'careerClass', 'classNotice'],
  merchant: ['place', 'outing', 'guide', 'farewell', 'storage', 'goods'],
  hospital: ['clinic', 'senior', 'hospice'],
  rescue: ['adoption', 'volunteer', 'rescueNews'],
  charity: ['project', 'volunteer', 'projectNews'],
  school: ['petClass', 'ownerClass', 'careerClass'],
}
