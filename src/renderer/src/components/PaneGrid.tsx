import { useEffect, useRef, type CSSProperties, type JSX, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { LayoutDoc, PaneLayout, Rect } from '@shared/types'
import { stackPanes } from '@shared/layout'

export interface PaneFrame {
  isActive: boolean
  onDragStart: (event: ReactPointerEvent<HTMLElement>) => void
  onResizeStart: (event: ReactPointerEvent<HTMLElement>) => void
}

export interface WorkspacePoint { x: number; y: number }

interface Props {
  layout: LayoutDoc
  wallpaper: boolean
  guidePaneId?: string
  activePaneId?: string
  onActivate: (paneId: string) => void
  onLayoutChange: (layout: LayoutDoc) => void
  onEmptyMenu: (event: MouseEvent, point: WorkspacePoint, paneId?: string) => void
  renderPane: (pane: PaneLayout, frame: PaneFrame) => ReactNode
}

interface Gesture {
  kind: 'move' | 'resize'
  id: string
  pointerId: number
  startX: number
  startY: number
  original: Rect
  live: Rect
  preview: HTMLDivElement
}

const clamp = (value: number, max: number, min = 0): number => Math.min(max, Math.max(min, value))

function geometry(rect: Rect, { cols, rows }: LayoutDoc['grid']): Pick<CSSProperties, 'left' | 'top' | 'width' | 'height'> {
  return { left: `${rect.x / cols * 100}%`, top: `${rect.y / rows * 100}%`,
    width: `${rect.w / cols * 100}%`, height: `${rect.h / rows * 100}%` }
}

export function PaneGrid({ layout, wallpaper, guidePaneId, activePaneId, onActivate, onLayoutChange, onEmptyMenu, renderPane }: Props): JSX.Element {
  const gridRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const ordered = stackPanes(layout)
  const stacking = new Map(ordered.map(({ id }, index) => [id, index + 1]))

  useEffect(() => {
    const grid = gridRef.current
    if (!wallpaper || !grid) return
    const measure = (): void => {
      grid.style.setProperty('--wallpaper-width', `${grid.clientWidth}px`)
      grid.style.setProperty('--wallpaper-height', `${grid.clientHeight}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [wallpaper])

  const begin = (kind: Gesture['kind'], pane: PaneLayout, event: ReactPointerEvent<HTMLElement>): void => {
    const grid = gridRef.current
    if (event.button !== 0 || !grid || gesture.current || (kind === 'move' && !pane.pageId)) return
    if (kind === 'move' && event.target instanceof Element && event.target.closest('button, input, textarea, select, a, .no-drag')) return
    // 避免 Chromium 将标题或拖动手柄当作原生文本拖放。
    event.preventDefault()
    if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId)
    event.stopPropagation()
    onActivate(pane.id)
    const preview = document.createElement('div')
    preview.className = `pane-gesture-preview pane-${kind}-preview`
    Object.assign(preview.style, geometry(pane.rect, layout.grid))
    preview.hidden = true
    grid.append(preview)
    gesture.current = {
      kind, id: pane.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      original: pane.rect, live: pane.rect, preview
    }
  }

  useEffect(() => {
    let frame = 0
    const update = (event: PointerEvent): void => {
      const state = gesture.current
      const bounds = gridRef.current?.getBoundingClientRect()
      if (!state || !bounds || !bounds.width || !bounds.height) return
      const { cols, rows } = layoutRef.current.grid
      const { x, y, w, h } = state.original
      const dx = event.clientX - state.startX
      const dy = event.clientY - state.startY
      if (state.preview.hidden && Math.hypot(dx, dy) < 4) return
      const gx = dx / bounds.width * cols
      const gy = dy / bounds.height * rows
      state.live = state.kind === 'move'
        ? { x: clamp(x + gx, cols - w), y: clamp(y + gy, rows - h), w, h }
        : { x, y, w: clamp(w + gx, cols - x, Math.min(3, w)), h: clamp(h + gy, rows - y, Math.min(3, h)) }
      Object.assign(state.preview.style, geometry(state.live, layoutRef.current.grid))
      state.preview.hidden = false
    }
    const move = (event: PointerEvent): void => {
      if (gesture.current?.pointerId !== event.pointerId) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => update(event))
    }
    const clear = (): void => {
      cancelAnimationFrame(frame)
      gesture.current?.preview.remove()
      gesture.current = null
    }
    const up = (event: PointerEvent): void => {
      const state = gesture.current
      if (event.button !== 0 || state?.pointerId !== event.pointerId) return
      update(event)
      clear()
      const { x, y, w, h } = state.live
      const original = state.original
      if (x === original.x && y === original.y && w === original.w && h === original.h) return
      const current = layoutRef.current
      onLayoutChange({ ...current, panes: current.panes.map((pane) =>
        pane.id === state.id && pane.rect === original ? { ...pane, rect: state.live } : pane) })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', clear)
    window.addEventListener('blur', clear)
    return () => {
      clear()
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', clear)
      window.removeEventListener('blur', clear)
    }
  }, [onLayoutChange])

  return (
    <div className="pane-grid" ref={gridRef} onContextMenu={(event) => {
      const slot = event.target instanceof Element ? event.target.closest<HTMLElement>('.pane-slot') : null
      const pane = layout.panes.find(({ id }) => id === slot?.dataset.slot)
      if (pane?.pageId || (guidePaneId && pane?.id === guidePaneId)) return
      const bounds = event.currentTarget.getBoundingClientRect()
      const { cols, rows } = layout.grid
      if (!bounds.width || !bounds.height) return
      event.preventDefault()
      onEmptyMenu(event, {
        x: clamp((event.clientX - bounds.left) / bounds.width * cols, cols),
        y: clamp((event.clientY - bounds.top) / bounds.height * rows, rows)
      }, pane?.id)
    }}>
      {layout.panes.map((pane) => {
        const frame: PaneFrame = {
          isActive: activePaneId === pane.id,
          onDragStart: (event) => begin('move', pane, event),
          onResizeStart: (event) => begin('resize', pane, event)
        }
        return (
          <div key={pane.id} data-slot={pane.id}
            className={`pane-slot${frame.isActive ? ' is-active' : ''}`}
            style={{
              ...geometry(pane.rect, layout.grid),
              zIndex: stacking.get(pane.id),
              '--wallpaper-x': -pane.rect.x / layout.grid.cols,
              '--wallpaper-y': -pane.rect.y / layout.grid.rows
            } as CSSProperties}
            onPointerDown={(event) => { if (event.button === 0) onActivate(pane.id) }}>
            {renderPane(pane, frame)}
          </div>
        )
      })}
    </div>
  )
}
