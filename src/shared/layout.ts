import type { LayoutDoc, PaneLayout, Rect } from './types'

export interface LayoutPreset {
  id: string
  label: string
  hint: string
  rects: Rect[]
}

export const LAYOUT_PRESETS: LayoutPreset[] = [
  { id: 'single', label: '单页', hint: '1 个窗格', rects: [{ x: 0, y: 0, w: 12, h: 12 }] },
  {
    id: 'split-v',
    label: '左右',
    hint: '2 个窗格',
    rects: [
      { x: 0, y: 0, w: 6, h: 12 },
      { x: 6, y: 0, w: 6, h: 12 }
    ]
  },
  {
    id: 'split-h',
    label: '上下',
    hint: '2 个窗格',
    rects: [
      { x: 0, y: 0, w: 12, h: 6 },
      { x: 0, y: 6, w: 12, h: 6 }
    ]
  },
  {
    id: 'main-two',
    label: '主副',
    hint: '3 个窗格',
    rects: [
      { x: 0, y: 0, w: 7, h: 12 },
      { x: 7, y: 0, w: 5, h: 6 },
      { x: 7, y: 6, w: 5, h: 6 }
    ]
  },
  {
    id: 'quad',
    label: '四分',
    hint: '4 个窗格',
    rects: [
      { x: 0, y: 0, w: 6, h: 6 },
      { x: 6, y: 0, w: 6, h: 6 },
      { x: 0, y: 6, w: 6, h: 6 },
      { x: 6, y: 6, w: 6, h: 6 }
    ]
  },
  {
    id: 'six',
    label: '六分',
    hint: '6 个窗格',
    rects: [
      { x: 0, y: 0, w: 4, h: 6 },
      { x: 4, y: 0, w: 4, h: 6 },
      { x: 8, y: 0, w: 4, h: 6 },
      { x: 0, y: 6, w: 4, h: 6 },
      { x: 4, y: 6, w: 4, h: 6 },
      { x: 8, y: 6, w: 4, h: 6 }
    ]
  },
  {
    id: 'focus',
    label: '聚焦',
    hint: '主窗格 + 边栏',
    rects: [
      { x: 0, y: 0, w: 9, h: 12 },
      { x: 9, y: 0, w: 3, h: 6 },
      { x: 9, y: 6, w: 3, h: 6 }
    ]
  },
  {
    id: 'wide-left',
    label: '左侧主窗格',
    hint: '阅读与记录',
    rects: [{ x: 0, y: 0, w: 8, h: 12 }, { x: 8, y: 0, w: 4, h: 12 }]
  },
  {
    id: 'wide-right',
    label: '右侧主窗格',
    hint: '提纲与写作',
    rects: [{ x: 0, y: 0, w: 4, h: 12 }, { x: 4, y: 0, w: 8, h: 12 }]
  },
  {
    id: 'three-columns',
    label: '三列',
    hint: '并排对照',
    rects: [{ x: 0, y: 0, w: 4, h: 12 }, { x: 4, y: 0, w: 4, h: 12 }, { x: 8, y: 0, w: 4, h: 12 }]
  },
  {
    id: 'three-rows',
    label: '三行',
    hint: '分行浏览',
    rects: [{ x: 0, y: 0, w: 12, h: 4 }, { x: 0, y: 4, w: 12, h: 4 }, { x: 0, y: 8, w: 12, h: 4 }]
  },
  {
    id: 'main-above',
    label: '上方主窗格',
    hint: '演示与笔记',
    rects: [{ x: 0, y: 0, w: 12, h: 7 }, { x: 0, y: 7, w: 6, h: 5 }, { x: 6, y: 7, w: 6, h: 5 }]
  },
  {
    id: 'main-below',
    label: '下方主窗格',
    hint: '资料与写作',
    rects: [{ x: 0, y: 0, w: 6, h: 4 }, { x: 6, y: 0, w: 6, h: 4 }, { x: 0, y: 4, w: 12, h: 8 }]
  },
  {
    id: 'main-three',
    label: '主窗格与三侧栏',
    hint: '主稿与三份资料',
    rects: [
      { x: 0, y: 0, w: 8, h: 12 },
      { x: 8, y: 0, w: 4, h: 4 },
      { x: 8, y: 4, w: 4, h: 4 },
      { x: 8, y: 8, w: 4, h: 4 }
    ]
  }
]

export function paneId(index: number): string {
  return `pane-${index + 1}`
}

export function makePane(index: number, rect: Rect, page?: { pageId: string; facetId: string }): PaneLayout {
  return {
    id: paneId(index),
    rect,
    ...(page ? { pageId: page.pageId, facetId: page.facetId } : {}),
    nav: page ? { entries: [{ pageId: page.pageId, facetId: page.facetId }], index: 0 } : { entries: [], index: -1 }
  }
}

export function emptyLayout(): LayoutDoc {
  return {
    version: 1,
    presetId: 'single',
    grid: { cols: 12, rows: 12 },
    panes: [makePane(0, LAYOUT_PRESETS[0]!.rects[0]!, undefined)],
    activePaneId: paneId(0),
    mru: [paneId(0)]
  }
}

export function createDefaultLayout(overviewPageId: string): LayoutDoc {
  const preset = LAYOUT_PRESETS.find((item) => item.id === 'split-v')!
  const panes = preset.rects.map((rect, index) =>
    makePane(index, rect, index === 0 ? { pageId: overviewPageId, facetId: '' } : undefined)
  )
  // facetId 由打开页面时补齐；占位用空串以避免额外查询
  return {
    version: 1,
    presetId: preset.id,
    grid: { cols: 12, rows: 12 },
    panes,
    activePaneId: panes[0]?.id,
    mru: panes.map((pane) => pane.id)
  }
}

export function applyPreset(layout: LayoutDoc, presetId: string): LayoutDoc {
  const preset = LAYOUT_PRESETS.find((item) => item.id === presetId)
  if (!preset) return layout
  const opened = layout.panes.filter(({ pageId }) => pageId)
    .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
  const panes = preset.rects.map((rect, index) => {
    const source = opened[index]
    return source ? { ...source, id: paneId(index), rect } : makePane(index, rect)
  })
  return {
    ...layout,
    presetId,
    panes,
    activePaneId: panes.find((pane) => pane.pageId)?.id ?? panes[0]?.id,
    mru: panes.map((pane) => pane.id)
  }
}

export function currentPreset(layout: LayoutDoc): LayoutPreset {
  const saved = LAYOUT_PRESETS.find(({ id }) => id === layout.presetId)
  if (saved) return saved

  // 旧布局只有窗格坐标。通过预设窗格的编号和几何信息识别，忽略后来增开的窗格。
  const standard = layout.panes.filter(({ id }) => /^pane-[1-6]$/.test(id))
  const candidates = LAYOUT_PRESETS.filter(({ rects }) => rects.length === standard.length)
  const distance = (preset: LayoutPreset): number => preset.rects.reduce((sum, rect, index) => {
    const previous = standard.find(({ id }) => id === paneId(index))?.rect
    return previous
      ? sum + Math.abs(rect.x - previous.x) + Math.abs(rect.y - previous.y)
        + Math.abs(rect.w - previous.w) + Math.abs(rect.h - previous.h)
      : sum + 48
  }, 0)
  return candidates.sort((a, b) => distance(a) - distance(b))[0] ?? LAYOUT_PRESETS[1]!
}

export function restorePreset(layout: LayoutDoc): LayoutDoc {
  const preset = currentPreset(layout)
  const canonical = new Set(preset.rects.map((_, index) => paneId(index)))
  const spare = layout.panes.filter(({ id, pageId }) => pageId && !canonical.has(id))
  const retained = new Map<string, string>()
  const panes = preset.rects.map((rect, index) => {
    const id = paneId(index)
    const slot = layout.panes.find((pane) => pane.id === id)
    const assigned = slot?.pageId ? slot : spare.shift() ?? slot
    if (assigned) {
      retained.set(assigned.id, id)
      return { ...assigned, id, rect }
    }
    return makePane(index, rect)
  })
  const mru = [...new Set([
    ...layout.mru.flatMap((oldId) => retained.get(oldId) ?? []),
    ...panes.map(({ id }) => id)
  ])]
  return {
    ...layout, presetId: preset.id, panes, mru,
    activePaneId: retained.get(layout.activePaneId ?? '') ?? panes.find(({ pageId }) => pageId)?.id ?? panes[0]?.id
  }
}

/** 合并后重写布局：窗格与导航栈里的被合并页改指向保留页。 */
export function rewriteLayoutForMerge(layout: LayoutDoc, fromPageId: string, toPageId: string): LayoutDoc {
  return {
    ...layout,
    panes: layout.panes.map((pane) => {
      const entries: LayoutDoc['panes'][number]['nav']['entries'] = []
      let mapped = 0
      pane.nav.entries.forEach((entry, position) => {
        const nextEntry = entry.pageId === fromPageId ? { ...entry, pageId: toPageId } : entry
        const previous = entries[entries.length - 1]
        const duplicate = previous && previous.pageId === nextEntry.pageId && previous.facetId === nextEntry.facetId
        if (!duplicate) {
          entries.push(nextEntry)
          if (position <= pane.nav.index) mapped = entries.length - 1
        }
      })
      return {
        ...pane,
        pageId: pane.pageId === fromPageId ? toPageId : pane.pageId,
        nav: { entries, index: entries.length === 0 ? 0 : Math.min(entries.length - 1, mapped) }
      }
    })
  }
}


/** 空窗格在下层，已打开的页面按最后聚焦的顺序叠放。 */
export function stackPanes(layout: LayoutDoc): PaneLayout[] {
  const order = new Map(layout.mru.map((id, index) => [id, layout.mru.length - index]))
  return [...layout.panes].sort((a, b) =>
    Number(Boolean(a.pageId)) - Number(Boolean(b.pageId)) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
}
