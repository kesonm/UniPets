import { readPhoto } from '../../lib/photo'

function takePhoto(camera: UniNamespace.CameraContext) {
  return new Promise<string>((resolve, reject) => {
    const fail = () => reject(new Error('拍摄未完成，请确认相机未被占用后重试'))
    const timer = setTimeout(fail, 10000)
    camera.takePhoto({
      quality: 'high',
      success: photo => resolve(photo.tempImagePath),
      fail,
      complete: () => clearTimeout(timer),
    })
  })
}

// Match the server's longest edge, retaining the original when it already fits.
function scalePhoto(src: string) {
  return new Promise<string>((resolve, reject) => {
    const fail = () => reject(new Error('照片处理失败，请重新扫描'))
    uni.getImageInfo({
      src,
      success({ width, height }) {
        if (Math.max(width, height) <= 1600) return resolve(src)
        uni.compressImage({
          src,
          quality: 96,
          ...(width > height ? { compressedWidth: 1600 } : { compressedHeight: 1600 }),
          success: file => resolve(file.tempFilePath),
          fail,
        })
      },
      fail,
    })
  })
}

export async function captureFrame(camera: UniNamespace.CameraContext) {
  const src = await takePhoto(camera)
  return readPhoto(await scalePhoto(src))
}
