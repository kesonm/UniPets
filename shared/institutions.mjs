export const qualifications = {
  petStore: {
    label: '宠物零售',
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
  petLogistics: {
    label: '宠物物流',
    icon: 'channel-logistics',
    section: '活体托运线路、资质与服务范围',
    reference: '道路运输经营许可证或营业执照编号',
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
export const activityPublisherTypes = new Set(['petStore', 'serviceAgency', 'petSchool', 'training', 'rescue', 'charity'])
export function isQualification(type) {
  return Object.prototype.hasOwnProperty.call(qualifications, type)
}
export function isClinical(type) {
  return type === 'petHospital' || type === 'petClinic'
}
export const institutionTypes = Object.fromEntries(qualificationIds.map((id) => [id, qualifications[id].label]))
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
  projectNews: { label: '项目进展公示', module: 'charity', category: 'disclosure', kind: 'article' },
  donation: { label: '物资捐赠', module: 'charity', category: 'donation', kind: 'enrollment' },
  petition: { label: '公益请愿', module: 'charity', category: 'petition', kind: 'enrollment' },
  recruitment: { label: '志愿者招募', module: 'charity', category: 'volunteers', kind: 'enrollment' },
  ambassador: { label: '公益达人', module: 'charity', category: 'ambassadors', kind: 'article' },
  charityBundle: { label: '公益套餐', module: 'charity', category: 'bundles', kind: 'enrollment' },
  hotel: { label: '带宠酒店入住', module: 'travel', category: 'hotels', kind: 'article', pet: true },
  admission: { label: '招生信息', module: 'education', category: 'training', kind: 'article' },
  classNotice: { label: '开班信息', module: 'education', category: 'vocational', kind: 'article' },
  goods: { label: '门店商品', module: 'shop', category: 'food', kind: 'product' },
  place: { label: '宠物专线', module: 'travel', category: 'places', kind: 'article' },
  outing: { label: '带宠出游活动', module: 'travel', category: 'packages', kind: 'enrollment', pet: true },
  guide: { label: '带宠攻略', module: 'travel', category: 'guides', kind: 'article' },
  farewell: { label: '告别仪式', module: 'immortality', category: 'farewell', kind: 'article' },
  storage: { label: '骨灰存放', module: 'immortality', category: 'ashes-storage', kind: 'article' },
  blessing: { label: '寺庙祈福', module: 'immortality', category: 'temple-blessing', kind: 'article' },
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
  serviceAgency: ['hotel', 'outing', 'guide', 'farewell', 'storage', 'blessing'],
  petLogistics: ['place'],
  petHospital: ['clinic', 'specialty', 'senior', 'hospice'],
  petClinic: ['clinic', 'sessions', 'senior'],
  petSchool: ['petClass', 'admission'],
  training: ['ownerClass', 'careerClass', 'classNotice'],
  rescue: ['adoption', 'volunteer', 'rescueNews', 'recruitment', 'donation', 'ambassador'],
  charity: ['project', 'volunteer', 'projectNews', 'donation', 'petition', 'recruitment', 'ambassador', 'charityBundle'],
}

export const adoptionStatuses = { open: '待领养', matching: '对接中', adopted: '已领养' }
