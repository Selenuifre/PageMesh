import { net } from 'electron'
import type { AiProvider } from '../shared/ai'
import { searchSource, type SearchSource } from './ai-sources'
import { AppError } from './store'

interface SearchHit extends SearchSource {
  snippet: string
}

export async function searchProviderWeb(
  provider: AiProvider,
  key: string,
  query: string,
  signal: AbortSignal
): Promise<SearchHit[]> {
  const kimi = provider.kind === 'kimi'
  const base = provider.baseUrl.endsWith('/v1') ? provider.baseUrl : `${provider.baseUrl}/v1`
  const terms = [...query.trim().replace(/\s+/g, ' ')].slice(0, 400).join('')
  if (!terms) return []
  let data: { search_results?: unknown; results?: unknown }
  try {
    const response = await net.fetch(`${base}/tools/search`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(key ? { Authorization: `Bearer ${key}` } : {})
      },
      body: JSON.stringify(kimi
        ? { text_query: terms, limit: 5, timeout_seconds: 15 }
        : { query: terms, count: 5 }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store'
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      const hint = response.status === 429 ? '请检查搜索额度或稍后重试'
        : '请检查 API 密钥、搜索权限和 Base URL，或关闭联网搜索'
      throw new AppError('AI_SEARCH', `联网搜索失败（HTTP ${response.status}），${hint}`)
    }
    data = await response.json() as typeof data
  } catch (cause) {
    signal.throwIfAborted()
    if (cause instanceof AppError) throw cause
    throw new AppError('AI_SEARCH', '无法读取联网搜索结果，请检查服务商和网络')
  }
  const results = kimi ? data?.search_results : data?.results
  if (!Array.isArray(results)) throw new AppError('AI_SEARCH', '服务商未返回有效的联网搜索结果')
  const hits = new Map<string, SearchHit>()
  for (const result of results.slice(0, 5)) {
    const source = searchSource(result)
    if (!source || hits.has(source.url)) continue
    const snippet = [result.summary, result.snippet].find((value) => typeof value === 'string' && value.trim())
    hits.set(source.url, { ...source, snippet: snippet?.replace(/\s+/g, ' ').slice(0, 750) ?? '' })
  }
  return [...hits.values()]
}
