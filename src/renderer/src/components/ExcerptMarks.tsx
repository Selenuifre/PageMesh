import { t } from '../lib/language'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ExcerptMark } from '@shared/types'

const empty: ExcerptMark[] = []
const Marks = createContext({ marks: empty, open: (_mark: ExcerptMark): void => {},
  menu: (_mark: ExcerptMark, _anchor: HTMLElement): void => {} })

export const useExcerptMarks = () => useContext(Marks)

export function ExcerptMarkScope({
  facetId, revision, onOpen, onRegenerate, onUndo, onMenuOverlay, children
}: {
  facetId?: string
  revision: number
  onOpen: (pageId: string, facetId: string) => void
  onRegenerate: (mark: ExcerptMark) => void
  onUndo: (mark: ExcerptMark) => void
  onMenuOverlay: (open: boolean) => void
  children: ReactNode
}): JSX.Element {
  const [loaded, setLoaded] = useState<{ facetId: string; marks: ExcerptMark[] }>()
  const [undoable, setUndoable] = useState<string>()
  const [menu, setMenu] = useState<{ mark: ExcerptMark; anchor: HTMLElement; x: number; y: number }>()
  const menuRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(onOpen)
  openRef.current = onOpen
  useEffect(() => {
    if (!facetId) return
    let current = true
    void window.pagemesh.excerpts.list(facetId).then((result) => {
      if (current && result.ok) setLoaded({ facetId, marks: result.data })
    }).catch(() => undefined)
    return () => { current = false }
  }, [facetId, revision])
  const menuOpen = Boolean(menu)
  useEffect(() => {
    if (!menuOpen) return
    onMenuOverlay(true)
    return () => onMenuOverlay(false)
  }, [menuOpen, onMenuOverlay])
  useEffect(() => {
    if (!menu || !facetId) return
    let active = true
    setUndoable(undefined)
    void window.pagemesh.excerpts.canUndo({ facetId, excerptId: menu.mark.id }).then((reply) => {
      if (active && reply.ok && reply.data) setUndoable(menu.mark.id)
    })
    const dismiss = (event: PointerEvent): void => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenu(undefined)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setMenu(undefined)
      menu.anchor.focus()
    }
    window.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      active = false
      window.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [facetId, menu])
  const marks = loaded && loaded.facetId === facetId ? loaded.marks : empty
  const value = useMemo(() => ({
    marks,
    open: (mark: ExcerptMark) => openRef.current(mark.pageId, mark.facetId),
    menu: (mark: ExcerptMark, anchor: HTMLElement) => {
      const rect = anchor.getBoundingClientRect()
      setMenu({ mark, anchor, x: rect.left + rect.width / 2, y: rect.top })
    }
  }), [marks])
  return <Marks.Provider value={value}>{children}
    {menu && marks.some(({ id }) => id === menu.mark.id) ? createPortal(
      <div ref={menuRef} className="quote-menu excerpt-actions" role="menu" aria-label={t("注释标记")}
        style={{ left: Math.max(90, Math.min(menu.x, window.innerWidth - 90)), top: Math.max(52, menu.y - 8) }}>
        <button type="button" role="menuitem" className="quote-btn" autoFocus onClick={() => {
          setMenu(undefined)
          onRegenerate(menu.mark)
        }}>{t("重新生成注释")}</button>
        {undoable === menu.mark.id ? <button type="button" role="menuitem" className="quote-btn" onClick={() => {
          onUndo(menu.mark)
          setMenu(undefined)
        }}>{t("撤回重新生成")}</button> : null}
      </div>, document.body) : null}
  </Marks.Provider>
}

export function ExcerptPin({ mark, beforeOpen }: { mark: ExcerptMark; beforeOpen?: () => void }): JSX.Element {
  const { open, menu } = useExcerptMarks()
  return <button type="button" className="excerpt-pin nodrag nopan" title={t("打开注释页 · {0}", mark.name)}
    aria-label={t("打开注释页 · {0}", mark.name)}
    aria-haspopup="menu"
    onPointerDown={(event) => event.stopPropagation()}
    onContextMenu={(event) => {
      event.preventDefault()
      event.stopPropagation()
      menu(mark, event.currentTarget)
    }}
    onClick={(event) => {
      event.stopPropagation()
      beforeOpen?.()
      open(mark)
    }} />
}
