import { t } from '../lib/language'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { FacetSummary, MergedPageSummary, PageSummary, RelationBundle, RelationRole } from '@shared/types'
import { FORMAT_MARK } from '@shared/formats'
import { RELATION_LABEL } from '@shared/relations'
import { IconArrowUpRight, IconClose, IconMerge, IconPlus, IconReverseDirection } from './icons'
import { SurfaceNotice } from './SurfaceNotice'
import { PaperLight } from './PaperLight'
import { accentFor } from '../lib/colors'

export interface PanelAnchor {
  left: number
  top: number
  bottom: number
  button?: HTMLButtonElement
}

export interface RelationPanelProps {
  page: PageSummary
  mergeTarget?: PageSummary
  role: RelationRole
  bundle?: RelationBundle
  pages: PageSummary[]
  mergedPages: MergedPageSummary[]
  facets?: FacetSummary[]
  activeFacetId?: string
  onSelectFacet: (id: string) => void
  anchor: PanelAnchor
  onClose: () => void
  onCreateLinked: () => void
  onToggle: (role: RelationRole, pageId: string, linked: boolean) => Promise<void>
  onMerge: (survivorId: string, absorberId: string, onError?: (message: string) => void) => Promise<void>
  onUnmerge: (pageId: string) => void
  onOpenPage: (pageId: string) => void
}

const PANEL_W = 344
const PANEL_MARGIN = 12
const ANCHOR_GAP = 8

export function RelationPanel({
  page,
  mergeTarget,
  role,
  bundle,
  pages,
  mergedPages,
  facets = [],
  activeFacetId,
  onSelectFacet,
  anchor,
  onClose,
  onCreateLinked,
  onToggle,
  onMerge,
  onUnmerge,
  onOpenPage
}: RelationPanelProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [pending, setPending] = useState(false)
  const [reversed, setReversed] = useState(false)
  const [mergeError, setMergeError] = useState('')
  const [pairedAnchor, setPairedAnchor] = useState<PanelAnchor | null>(null)
  const merging = useRef(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const pickerTrigger = useRef<HTMLButtonElement>(null)
  const pairedButton = mergeTarget ? anchor.button : undefined

  useLayoutEffect(() => {
    if (!pairedButton) return
    // 退出配对时横幅收起，按目标按钮更新后的位置定位下拉框。
    const measure = (): void => {
      if (pairedButton.isConnected) setPairedAnchor(pairedButton.getBoundingClientRect())
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [pairedButton])
  const returnToList = (): void => {
    setQuery('')
    setConfirmId(null)
    setPicking(false)
    requestAnimationFrame(() => pickerTrigger.current?.focus())
  }

  const linked = role === 'common' ? [] : bundle?.[role] ?? []
  const names = useMemo(() => new Map(pages.map(({ id, name }) => [id, name])), [pages])
  const linkedPages = new Map(linked.map(({ pageId, pageName }) => [pageId, names.get(pageId) ?? pageName]))
  const candidates = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('zh-CN')
    return pages
      .filter((item) => item.id !== page.id && !item.isOverview)
      .filter((item) => !needle || item.name.toLocaleLowerCase('zh-CN').includes(needle))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [page.id, pages, query])
  const pickerLabel = role === 'common' ? t("合并页面") : role === 'reference' ? t("引用自界面") : role === 'reasoning' ? t("推理至界面") : t("选择注释页面")
  const roleLabel = t(RELATION_LABEL[role])

  if (picking) {
    return (
      <div className="relation-picker-scrim" onPointerDown={(event) => {
        if (event.target === event.currentTarget) returnToList()
      }}>
        <div className="relation-panel relation-picker" role="dialog" aria-modal="true" aria-label={pickerLabel}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.stopPropagation()
              returnToList()
              return
            }
            if (event.key !== 'Tab') return
            const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')]
            const first = items[0]
            const last = items.at(-1)
            if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
              event.preventDefault()
              if (event.shiftKey) last?.focus()
              else first?.focus()
            }
          }}>
          <header className="relation-panel-head">
            <strong>{pickerLabel}</strong>
            <button className="icon-btn" aria-label={t("关闭页面选择")} onClick={returnToList}><IconClose /></button>
          </header>
          <label className="relation-search">
            <input autoFocus type="search" aria-label={t("搜索页面")} placeholder={t("搜索页面")} value={query}
              onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="relation-list" role="group" aria-label={t("可选页面")}>
             {role === 'common' ? candidates.map((item) => (
              <button key={item.id} type="button" className={`relation-row relation-jump${confirmId === item.id ? ' is-linked' : ''}`}
                aria-pressed={confirmId === item.id} onClick={() => setConfirmId(item.id)}>
                <span className="relation-dot" style={{ ['--accent' as string]: accentFor(item.id) }} />
                <span className="relation-name">{item.name}</span>
                <span className="mono">{FORMAT_MARK[item.format]}</span>
              </button>
            )) : candidates.map((item) => (
              <label className={linkedPages.has(item.id) ? 'relation-row is-linked' : 'relation-row'} key={item.id}>
                <input type="checkbox" className="relation-check" checked={linkedPages.has(item.id)}
                  disabled={pending} onChange={async (event) => {
                    const checked = event.currentTarget.checked
                    setPending(true)
                    try {
                      await onToggle(role, item.id, checked)
                    } finally {
                      setPending(false)
                    }
                  }} />
                <span className="relation-dot" style={{ ['--accent' as string]: accentFor(item.id) }} />
                <span className="relation-name">{item.name}</span>
              </label>
            ))}
            {!candidates.length ? <SurfaceNotice kind="search" title={t("没有匹配的页面。")} role="status" /> : null}
          </div>
          {role === 'common' && confirmId ? (
            <div className="relation-confirm">
              <p>{t('将「{0}」合并到「{1}」？', pages.find(({ id }) => id === confirmId)?.name, page.name)}</p>
              <div className="relation-confirm-actions">
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirmId(null)}>{t("取消")}</button>
                <button className="btn btn-primary btn-sm" onClick={() => void onMerge(page.id, confirmId)}>
                  <IconMerge width={14} height={14} /> {t("确认合并")}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    )
  }

  const mergesIntoThis = mergedPages.filter((item) => item.mergedInto === page.id)

  const position = pairedAnchor ?? anchor
  const width = Math.min(PANEL_W, window.innerWidth - 2 * PANEL_MARGIN)
  const left = Math.max(PANEL_MARGIN, Math.min(position.left, window.innerWidth - width - PANEL_MARGIN))
  const heightLimit = Math.min(window.innerHeight * 0.66, 560)
  const top = position.bottom + ANCHOR_GAP
  const bottom = window.innerHeight - position.top + ANCHOR_GAP
  const spaceBelow = window.innerHeight - top - PANEL_MARGIN
  const spaceAbove = window.innerHeight - bottom - PANEL_MARGIN
  const above = spaceBelow < heightLimit && spaceAbove > spaceBelow
  const maxHeight = Math.min(heightLimit, above ? spaceAbove : spaceBelow)

  const absorber = reversed ? mergeTarget : page
  const survivor = reversed ? page : mergeTarget
  const dismiss = (): void => {
    if (merging.current) return
    onClose()
    if (pairedButton) requestAnimationFrame(() => pairedButton.focus({ preventScroll: true }))
  }
  const confirmMerge = async (): Promise<void> => {
    if (merging.current || !absorber || !survivor) return
    merging.current = true
    panelRef.current?.focus()
    setPending(true)
    setMergeError('')
    try {
      await onMerge(survivor.id, absorber.id, setMergeError)
    } finally {
      merging.current = false
      setPending(false)
    }
  }

  return (
    <>
      <div className="relation-scrim" onPointerDown={dismiss} />
      <div
        className={`relation-panel${mergeTarget ? ' relation-panel--paired-merge' : ''}`}
        ref={panelRef}
        role="dialog"
        aria-label={mergeTarget ? t("确认合并") : t("{0} 的{1}", page.name, roleLabel)}
        tabIndex={mergeTarget ? -1 : undefined}
        style={{ left, width, maxHeight, ...(above ? { bottom } : { top }) }}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (mergeTarget && event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            dismiss()
          }
        }}
      >
        {absorber && survivor ? (
          <div className="relation-confirm relation-confirm--paired">
            <p aria-live="polite">{t('将「{0}」合并到「{1}」？', absorber.name, survivor.name)}</p>
            {mergeError ? <p className="relation-merge-error" role="alert">{mergeError}</p> : null}
            <div className="relation-confirm-actions">
              <button type="button" className="icon-btn relation-merge-reverse" title={t("交换合并方向")} aria-label={t("交换合并方向")}
                disabled={pending} onClick={() => { setReversed((value) => !value); setMergeError('') }}>
                <IconReverseDirection width={16} height={16} />
              </button>
              <button type="button" className="btn btn-ghost btn-sm" autoFocus disabled={pending} onClick={dismiss}>{t("取消")}</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => void confirmMerge()}>
                <IconMerge width={14} height={14} /> {pending ? t("正在合并") : t("确认合并")}
              </button>
            </div>
          </div>
        ) : role === 'common' ? (
          <div className="relation-panel-body">
            {mergesIntoThis.length > 0 ? (
              <section className="relation-merged">
                <h5>{t("已并入本页")}</h5>
                {mergesIntoThis.map((item) => (
                  <div className="relation-merged-row" key={item.id}>
                    <span className="relation-merged-name">{item.alias}</span>
                    <button className="text-btn" onClick={() => onUnmerge(item.id)}>
                      {t("拆开组合页")}
                    </button>
                  </div>
                ))}
              </section>
            ) : null}

            <div className="relation-list">
              {facets.length > 1 ? facets.map((facet, index) => (
                <button key={facet.id} type="button" className="relation-row relation-jump"
                  aria-current={facet.id === activeFacetId ? 'page' : undefined}
                  onClick={() => onSelectFacet(facet.id)}>
                  <span className="relation-name">{t('第 {0} 个内容页', index + 1)}</span>
                  <span className="mono">{FORMAT_MARK[facet.format]}</span>
                </button>
              )) : <SurfaceNotice kind="stack" title={t('只有一个内容页')} detail={t('合并另一页可组成组合页。')} />}
            </div>
            <div className="relation-panel-actions relation-panel-actions--merge">
              <button type="button" className="merge-launch" ref={pickerTrigger} aria-haspopup="dialog" onClick={() => setPicking(true)}>
                <span className="merge-art" aria-hidden="true"><PaperLight /><IconMerge width={18} height={18} /></span>
                <span>{t('合并页面')}</span><IconArrowUpRight />
              </button>
            </div>
          </div>
        ) : (
          <div className="relation-panel-body">
            <div className="relation-list" role="group" aria-label={roleLabel}>
              {[...linkedPages].map(([id, name]) => (
                <button className="relation-row relation-jump" key={id} onClick={() => onOpenPage(id)}>
                  <span className="relation-dot" style={{ ['--accent' as string]: accentFor(id) }} />
                  <span className="relation-name">{name}</span>
                </button>
              ))}
              {!linkedPages.size ? <SurfaceNotice kind={role === 'source' ? 'file' : 'links'}
                title={role === 'source' ? t("暂无原文") : t("暂无{0}页面", roleLabel)} /> : null}
            </div>

            {role !== 'source' ? <div className="relation-panel-actions">
              <button className="btn btn-ghost btn-sm" onClick={onCreateLinked}>
                <IconPlus width={14} height={14} />
                {t('新建页面并{0}', roleLabel)}
              </button>
              <button className="btn btn-ghost btn-sm" ref={pickerTrigger} aria-haspopup="dialog"
                onClick={() => setPicking(true)}>
                {pickerLabel}
              </button>
            </div> : null}
          </div>
        )}
      </div>
    </>
  )
}
