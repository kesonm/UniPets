<script setup lang="ts">
import { onHide, onLaunch, onShow } from '@dcloudio/uni-app'
import { restoreSession } from './lib/client'
import { startCompanion, stopCompanion } from './lib/companion'
import { syncDeskPet } from './lib/desk-pet'

function checkForUpdate() {
  if (typeof uni.getUpdateManager !== 'function') return
  const manager = uni.getUpdateManager()
  manager.onUpdateReady(() => {
    uni.showModal({
      title: '发现新版本',
      content: '新版本已下载完成，点击确定重启以应用更新。',
      showCancel: false,
      confirmText: '立即更新',
      success: () => {
        manager.applyUpdate()
      },
    })
  })
  manager.onUpdateFailed(() => {
    uni.showModal({
      title: '更新提示',
      content: '新版本下载失败，请关闭并从最近使用列表移除小程序后重新打开。',
      showCancel: false,
      confirmText: '知道了',
    })
  })
}

onLaunch(() => {
  checkForUpdate()
  void restoreSession().then(() => syncDeskPet())
})
onShow(() => {
  startCompanion()
})
onHide(() => {
  stopCompanion()
})
</script>
<style>
@import './style.css';
</style>
