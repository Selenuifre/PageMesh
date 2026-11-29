import type { TextExcerptSelector } from './types'

export function normalizeAnnotationMarkdown(output: string, streaming = false): string {
  let text = output.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '')
  const wrapper = /^(\x60{3,}|~{3,})(?:markdown|md)[ \t]*\n([\s\S]*)\n\1[ \t]*(?=\n\n(?:### (?:搜索来源|Google 搜索建议)|_(?:服务商未返回|本次回复未|联网搜索未))|$)/i.exec(text.trimEnd())
  if (wrapper) text = wrapper[2]! + text.slice(wrapper[0].length)
  else if (streaming) text = text.replace(/^(?:\x60{3,}|~{3,})(?:markdown|md)[ \t]*\n/i, '')

  // Soft line breaks in ordinary Markdown paragraphs should wrap with the pane.
  // Retain explicit line breaks and the whitespace in code, equations and lists.
  const lines: string[] = []
  let closing: string | undefined
  let previousProse = false
  for (const line of text.trimEnd().split('\n')) {
    const trimmed = line.trim()
    const fence = /^(?:\x60{3,}|~{3,})/.exec(trimmed)?.[0]
    if (closing || fence || trimmed === '\\[' || trimmed === '$$') {
      if (closing) {
        if (trimmed === closing || (fence && fence.length >= closing.length && fence[0] === closing[0] && trimmed === fence)) closing = undefined
      } else closing = fence ?? (trimmed === '\\[' ? '\\]' : '$$')
      lines.push(line)
      previousProse = false
      continue
    }
    const prose = Boolean(trimmed) && !/^(?:\s|[#>|<]|[-+*]\s|\d+[.)]\s|\[[^\]]+\]:|[-=]{2,}\s*$)/.test(line) &&
      !line.includes('|') && !line.includes('\\[') && !line.includes('$$')
    const previous = lines.at(-1)
    if (prose && previousProse && previous && !/(?: {2,}|\\)$/.test(previous)) {
      const adjacentCjk = /[\u3000-\u9fff]$/.test(previous) && /^[\u3000-\u9fff]/.test(line)
      lines[lines.length - 1] = previous.trimEnd() + (adjacentCjk ? '' : ' ') + line
    } else lines.push(line)
    previousProse = prose
  }
  return lines.join('\n')
}

export function resolveTextExcerpt(text: string, selector: TextExcerptSelector): number | undefined {
  const { quote, offset, prefix, suffix } = selector
  if (!quote) return
  let first: number | undefined
  let contextual: number | undefined
  let matches = 0
  let bestScore = 0
  for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
    first ??= at
    matches += 1
    const before = prefix && text.slice(Math.max(0, at - prefix.length), at) === prefix
    const after = suffix && text.startsWith(suffix, at + quote.length)
    const score = Number(Boolean(before)) + Number(Boolean(after))
    if (!score) continue
    if (at === offset && score === Number(Boolean(prefix)) + Number(Boolean(suffix))) return at
    if (score > bestScore) {
      contextual = at
      bestScore = score
    } else if (score === bestScore) {
      contextual = undefined
    }
  }
  if (contextual !== undefined) return contextual
  if (matches === 1) return first
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(rest).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

function quoteBlock(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')
}

export interface ExcerptContentInput {
  kind: 'text' | 'image' | 'video'
  sourceName: string
  quote?: string
  imageUrl?: string
  time?: number
}

/** 注释页正文：摘录本身在前，来源以一行署名收尾。 */
export function buildExcerptContent(input: ExcerptContentInput): string {
  const source = input.sourceName.trim()
  const attribution = source ? `— ${source}` : ''
  if (input.kind === 'text') {
    const quote = quoteBlock((input.quote ?? '').trim())
    return attribution ? `${quote}\n\n${attribution}` : quote
  }
  if (input.kind === 'image') {
    const image = `![摘录](${input.imageUrl ?? ''})`
    return attribution ? `${image}\n\n${attribution}` : image
  }
  const timecode = formatTimecode(input.time ?? 0)
  const frame = `![${timecode}](${input.imageUrl ?? ''})`
  return attribution ? `${frame}\n\n\`${timecode}\` ${attribution}` : `${frame}\n\n\`${timecode}\``
}
