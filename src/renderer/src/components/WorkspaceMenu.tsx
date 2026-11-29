import { t } from '../lib/language'
import { useEffect, useRef, type JSX } from 'react'

interface Props {
  x: number
  y: number
  onCreate: () => void
  onOpen: () => void
  onClose: () => void
}

export function WorkspaceMenu({ x, y, onCreate, onOpen, onClose }: Props): JSX.Element {
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement
    menu.current?.querySelector('button')?.focus()
    const dismiss = (event: PointerEvent): void => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) onClose()
    }
    const blur = (): void => onClose()
    window.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('blur', blur)
      if (menu.current?.contains(document.activeElement) && previous instanceof HTMLElement) previous.focus()
    }
  }, [onClose])

  return (
    <div className="notebook-dropdown workspace-menu" ref={menu} role="menu" aria-label={t("空白工作区")}
      style={{ left: Math.max(0, Math.min(x, window.innerWidth - 164)), top: Math.max(0, Math.min(y, window.innerHeight - 84)) }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || event.key === 'Tab') { event.stopPropagation(); onClose() }
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        const items = [...event.currentTarget.querySelectorAll('button')]
        items.find((item) => item !== document.activeElement)?.focus()
      }}>
      <button className="notebook-menu-item" role="menuitem" onClick={onCreate}>{t("新建页面")}</button>
      <button className="notebook-menu-item" role="menuitem" onClick={onOpen}>{t("打开页面")}</button>
    </div>
  )
}
