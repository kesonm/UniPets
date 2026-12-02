export const postPhotoLimitMb = 2

export async function choosePhoto(sourceType: ('album'|'camera')[] = ['album', 'camera']): Promise<string | null> {
  const chosen = await choosePhotoPath(sourceType)
  return chosen ? readPhoto(chosen) : null
}

export function choosePhotoPath(sourceType: ('album'|'camera')[] = ['album', 'camera'], limitMb = 8): Promise<string | null> {
  return new Promise((resolve, reject) =>
    uni.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType,
      success: (r) => {
        const file = Array.isArray(r.tempFiles) ? r.tempFiles[0] : r.tempFiles
        if (file && file.size > limitMb * 1024 * 1024) return reject(new Error(`请选择 ${limitMb} MB 以内的照片`))
        resolve(Array.isArray(r.tempFilePaths) ? r.tempFilePaths[0] : r.tempFilePaths)
      },
      fail: (e) =>
        e.errMsg.includes('cancel') ? resolve(null) : reject(new Error(
          sourceType.length === 1 && sourceType[0] === 'camera' ? '无法打开相机，请检查相机权限' : '无法读取照片，请检查相册权限',
        )),
    }),
  )
}

export function choosePhotoPaths(
  count: number,
  sourceType: ('album' | 'camera')[] = ['album', 'camera'],
  limitMb = 8,
): Promise<string[]> {
  if (count <= 0) return Promise.resolve([])
  return new Promise((resolve, reject) =>
    uni.chooseImage({
      count: Math.min(9, count),
      sizeType: ['compressed'],
      sourceType,
      success: (r) => {
        const files = Array.isArray(r.tempFiles) ? r.tempFiles : r.tempFiles ? [r.tempFiles] : []
        const oversized = files.find(file => file && file.size > limitMb * 1024 * 1024)
        if (oversized) return reject(new Error(`每张照片须在 ${limitMb} MB 以内`))
        const paths = Array.isArray(r.tempFilePaths) ? r.tempFilePaths : r.tempFilePaths ? [r.tempFilePaths] : []
        resolve(paths.slice(0, count))
      },
      fail: (e) =>
        e.errMsg.includes('cancel')
          ? resolve([])
          : reject(new Error('无法读取照片，请检查相册权限')),
    }),
  )
}

export function readPhoto(filePath: string, limitMb = 8): Promise<string> {
  return new Promise((resolve, reject) =>
    uni.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: (r) => {
        const b64 = String(r.data)
        if (b64.length > 4 * Math.ceil((limitMb * 1024 * 1024) / 3)) {
          return reject(new Error(`请选择 ${limitMb} MB 以内的照片`))
        }
        const mime = b64.startsWith('/9j/')
          ? 'jpeg'
          : b64.startsWith('iVBOR')
            ? 'png'
            : b64.startsWith('UklGR')
              ? 'webp'
              : ''
        if (!mime) return reject(new Error('请选择 JPG、PNG 或 WebP 照片'))
        resolve('data:image/' + mime + ';base64,' + b64)
      },
      fail: () => reject(new Error('无法读取所选照片')),
    }),
  )
}
