import { useEffect, useRef, type RefObject } from 'react'

export interface TextSelection {
  text: string
  range: Range
  menuAt?: { x: number; y: number }
}

export function useTextSelection(
  containerRef: RefObject<HTMLElement | null>,
  onSelect: (selection: TextSelection | null) => void
): void {
  const update = useRef(onSelect)
  update.current = onSelect
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let frame = 0
    let dragging = false
    const owns = (node: Node | null): boolean => Boolean(node && container.contains(node))
    const read = (menuAt?: TextSelection['menuAt']): boolean => {
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed || !owns(selection.anchorNode) || !owns(selection.focusNode)) {
        update.current(null)
        return false
      }
      const range = selection.getRangeAt(0).cloneRange()
      const text = selection.toString().trim()
      if (!text) {
        update.current(null)
        return false
      }
      update.current({ text, range, menuAt })
      return true
    }
    const schedule = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { if (!dragging) read() })
    }
    const pointerDown = (event: PointerEvent): void => {
      if (event.button !== 0 || (event.target instanceof Element && event.target.closest('.quote-menu'))) return
      dragging = owns(event.target as Node)
      update.current(null)
    }
    const pointerUp = (): void => {
      if (dragging) { dragging = false; schedule() }
    }
    const contextMenu = (event: MouseEvent): void => {
      const menuAt = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined
      if (read(menuAt)) event.preventDefault()
    }
    const selectionChanged = (): void => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || !owns(selection.anchorNode)) update.current(null)
    }
    const keyUp = (event: KeyboardEvent): void => {
      if (owns(event.target as Node) || owns(window.getSelection()?.anchorNode ?? null)) schedule()
    }
    window.addEventListener('pointerdown', pointerDown)
    window.addEventListener('pointerup', pointerUp)
    window.addEventListener('pointercancel', pointerUp)
    document.addEventListener('keyup', keyUp)
    document.addEventListener('selectionchange', selectionChanged)
    container.addEventListener('contextmenu', contextMenu)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointerdown', pointerDown)
      window.removeEventListener('pointerup', pointerUp)
      window.removeEventListener('pointercancel', pointerUp)
      document.removeEventListener('keyup', keyUp)
      document.removeEventListener('selectionchange', selectionChanged)
      container.removeEventListener('contextmenu', contextMenu)
    }
  }, [containerRef])
}
