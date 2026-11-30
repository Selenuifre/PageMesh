import { t } from '../lib/language'
import { ExternalOpenButton } from './ExternalOpenButton'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { JSX } from 'react'
import type {
  ExcerptMark,
  MoveFacetInput,
  PageDetail,
  PageFormat,
  PageSummary,
  PaneLayout,
  RelationBundle,
  RelationRole,
  SetWebModeInput
} from '@shared/types'
import { FORMAT_MARK } from '@shared/formats'
import { normalizeAnnotationMarkdown } from '@shared/excerpt'
import { isPublisherUrl } from '@shared/web'
import type { PaneFrame } from './PaneGrid'
import { MarkdownPage } from './MarkdownPage'
import { AiChatPage } from './AiChatPage'
import { AiMarkdown } from './AiMarkdown'
import { useAiWorkspace } from './AiWorkspace'
import { TextMarkContext, usePaneTextMarks } from './TextMarks'
import { ExcerptMarkScope } from './ExcerptMarks'
import { DocumentView, type ExcerptDraft } from './DocumentView'
import { RelationChips, RELATION_MIME, type RelationDraft } from './RelationChips'
import type { PanelAnchor } from './RelationPanel'
import {
  IconArrowUpRight,
  IconBookmark,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconTrash,
  IconImport,
  IconExport,
  IconKey,
  IconLayers,
  IconMarkJump,
  IconMovePageLeft,
  IconMovePageRight,
  IconPlus,
  IconPopOut,
  IconSearch,
  IconSparkle
} from './icons'
import { accentFor } from '../lib/colors'
import { errorMessage, unwrap } from '../lib/api'

const MindMapPage = lazy(() => import('./MindMapPage'))
const OverviewGraph = lazy(() => import('./OverviewGraph'))

export interface RelationDragPayload {
  pageId: string
  role: RelationRole
}

export interface PaneProps {
  pane: PaneLayout
  hidden?: boolean
  detached?: boolean
  poppedOut: boolean
  windowOpening: boolean
  onPopOut?: (detail: PageDetail) => void
  page?: PageSummary
  detail?: PageDetail
  facets?: PageDetail['facets']
  frame: PaneFrame
  relations?: RelationBundle
  draft: RelationDraft | null
  notebookId: string
  notebookName: string
  graphRevision: number
  webLive: boolean
  webUncovered: boolean
  onOpenList: () => void
  onCreatePage: (format: PageFormat) => void
  onOpenPage: (pageId: string) => void
  onOpenAnnotation: (pageId: string, facetId: string) => void
  onRegenerateAnnotation: (source: PageDetail, mark: ExcerptMark) => void
  onUndoAnnotation: (source: PageDetail, mark: ExcerptMark) => void
  onDelete: (id: string) => void
  onFormat: (detail: PageDetail) => void
  onClosePage: (paneId: string) => void
  onRename: (pageId: string, name: string) => Promise<void>
  onEditSummary: (pageId: string) => void
  onSaveContent: (pageId: string, facetId: string, content: string) => Promise<void>
  onExcerpt: (source: PageDetail, draft: ExcerptDraft, ai?: boolean) => void
  aiNote?: { id: string; text: string; regenerating?: boolean }
  onRelink: (assetId: string) => void
  onWebExcerpt: (source: PageDetail, ai?: boolean) => void
  onWebScreenshot: (source: PageDetail, ai?: boolean) => void
  onWebArchive: (source: PageDetail) => void
  onWebModeChange: (input: SetWebModeInput) => Promise<void>
  onOpenExternal: (url: string) => Promise<void>
  onOpenVault: (facetId: string, origin: string, title: string) => void
  onSelectFacet: (paneId: string, facetId: string) => void
  onMoveFacet: (input: MoveFacetInput) => Promise<void>
  onOpenRole: (page: PageSummary, role: RelationRole, anchor: PanelAnchor) => void
  onStartDraft: (page: PageSummary, role: RelationRole) => void
  onDropRelation: (payload: RelationDragPayload, targetPageId: string) => void
}

export function readRelationDrag(event: React.DragEvent<HTMLElement>): RelationDragPayload | null {
  const raw = event.dataTransfer.getData(RELATION_MIME)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<RelationDragPayload>
    if (typeof parsed.pageId !== 'string' || typeof parsed.role !== 'string') return null
    return { pageId: parsed.pageId, role: parsed.role as RelationRole }
  } catch {
    return null
  }
}

export function Pane({
  pane,
  hidden,
  detached,
  poppedOut,
  windowOpening,
  onPopOut,
  page,
  detail,
  facets,
  frame,
  relations,
  draft,
  notebookId,
  notebookName,
  graphRevision,
  webLive,
  webUncovered,
  onOpenList,
  onCreatePage,
  onOpenPage,
  onOpenAnnotation,
  onRegenerateAnnotation,
  onUndoAnnotation,
  onDelete,
  onFormat,
  onClosePage,
  onRename,
  onEditSummary,
  onSaveContent,
  onExcerpt,
  aiNote,
  onRelink,
  onWebExcerpt,
  onWebScreenshot,
  onWebArchive,
  onWebModeChange,
  onOpenExternal,
  onOpenVault,
  onSelectFacet,
  onMoveFacet,
  onOpenRole,
  onStartDraft,
  onDropRelation
}: PaneProps): JSX.Element {
  const { onToast, onReferenceOverlay } = useAiWorkspace()
  const hasTextMarks = Boolean(detail && !poppedOut && !detail.isOverview &&
    (['markdown', 'docx', 'pptx', 'pdf'].includes(detail.format) || detail.web?.archive))
  const textMarks = usePaneTextMarks(hasTextMarks ? detail?.facetId : undefined, onToast)
  const [renaming, setRenaming] = useState(false)
  const [draftName, setDraftName] = useState(page?.name ?? '')
  const [dropTarget, setDropTarget] = useState(false)
  const [switchingWebMode, setSwitchingWebMode] = useState(false)
  const [movingFacet, setMovingFacet] = useState(false)
  const [exporting, setExporting] = useState(false)
  const canExport = detail && (detail.format === 'markdown' || (detail.asset && detail.asset.storage !== 'url'))

  const exportFile = async (): Promise<void> => {
    if (!detail || exporting) return
    setExporting(true)
    try {
      if (await unwrap(window.pagemesh.files.export(detail.facetId))) onToast(t('已导出文件'))
    } catch (error) {
      onToast(errorMessage(error))
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    setDraftName(page?.name ?? '')
    setRenaming(false)
  }, [page?.id, page?.name])

  const commitRename = (): void => {
    setRenaming(false)
    const next = draftName.trim()
    if (!page || !next || next === page.name) return
    void onRename(page.id, next).catch(() => undefined)
  }

  const currentFacet = facets?.find(({ id }) => id === pane.facetId) ?? facets?.find(({ id }) => id === detail?.facetId)
  const selected = Math.max(0, facets?.findIndex(({ id }) => id === currentFacet?.id) ?? 0)
  const format = currentFacet?.format ?? page?.format
  const turn = (offset: number): void => {
    const next = facets?.[selected + offset]
    if (next) onSelectFacet(pane.id, next.id)
  }
  const moveFacet = async (offset: MoveFacetInput['offset']): Promise<void> => {
    if (!page || !currentFacet || movingFacet) return
    setMovingFacet(true)
    try {
      await onMoveFacet({ pageId: page.id, facetId: currentFacet.id, offset })
    } finally {
      setMovingFacet(false)
    }
  }
  const accent = page ? accentFor(page.id) : 'var(--line)'
  const web = detail?.web
  const backdrop = detail && !poppedOut && detail.format !== 'web' && detail.format !== 'embed'
  const displayName = page?.isOverview ? t(page.name) : page?.name

  return (
    <section
      className={`pane${dropTarget ? ' is-drop-target' : ''}`}
      hidden={hidden}
      aria-label={displayName ?? t("空窗格")}
      style={{ ['--accent' as string]: accent }}
      onDragOver={(event) => {
        if (!page || !event.dataTransfer.types.includes(RELATION_MIME)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'link'
        setDropTarget(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setDropTarget(false)
      }}
      onDrop={(event) => {
        setDropTarget(false)
        if (!page) return
        const payload = readRelationDrag(event)
        if (!payload) return
        event.preventDefault()
        onDropRelation(payload, page.id)
      }}
    >
      <header className={`pane-head${frame.isActive ? ' is-active' : ''}`} onPointerDown={detached ? undefined : frame.onDragStart}>
        {!detached && page ? <span className="pane-move-handle" title={t("按住拖动窗格")} aria-hidden="true" /> : null}
        {facets && facets.length > 1 && !poppedOut ? (
          <div className="pane-nav no-drag" role="group" aria-label={t("切换内容页")}>
            <button type="button" className="pane-icon-btn pane-reorder-btn" title={t("前移一页")} aria-label={t("前移一页")}
              disabled={movingFacet || !currentFacet || selected === 0} onClick={() => void moveFacet(-1)}>
              <IconMovePageLeft />
            </button>
            <button className="pane-icon-btn" title={t("上一个内容页")} aria-label={t("上一个内容页")}
              disabled={selected === 0} onClick={() => turn(-1)}>
              <IconChevronLeft />
            </button>
            <span className="pane-page-number mono" role="status"
              aria-label={t("第 {0} 个内容页，共 {1} 个", selected + 1, facets.length)} title={t("第 {0} 个内容页，共 {1} 个", selected + 1, facets.length)}>
              {selected + 1} / {facets.length}
            </span>
            <button className="pane-icon-btn" title={t("下一个内容页")} aria-label={t("下一个内容页")}
              disabled={selected >= facets.length - 1} onClick={() => turn(1)}>
              <IconChevronRight />
            </button>
            <button type="button" className="pane-icon-btn pane-reorder-btn" title={t("后移一页")} aria-label={t("后移一页")}
              disabled={movingFacet || !currentFacet || selected >= facets.length - 1} onClick={() => void moveFacet(1)}>
              <IconMovePageRight />
            </button>
          </div>
        ) : null}
        {format ? <span className="format-mark mono">{FORMAT_MARK[format]}</span> : null}

        {renaming ? (
          <input
            className="pane-name-input"
            aria-label={t("页面名称")}
            value={draftName}
            maxLength={64}
            autoFocus
            onChange={(event) => setDraftName(event.target.value)}
            onBlur={commitRename}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitRename()
              if (event.key === 'Escape') {
                setDraftName(page?.name ?? '')
                setRenaming(false)
              }
            }}
          />
        ) : (
          <span
            className="pane-name"
            title={page && !page.isOverview && !poppedOut ? t("{0} · 双击重命名", page.name) : displayName}
            role={page && !page.isOverview && !poppedOut ? 'button' : undefined}
            tabIndex={page && !page.isOverview && !poppedOut ? 0 : undefined}
            aria-label={page && !page.isOverview && !poppedOut ? t("重命名页面 {0}", page.name) : undefined}
            onDoubleClick={page && !page.isOverview && !poppedOut ? () => setRenaming(true) : undefined}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== 'F2' && event.key !== ' ') return
              event.preventDefault()
              setRenaming(true)
            }}
          >
            {displayName ?? ''}
          </span>
        )}

        {page && !page.isOverview && !aiNote && !poppedOut ? (
          <RelationChips
            pageId={page.id}
            pageName={page.name}
            bundle={relations}
            draft={draft}
            onOpenRole={(role, anchor) => onOpenRole(page, role, anchor)}
            onStartDraft={(role) => onStartDraft(page, role)}
            onDragRole={(role, event) => {
              event.dataTransfer.setData(RELATION_MIME, JSON.stringify({ pageId: page.id, role }))
              event.dataTransfer.effectAllowed = 'link'
            }}
          />
        ) : null}

        {detail?.asset && detail.asset.storage !== 'copy' ? (
          <span className="asset-mode mono" title={detail.asset.storage === 'link' ? t("原文件链接") : t("网络地址")}>
            {detail.asset.storage === 'link' ? 'LINK' : 'URL'}
          </span>
        ) : null}

        {detail && web && !poppedOut && web.mode !== 'bookmark' && isPublisherUrl(web.url) ? (
          <button
            className="doc-btn web-mode-switch no-drag"
            disabled={switchingWebMode}
            onClick={() => {
              setSwitchingWebMode(true)
              void onWebModeChange({
                facetId: detail.facetId,
                mode: web.mode === 'browser' ? 'live' : 'browser'
              }).finally(() => setSwitchingWebMode(false))
            }}
          >
            {web.mode === 'browser' ? t("长文阅读") : t("浏览器模式")}
          </button>
        ) : null}

        <div className="pane-actions no-drag">
          {page ? (
            <>
              {detail?.format === 'web' && detail.web ? (
                <ExternalOpenButton className="pane-icon-btn" url={detail.web.url} onOpen={onOpenExternal}>
                  <IconArrowUpRight />
                </ExternalOpenButton>
              ) : null}
              {detail?.format === 'embed' && detail.embed ? (
                <ExternalOpenButton className="pane-icon-btn" url={detail.embed.url} onOpen={onOpenExternal}>
                  <IconArrowUpRight />
                </ExternalOpenButton>
              ) : null}
              {detail?.format === 'web' && detail.web?.mode === 'live' && detail.web.state !== 'archived' && webLive && !poppedOut ? (
                <>
                  <button
                    className="pane-icon-btn"
                    title={t("填充密码")}
                    onClick={() => {
                      try {
                        onOpenVault(
                          detail.facetId,
                          new URL(detail.web?.url ?? '').origin,
                          detail.web?.title || page.name
                        )
                      } catch {
                        // 地址异常时不提供填充入口
                      }
                    }}
                  >
                    <IconKey />
                  </button>
                  <button className="pane-icon-btn" title={t("摘录网页选区")} onClick={() => onWebExcerpt(detail)}>
                    <IconBookmark />
                  </button>
                  <button className="pane-icon-btn" title={t("为网页选区生成 AI 注释")} onClick={() => onWebExcerpt(detail, true)}>
                    <IconSparkle />
                  </button>
                  <button className="pane-icon-btn" title={t("截取网页视口")} onClick={() => onWebScreenshot(detail)}>
                    <IconLayers />
                  </button>
                  <button className="pane-icon-btn" title={t("存档为 PDF")} onClick={() => onWebArchive(detail)}>
                    <IconImport />
                  </button>
                </>
              ) : null}
              {hasTextMarks ? <div className="mark-navigation no-drag" role="group" aria-label={t("标记")}>
                <button type="button" className="pane-icon-btn" title={t("跳转至上一处标记")} aria-label={t("跳转至上一处标记")}
                  disabled={!textMarks.navigation.previous} onClick={() => textMarks.navigation.move(-1)}><IconMarkJump /></button>
                <button type="button" className="pane-icon-btn" title={t("跳转至下一处标记")} aria-label={t("跳转至下一处标记")}
                  disabled={!textMarks.navigation.next} onClick={() => textMarks.navigation.move(1)}><IconMarkJump next /></button>
              </div> : null}
              {canExport && !aiNote && !poppedOut ? (
                <button className="pane-icon-btn" title={t('导出当前文件')} aria-label={t('导出当前文件')}
                  disabled={exporting} onClick={() => void exportFile()}>
                  <IconExport />
                </button>
              ) : null}
              <button className="pane-icon-btn" title={t("摘要")} onClick={() => onEditSummary(page.id)}>
                <IconBookmark />
              </button>
              {detail && onPopOut && !aiNote && !poppedOut ? (
                <button className="pane-icon-btn" title={t("弹出为独立窗口")} aria-label={t("弹出为独立窗口")}
                  disabled={windowOpening} onClick={() => onPopOut(detail)}>
                  <IconPopOut />
                </button>
              ) : null}
              {detail && !detail.isOverview && !poppedOut ? (
                <button className="pane-icon-btn" title={t("更改内容页格式")} aria-label={t("更改内容页格式")} onClick={() => onFormat(detail)}>
                  <IconLayers />
                </button>
              ) : null}
              {!page.isOverview && !poppedOut ? (
                <button className="pane-icon-btn" title={t("删除页面")} aria-label={t("删除页面")} onClick={() => onDelete(page.id)}>
                  <IconTrash />
                </button>
              ) : null}
              {!detached ? <button className="pane-icon-btn" title={t("关闭页面")} onClick={() => onClosePage(pane.id)}>
                <IconClose />
              </button> : null}
            </>
          ) : null}
        </div>
      </header>

      <div className={`pane-body${backdrop ? ' has-page-wallpaper' : ''}`} inert={windowOpening} data-mark-wave={hasTextMarks && textMarks.wave} style={hasTextMarks ? textMarks.style : undefined}>
        {backdrop ? <div className="page-wallpaper" aria-hidden="true" /> : null}
        <TextMarkContext.Provider value={textMarks.context}>
        <ExcerptMarkScope facetId={poppedOut ? undefined : detail?.facetId} revision={graphRevision} onOpen={onOpenAnnotation}
          onMenuOverlay={onReferenceOverlay}
          onUndo={(mark) => { if (detail) onUndoAnnotation(detail, mark) }}
          onRegenerate={(mark) => { if (detail) onRegenerateAnnotation(detail, mark) }}>
        {!page ? (
          <EmptyPane onOpenList={onOpenList} onCreatePage={onCreatePage} />
        ) : !detail ? (
          <PaneLoading />
        ) : poppedOut ? (
          <div className="popped-out">
            <button className="btn btn-ghost" onClick={() => onPopOut?.(detail)}>
              <IconPopOut /> {t("转到独立窗口")}
            </button>
          </div>
        ) : detail.isOverview ? (
          <Suspense fallback={<PaneLoading />}>
            <OverviewGraph
              notebookId={notebookId}
              notebookName={notebookName}
              revision={graphRevision}
              onOpenPage={onOpenPage}
            />
          </Suspense>
        ) : aiNote && !aiNote.regenerating ? (
          <div className="ai-note-preview">
            <div className="ai-chat-bar">
              <span role="status">{t("正在生成注释…")}</span>
              <button className="text-btn" onClick={() => void window.pagemesh.ai.cancel(aiNote.id)}>{t("停止生成")}</button>
            </div>
            <div className="ai-note-content"><AiMarkdown content={normalizeAnnotationMarkdown(aiNote.text, true)} onError={onToast} /></div>
          </div>
        ) : detail.format === 'markdown' ? (
          <>
          {aiNote?.regenerating ? <div className="ai-chat-bar annotation-regenerating">
            <span role="status">{t("正在生成注释…")}</span>
            <button className="text-btn" onClick={() => void window.pagemesh.ai.cancel(aiNote.id)}>{t("停止生成")}</button>
          </div> : null}
          <MarkdownPage
            key={`${detail.id}:${detail.facetId}`}
            page={detail}
            onSave={(content) => onSaveContent(detail.id, detail.facetId, content)}
            onExcerpt={(excerpt, ai) => onExcerpt(detail, excerpt, ai)}
          />
          </>
        ) : detail.format === 'chat' ? (
          <AiChatPage key={detail.facetId} page={detail} />
        ) : detail.format === 'mindmap' ? (
          <Suspense fallback={<PaneLoading />}>
            <MindMapPage key={detail.facetId} page={detail}
              onSave={(content) => onSaveContent(detail.id, detail.facetId, content)}
              onExcerpt={(excerpt, ai) => onExcerpt(detail, excerpt, ai)} />
          </Suspense>
        ) : (
          <Suspense fallback={<PaneLoading />}>
            <DocumentView
              key={`${detail.facetId}:${detail.asset?.available === false ? 'missing' : 'ready'}`}
              page={detail}
              live={webLive}
              uncovered={webUncovered}
              placement={`${pane.rect.x},${pane.rect.y}`}
              onExcerpt={(draft, ai) => onExcerpt(detail, draft, ai)}
              onWebCapture={() => onWebScreenshot(detail, true)}
              onRelink={onRelink}
              onOpenExternal={onOpenExternal}
            />
          </Suspense>
        )}
        </ExcerptMarkScope>
        </TextMarkContext.Provider>
      </div>

      {!detached ? <div className="pane-resize no-drag" onPointerDown={frame.onResizeStart} title={t("调整窗格大小")} /> : null}
    </section>
  )
}

function PaneLoading(): JSX.Element {
  return (
    <div className="pane-loading">
      <span className="skeleton-line w-70" />
      <span className="skeleton-line w-90" />
      <span className="skeleton-line w-50" />
    </div>
  )
}

function EmptyPane({
  onOpenList,
  onCreatePage
}: {
  onOpenList: () => void
  onCreatePage: (format: PageFormat) => void
}): JSX.Element {
  return (
    <div className="empty-stage">
      <button
        className="empty-tile"
        onClick={() => onCreatePage('markdown')}
      >
        <IconPlus />
        <span>{t("新建")}</span>
      </button>
      <button className="empty-tile" onClick={onOpenList}>
        <IconSearch />
        <span>{t("打开")}</span>
      </button>
    </div>
  )
}

