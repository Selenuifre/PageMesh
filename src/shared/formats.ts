import type { PageFormat } from './types'

/** 窗格、内容页与页面列表共用的格式缩写。 */
export const FORMAT_MARK: Record<PageFormat, string> = {
  markdown: 'MD',
  image: 'IMG',
  video: 'VID',
  docx: 'DOC',
  pptx: 'PPT',
  pdf: 'PDF',
  chat: 'AI',
  mindmap: 'MAP',
  overview: 'OV',
  web: 'WEB',
  embed: 'EMB'
}

export const EDITABLE_FORMATS = ['markdown', 'mindmap', 'chat'] as const
export type EditableFormat = (typeof EDITABLE_FORMATS)[number]

export const EDITABLE_FORMAT_NAMES: Record<EditableFormat, string> = {
  markdown: 'Markdown', mindmap: '思维导图', chat: 'AI 对话'
}

export interface ChangeFormatInput {
  facetId: string
  format: EditableFormat
  mode: 'empty' | 'clear' | 'append'
}
