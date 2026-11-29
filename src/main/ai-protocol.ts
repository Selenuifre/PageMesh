import type { AiProvider } from '../shared/ai'
import { AI_LIMITS } from '../shared/ai'
import { formatSearchSources, googleSearchSuggestions, searchSource, type SearchSource } from './ai-sources'
import { AppError } from './store'

export interface ModelTurn {
  role: 'user' | 'assistant'
  content: string
  image?: { mime: string; data: string }
  reasoningContent?: string
}

export interface ModelReply {
  content: string
  reasoningContent?: string
}

export function normalizeAiBaseUrl(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new AppError('AI_URL', '请输入完整的 API 地址')
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new AppError('AI_URL', 'API 地址应使用 HTTPS，本机服务可使用 HTTP')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new AppError('AI_URL', 'API 地址只填写基础路径，密钥请填入独立字段')
  }
  return url.href.replace(/\/+$/, '')
}

type StreamProtocol = AiProvider['kind'] | 'responses'

export function buildModelRequest(
  provider: AiProvider, key: string, turns: ModelTurn[], maxTokens: number, deepThinking = false, webSearch = false
): { url: string; headers: Headers; body: Record<string, unknown>; protocol: StreamProtocol } {
  const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'text/event-stream' })
  const { model, baseUrl } = provider
  if (provider.kind === 'openai' && webSearch) {
    if (key) headers.set('Authorization', `Bearer ${key}`)
    return {
      url: `${baseUrl}/responses`,
      headers,
      protocol: 'responses',
      body: {
        model,
        stream: true,
        store: false,
        max_output_tokens: maxTokens,
        tools: [{ type: 'web_search' }],
        ...(deepThinking ? { reasoning: { effort: 'high' } } : {}),
        input: turns.map(({ role, content, image }) => ({
          role,
          content: role === 'user' && image
            ? [
                { type: 'input_text', text: content },
                { type: 'input_image', image_url: `data:${image.mime};base64,${image.data}`, detail: 'auto' }
              ]
            : content
        }))
      }
    }
  }
  if (provider.kind === 'anthropic') {
    const adaptive = /^claude-.*-(?:4-[6-9]|[5-9])(?:-|$)/i.test(model)
    headers.set('anthropic-version', '2023-06-01')
    if (key) headers.set('x-api-key', key)
    return {
      url: `${baseUrl}/messages`,
      headers,
      protocol: 'anthropic',
      body: {
        model,
        stream: true,
        max_tokens: deepThinking ? Math.max(maxTokens, 4096) : maxTokens,
        ...(webSearch ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] } : {}),
        ...(deepThinking ? adaptive
          ? { thinking: { type: 'adaptive' }, output_config: { effort: 'high' } }
          : { thinking: { type: 'enabled', budget_tokens: 2048 } }
          : {}),
        messages: turns.map(({ role, content, image }) => ({
          role,
          content: image
            ? [
                { type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data } },
                { type: 'text', text: content }
              ]
            : content
        }))
      }
    }
  }
  if (provider.kind === 'gemini') {
    if (key) headers.set('x-goog-api-key', key)
    return {
      url: `${baseUrl}/models/${encodeURIComponent(model.replace(/^models\//, ''))}:streamGenerateContent?alt=sse`,
      headers,
      protocol: 'gemini',
      body: {
        ...(webSearch ? { tools: [{ googleSearch: {} }] } : {}),
        generationConfig: {
          maxOutputTokens: maxTokens,
          ...(deepThinking ? { thinkingConfig: /gemini-2\.5/i.test(model)
            ? { thinkingBudget: 4096 } : { thinkingLevel: 'HIGH' } } : {})
        },
        contents: turns.map(({ role, content, image }) => ({
          role: role === 'assistant' ? 'model' : 'user',
          parts: [{ text: content }, ...(image ? [{ inlineData: { mimeType: image.mime, data: image.data } }] : [])]
        }))
      }
    }
  }
  const thinking = !deepThinking ? {} : (() => {
    if (provider.kind === 'deepseek') return { thinking: { type: 'enabled' }, reasoning_effort: 'max' }
    if (provider.kind === 'kimi') return /(?:^|\/)kimi-k3/i.test(model)
      ? { reasoning_effort: 'max' } : { thinking: { type: 'enabled' } }
    return { reasoning_effort: 'high' }
  })()
  if (key) headers.set('Authorization', `Bearer ${key}`)
  return {
    url: `${baseUrl}/chat/completions`,
    headers,
    protocol: provider.kind,
    body: {
      model,
      stream: true,
      ...thinking,
      messages: turns.map(({ role, content, image, reasoningContent }) => ({
        role,
        content: image
          ? [
              { type: 'text', text: content },
              { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.data}` } }
            ]
          : content,
        ...(provider.kind === 'kimi' && role === 'assistant' && reasoningContent !== undefined
          ? { reasoning_content: reasoningContent }
          : {})
      }))
    }
  }
}

// Decode whole SSE lines so split CRLF, UTF-8 characters, and multiple data fields survive chunking.
async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let line = ''
  let fields: string[] = []
  let eventLength = 0
  let skipLf = false
  try {
    while (true) {
      const { value, done } = await reader.read()
      const chunk = done ? decoder.decode() + '\n\n' : decoder.decode(value, { stream: true })
      for (const char of chunk) {
        if (char === '\n' && skipLf) {
          skipLf = false
          continue
        }
        skipLf = char === '\r'
        if (char !== '\r' && char !== '\n') {
          line += char
          if (line.length > 1_000_000) throw new AppError('AI_STREAM', '模型返回的数据超出上限')
          continue
        }
        if (!line) {
          if (fields.length) yield fields.join('\n')
          fields = []
          eventLength = 0
        } else if (line.startsWith('data:') || line === 'data') {
          const data = line.slice(5).replace(/^ /, '')
          eventLength += data.length + 1
          if (eventLength > 1_000_000) throw new AppError('AI_STREAM', '模型返回的数据超出上限')
          fields.push(data)
        }
        line = ''
      }
      if (done) break
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

interface StreamChunk {
  type?: string
  error?: unknown
  delta?: string | { type?: string; text?: string; citation?: unknown; stop_reason?: string }
  annotation?: unknown
  item?: ResponsesItem
  response?: { output?: ResponsesItem[] }
  content_block?: { type?: string; text?: string; citations?: unknown[]; content?: unknown; name?: string }
  choices?: { delta?: { content?: string; reasoning_content?: string }; finish_reason?: string | null }[]
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] }
    finishReason?: string
    groundingMetadata?: {
      groundingChunks?: { web?: unknown }[]
      webSearchQueries?: string[]
      searchEntryPoint?: { renderedContent?: string }
    }
  }[]
}

interface ResponsesItem {
  type?: string
  status?: string
  content?: { annotations?: unknown[] }[]
}

export async function consumeModelStream(
  response: Response,
  kind: StreamProtocol,
  onDelta: (text: string) => void,
  { webSearch = false, showSources = false }: { webSearch?: boolean; showSources?: boolean } = {}
): Promise<ModelReply> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    const status = response.status
    const reason =
      status === 401 || status === 403
        ? '请检查密钥和模型权限'
        : status === 429
          ? '请检查额度或稍后重试'
          : status === 404
            ? webSearch ? '请检查 Base URL 和所选模型是否支持联网搜索' : '请检查 API 地址和模型名'
            : webSearch ? '请检查模型和接口是否支持联网搜索，或关闭联网搜索' : '请检查服务商设置或稍后重试'
    throw new AppError('AI_HTTP', `服务商返回 HTTP ${status}，${reason}`)
  }
  if (!response.body) throw new AppError('AI_STREAM', '服务商没有返回数据')
  const chatCompletions = kind !== 'anthropic' && kind !== 'gemini' && kind !== 'responses'
  let output = ''
  let reasoningContent: string | undefined
  let finished = false
  let searched = false
  let searchFailed = false
  const sources = new Map<string, SearchSource>()
  let suggestions: SearchSource[] = []
  const addSource = (value: unknown): void => {
    if (!webSearch) return
    const source = searchSource(value)
    if (source && !sources.has(source.url) && sources.size < 30) sources.set(source.url, source)
  }
  const collectResponsesItem = (item: ResponsesItem): void => {
    if (item.type === 'web_search_call') {
      searched ||= item.status === 'completed'
      searchFailed ||= item.status === 'failed'
    }
    if (item.type === 'message') {
      for (const part of item.content ?? []) part.annotations?.forEach(addSource)
    }
  }
  for await (const event of readSse(response.body)) {
    if (!event.trim()) continue
    if (chatCompletions && event === '[DONE]') {
      finished = true
      break
    }
    let chunk: StreamChunk
    try {
      chunk = JSON.parse(event) as StreamChunk
      if (!chunk || typeof chunk !== 'object') throw new Error()
    } catch {
      throw new AppError('AI_STREAM', '无法读取服务商的流式响应')
    }
    if (chunk.error || chunk.type === 'error' || chunk.type === 'response.failed') {
      throw new AppError('AI_STREAM', '服务商中止了生成，请重试')
    }
    let text = ''
    if (chatCompletions) {
      const choice = chunk.choices?.[0]
      text = choice?.delta?.content ?? ''
      const reasoning = choice?.delta?.reasoning_content
      if (kind === 'kimi' && typeof reasoning === 'string') {
        reasoningContent = (reasoningContent ?? '') + reasoning
        if (reasoningContent.length > AI_LIMITS.output) throw new AppError('AI_STREAM', '模型推理超出长度上限')
      }
      finished ||= Boolean(choice?.finish_reason)
    } else if (kind === 'responses') {
      if (chunk.type === 'response.output_text.delta' && typeof chunk.delta === 'string') text = chunk.delta
      if (chunk.type === 'response.output_text.annotation.added') addSource(chunk.annotation)
      if (chunk.type === 'response.output_item.done' && chunk.item) collectResponsesItem(chunk.item)
      if (chunk.type === 'response.web_search_call.completed') searched = true
      if (chunk.type === 'response.completed') {
        chunk.response?.output?.forEach(collectResponsesItem)
        finished = true
        break
      }
      if (chunk.type === 'response.incomplete') throw new AppError('AI_STREAM', '服务商返回的回复不完整，请重试')
    } else if (kind === 'anthropic') {
      const delta = typeof chunk.delta === 'object' ? chunk.delta : undefined
      const block = chunk.content_block
      if (block?.type === 'text') {
        text = block.text ?? ''
        block.citations?.forEach(addSource)
      }
      if (delta?.type === 'text_delta') text = delta.text ?? ''
      if (delta?.type === 'citations_delta') addSource(delta.citation)
      if (block?.type === 'web_search_tool_result') {
        searched ||= Array.isArray(block.content)
        searchFailed ||= !Array.isArray(block.content)
      }
      if (delta?.stop_reason === 'pause_turn') throw new AppError('AI_SEARCH', '服务商暂停了联网搜索，请重试')
      finished ||= chunk.type === 'message_stop'
    } else {
      const candidate = chunk.candidates?.[0]
      text =
        candidate?.content?.parts
          ?.filter((part) => !part.thought)
          .map((part) => part.text ?? '')
          .join('') ?? ''
      finished ||= Boolean(candidate?.finishReason && candidate.finishReason !== 'FINISH_REASON_UNSPECIFIED')
      const grounding = candidate?.groundingMetadata
      if (webSearch && grounding) {
        searched ||= Boolean(grounding.webSearchQueries?.length || grounding.groundingChunks?.length)
        grounding.groundingChunks?.forEach(({ web }) => addSource(web))
        const snippet = grounding.searchEntryPoint?.renderedContent
        if (showSources && snippet) suggestions = googleSearchSuggestions(snippet)
      }
    }
    if (typeof text !== 'string' || !text) continue
    output += text
    if (output.length > AI_LIMITS.output) throw new AppError('AI_STREAM', '模型回复超出长度上限')
    onDelta(text)
  }
  if (!finished) throw new AppError('AI_STREAM', '模型连接提前断开，请重试')
  if (webSearch && searchFailed && !searched && !sources.size) {
    throw new AppError('AI_SEARCH', '服务商未能完成搜索，请检查搜索权限或稍后重试')
  }
  if (!output.trim()) throw new AppError('AI_EMPTY', '模型没有返回可用的文字')
  if (webSearch && showSources) {
    const footer = (formatSearchSources(sources.values()) ||
      (searched ? '\n\n_服务商未返回来源链接。_' : '\n\n_本次回复未触发联网搜索。_')) +
      formatSearchSources(suggestions, 'Google 搜索建议')
    onDelta(footer)
    output += footer
  }
  return { content: output, ...(reasoningContent !== undefined ? { reasoningContent } : {}) }
}
