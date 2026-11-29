import { AI_LIMITS } from '../shared/ai'
import type { PageSummary } from '../shared/types'
import type { Db } from './db'
import { AppError, type Store } from './store'

export function mentionedReferencePages(message: string, pages: PageSummary[], allowed: Set<string>): PageSummary[] {
  let remaining = message.normalize('NFKC').toLowerCase()
  const matches: PageSummary[] = []
  for (const page of [...pages].sort((a, b) => b.name.length - a.name.length)) {
    const name = page.name.normalize('NFKC').toLowerCase()
    const mentioned = name.length >= 2 ? remaining.includes(name) : `《「『“"`.split('').some((quote) => remaining.includes(quote + name))
    if (!mentioned) continue
    remaining = remaining.split(name).join(' ')
    if (!allowed.has(page.id)) matches.push(page)
  }
  return matches
}

export function referenceContext(store: Store, db: Db, notebookId: string, pageIds: string[],
  options: { budget?: number; skipChatFacetId?: string; excludeMessageId?: string } = {}) {
  let budget = options.budget ?? AI_LIMITS.contextChars
  return [...new Set(pageIds)].map((id, index) => {
    const page = store.getPage(id)
    if (page.notebookId !== notebookId || page.isOverview) throw new AppError('AI_CONTEXT', '参考页面必须属于当前笔记本')
    // Divide the budget between remaining pages, then between readable content pages.
    const facets = page.facets.filter(({ id, format }) => id !== options.skipChatFacetId &&
      (format === 'markdown' || format === 'mindmap' || format === 'chat'))
    let pageBudget = Math.floor(budget / (pageIds.length - index))
    const contents = facets.map(({ id, format }, facetIndex) => {
      const limit = Math.floor(pageBudget / (facets.length - facetIndex))
      const number = page.facets.findIndex((item) => item.id === id) + 1
      let text = ''
      if (limit && format === 'chat') {
        const rows = db.prepare(`SELECT m.role, substr(m.content, 1, ?) AS content FROM ai_messages m
          JOIN ai_threads t ON t.id = m.thread_id WHERE t.facet_id = ? AND m.id <> ?
          ORDER BY m.created_at DESC, m.rowid DESC LIMIT 12`).all(limit, id, options.excludeMessageId ?? '')
        text = rows.reverse().map(({ role, content }) => `${role === 'user' ? '用户' : 'AI'}：${content}`).join('\n').slice(-limit)
      } else if (limit) text = store.getFacet(id).content.slice(0, limit)
      pageBudget -= text.length
      budget -= text.length
      return { number, format, content: text }
    })
    return { name: page.name, summary: page.summary.slice(0, 500), contents }
  })
}
