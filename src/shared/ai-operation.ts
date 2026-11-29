export const AI_OPERATION_PERMISSIONS = ['read', 'confirm', 'auto'] as const
export type AiOperationPermission = (typeof AI_OPERATION_PERMISSIONS)[number]

export const AI_OPERATION_PERMISSION_OPTIONS: Record<AiOperationPermission, { label: string; description: string }> = {
  read: { label: '仅查看', description: '查找、查看和打开当前笔记本中的页面。' },
  confirm: { label: '写入前确认', description: '直接查看页面，所有写入都先预览并确认。' },
  auto: { label: '自动执行', description: '直接执行校验通过的操作。改写正文和删除页面仍需确认。' }
}

export interface AiOperationLink {
  pageId: string
  name: string
  facetId?: string
}

export interface AiOperationItem {
  label: string
  detail?: string
  links?: AiOperationLink[]
  ambiguousName?: string
  preview?: { format: 'markdown' | 'mindmap' | 'text'; text: string }
}

export interface AiOperationReceipt {
  id: string
  status: 'completed' | 'pending' | 'applied' | 'discarded' | 'undone'
  items: AiOperationItem[]
  canUndo?: boolean
}

export interface AiOperationResult {
  receipt: AiOperationReceipt
  open?: AiOperationLink
}
