import { t } from '../lib/language'
import { SurfaceNotice } from './SurfaceNotice'
﻿import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { JSX } from 'react'
import type { DeletedPage, PageSummary } from '@shared/types'
import { FORMAT_MARK } from '@shared/formats'
import { accentFor } from '../lib/colors'
import { IconBranch, IconClose, IconComment, IconImport, IconLink, IconPlus, IconSearch, IconTrash } from './icons'

export interface PageListProps {
  pages: PageSummary[]
  manage?: boolean
  deletedPages: DeletedPage[]
  busy: boolean
  onOpen: (pageId: string) => void
  onCreate: () => void
  onCreateChat: () => void
  onCreateMap: () => void
  onImport: () => void
  onCreateUrl: () => void
  onDelete: (pageId: string) => void
  onRestore: (pageId: string) => void
  onClose: () => void
}

export function PageList({
  pages,
  manage,
  deletedPages,
  busy,
  onOpen,
  onCreate,
  onCreateChat,
  onCreateMap,
  onImport,
  onCreateUrl,
  onDelete,
  onRestore,
  onClose
}: PageListProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const listRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('zh-CN')
    return pages
      .filter((page) => !page.isOverview && (!needle || page.name.toLocaleLowerCase('zh-CN').includes(needle)))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [pages, query])

  useEffect(() => {
    setSelected((current) => Math.min(current, Math.max(0, filtered.length - 1)))
  }, [filtered.length])

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`)
    node?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelected((current) => Math.min(current + 1, Math.max(0, filtered.length - 1)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelected((current) => Math.max(0, current - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const target = filtered[selected]
      if (target) onOpen(target.id)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }

  return (
    <div className="palette-scrim" onMouseDown={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={manage ? t("页面列表") : t("打开页面")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="page-manager-title">
          <h2>{manage ? t("页面列表") : t("打开页面")}</h2>
          <span className="palette-count mono" aria-label={t("匹配 {0} 个页面", filtered.length)}>{filtered.length}</span>
          <button className="icon-btn" type="button" title={t("关闭")} aria-label={t("关闭页面列表")} onClick={onClose}>
            <IconClose />
          </button>
        </header>
        <div className="palette-search">
          <IconSearch />
          <input
            ref={inputRef}
            value={query}
            placeholder={t("搜索")}
            aria-label={t("搜索页面")}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>

        <div className="palette-list" role="listbox" ref={listRef}>
          {filtered.map((page, index) => (
            <div className="page-list-item" key={page.id} role="presentation">
            <button
              data-index={index}
              role="option"
              aria-label={page.name}
              aria-selected={index === selected}
              className={`palette-row${index === selected ? ' is-selected' : ''}`}
              style={{ ['--accent' as string]: accentFor(page.id) }}
              onMouseEnter={() => setSelected(index)}
              onClick={() => onOpen(page.id)}
            >
              <span className="palette-dot" />
              <span className="palette-name">{page.name}</span>
              <span className="palette-format mono">{FORMAT_MARK[page.format]}</span>
            </button>
            <button className="page-list-delete icon-btn" type="button"
              title={t("删除页面")} disabled={busy} aria-label={t("删除 {0}", page.name)} onClick={() => onDelete(page.id)}>
              <IconTrash />
            </button>
            </div>
          ))}
          {filtered.length === 0 ? <SurfaceNotice kind="search" title={t("没有匹配的页面。")} /> : null}
        </div>

        {manage && deletedPages.length > 0 ? (
          <section className="palette-merged" aria-label={t("已删除")}>
            <h4>{t("已删除")}</h4>
            {deletedPages.filter(({ name }) => name.toLocaleLowerCase('zh-CN').includes(query.trim().toLocaleLowerCase('zh-CN')))
              .map((page) => (
                <div className="palette-merged-row" key={page.id}>
                  <span className="palette-merged-alias">{page.name}</span>
                  <button className="text-btn" disabled={busy} aria-label={t("恢复页面 {0}", page.name)} onClick={() => onRestore(page.id)}>{t("恢复页面")}</button>
                </div>
              ))}
          </section>
        ) : null}

        <div className="palette-foot">
          <button className="icon-btn" onClick={onCreateChat} title={t("新建 AI 对话")} aria-label={t("新建 AI 对话")}>
            <IconComment />
          </button>
          <button className="icon-btn" onClick={onCreateMap} title={t("新建思维导图")} aria-label={t("新建思维导图")}>
            <IconBranch />
          </button>
          <button className="icon-btn" onClick={onCreateUrl} title={t("链接页")}>
            <IconLink />
          </button>
          <button className="icon-btn" onClick={onImport} title={t("导入文件")}>
            <IconImport />
          </button>
          <button className="icon-btn" onClick={onCreate} title={t("新建页面")}>
            <IconPlus />
          </button>
        </div>
      </div>
    </div>
  )
}
