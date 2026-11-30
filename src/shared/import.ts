import type { PageFormat } from './types'

interface ImportFormat {
  format: PageFormat
  mime: string
  /** 文本类文件直接读入正文，其余进入资产库。 */
  text?: boolean
}

const FORMATS: Record<string, ImportFormat> = {
  md: { format: 'markdown', mime: 'text/markdown', text: true },
  markdown: { format: 'markdown', mime: 'text/markdown', text: true },
  mdown: { format: 'markdown', mime: 'text/markdown', text: true },
  txt: { format: 'markdown', mime: 'text/plain', text: true },
  png: { format: 'image', mime: 'image/png' },
  jpg: { format: 'image', mime: 'image/jpeg' },
  jpeg: { format: 'image', mime: 'image/jpeg' },
  webp: { format: 'image', mime: 'image/webp' },
  gif: { format: 'image', mime: 'image/gif' },
  avif: { format: 'image', mime: 'image/avif' },
  bmp: { format: 'image', mime: 'image/bmp' },
  mp4: { format: 'video', mime: 'video/mp4' },
  webm: { format: 'video', mime: 'video/webm' },
  mov: { format: 'video', mime: 'video/quicktime' },
  m4v: { format: 'video', mime: 'video/x-m4v' },
  ogv: { format: 'video', mime: 'video/ogg' },
  pdf: { format: 'pdf', mime: 'application/pdf' },
  docx: { format: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  ppt: { format: 'pptx', mime: 'application/vnd.ms-powerpoint' },
  pptx: { format: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }
}

export const IMPORT_EXTENSIONS = Object.keys(FORMATS)

export const IMPORT_FILTERS = [
  { name: '文档与媒体', extensions: IMPORT_EXTENSIONS },
  { name: 'PDF', extensions: ['pdf'] },
  { name: 'Word', extensions: ['docx'] },
  { name: 'PowerPoint', extensions: ['ppt', 'pptx'] },
  { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'] },
  { name: '视频', extensions: ['mp4', 'webm', 'mov', 'm4v', 'ogv'] },
  { name: 'Markdown / 文本', extensions: ['md', 'markdown', 'mdown', 'txt'] }
]

export function extensionOf(filename: string): string {
  const match = /\.([^.\\/]+)$/.exec(filename)
  return match ? match[1]!.toLowerCase() : ''
}

export function detectImportFormat(
  filename: string
): { format: PageFormat; mime: string; ext: string; text: boolean } | null {
  const ext = extensionOf(filename)
  const found = FORMATS[ext]
  if (!found) return null
  return { format: found.format, mime: found.mime, ext, text: Boolean(found.text) }
}

/** 文件名去掉扩展名后作为页面名。 */
export function pageNameFromFile(filename: string): string {
  const base = filename.replace(/^.*[\\/]/, '')
  const dot = base.lastIndexOf('.')
  const withoutExt = dot > 0 ? base.slice(0, dot) : base
  return withoutExt.trim() || '未命名'
}

/** 从视频链接的路径推断页面名。 */
export function urlVideoName(raw: string): string {
  try {
    const parsed = new URL(raw)
    const last = parsed.pathname.split('/').filter(Boolean).pop() ?? ''
    const decoded = decodeURIComponent(last)
    const dot = decoded.lastIndexOf('.')
    const base = dot > 0 ? decoded.slice(0, dot) : decoded
    return base.trim() || '网络视频'
  } catch {
    return '网络视频'
  }
}
