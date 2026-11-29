import type { CreateExcerptInput, ExcerptResult } from './types'
import type { MindMap } from './mindmap'
import type { AiOperationReceipt, AiOperationResult } from './ai-operation'

export const AI_PROVIDER_KINDS = ['openai', 'anthropic', 'gemini', 'deepseek', 'kimi'] as const
export type AiProviderKind = (typeof AI_PROVIDER_KINDS)[number]

export const AI_PROVIDERS: Record<AiProviderKind, { label: string; baseUrl: string; defaultModel: string }> = {
  openai: { label: 'OpenAI 兼容', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-5-mini' },
  anthropic: { label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-sonnet-4-6' },
  gemini: { label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-3.6-flash' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', defaultModel: 'deepseek-flash' },
  kimi: { label: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', defaultModel: 'kimi-k3.1-pro' }
}

export interface AiProviderOptions {
  webSearch?: boolean
  deepThinking?: boolean
}

export type AiProviderOptionsInput = AiProviderOptions & { id: string }

export type AiAnnotationOptions = Required<AiProviderOptions>
export const DEFAULT_AI_ANNOTATION_OPTIONS: AiAnnotationOptions = { webSearch: false, deepThinking: false }

export interface AiProvider extends AiProviderOptions {
  id: string
  kind: AiProviderKind
  name: string
  baseUrl: string
  model: string
  hasKey: boolean
}

export type AiProviderInput = Omit<AiProvider, 'id' | 'hasKey'> & { id?: string; key?: string }

export interface AiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  contextNames?: string[]
  model?: string
  operationRequest?: boolean
  operation?: AiOperationReceipt
}

export interface AiChat {
  messages: AiMessage[]
  providerId: string | null
  requestId: string | null
  draft: string
}

export type AiJob =
  | { kind: 'test' }
  | { kind: 'chat'; facetId: string; message: string; contextPageIds: string[] }
  | { kind: 'operation'; facetId: string; message: string; contextPageIds: string[] }
  | { kind: 'regenerate'; facetId: string }
  | { kind: 'annotation'; excerpt: CreateExcerptInput; prompt?: string }
  | { kind: 'regenerate-annotation'; facetId: string; excerptId: string; prompt?: string }
  | { kind: 'mindmap'; facetId: string }

export interface AiRunInput {
  id: string
  providerId: string
  job: AiJob
}

export interface AiMindMapLayout {
  arrangement: MindMap['arrangement']
  direction: 'RIGHT' | 'DOWN'
  order: string[]
}

export type AiRunResult =
  | { kind: 'test' }
  | { kind: 'chat'; chat: AiChat }
  | { kind: 'operation'; chat: AiChat; result: AiOperationResult }
  | { kind: 'annotation'; result: ExcerptResult }
  | { kind: 'mindmap'; layout: AiMindMapLayout }

export type AiStreamEvent =
  | { id: string; type: 'delta'; text: string; offset: number }
  | { id: string; type: 'excerpt'; result: ExcerptResult }
  | { id: string; type: 'reference'; pages: string[] }
  | { id: string; type: 'settled'; facetId?: string }

export interface AiSaveChatInput {
  facetId: string
  messageId: string
}

export const AI_LIMITS = {
  message: 20_000,
  contextPages: 6,
  contextChars: 24_000,
  output: 200_000,
  mindMapNodes: 100,
  mindMapEdges: 500
}

export function validateAiMindMapLayout(raw: unknown, ids: string[]): AiMindMapLayout {
  const value = raw as Partial<AiMindMapLayout> | null
  if (!value || (value.arrangement !== 'tree' && value.arrangement !== 'radial')
    || (value.direction !== 'RIGHT' && value.direction !== 'DOWN')
    || !Array.isArray(value.order) || value.order.length !== ids.length) {
    throw new Error('模型未返回有效的导图布局')
  }
  const remaining = new Set(ids)
  for (const id of value.order) {
    if (!remaining.delete(id)) throw new Error('模型未返回有效的导图布局')
  }
  return { arrangement: value.arrangement, direction: value.direction, order: value.order }
}
