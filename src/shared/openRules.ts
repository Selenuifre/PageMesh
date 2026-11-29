import type { LayoutDoc, OpenContext, OpenTarget, PaneLayout, Rect } from './types'

const EPSILON = 0.0001

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w - EPSILON && b.x < a.x + a.w - EPSILON && a.y < b.y + b.h - EPSILON && b.y < a.y + a.h - EPSILON
  )
}

export function sortPanesByPosition(panes: PaneLayout[]): PaneLayout[] {
  return [...panes].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
}

/**
 * 从空窗格点「打开」时，以该窗格为目标。其余入口按以下规则：
 * 1) 页面已打开 -> 聚焦
 * 2) 存在空区块 -> 填入最靠前(上、左)的空区块
 * 3) 从关系打开 -> 覆盖来源窗格
 * 4) 其余 -> 覆盖最近聚焦的窗格
 */
export function resolveOpenTarget(layout: LayoutDoc, pageId: string, ctx: OpenContext): OpenTarget {
  const opened = layout.panes.find((pane) => pane.pageId === pageId)
  if (ctx.origin === 'pane') {
    const destination = layout.panes.find((pane) => pane.id === ctx.fromPaneId && !pane.pageId)
    if (destination) {
      return opened
        ? { paneId: destination.id, mode: 'move', fromPaneId: opened.id }
        : { paneId: destination.id, mode: 'fill' }
    }
  }
  if (opened) return { paneId: opened.id, mode: 'focus' }

  const empty = sortPanesByPosition(layout.panes.filter((pane) => !pane.pageId))[0]
  if (empty) return { paneId: empty.id, mode: 'fill' }

  if (ctx.origin === 'relation') {
    const source =
      layout.panes.find((pane) => pane.id === ctx.fromPaneId) ??
      layout.panes.find((pane) => pane.pageId === ctx.fromPageId)
    if (source) return { paneId: source.id, mode: 'cover' }
  }

  const mruPane = layout.mru
    .map((id) => layout.panes.find((pane) => pane.id === id))
    .find((pane): pane is PaneLayout => Boolean(pane?.pageId))
  if (mruPane) return { paneId: mruPane.id, mode: 'cover' }

  const active = layout.panes.find((pane) => pane.id === layout.activePaneId)
  if (active) return { paneId: active.id, mode: 'cover' }

  const first = layout.panes[0]
  if (!first) throw new Error('布局中没有任何窗格')
  return { paneId: first.id, mode: 'cover' }
}

export function touchMru(layout: LayoutDoc, paneId: string): LayoutDoc {
  return { ...layout, mru: [paneId, ...layout.mru.filter((id) => id !== paneId)] }
}

export function setPanePage(
  layout: LayoutDoc,
  paneId: string,
  pageId: string,
  facetId: string | undefined,
  mode: 'fill' | 'cover'
): LayoutDoc {
  const panes = layout.panes.map((pane) => {
    if (pane.id !== paneId) return pane
    const covered = mode === 'cover' && pane.pageId
      ? pane.nav.entries.slice(0, pane.nav.index).filter((entry) => entry.pageId !== pane.pageId && entry.pageId !== pageId)
      : []
    if (mode === 'cover' && pane.pageId && pane.pageId !== pageId) {
      covered.push({ pageId: pane.pageId, facetId: pane.facetId })
    }
    const entries = [...covered, { pageId, facetId }]
    return {
      ...pane, pageId, facetId, nav: { entries, index: entries.length - 1 },
      view: pane.pageId === pageId ? pane.view : undefined
    }
  })
  return touchMru({ ...layout, panes }, paneId)
}

function revealPage(pane: PaneLayout, blocked: Set<string>): PaneLayout {
  // 旧版本可后退后再退出。只取当时显示页之前的记录。
  const entries = pane.nav.entries.slice(0, pane.nav.index)
    .filter((entry) => entry.pageId !== pane.pageId && !blocked.has(entry.pageId))
  const entry = entries.at(-1)
  return { ...pane, pageId: entry?.pageId, facetId: entry?.facetId,
    nav: { entries, index: entries.length - 1 }, view: undefined }
}

export function closePanePage(layout: LayoutDoc, paneId: string): LayoutDoc {
  const occupied = new Set(layout.panes.flatMap((pane) => pane.id !== paneId && pane.pageId ? [pane.pageId] : []))
  const panes = layout.panes.map((pane) => pane.id === paneId && pane.pageId ? revealPage(pane, occupied) : pane)
  return { ...layout, panes }
}

export function pruneLayoutPages(layout: LayoutDoc, validPageIds: Set<string>): LayoutDoc {
  const unavailable = new Set(layout.panes.flatMap((pane) =>
    pane.nav.entries.filter(({ pageId }) => !validPageIds.has(pageId)).map(({ pageId }) => pageId)))
  const occupied = new Set(layout.panes.flatMap(({ pageId }) => pageId && validPageIds.has(pageId) ? [pageId] : []))
  const panes = layout.panes.map((pane) => {
    if (pane.pageId && !validPageIds.has(pane.pageId)) {
      const restored = revealPage(pane, new Set([...unavailable, ...occupied]))
      if (restored.pageId) occupied.add(restored.pageId)
      return restored
    }
    const entries = pane.nav.entries.slice(0, pane.nav.index + 1).filter(({ pageId }) => validPageIds.has(pageId))
    if (entries.length === pane.nav.entries.length) return pane
    return { ...pane, nav: { entries, index: entries.length - 1 } }
  })
  return { ...layout, panes }
}

export function swapPanePages(layout: LayoutDoc, aId: string, bId: string): LayoutDoc {
  const a = layout.panes.find((pane) => pane.id === aId)
  const b = layout.panes.find((pane) => pane.id === bId)
  if (!a || !b || aId === bId) return layout
  const panes = layout.panes.map((pane) => {
    if (pane.id === aId) {
      return {
        ...pane,
        pageId: b.pageId,
        facetId: b.facetId,
        nav: b.nav,
        view: b.view
      }
    }
    if (pane.id === bId) {
      return {
        ...pane,
        pageId: a.pageId,
        facetId: a.facetId,
        nav: a.nav,
        view: a.view
      }
    }
    return pane
  })
  return { ...layout, panes }
}

export function movePanePage(layout: LayoutDoc, fromId: string, toId: string): LayoutDoc {
  const from = layout.panes.find((pane) => pane.id === fromId)
  const to = layout.panes.find((pane) => pane.id === toId)
  if (!from?.pageId || !to || to.pageId || fromId === toId) return layout
  return setPanePage(closePanePage(layout, fromId), toId, from.pageId, from.facetId, 'fill')
}
