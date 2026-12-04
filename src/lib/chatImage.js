const CHAT_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
export const MAX_CHAT_IMAGE_SIZE = 5 * 1024 * 1024
const MAX_CHAT_IMAGE_EDGE = 1600
const SKIP_COMPRESSION_SIZE = 1024 * 1024

/**
 * 校验并压缩聊天图片：长边超过 1600 或大于 1 MB 时转为 WebP
 * @returns {Promise<{ blob: Blob, width: number, height: number }>}
 */
export async function prepareChatImage(file) {
  if (!(file instanceof Blob) || !CHAT_IMAGE_TYPES.has(file.type)) throw new Error('请选择 JPEG、PNG 或 WebP 图片')
  if (file.size > MAX_CHAT_IMAGE_SIZE) throw new Error('图片不能超过 5 MB')

  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  const scale = Math.min(1, MAX_CHAT_IMAGE_EDGE / Math.max(width, height))
  if (scale === 1 && file.size <= SKIP_COMPRESSION_SIZE) {
    bitmap.close()
    return { blob: file, width, height }
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const compressed = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82))
  if (!compressed) throw new Error('图片压缩失败')
  if (compressed.size < file.size) return { blob: compressed, width: canvas.width, height: canvas.height }
  return { blob: file, width, height }
}

export function imageExtension(mimeType) {
  if (mimeType === 'image/png') return 'png'
  if (mimeType === 'image/webp') return 'webp'
  return 'jpg'
}
