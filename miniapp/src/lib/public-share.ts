import { onHide, onShow } from '@dcloudio/uni-app'
import { watch, type ComputedRef } from 'vue'

type PublicParams = Partial<Record<'id'|'module'|'category'|'stage'|'track'|'tab'|'section'|'type'|'placement', string>>
type PublicCard = {title:string; params?:PublicParams}
const menus: UniNamespace.ShowShareMenuOptions['menus'] = ['shareAppMessage','shareTimeline']
type ShareOptions = { visible?: () => boolean; timeline?: ComputedRef<boolean> }

export function publicShare(page: string, content: () => PublicCard, options: ShareOptions = {}) {
  const visible = options.visible ?? (() => true)
  const timelineVisible = () => visible() && Boolean(options.timeline?.value)
  let active = false
  function updateMenu() {
    if (!active) return
    if (!visible()) uni.hideShareMenu({hideShareItems:[], menus})
    else if (timelineVisible()) uni.showShareMenu({menus})
    else {
      uni.hideShareMenu({hideShareItems:[], menus:['shareTimeline']})
      uni.showShareMenu({menus:['shareAppMessage']})
    }
  }
  onShow(() => { active = true; updateMenu() })
  onHide(() => { active = false })
  watch([visible, timelineVisible], updateMenu)

  function card(enabled: boolean) {
    const { title, params } = enabled ? content() : {title:'拼宠宠'}
    const query = Object.entries(params ?? {}).filter(([,value]) => value)
      .map(([key,value]) => key+'='+encodeURIComponent(value)).join('&')
    // 固定公开封面，避免微信截入报名表、聊天、定位或个人资料。
    return {title, query, imageUrl:'/static/brand-mark.png'}
  }
  function friend() {
    const {title,query,imageUrl} = card(visible())
    return {title,imageUrl,path:'/pages/'+(visible() ? page : 'home')+'/index'+(query ? '?'+query : '')}
  }
  return {timeline: () => card(timelineVisible()), friend}
}
