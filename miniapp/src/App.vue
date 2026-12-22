<script setup lang="ts">
import { onHide, onLaunch, onPageNotFound, onShow } from '@dcloudio/uni-app'
import { restoreSession } from './lib/client'
import { startCompanion, stopCompanion } from './lib/companion'
import { suspendDeskPet, syncDeskPet } from './lib/desk-pet'
import { legacyPageUrl } from './lib/routes'

let foreground = false
let pendingUpdate: (() => void) | undefined

function onHome() {
  const pages = getCurrentPages()
  return foreground && pages.length === 1 && pages[0].route === 'pages/home/index'
}

function offerUpdate() {
  if (!pendingUpdate || !onHome()) return
  const apply = pendingUpdate
  pendingUpdate = undefined
  uni.showModal({
    title: '发现新版本',
    content: '新版本已就绪。现在重启小程序，或稍后再更新。',
    showCancel: true,
    cancelText: '稍后更新',
    confirmText: '立即更新',
    success: ({ confirm }) => {
      if (confirm && onHome()) apply()
    },
  })
}

function checkForUpdate() {
  if (typeof uni.getUpdateManager !== 'function') return
  const manager = uni.getUpdateManager()
  manager.onUpdateReady(() => {
    pendingUpdate = () => manager.applyUpdate()
    offerUpdate()
  })
  manager.onUpdateFailed(() => {
    if (onHome()) uni.showToast({ title: '更新失败，可继续使用当前版本', icon: 'none' })
  })
}

onLaunch(() => {
  checkForUpdate()
  void restoreSession()
  uni.onNetworkStatusChange(({ isConnected }) => {
    if (!isConnected) suspendDeskPet()
    else if (foreground) void syncDeskPet()
  })
})
onShow(() => {
  foreground = true
  void syncDeskPet()
  offerUpdate()
  startCompanion()
})
onHide(() => {
  foreground = false
  suspendDeskPet()
  stopCompanion()
})
onPageNotFound(({ path, query }) => {
  const url = legacyPageUrl(path, query)
  const home = () => uni.switchTab({ url: '/pages/home/index' })
  if (url) uni.redirectTo({ url, fail: home })
  else home()
})
</script>
<style>
@import './style.css';
@import './publish.css';
</style>
