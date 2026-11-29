import type { NativeImage } from 'electron'
import { AppError } from './store'

export function encodeWebScreenshot(image: NativeImage): string {
  if (image.isEmpty()) throw new AppError('WEB_CAPTURE_FAILED', '无法截取网页画面，请等待网页加载后重试。')
  const { width, height } = image.getSize()
  const scale = Math.min(1, 2400 / Math.max(width, height))
  const sized = scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)), quality: 'best' }) : image
  return `data:image/jpeg;base64,${sized.toJPEG(92).toString('base64')}`
}
