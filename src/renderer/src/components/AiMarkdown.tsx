import { useLayoutEffect, useMemo, useRef, type JSX, type MouseEvent } from 'react'
import DOMPurify from 'dompurify'
import { Marked, type Tokens } from 'marked'
import { errorMessage, unwrap } from '../lib/api'
import { readMath, renderMath } from '../markdown/math'

const markdown = new Marked({ extensions: [{
  name: 'pageMeshMath',
  level: 'inline',
  start: (source) => {
    const index = source.search(/\$|\\[\[(]/)
    return index < 0 ? undefined : index
  },
  tokenizer(source) {
    const math = readMath(source)
    if (math) return { type: 'pageMeshMath', raw: source.slice(0, math.end), ...math }
  },
  renderer(token: Tokens.Generic) {
    const value = String(token.expression).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
    const mode = token.display ? 'block' : 'inline'
    return `<span data-math="${value}" data-display="${mode}"></span>`
  }
}] })

export function AiMarkdown({ content, onError }: { content: string; onError: (message: string) => void }): JSX.Element {
  const body = useRef<HTMLDivElement>(null)
  const html = useMemo(
    () =>
      DOMPurify.sanitize(markdown.parse(content, { async: false }), {
        ALLOWED_TAGS: [
          'p',
          'h1',
          'h2',
          'h3',
          'h4',
          'h5',
          'h6',
          'ul',
          'ol',
          'li',
          'pre',
          'code',
          'em',
          'strong',
          'blockquote',
          'a',
          'hr',
          'br',
          'table',
          'thead',
          'tbody',
          'tr',
          'th',
          'td',
          'del',
          'span'
        ],
        ALLOWED_ATTR: ['href', 'title', 'start', 'data-math', 'data-display'],
        ALLOW_DATA_ATTR: false
      }),
    [content]
  )
  useLayoutEffect(() => {
    for (const node of body.current?.querySelectorAll<HTMLElement>('span[data-math]') ?? []) {
      const expression = node.dataset.math
      if (expression && expression.length <= 8000) {
        const display = node.dataset.display === 'block'
        node.className = display ? 'md-math-block' : 'md-math-inline'
        renderMath(node, expression, display)
      }
    }
  }, [html])
  const open = (event: MouseEvent<HTMLElement>): void => {
    if (!(event.target instanceof Element)) return
    const link = event.target.closest('a')
    if (!link) return
    event.preventDefault()
    const href = link.getAttribute('href')
    if (href && /^https?:\/\//i.test(href)) {
      void unwrap(window.pagemesh.shell.openExternal(href)).catch((cause) => onError(errorMessage(cause)))
    }
  }
  return <div className="ai-markdown" ref={body} onClick={open} dangerouslySetInnerHTML={{ __html: html }} />
}
