import type { StoreChannel } from '../../../shared/storefront.mjs'
import type { ContentType } from '../../../shared/institutions.mjs'

export const channelIcons: Record<StoreChannel, string> = {
  content: 'channel-feed',
  services: 'channel-services', goods: 'channel-shop', medical: 'channel-medical',
  travel: 'channel-travel', logistics: 'channel-logistics', charity: 'channel-charity', education: 'channel-education',
  immortality: 'channel-immortality', activity: 'channel-activities', jobs: 'channel-jobs',
}

export type ChannelPostType = ContentType | 'petTask' | 'ownerTask'

export const publicationChannels = {
  charity: {
    button: '发布公益帖',
    types: [
      { id: 'adoption', description: '为待领养的宠物寻找新家' },
      { id: 'volunteer', description: '招募志愿者并开放活动报名' },
      { id: 'rescueNews', description: '记录救助经过和宠物近况' },
      { id: 'project', description: '介绍公益项目和参与方式' },
      { id: 'donation', description: '公布所需物资和捐赠联系渠道' },
      { id: 'petition', description: '征集公益倡议支持者' },
      { id: 'recruitment', description: '开放志愿者招募报名' },
      { id: 'ambassador', description: '介绍公益达人及其公益行动' },
      { id: 'charityBundle', description: '发布可报名领取的公益套餐' },
      { id: 'projectNews', description: '公示项目进度和物资使用情况' },
    ],
  },
  shop: {
    button: '发布商品',
    types: [{ id: 'goods', description: '上传商品图片，填写规格、价格和库存' }],
  },
  medical: {
    button: '发布医疗项目',
    types: [
      { id: 'clinic', description: '介绍本机构提供的诊疗项目' },
      { id: 'sessions', description: '公布诊所接诊时段与安排' },
      { id: 'specialty', description: '公布医院专科门诊与出诊安排' },
      { id: 'senior', description: '介绍老年宠物的照护项目' },
    ],
  },
  travel: {
    button: '发布出行帖',
    types: [
      { id: 'place', description: '发布宠物托运线路和起讫城市' },
      { id: 'outing', description: '安排带宠出游并开放报名' },
      { id: 'guide', description: '分享路线、行前准备和出行经验' },
      { id: 'hotel', description: '发布可携宠入住的房型、地址与入住条件' },
    ],
  },
  logistics: {
    button: '发布物流专线',
    types: [
      { id: 'place', description: '发布宠物托运线路和起讫城市' },
    ],
  },
  education: {
    button: '发布教学内容',
    types: [
      { id: 'petClass', description: '开设面向宠物的训练课程' },
      { id: 'admission', description: '公布宠物学校的招生条件和安排' },
      { id: 'ownerClass', description: '开设面向宠主的养宠课程' },
      { id: 'careerClass', description: '发布面向从业者的技能培训' },
      { id: 'classNotice', description: '公布培训班期和报名信息' },
      { id: 'petTask', description: '设置宠物训练步骤、结业徽章和证书' },
      { id: 'ownerTask', description: '设置分步打卡、结业徽章和证书' },
    ],
  },
} as const satisfies Record<string, { button: string; types: readonly { id: ChannelPostType; description: string }[] }>

export type PublicationChannel = keyof typeof publicationChannels

export function isPublicationChannel(channel: string): channel is PublicationChannel {
  return Object.prototype.hasOwnProperty.call(publicationChannels, channel)
}
