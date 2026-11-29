export interface SearchSource {
  url: string
  title: string
}

export function searchSource(value: unknown): SearchSource | undefined {
  if (!value || typeof value !== 'object') return
  const { url, uri, title } = value as { url?: unknown; uri?: unknown; title?: unknown }
  const address = url ?? uri
  if (typeof address !== 'string' || address.length > 8192) return
  try {
    const parsed = new URL(address)
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) return
    const name = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim().slice(0, 160) : ''
    return { url: parsed.href, title: name || parsed.hostname }
  } catch {
    return
  }
}

export function formatSearchSources(sources: Iterable<SearchSource>, heading = '搜索来源'): string {
  const links = Array.from(sources, ({ url, title }, index) => {
    const label = title.replace(/[\\\[\]*_`<>&]/g, '\\$&')
    return `${index + 1}. [${label}](<${url}>)`
  })
  return links.length ? `\n\n### ${heading}\n\n${links.join('\n')}` : ''
}

/** 隐藏旧版附加在对话正文末尾的搜索结果。 */
export function stripChatSearchFooter(content: string): string {
  const blocks = content.split('\n\n')
  for (const heading of ['### Google 搜索建议', '### 搜索来源']) {
    const links = blocks.at(-1)
    if (blocks.at(-2) === heading && links?.split('\n').every((line) => /^\d+\. \[.+\]\(<https?:\/\/[^>]+>\)$/.test(line))) {
      blocks.splice(-2)
    }
  }
  if (/^_(?:服务商未返回来源链接。|本次回复未触发联网搜索。|联网搜索未返回可用结果。)_$/.test(blocks.at(-1) ?? '')) {
    blocks.pop()
  }
  return blocks.join('\n\n')
}

// Preserve the Google links without embedding remote markup in a notebook.
export function googleSearchSuggestions(markup: string): SearchSource[] {
  return Array.from(markup.matchAll(/<a\b[^>]*\shref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)).slice(0, 5)
    .flatMap(([, , href, label]) => {
      const source = searchSource({
        url: href?.replaceAll('&amp;', '&'),
        title: label?.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&')
      })
      if (!source || !/^https:\/\/(?:www\.)?google\.com\//i.test(source.url)) return []
      return [source]
    })
}
