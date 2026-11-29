import { useEffect } from 'react'
import type { RefObject } from 'react'

export interface TextSelection {
  text: string
  range: Range
  rect: DOMRect
}

/**
 * 在指定容器内取文本选区，并给出选区位置。
 * 点击浮层本身不会清除选区，否则「摘录」按钮来不及点击。
 */
export function useTextSelection(
  containerRef: RefObject<HTMLElement | null>,
  onSelect: (selection: TextSelection | null) => void
): void {
  useEffect(() => {
    const read = (): void => {
      const container = containerRef.current
      const selection = window.getSelection()
      if (!container || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
        onSelect(null)
        return
      }
      const range = selection.getRangeAt(0)
      if (!container.contains(range.commonAncestorContainer)) {
        onSelect(null)
        return
      }
      const text = selection.toString().replace(/\s+/g, ' ').trim()
      if (!text) {
        onSelect(null)
        return
      }
      onSelect({ text: text.slice(0, 20000), range: range.cloneRange(), rect: range.getBoundingClientRect() })
    }

    const onUp = (event: MouseEvent): void => {
      const target = event.target
      if (target instanceof Element && target.closest('.quote-menu')) return
      window.setTimeout(read, 0)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key.startsWith('Arrow') || event.key === 'Shift') return
      window.setTimeout(read, 0)
    }
    const onSelectionChange = (): void => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) onSelect(null)
    }

    document.addEventListener('mouseup', onUp)
    document.addEventListener('keyup', onKey)
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      document.removeEventListener('mouseup', onUp)
      document.removeEventListener('keyup', onKey)
      document.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [containerRef, onSelect])
}
