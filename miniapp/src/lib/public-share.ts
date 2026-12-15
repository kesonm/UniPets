import { onHide, onShow } from '@dcloudio/uni-app'
import { watch, type ComputedRef } from 'vue'
import { pagePath } from './routes'

type PublicParams = Partial<
  Record<
    'id' | 'module' | 'category' | 'stage' | 'track' | 'tab' | 'section' | 'type' | 'placement' | 'channel' | 'creator' | 'panel',
    string
  >
>
type PublicCard = { title: string; params?: PublicParams; imageUrl?: string }
const menus: UniNamespace.ShowShareMenuOptions['menus'] = ['shareAppMessage', 'shareTimeline']
type ShareOptions = { visible?: () => boolean; timeline?: ComputedRef<boolean> | (() => boolean) }

export function publicShare(page: string, content: () => PublicCard, options: ShareOptions = {}) {
  const visible = options.visible ?? (() => true)
  const timelineVisible = () =>
    visible() &&
    (options.timeline === undefined
      ? true
      : typeof options.timeline === 'function'
        ? options.timeline()
        : Boolean(options.timeline.value))
  let active = false
  function updateMenu() {
    if (!active) return
    if (!visible()) uni.hideShareMenu({ hideShareItems: [], menus })
    else if (timelineVisible()) uni.showShareMenu({ menus })
    else {
      uni.hideShareMenu({ hideShareItems: [], menus: ['shareTimeline'] })
      uni.showShareMenu({ menus: ['shareAppMessage'] })
    }
  }
  onShow(() => {
    active = true
    updateMenu()
  })
  onHide(() => {
    active = false
  })
  watch([visible, timelineVisible], updateMenu)

  function card(enabled: boolean) {
    const { title, params, imageUrl } = enabled ? content() : { title: '拼宠宠', params: undefined, imageUrl: undefined }
    const query = Object.entries(params ?? {})
      .filter(([, value]) => value)
      .map(([key, value]) => key + '=' + encodeURIComponent(value!))
      .join('&')
    return { title, query, imageUrl: imageUrl || '/static/brand-mark.png' }
  }
  function friend() {
    const { title, query, imageUrl } = card(visible())
    return { title, imageUrl, path: pagePath(visible() ? page : 'home') + (query ? '?' + query : '') }
  }
  return { timeline: () => card(timelineVisible()), friend }
}
