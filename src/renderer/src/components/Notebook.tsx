import { systemMessage, t } from '../lib/language'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, JSX } from 'react'
import type { ImportProgress } from '@shared/api'
import type { AiJob, AiProvider, AiProviderOptionsInput, AiSaveChatInput } from '@shared/ai'
import type { AiOperationLink, AiOperationPermission, AiOperationResult } from '@shared/ai-operation'
import type {
  DeletedPage,
  ExcerptMark,
  ExcerptResult,
  FacetContent,
  ImportResult,
  LayoutDoc,
  MergedPageSummary,
  MoveFacetInput,
  NotebookOpen,
  OpenContext,
  PageDetail,
  PageFormat,
  PageSummary,
  RelationBundle,
  RelationRole,
  SetWebModeInput,
  WorkspaceBackground
} from '@shared/types'
import { applyPreset, currentPreset, makePane, restorePreset, stackPanes } from '@shared/layout'
import { PAIRED_ROLE, RELATION_LABEL } from '@shared/relations'
import {
  closePanePage,
  movePanePage,
  pruneLayoutPages,
  rectsOverlap,
  resolveOpenTarget,
  setPanePage,
  touchMru
} from '@shared/openRules'
import { errorMessage, unwrap } from '../lib/api'
import { flushEditors, registerWindowSave } from '../lib/contentSave'
import { IconChevronLeft, IconPlus, IconRestoreLayout, IconSearch } from './icons'
import { NotebookMenus, type NotebookMenu } from './NotebookMenus'
import { WindowControls } from './WindowControls'
import { PageList } from './PageList'
import { ChangeFormatDialog } from './ChangeFormatDialog'
import type { ChangeFormatInput } from '@shared/formats'
import { Pane } from './Pane'
import { PaneGrid, type WorkspacePoint } from './PaneGrid'
import { WorkspaceMenu } from './WorkspaceMenu'
import { WorkspaceBackgroundEditor } from './WorkspaceBackgroundEditor'
import { LinkPageDialog, type LinkPageDraft } from './LinkPageDialog'
import { VaultDialog, type VaultTarget } from './VaultDialog'
import type { ExcerptDraft } from './DocumentView'
import { RelationPanel, type PanelAnchor } from './RelationPanel'
import type { RelationDraft } from './RelationChips'
import type { RelationDragPayload } from './Pane'
import { AiSettings } from './AiSettings'
import { AiAnnotationDialog, type AiAnnotationDraft } from './AiAnnotationDialog'
import { AiWorkspaceContext } from './AiWorkspace'
import { AiAnnotationSettings } from './AiAnnotationSettings'
import { HelpDialog } from './HelpDialog'
import { MarkSettings } from './MarkSettings'
import { LanguageDialog } from './LanguageDialog'
import { UserGuide } from './UserGuide'
import { WebCaptureDialog } from './WebCaptureDialog'

export interface NotebookProps {
  open: NotebookOpen
  detached?: boolean
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onExit: () => void
  onSaveCopy?: () => void
  onRenameNotebook?: () => void
  tourOpen: boolean
  onTour: () => void
}

interface ToastState {
  message: string
  action?: { label: string; run: () => void }
}

interface PageDestination { paneId?: string; point?: WorkspacePoint; manage?: boolean }

interface WorkspaceMenuState extends PageDestination { x: number; y: number }

interface PanelState {
  pageId: string
  role: RelationRole
  anchor: PanelAnchor
  mergeTargetId?: string
}

function editableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"], .cm-editor'))
}

export function Notebook({ open, detached, theme, onToggleTheme, onExit, onSaveCopy, onRenameNotebook, tourOpen, onTour }: NotebookProps): JSX.Element {
  const [layout, setLayout] = useState<LayoutDoc>(() => ({ ...open.layout, presetId: currentPreset(open.layout).id }))
  const [pages, setPages] = useState<PageSummary[]>(open.pages)
  const [details, setDetails] = useState<Record<string, PageDetail>>({})
  const [facetContents, setFacetContents] = useState<Record<string, FacetContent>>({})
  const [pageList, setPageList] = useState<PageDestination | null>(null)
  const [deletedPages, setDeletedPages] = useState<DeletedPage[]>([])
  const [formatPage, setFormatPage] = useState<PageDetail | null>(null)
  const pageMutation = useRef(false)
  const [pageMutationBusy, setPageMutationBusy] = useState(false)
  const [summaryPageId, setSummaryPageId] = useState<string | null>(null)
  const [summaryDraft, setSummaryDraft] = useState('')
  const [menuOpen, setMenuOpen] = useState<NotebookMenu | null>(null)
  const [languageOpen, setLanguageOpen] = useState(false)
  const [guidePaneId, setGuidePaneId] = useState<string>()
  const [workspaceMenu, setWorkspaceMenu] = useState<WorkspaceMenuState | null>(null)
  const [markSettingsOpen, setMarkSettingsOpen] = useState(false)
  const [annotationConflict, setAnnotationConflict] = useState<{ source: PageDetail; mark: ExcerptMark; revision: number }>()
  const [backgroundOpen, setBackgroundOpen] = useState(false)
  const [background, setBackground] = useState<WorkspaceBackground>({ color: '', opacity: 0.25 })
  const closeWorkspaceMenu = useCallback(() => setWorkspaceMenu(null), [])
  const [toast, setToast] = useState<ToastState | null>(null)
  const [relations, setRelations] = useState<Record<string, RelationBundle>>({})
  const [mergedPages, setMergedPages] = useState<MergedPageSummary[]>([])
  const [draft, setDraftState] = useState<RelationDraft | null>(null)
  const [panel, setPanel] = useState<PanelState | null>(null)
  const [graphRevision, setGraphRevision] = useState(0)
  const [importing, setImporting] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [linkDestination, setLinkDestination] = useState<PageDestination | null>(null)
  const [vaultOpen, setVaultOpen] = useState(false)
  const [vaultTarget, setVaultTarget] = useState<VaultTarget | undefined>(undefined)
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false)
  const [aiAnnotationSettingsOpen, setAiAnnotationSettingsOpen] = useState(false)
  const [operationPermission, setOperationPermission] = useState<AiOperationPermission>('confirm')
  const [referenceOverlays, setReferenceOverlays] = useState(0)
  const setReferenceOverlay = useCallback((open: boolean) => setReferenceOverlays((count) => count + (open ? 1 : -1)), [])
  const [aiProviders, setAiProviders] = useState<AiProvider[]>([])
  const [aiProvider, setAiProvider] = useState('')
  const [aiAnnotationDraft, setAiAnnotationDraft] = useState<AiAnnotationDraft | null>(null)
  const [webCapture, setWebCapture] = useState<{ source: PageDetail; dataUrl: string } | null>(null)
  const capturingWeb = useRef(false)
  const [aiNote, setAiNote] = useState<{ id: string; facetId: string; text: string; regenerating?: boolean } | null>(null)
  const [detachedIds, setDetachedIds] = useState<string[] | null>(null)
  const [openingWindow, setOpeningWindow] = useState<string | null>(null)
  const aiAnnotationRequest = useRef<string | null>(null)

  const layoutRef = useRef(layout)
  const pagesRef = useRef(pages)
  const detailsRef = useRef(details)
  const facetContentsRef = useRef(facetContents)
  const facetLoadingRef = useRef(new Set<string>())
  const draftRef = useRef<RelationDraft | null>(null)
  const saveTimerRef = useRef<number | undefined>(undefined)
  const toastTimerRef = useRef<number | undefined>(undefined)

  layoutRef.current = layout
  pagesRef.current = pages
  detailsRef.current = details
  facetContentsRef.current = facetContents
  draftRef.current = draft

  const notebookId = open.notebook.id
  const providerId = aiProviders.some(({ id }) => id === aiProvider) ? aiProvider : aiProviders[0]?.id ?? ''

  const loadAiProviders = useCallback(async (selected?: string): Promise<void> => {
    setAiProviders(await unwrap(window.pagemesh.ai.providers()))
    if (selected) setAiProvider(selected)
  }, [])

  const setAiProviderOptions = useCallback(async (input: AiProviderOptionsInput): Promise<void> => {
    await unwrap(window.pagemesh.ai.setProviderOptions(input))
    await loadAiProviders()
  }, [loadAiProviders])

  const showToast = useCallback((message: string, action?: ToastState['action']) => {
    if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current)
    setToast({ message, action })
    toastTimerRef.current = window.setTimeout(
      () => {
        toastTimerRef.current = undefined
        setToast((current) => (current?.message === message ? null : current))
      },
      action ? 6000 : 4200
    )
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  useEffect(() => {
    void loadAiProviders().catch((cause) => showToast(errorMessage(cause)))
    return () => {
      const id = aiAnnotationRequest.current
      aiAnnotationRequest.current = null
      if (id) void window.pagemesh.ai.cancel(id)
    }
  }, [loadAiProviders, showToast])

  useEffect(() => {
    let request = 0
    const load = (): void => {
      const id = ++request
      void unwrap(window.pagemesh.backgrounds.get()).then((next) => {
        if (id === request) setBackground(next)
      }).catch((cause) => { if (id === request) showToast(errorMessage(cause)) })
    }
    const unsubscribe = window.pagemesh.window.onNotebookChanged(load)
    load()
    return () => { request++; unsubscribe() }
  }, [showToast])

  useEffect(() => {
    let request = 0
    const load = (): void => {
      const id = ++request
      void unwrap(window.pagemesh.ai.operationPermission()).then((permission) => {
        if (id === request) setOperationPermission(permission)
      }).catch((cause) => { if (id === request) showToast(errorMessage(cause)) })
    }
    const unsubscribe = window.pagemesh.window.onNotebookChanged(load)
    load()
    return () => { request++; unsubscribe() }
  }, [showToast])

  const schedulePersist = useCallback(
    (next: LayoutDoc) => {
      if (detached) return
      if (saveTimerRef.current !== undefined) window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = undefined
        void window.pagemesh.layout
          .save({ notebookId: open.notebook.id, layout: next })
          .then((result) => {
            if (!result.ok) showToast(systemMessage(result.error.message))
          })
          .catch((cause) => {
            showToast(errorMessage(cause))
          })
      }, 480)
    },
    [detached, open.notebook.id, showToast]
  )

  const commitLayout = useCallback(
    (next: LayoutDoc) => {
      const previous = layoutRef.current
      setGuidePaneId((id) => {
        if (!id) return undefined
        const before = previous.panes.find((pane) => pane.id === id)
        const after = next.panes.find((pane) => pane.id === id)
        return after && before?.pageId === after.pageId && before?.facetId === after.facetId ? id : undefined
      })
      layoutRef.current = next
      setLayout(next)
      schedulePersist(next)
    },
    [schedulePersist]
  )

  useEffect(() => {
    if (detached) return
    const save = async (): Promise<void> => {
      if (saveTimerRef.current !== undefined) window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = undefined
      await unwrap(window.pagemesh.layout.save({ notebookId: open.notebook.id, layout: layoutRef.current }))
    }
    const unregister = registerWindowSave(save)
    return () => {
      unregister()
      void save().catch(console.error)
    }
  }, [detached, open.notebook.id])

  const ensureDetail = useCallback(async (pageId: string, refresh = false): Promise<PageDetail> => {
    const cached = detailsRef.current[pageId]
    if (cached && !refresh) return cached
    const detail = await unwrap(window.pagemesh.pages.get(pageId))
    const next = { ...detailsRef.current, [pageId]: detail }
    detailsRef.current = next
    setDetails(next)
    return detail
  }, [])

  const openPageIds = useCallback((): string[] => {
    return layoutRef.current.panes.map((pane) => pane.pageId).filter((id): id is string => Boolean(id))
  }, [])

  const refreshRelations = useCallback(
    async (pageIds: string[]) => {
      const unique = [...new Set(pageIds.filter(Boolean))]
      if (unique.length === 0) return
      try {
        const entries = await Promise.all(
          unique.map(async (pageId) => [pageId, await unwrap(window.pagemesh.relations.list(pageId))] as const)
        )
        setRelations((previous) => {
          const next = { ...previous }
          for (const [pageId, bundle] of entries) next[pageId] = bundle
          return next
        })
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [showToast]
  )

  const panePageKey = useMemo(
    () =>
      layout.panes
        .map((pane) => pane.pageId ?? '')
        .filter(Boolean)
        .join('|'),
    [layout.panes]
  )

  useEffect(() => {
    void refreshRelations(panePageKey ? panePageKey.split('|') : [])
  }, [panePageKey, refreshRelations])

  useEffect(() => {
    for (const pane of layout.panes) {
      if (pane.pageId && !detailsRef.current[pane.pageId]) {
        void ensureDetail(pane.pageId).catch((cause) => showToast(errorMessage(cause)))
      }
    }
  }, [ensureDetail, layout.panes, showToast])

  const loadMerged = useCallback(async () => {
    try {
      setMergedPages(await unwrap(window.pagemesh.pages.listMerged(notebookId)))
    } catch (cause) {
      showToast(errorMessage(cause))
    }
  }, [notebookId, showToast])

  useEffect(() => {
    void loadMerged()
  }, [loadMerged])

  const applySnapshot = useCallback((next: NotebookOpen) => {
    pagesRef.current = next.pages
    setPages(next.pages)
    if (!detached) {
      const restored = { ...next.layout, presetId: currentPreset(next.layout).id }
      layoutRef.current = restored
      setLayout(restored)
    }
    // 合并/撤销会改变内容页数量，清空缓存让打开的窗格重新取详情
    detailsRef.current = {}
    setDetails({})
    facetContentsRef.current = {}
    setFacetContents({})
  }, [detached])

  const reload = useCallback(async () => {
    const next = await unwrap(window.pagemesh.notebooks.current())
    if (!next || next.notebook.id !== notebookId) return
    applySnapshot(next)
    await loadMerged()
    await refreshRelations(openPageIds())
    setGraphRevision((value) => value + 1)
  }, [applySnapshot, loadMerged, notebookId, openPageIds, refreshRelations])

  const refreshOpenDetails = useCallback(async (ids: string[], invalidateFacets = false) => {
    const fresh = await Promise.all(ids.map(async (id) => {
      const result = await window.pagemesh.pages.get(id)
      if (!result.ok) return null
      const detail = result.data
      const selected = layoutRef.current.panes.find((pane) => pane.pageId === id)?.facetId
      const facet = selected && selected !== detail.facetId && detail.facets.some(({ id }) => id === selected)
        ? await unwrap(window.pagemesh.pages.facet(selected))
        : undefined
      return { detail, facet }
    }))
    const nextDetails = { ...detailsRef.current }
    const nextFacets = { ...facetContentsRef.current }
    if (invalidateFacets) {
      for (const [id, facet] of Object.entries(nextFacets)) {
        if (ids.includes(facet.pageId)) delete nextFacets[id]
      }
    }
    for (const item of fresh) {
      if (!item) continue
      nextDetails[item.detail.id] = item.detail
      if (item.facet) nextFacets[item.facet.facetId] = item.facet
    }
    detailsRef.current = nextDetails
    facetContentsRef.current = nextFacets
    setDetails(nextDetails)
    setFacetContents(nextFacets)
  }, [])

  useEffect(() => {
    let disposed = false
    let revision = 0
    let previous: string[] = []
    const apply = async (next: string[] | null): Promise<void> => {
      if (disposed) return
      const current = ++revision
      const returning = previous.filter((id) => !next?.includes(id) && Boolean(detailsRef.current[id]))
      if (returning.length) await refreshOpenDetails(returning, true)
      if (disposed || current !== revision) return
      previous = next ?? []
      setDetachedIds(next)
    }
    const update = (next: string[] | null): void => {
      void apply(next).catch((cause) => showToast(errorMessage(cause)))
    }
    const unsubscribe = window.pagemesh.window.onDetachedPages(update)
    void unwrap(window.pagemesh.window.detachedPages()).then((next) => {
      if (!revision) update(next)
    }).catch((cause) => showToast(errorMessage(cause)))
    return () => { disposed = true; unsubscribe() }
  }, [refreshOpenDetails, showToast])

  useEffect(() => {
    let disposed = false
    let timer: number | undefined
    const unsubscribe = window.pagemesh.window.onNotebookChanged(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        void (async () => {
          const list = await unwrap(window.pagemesh.pages.list(notebookId))
          if (disposed) return
          setPages(list)
          pagesRef.current = list
          const live = new Set(list.map(({ id }) => id))
          const ids = openPageIds().filter((id) => live.has(id))
          if (!detached) {
            const current = layoutRef.current
            const pruned = pruneLayoutPages(current, live)
            if (pruned.panes.some((pane, i) => pane !== current.panes[i])) commitLayout(pruned)
          }
          await Promise.all([refreshOpenDetails(ids), refreshRelations(ids), loadMerged(), loadAiProviders()])
          if (!disposed) setGraphRevision((value) => value + 1)
        })().catch((cause) => showToast(errorMessage(cause)))
      }, 80)
    })
    return () => { disposed = true; window.clearTimeout(timer); unsubscribe() }
  }, [commitLayout, detached, loadAiProviders, loadMerged, notebookId, openPageIds, refreshOpenDetails, refreshRelations, showToast])

  const popOut = useCallback(async (detail: PageDetail) => {
    setOpeningWindow(detail.id)
    try {
      await flushEditors(detail.facets.map(({ id }) => id))
      await unwrap(window.pagemesh.window.openPage({ pageId: detail.id, facetId: detail.facetId }))
    } catch (cause) {
      showToast(errorMessage(cause))
    } finally {
      setOpeningWindow(null)
    }
  }, [showToast])

  const undoStructure = useCallback(async () => {
    try {
      await flushEditors()
      const result = await unwrap(window.pagemesh.history.undo(notebookId))
      if (!result.undone) {
        showToast(t("没有可撤销的结构操作"))
        return
      }
      await reload()
      showToast(t("已撤销：{0}", systemMessage(result.label ?? '上次操作')))
    } catch (cause) {
      showToast(errorMessage(cause))
    }
  }, [notebookId, reload, showToast])

  const relate = useCallback(
    async (fromPageId: string, toPageId: string, role: RelationRole) => {
      if (fromPageId === toPageId) {
        showToast(t("不能与自身建立关系"))
        return
      }
      try {
        await unwrap(window.pagemesh.relations.create({ fromPageId, toPageId, role }))
        await refreshRelations([...openPageIds(), fromPageId, toPageId])
        setGraphRevision((value) => value + 1)
        showToast(t("已建立{0}", t(RELATION_LABEL[role])))
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [openPageIds, refreshRelations, showToast]
  )

  const unrelate = useCallback(
    async (edgeId: string) => {
      try {
        await unwrap(window.pagemesh.relations.remove(edgeId))
        await refreshRelations(openPageIds())
        setGraphRevision((value) => value + 1)
        showToast(t("已移除关系"))
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [openPageIds, refreshRelations, showToast]
  )

  const toggleRelation = useCallback(
    async (pageId: string, role: RelationRole, otherPageId: string, linked: boolean) => {
      if (linked) {
        await relate(pageId, otherPageId, role)
        return
      }
      const bundle = relations[pageId]
      const edge = role === 'common' ? undefined : bundle?.[role].find((item) => item.pageId === otherPageId)
      if (!edge) return
      await unrelate(edge.id)
    },
    [relate, relations, unrelate]
  )

  const mergeInto = useCallback(
    async (survivorId: string, absorberId: string, onError: (message: string) => void = showToast) => {
      let result
      try {
        await flushEditors()
        result = await unwrap(window.pagemesh.pages.merge({ survivorId, absorberId }))
      } catch (cause) {
        onError(errorMessage(cause))
        return
      }
      setPanel(null)
      try {
        await reload()
      } catch (cause) {
        showToast(errorMessage(cause))
        return
      }
      showToast(systemMessage(`已${result.undoLabel}`), { label: t("撤销合并"), run: () => void undoStructure() })
    },
    [reload, showToast, undoStructure]
  )

  const unmerge = useCallback(
    async (pageId: string) => {
      try {
        await unwrap(window.pagemesh.pages.unmerge(pageId))
        setPanel(null)
        await reload()
        showToast(t("已拆开组合页"))
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [reload, showToast]
  )

  const activatePane = useCallback(
    (paneId: string) => {
      const current = layoutRef.current
      if (current.mru[0] === paneId && current.activePaneId === paneId) return
      const next = touchMru({ ...current, activePaneId: paneId }, paneId)
      layoutRef.current = next
      setLayout(next)
      schedulePersist(next)
    },
    [schedulePersist]
  )

  const openPage = useCallback(
    async (pageId: string, origin: OpenContext['origin'], fromPaneId?: string, requestedFacet?: string, point?: WorkspacePoint) => {
      try {
        const detail = await ensureDetail(pageId)
        const facetId = detail.facets.some((facet) => facet.id === requestedFacet) ? requestedFacet : undefined
        const firstFacetId = detail.facets[0]?.id ?? detail.facetId
        if ((!detached && detachedIds?.includes(pageId)) || (detached && !layoutRef.current.panes.some((pane) => pane.pageId === pageId))) {
          await popOut({ ...detail, facetId: facetId ?? firstFacetId })
          return
        }
        // 等编辑写入完毕后，再基于最新布局创建目标窗格。
        if (point && layoutRef.current.panes.some((pane) => pane.pageId === pageId)) {
          await flushEditors(detail.facets.map(({ id }) => id))
        }
        let current = layoutRef.current
        if (point) {
          const { cols, rows } = current.grid
          const w = cols / 2
          const h = rows / 2
          const pane = {
            ...makePane(0, { x: Math.min(point.x, cols - w), y: Math.min(point.y, rows - h), w, h }),
            id: crypto.randomUUID()
          }
          fromPaneId = pane.id
          current = { ...current, panes: [...current.panes, pane] }
        }
        const context = { origin, fromPaneId }
        let target = resolveOpenTarget(current, pageId, context)
        if (!point && (target.mode === 'move' || target.mode === 'cover')) {
          const replacedFacet = current.panes.find(({ id }) => id === target.paneId)?.facetId
          const affected = target.mode === 'move' ? detail.facets.map(({ id }) => id) : replacedFacet ? [replacedFacet] : []
          await flushEditors(affected)
          current = layoutRef.current
          target = resolveOpenTarget(current, pageId, context)
        }
        const withMru = touchMru({ ...current, activePaneId: target.paneId }, target.paneId)
        if (target.mode === 'focus') {
          const activeFacet = withMru.panes.find((pane) => pane.id === target.paneId)?.facetId
          commitLayout(facetId && facetId !== activeFacet
            ? setPanePage(withMru, target.paneId, pageId, facetId, 'cover') : withMru)
          return
        }
        if (target.mode === 'move') {
          commitLayout(movePanePage(withMru, target.fromPaneId, target.paneId))
          setPanel(null)
          return
        }
        const next = setPanePage(
          withMru,
          target.paneId,
          pageId,
          facetId ?? firstFacetId,
          target.mode === 'fill' ? 'fill' : 'cover'
        )
        commitLayout(next)
        setPanel(null)
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [commitLayout, detached, detachedIds, ensureDetail, popOut, showToast]
  )

  const openAtDestination = useCallback((pageId: string, destination?: PageDestination) => {
    const { paneId, point } = destination ?? {}
    return openPage(pageId, paneId || point ? 'pane' : 'list', paneId, undefined, point)
  }, [openPage])

  const createPage = useCallback(
    async (format: PageFormat = 'markdown', options?: PageDestination & { open?: boolean }): Promise<PageDetail | null> => {
      try {
        const detail = await unwrap(window.pagemesh.pages.create({ notebookId, format }))
        const nextPages = [...pagesRef.current, detail]
        pagesRef.current = nextPages
        setPages(nextPages)
        const nextDetails = { ...detailsRef.current, [detail.id]: detail }
        detailsRef.current = nextDetails
        setDetails(nextDetails)
        if (options?.open !== false) await openAtDestination(detail.id, options)
        setGraphRevision((value) => value + 1)
        return detail
      } catch (cause) {
        showToast(errorMessage(cause))
        return null
      }
    },
    [notebookId, openAtDestination, showToast]
  )

  const openBeside = useCallback(
    (pageId: string, facetId: string, avoidPageId: string): boolean => {
      const current = layoutRef.current
      const target = current.panes.find((pane) => pane.pageId && pane.pageId !== avoidPageId)
      if (!target) return false
      commitLayout(setPanePage(touchMru({ ...current, activePaneId: target.id }, target.id), target.id, pageId, facetId, 'cover'))
      return true
    },
    [commitLayout]
  )

  const createLinkedPage = useCallback(
    async (role: RelationRole) => {
      const source = panel ? pagesRef.current.find((page) => page.id === panel.pageId) : undefined
      if (!source) return
      const detail = await createPage('markdown', { open: false })
      if (!detail) return
      await relate(source.id, detail.id, role)
      setPanel(null)
      if (!openBeside(detail.id, detail.facetId, source.id)) {
        await openPage(detail.id, 'relation')
      }
    },
    [createPage, openBeside, openPage, panel, relate]
  )

  const applyImportResult = useCallback(
    (result: ImportResult, destination?: PageDestination) => {
      if (result.pages.length === 0) {
        showToast(result.errors[0] ? systemMessage(result.errors[0].message) : t("没有可导入的文件"))
        return
      }
      const known = new Set(pagesRef.current.map((page) => page.id))
      const fresh = result.pages.filter((page) => !known.has(page.id))
      if (fresh.length > 0) {
        pagesRef.current = [...pagesRef.current, ...fresh]
        setPages(pagesRef.current)
        const nextDetails = { ...detailsRef.current }
        for (const page of fresh) nextDetails[page.id] = page
        detailsRef.current = nextDetails
        setDetails(nextDetails)
        setGraphRevision((value) => value + 1)
        const first = fresh[0]
        if (first) void openAtDestination(first.id, destination)
      }
      showToast(
        result.errors.length > 0
          ? t("已导入 {0} 个，{1} 个失败", fresh.length, result.errors.length) + ' · ' +
            result.errors.map(({ name, message }) => name + ' · ' + errorMessage(new Error(message))).join(' / ')
          : t("已导入 {0} 个文件", fresh.length)
      )
    },
    [openAtDestination, showToast]
  )

  const [importProgress, setImportProgress] = useState<ImportProgress>()
  useEffect(() => window.pagemesh.files.onImportProgress(setImportProgress), [])

  const importFiles = useCallback(
    async (destination?: PageDestination, paths?: string[]) => {
      if (importing) return
      setImporting(true)
      try {
        const result = paths
          ? await unwrap(window.pagemesh.files.paths({ notebookId, paths }))
          : await unwrap(window.pagemesh.files.pick(notebookId))
        applyImportResult(result, destination)
      } catch (cause) {
        showToast(errorMessage(cause))
      } finally {
        setImporting(false)
        setImportProgress(undefined)
      }
    },
    [applyImportResult, importing, notebookId, showToast]
  )

  const dropFiles = useCallback(
    (files: FileList, destination?: PageDestination) => {
      const paths = [...files].map((file) => window.pagemesh.files.pathFor(file)).filter(Boolean)
      if (paths.length === 0) {
        showToast(t("这些文件无法读取"))
        return
      }
      void importFiles(destination, paths)
    },
    [importFiles, showToast]
  )

  const createLinkPage = useCallback(
    async (draft: LinkPageDraft, destination: PageDestination): Promise<boolean> => {
      try {
        const detail = await unwrap(
          window.pagemesh.pages.createWeb({ notebookId, url: draft.url, name: draft.name, mode: 'browser' })
        )
        pagesRef.current = [...pagesRef.current, detail]
        setPages(pagesRef.current)
        const nextDetails = { ...detailsRef.current, [detail.id]: detail }
        detailsRef.current = nextDetails
        setDetails(nextDetails)
        setGraphRevision((value) => value + 1)
        await openAtDestination(detail.id, destination)
        showToast(t("已创建链接页"))
        return true
      } catch (cause) {
        showToast(errorMessage(cause))
        return false
      }
    },
    [notebookId, openAtDestination, showToast]
  )

  const relinkAsset = useCallback(
    async (assetId: string): Promise<void> => {
      try {
        const asset = await unwrap(window.pagemesh.assets.relink(assetId))
        if (!asset) return
        const nextDetails = { ...detailsRef.current }
        for (const [pageId, detail] of Object.entries(nextDetails)) {
          if (detail.asset?.id === assetId) nextDetails[pageId] = { ...detail, asset }
        }
        detailsRef.current = nextDetails
        setDetails(nextDetails)

        const nextFacets = { ...facetContentsRef.current }
        for (const [facetId, facet] of Object.entries(nextFacets)) {
          if (facet.asset?.id === assetId) nextFacets[facetId] = { ...facet, asset }
        }
        facetContentsRef.current = nextFacets
        setFacetContents(nextFacets)
        showToast(t("已重新链接"))
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [showToast]
  )

  const recordExcerpt = useCallback((result: ExcerptResult) => {
    const detail = result.page
    const existing = pagesRef.current.some(({ id }) => id === detail.id)
    pagesRef.current = existing ? pagesRef.current.map((page) => page.id === detail.id ? detail : page)
      : [...pagesRef.current, detail]
    setPages(pagesRef.current)
    detailsRef.current = { ...detailsRef.current, [detail.id]: detail }
    setDetails(detailsRef.current)
    setGraphRevision((value) => value + 1)
  }, [])

  const showExcerpt = useCallback(async (result: ExcerptResult, sourceId: string) => {
    recordExcerpt(result)
    if (!openBeside(result.page.id, result.page.facetId, sourceId)) {
      await openPage(result.page.id, 'relation')
    }
    await refreshRelations([...openPageIds(), sourceId, result.page.id])
  }, [openBeside, openPage, openPageIds, recordExcerpt, refreshRelations])

  const createExcerpt = useCallback(async (source: PageDetail, excerpt: ExcerptDraft, ai = false) => {
    if (ai) {
      if (aiAnnotationRequest.current) {
        showToast(t("请等待当前 AI 注释生成结束"))
        return
      }
      if ((excerpt.text ?? '').length > 20000) {
        showToast(t("选区超过 20,000 字符，请缩小选区"))
        return
      }
      setAiAnnotationDraft({ source, excerpt })
      return
    }
    try {
      const result = await unwrap(window.pagemesh.excerpts.create({
        ...excerpt, sourcePageId: source.id, sourceFacetId: source.facetId
      }))
      await showExcerpt(result, source.id)
      showToast(t("已建立注释"), { label: t("撤销"), run: () => void undoStructure() })
    } catch (cause) {
      showToast(errorMessage(cause))
    }
  }, [showExcerpt, showToast, undoStructure])

  const undoAnnotation = async (source: PageDetail, mark: ExcerptMark, expectedRevision?: number): Promise<void> => {
    try {
      await flushEditors([mark.facetId])
      const response = await unwrap(window.pagemesh.excerpts.undoRegeneration({
        facetId: source.facetId, excerptId: mark.id, expectedRevision
      }))
      if ('conflict' in response) {
        setAnnotationConflict({ source, mark, revision: response.conflict })
        return
      }
      setAnnotationConflict(undefined)
      recordExcerpt(response.result)
      await refreshOpenDetails([response.result.page.id], true)
      showToast(t("已恢复上一版注释"))
    } catch (cause) { showToast(errorMessage(cause)) }
  }

  const regenerateAnnotation = (source: PageDetail, mark: ExcerptMark): void => {
    if (aiAnnotationRequest.current) showToast(t("请等待当前 AI 注释生成结束"))
    else setAiAnnotationDraft({ source, mark })
  }

  const generateAnnotation = async (prompt: string): Promise<void> => {
    if (!aiAnnotationDraft || !providerId || aiAnnotationRequest.current) return
    const draft = aiAnnotationDraft
    const { source } = draft
    const regeneration = 'mark' in draft ? draft.mark : undefined
    const job: AiJob = 'mark' in draft
      ? { kind: 'regenerate-annotation', facetId: source.facetId, excerptId: draft.mark.id, prompt }
      : { kind: 'annotation', prompt, excerpt: { ...draft.excerpt, sourcePageId: source.id, sourceFacetId: source.facetId } }
    const id = crypto.randomUUID()
    aiAnnotationRequest.current = id
    let pendingPageId: string | undefined
    let previewFacetId = regeneration?.facetId
    let text = ''
    const unsubscribe = window.pagemesh.ai.onStream((event) => {
      if (event.id !== aiAnnotationRequest.current) return
      if (event.type === 'excerpt') {
        pendingPageId = event.result.page.id
        previewFacetId = event.result.page.facetId
        setAiNote({ id, facetId: previewFacetId, text })
        void showExcerpt(event.result, source.id)
      } else if (event.type === 'delta') {
        text += event.text
        if (previewFacetId && !regeneration) setAiNote({ id, facetId: previewFacetId, text })
      }
    })
    setAiAnnotationDraft(null)
    try {
      if (regeneration) {
        await flushEditors([regeneration.facetId])
        if (aiAnnotationRequest.current !== id) return
        if (!detached && !detachedIds?.includes(regeneration.pageId) && !layoutRef.current.panes.some(({ pageId, facetId }) => pageId === regeneration.pageId && facetId === regeneration.facetId) &&
            !openBeside(regeneration.pageId, regeneration.facetId, source.id)) {
          await openPage(regeneration.pageId, 'relation', undefined, regeneration.facetId)
        }
        if (aiAnnotationRequest.current !== id) return
        setAiNote({ id, facetId: regeneration.facetId, text: '', regenerating: true })
        if (detached || detachedIds?.includes(regeneration.pageId)) {
          showToast(t("正在生成注释…"), { label: t("停止生成"), run: () => void window.pagemesh.ai.cancel(id) })
        }
      }
      const response = await unwrap(window.pagemesh.ai.run({ id, providerId, job }))
      if (response.kind !== 'annotation' || aiAnnotationRequest.current !== id) return
      if (regeneration) {
        recordExcerpt(response.result)
        await refreshOpenDetails([response.result.page.id], true)
        showToast(t("已替换注释内容"), { label: t("撤回重新生成"), run: () => void undoAnnotation(source, regeneration) })
        return
      }
      if (pendingPageId) recordExcerpt(response.result)
      else await showExcerpt(response.result, source.id)
      showToast(t("已生成 AI 注释"), { label: t("撤销"), run: () => void undoStructure() })
    } catch (cause) {
      if (aiAnnotationRequest.current !== id) return
      if (pendingPageId) {
        pagesRef.current = pagesRef.current.filter((page) => page.id !== pendingPageId)
        setPages(pagesRef.current)
        const next = { ...detailsRef.current }
        delete next[pendingPageId]
        detailsRef.current = next
        setDetails(next)
        commitLayout(pruneLayoutPages(layoutRef.current, new Set(pagesRef.current.map((page) => page.id))))
        setGraphRevision((value) => value + 1)
        void refreshRelations(openPageIds())
      }
      const error = errorMessage(cause)
      if (error === t("已停止生成")) showToast(error)
      else setAiAnnotationDraft({ ...draft, prompt, error })
    } finally {
      unsubscribe()
      if (aiAnnotationRequest.current === id) {
        aiAnnotationRequest.current = null
        setAiNote(null)
      }
    }
  }

  const saveChat = useCallback(async (input: AiSaveChatInput) => {
    try {
      const result = await unwrap(window.pagemesh.ai.saveChat(input))
      await showExcerpt(result, result.relation.pageId)
      showToast(t("已保存为注释"), { label: t("撤销"), run: () => void undoStructure() })
    } catch (cause) {
      showToast(errorMessage(cause))
    }
  }, [showExcerpt, showToast, undoStructure])

  const webExcerpt = useCallback(
    async (source: PageDetail, ai = false) => {
      try {
        const result = await unwrap(window.pagemesh.web.excerpt(source.facetId))
        if (!result.text) {
          showToast(t("先在网页里选中文字"))
          return
        }
        await createExcerpt(source, {
          kind: 'text',
          text: result.text,
          selector: { type: 'text', quote: result.text }
        }, ai)
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [createExcerpt, showToast]
  )

  const webScreenshot = useCallback(
    async (source: PageDetail, ai = false) => {
      if (capturingWeb.current) return
      if (ai && aiAnnotationRequest.current) {
        showToast(t('请等待当前 AI 注释生成结束'))
        return
      }
      capturingWeb.current = true
      try {
        const dataUrl = await unwrap(window.pagemesh.web.screenshot(source.facetId))
        if (ai) {
          setWebCapture({ source, dataUrl })
        } else await createExcerpt(source, {
          kind: 'image',
          selector: { type: 'image', rect: { x: 0, y: 0, w: 0, h: 0 } },
          snapshotDataUrl: dataUrl
        })
      } catch (cause) {
        showToast(errorMessage(cause))
      } finally {
        capturingWeb.current = false
      }
    },
    [createExcerpt, showToast]
  )

  const updateFacetAppearance = useCallback((facet: FacetContent) => {
    const nextFacets = { ...facetContentsRef.current, [facet.facetId]: facet }
    facetContentsRef.current = nextFacets
    setFacetContents(nextFacets)
    const current = detailsRef.current[facet.pageId]
    if (current && current.facetId === facet.facetId) {
      const nextDetails = { ...detailsRef.current, [facet.pageId]: { ...current, web: facet.web } }
      detailsRef.current = nextDetails
      setDetails(nextDetails)
    }
  }, [])

  const setWebMode = useCallback(
    async (paneId: string, input: SetWebModeInput) => {
      try {
        const facet = await unwrap(window.pagemesh.web.setMode(input))
        updateFacetAppearance(facet)
        if (layoutRef.current.panes.some((pane) => pane.id === paneId && pane.facetId === input.facetId)) {
          activatePane(paneId)
        }
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [activatePane, showToast, updateFacetAppearance]
  )

  const webArchive = useCallback(
    async (source: PageDetail) => {
      try {
        await unwrap(window.pagemesh.web.archive(source.facetId))
        const facet = await unwrap(window.pagemesh.pages.facet(source.facetId))
        updateFacetAppearance(facet)
        showToast(t("已存档 PDF"))
      } catch (cause) {
        showToast(errorMessage(cause))
      }
    },
    [showToast, updateFacetAppearance]
  )

  const openExternal = useCallback(
    async (url: string) => {
      if (!url) return
      try {
        await unwrap(window.pagemesh.shell.openExternal(url))
      } catch (cause) {
        showToast(errorMessage(cause), {
          label: t("复制链接"),
          run: () => {
            void navigator.clipboard
              .writeText(url)
              .then(() => showToast(t("链接已复制")))
              .catch(() => showToast(t("复制失败，请从页面复制网址")))
          }
        })
        throw cause
      }
    },
    [showToast]
  )

  const openVault = useCallback((facetId: string, origin: string, title: string) => {
    setVaultTarget({ facetId, origin, title })
    setVaultOpen(true)
  }, [])

  useEffect(() => {
    const failed = (event: Event): void => {
      const { url, message } = (event as CustomEvent<{ url: string; message: string }>).detail
      showToast(message, {
        label: t("复制链接"),
        run: () => {
          void navigator.clipboard
            .writeText(url)
            .then(() => showToast(t("链接已复制")))
            .catch(() => showToast(t("复制失败，请从页面复制网址")))
        }
      })
    }
    window.addEventListener('pagemesh:external-error', failed)
    return () => window.removeEventListener('pagemesh:external-error', failed)
  }, [showToast])

  const openVaultManager = useCallback(() => {
    setVaultTarget(undefined)
    setVaultOpen(true)
  }, [])

  const handleChipClick = useCallback(
    (page: PageSummary, role: RelationRole, anchor: PanelAnchor) => {
      const current = draftRef.current
      if (role === 'source') {
        if (current) setDraftState(null)
        setPanel({ pageId: page.id, role, anchor })
        return
      }
      if (current) {
        if (current.pageId === page.id) {
          if (current.role === role) {
            setDraftState(null)
            return
          }
          setDraftState({ pageId: page.id, pageName: page.name, role })
          return
        }
        if (role === PAIRED_ROLE[current.role]) {
          setDraftState(null)
          if (role === 'common') {
            setPanel({ pageId: current.pageId, role, anchor, mergeTargetId: page.id })
          } else {
            void relate(current.pageId, page.id, current.role)
          }
        }
        return
      }
      setPanel({ pageId: page.id, role, anchor })
    },
    [relate]
  )

  const startDraft = useCallback((page: PageSummary, role: RelationRole) => {
    setPanel(null)
    setDraftState({ pageId: page.id, pageName: page.name, role })
  }, [])

  const dropRelation = useCallback(
    (payload: RelationDragPayload, targetPageId: string) => {
      if (payload.role === 'source' || payload.role === 'annotation') return
      if (payload.role === 'common') {
        const source = pagesRef.current.find((page) => page.id === payload.pageId)
        if (source) {
          setPanel({
            pageId: source.id,
            role: 'common',
            anchor: { left: window.innerWidth / 2 - 172, top: 96, bottom: 96 }
          })
        }
        return
      }
      void relate(payload.pageId, targetPageId, payload.role)
    },
    [relate]
  )

  const renamePage = useCallback(
    async (pageId: string, name: string) => {
      try {
        const updated = await unwrap(window.pagemesh.pages.rename({ pageId, name }))
        setPages((prev) => {
          const next = prev.map((page) => (page.id === pageId ? updated : page))
          pagesRef.current = next
          return next
        })
        const nextDetails = { ...detailsRef.current, [pageId]: updated }
        detailsRef.current = nextDetails
        setDetails(nextDetails)
        setGraphRevision((value) => value + 1)
      } catch (cause) {
        showToast(errorMessage(cause))
        throw cause
      }
    },
    [showToast]
  )

  const saveContent = useCallback(async (pageId: string, facetId: string, content: string) => {
    const { updatedAt } = await unwrap(window.pagemesh.pages.updateContent({ facetId, content }))
    setPages((prev) => {
      const next = prev.map((page) => (page.id === pageId ? { ...page, updatedAt } : page))
      pagesRef.current = next
      return next
    })
    const cachedFacet = facetContentsRef.current[facetId]
    if (cachedFacet) {
      const nextFacets = {
        ...facetContentsRef.current,
        [facetId]: { ...cachedFacet, content, updatedAt }
      }
      facetContentsRef.current = nextFacets
      setFacetContents(nextFacets)
      return
    }
    const existing = detailsRef.current[pageId]
    if (existing && existing.facetId === facetId) {
      const nextDetails = { ...detailsRef.current, [pageId]: { ...existing, content, updatedAt } }
      detailsRef.current = nextDetails
      setDetails(nextDetails)
    }
  }, [])

  const ensureFacetContent = useCallback(
    async (facetId: string): Promise<void> => {
      if (facetContentsRef.current[facetId] || facetLoadingRef.current.has(facetId)) return
      facetLoadingRef.current.add(facetId)
      try {
        const facet = await unwrap(window.pagemesh.pages.facet(facetId))
        const next = { ...facetContentsRef.current, [facetId]: facet }
        facetContentsRef.current = next
        setFacetContents(next)
      } catch (cause) {
        showToast(errorMessage(cause))
      } finally {
        facetLoadingRef.current.delete(facetId)
      }
    },
    [showToast]
  )

  const selectFacet = useCallback(
    (paneId: string, facetId: string) => {
      void ensureFacetContent(facetId)
      const current = layoutRef.current
      const next: LayoutDoc = {
        ...current,
        panes: current.panes.map((item) => {
          if (item.id !== paneId) return item
          const entries = item.nav.entries.map((entry, index) =>
            index === item.nav.index ? { ...entry, facetId } : entry
          )
          return { ...item, facetId, nav: { ...item.nav, entries } }
        })
      }
      commitLayout(next)
    },
    [commitLayout, ensureFacetContent]
  )

  const moveFacet = useCallback(async (input: MoveFacetInput) => {
    try {
      const { facets, updatedAt } = await unwrap(window.pagemesh.pages.moveFacet(input))
      const detail = detailsRef.current[input.pageId]
      if (!detail) return
      const next = {
        ...detailsRef.current,
        [input.pageId]: { ...detail, facets, updatedAt: Math.max(detail.updatedAt, updatedAt) }
      }
      detailsRef.current = next
      setDetails(next)
      setPages((previous) => {
        const pages = previous.map((page) => page.id === input.pageId
          ? { ...page, updatedAt: Math.max(page.updatedAt, updatedAt) } : page)
        pagesRef.current = pages
        return pages
      })
    } catch (cause) {
      showToast(errorMessage(cause))
    }
  }, [showToast])

  useEffect(() => {
    for (const pane of layout.panes) {
      if (!pane.pageId || !pane.facetId) continue
      const detail = detailsRef.current[pane.pageId]
      if (!detail) continue
      if (pane.facetId !== detail.facetId && !facetContentsRef.current[pane.facetId]) {
        void ensureFacetContent(pane.facetId)
      }
    }
  }, [ensureFacetContent, facetContents, layout.panes, details])

  const closePage = useCallback(
    (paneId: string) => {
      const pane = layoutRef.current.panes.find(({ id }) => id === paneId)
      if (!pane?.pageId) return
      void flushEditors(pane.facetId ? [pane.facetId] : []).then(() => {
        const current = layoutRef.current
        if (current.panes.find(({ id }) => id === paneId)?.pageId === pane.pageId) {
          commitLayout(closePanePage(current, paneId))
        }
      }).catch((cause) => showToast(errorMessage(cause)))
    },
    [commitLayout, showToast]
  )

  const loadDeleted = useCallback(async () => {
    setDeletedPages(await unwrap(window.pagemesh.pages.listDeleted(notebookId)))
  }, [notebookId])

  const managingPages = Boolean(pageList?.manage)
  useEffect(() => {
    if (!managingPages) return
    const refresh = () => { void loadDeleted().catch((cause) => showToast(errorMessage(cause))) }
    refresh()
    return window.pagemesh.window.onNotebookChanged(refresh)
  }, [loadDeleted, managingPages, showToast])

  const refreshPageLists = useCallback(async () => {
    const list = await unwrap(window.pagemesh.pages.list(notebookId))
    pagesRef.current = list
    setPages(list)
    const visible = new Set(list.map(({ id }) => id))
    commitLayout(pruneLayoutPages(layoutRef.current, visible))
    await Promise.all([loadMerged(), loadDeleted(), refreshRelations(openPageIds())])
    setGraphRevision((revision) => revision + 1)
  }, [commitLayout, loadDeleted, loadMerged, notebookId, openPageIds, refreshRelations])

  const openOperationPage = useCallback(async ({ pageId, facetId }: AiOperationLink) => {
    await ensureDetail(pageId, true)
    await openPage(pageId, 'list', undefined, facetId)
  }, [ensureDetail, openPage])

  const updateAiOperation = useCallback(async (result?: AiOperationResult) => {
    if (!result || result.receipt.status === 'applied') {
      await refreshPageLists()
      await refreshOpenDetails(openPageIds(), true)
    }
    if (result?.open) await openOperationPage(result.open)
  }, [openOperationPage, openPageIds, refreshOpenDetails, refreshPageLists])

  const restoreDeleted = useCallback(async (id: string) => {
    if (pageMutation.current) return
    pageMutation.current = true
    setPageMutationBusy(true)
    try {
      await unwrap(window.pagemesh.pages.restore(id))
      await refreshPageLists()
      showToast(t("已恢复页面"))
    } catch (cause) {
      showToast(errorMessage(cause))
    } finally {
      pageMutation.current = false
      setPageMutationBusy(false)
    }
  }, [refreshPageLists, showToast])

  const deletePage = useCallback(async (id: string) => {
    if (pageMutation.current) return
    pageMutation.current = true
    setPageMutationBusy(true)
    try {
      const detail = await ensureDetail(id)
      await flushEditors(detail.facets.map(({ id }) => id))
      await unwrap(window.pagemesh.pages.delete(id))
      const nextDetails = { ...detailsRef.current }
      delete nextDetails[id]
      detailsRef.current = nextDetails
      setDetails(nextDetails)
      if (detached) {
        onExit()
        return
      }
      await refreshPageLists()
      showToast(t("已删除「{0}」", detail.name), { label: t("撤回删除"), run: () => void restoreDeleted(id) })
    } catch (cause) {
      showToast(errorMessage(cause))
    } finally {
      pageMutation.current = false
      setPageMutationBusy(false)
    }
  }, [detached, ensureDetail, onExit, refreshPageLists, restoreDeleted, showToast])

  const changeFormat = useCallback(async (input: ChangeFormatInput): Promise<'changed' | 'occupied'> => {
    await flushEditors([input.facetId])
    const result = await window.pagemesh.pages.changeFormat(input)
    if (!result.ok && result.error.code === 'FORMAT_HAS_CONTENT') return 'occupied'
    const { page, facetId } = await unwrap(Promise.resolve(result))
    const nextFacets = { ...facetContentsRef.current }
    delete nextFacets[input.facetId]
    facetContentsRef.current = nextFacets
    setFacetContents(nextFacets)
    const nextDetails = { ...detailsRef.current, [page.id]: page }
    detailsRef.current = nextDetails
    setDetails(nextDetails)
    const nextPages = pagesRef.current.map((item) => item.id === page.id ? page : item)
    pagesRef.current = nextPages
    setPages(nextPages)
    const pane = layoutRef.current.panes.find((item) => item.pageId === page.id && item.facetId === input.facetId)
    if (pane) selectFacet(pane.id, facetId)
    setGraphRevision((revision) => revision + 1)
    void refreshRelations(openPageIds()).catch((cause) => showToast(errorMessage(cause)))
    return 'changed'
  }, [openPageIds, refreshRelations, selectFacet, showToast])

  const openSummary = useCallback((pageId: string) => {
    const page = pagesRef.current.find((item) => item.id === pageId)
    setSummaryDraft(page?.summary ?? '')
    setSummaryPageId(pageId)
  }, [])

  const saveSummary = useCallback(async () => {
    if (!summaryPageId) return
    try {
      const { updatedAt } = await unwrap(
        window.pagemesh.pages.setSummary({ pageId: summaryPageId, summary: summaryDraft })
      )
      setPages((prev) => {
        const next = prev.map((page) =>
          page.id === summaryPageId ? { ...page, summary: summaryDraft, updatedAt } : page
        )
        pagesRef.current = next
        return next
      })
      setSummaryPageId(null)
      setGraphRevision((value) => value + 1)
    } catch (cause) {
      showToast(errorMessage(cause))
    }
  }, [showToast, summaryDraft, summaryPageId])

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) return
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 'z' && !event.shiftKey && !editableTarget(event.target)) {
        event.preventDefault()
        void undoStructure()
      } else if (mod && event.key.toLowerCase() === 'p') {
        event.preventDefault()
        setPageList((value) => value ? null : {})
      } else if (mod && event.key.toLowerCase() === 'o') {
        event.preventDefault()
        void importFiles()
      } else if (mod && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        void createPage('markdown')
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        openVaultManager()
      } else if (event.key === 'Escape') {
        setPageList(null)
        setSummaryPageId(null)
        setMenuOpen(null)
        setPanel(null)
        setDraftState(null)
        setLinkDestination(null)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [createPage, importFiles, openVaultManager, undoStructure])

  const summaryPage = summaryPageId ? pages.find((page) => page.id === summaryPageId) : undefined
  const panelPage = panel ? pages.find((page) => page.id === panel.pageId) : undefined
  const mergeTarget = panel?.mergeTargetId ? pages.find((page) => page.id === panel.mergeTargetId) : undefined
  const relationPanelOpen = Boolean(panelPage && (!panel?.mergeTargetId || mergeTarget))

  const coveredPanes = useMemo(() => {
    const ordered = stackPanes(layout)
    return new Set(ordered.filter((pane, index) =>
      pane.id === guidePaneId || ordered.slice(index + 1).some((front) =>
        (front.pageId || front.id === guidePaneId) && rectsOverlap(pane.rect, front.rect))
    ).map(({ id }) => id))
  }, [layout, guidePaneId])

  const webLivePanes = useMemo(() => {
    const ids = layout.mru
      .filter((paneId) => {
        const pane = layout.panes.find((item) => item.id === paneId)
        if (!pane?.pageId || coveredPanes.has(paneId) || (!detached && detachedIds?.includes(pane.pageId))) return false
        const base = details[pane.pageId]
        const web = pane.facetId && pane.facetId !== base?.facetId ? facetContents[pane.facetId]?.web : base?.web
        return web?.mode === 'live' && web.state !== 'archived'
      })
      .slice(0, 2)
    return new Set(ids)
  }, [coveredPanes, details, detached, detachedIds, facetContents, layout.mru, layout.panes])

  const overlayOpen = Boolean(tourOpen) || Boolean(pageList) || relationPanelOpen || Boolean(summaryPageId) || Boolean(linkDestination) || Boolean(menuOpen) || vaultOpen || Boolean(openingWindow)
    || aiSettingsOpen || aiAnnotationSettingsOpen || referenceOverlays > 0 || Boolean(aiAnnotationDraft)
    || markSettingsOpen || Boolean(annotationConflict) || backgroundOpen || Boolean(workspaceMenu) || Boolean(formatPage) || Boolean(webCapture) || languageOpen || (!detached && tourOpen)

  useEffect(() => {
    void window.pagemesh.web.setObscured(overlayOpen)
  }, [overlayOpen])

  useEffect(() => {
    const down = (event: PointerEvent): void => {
      const target = event.target
      if (
        target instanceof Element &&
        target.closest('.pane-head, .pane-resize') &&
        !target.closest('.relation-chips')
      ) {
        void window.pagemesh.web.setObscured(true)
      }
    }
    const up = (): void => {
      if (!overlayOpen) void window.pagemesh.web.setObscured(false)
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', up)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      window.removeEventListener('blur', up)
    }
  }, [overlayOpen])

  const body = (
    <div
      className={`notebook${draft ? ' has-draft' : ''}${detached ? ' is-detached' : ''}`}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDropActive(true)
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setDropActive(false)
      }}
      onDrop={(event) => {
        if (event.dataTransfer.files.length === 0) return
        event.preventDefault()
        setDropActive(false)
        const slot = event.target instanceof Element ? event.target.closest<HTMLElement>('.pane-slot') : null
        const pane = layoutRef.current.panes.find(({ id }) => id === slot?.dataset.slot)
        const destination = pane && !pane.pageId && pane.id !== guidePaneId ? { paneId: pane.id } : undefined
        dropFiles(event.dataTransfer.files, destination)
      }}
    >
      <header className={`notebook-bar${overlayOpen ? '' : ' window-drag'}`}>
        <div className="nb-left">
          <button className="icon-btn" onClick={onExit} title={detached ? t("关闭独立窗口") : t("返回笔记本列表")} aria-label={detached ? t("关闭独立窗口") : t("返回笔记本列表")}>
            <IconChevronLeft />
          </button>
          <span className="nb-title" title={open.notebook.name}>{open.notebook.name}</span>
        </div>

        <NotebookMenus
          open={menuOpen}
          onOpen={setMenuOpen}
          onCreate={() => void createPage('markdown')}
          onCreateMap={() => void createPage('mindmap')}
          onImport={() => void importFiles()}
          onSaveCopy={onSaveCopy}
          onRenameNotebook={onRenameNotebook}
          onExit={onExit}
          detached={detached}
          onUndoStructure={() => void undoStructure()}
          onCommand={(command) => void unwrap(window.pagemesh.window.command(command)).catch((cause) => showToast(errorMessage(cause)))}
          onPageList={() => setPageList({ manage: true })}
          onOverview={() => void openPage(open.overviewPageId, 'list')}
          canOpenOverview={Boolean(open.overviewPageId)}
          layoutId={currentPreset(layout).id}
          onLayout={detached ? undefined : (id) => {
            void flushEditors().then(() => commitLayout(applyPreset(layoutRef.current, id)))
              .catch((cause) => showToast(errorMessage(cause)))
          }}
          onTheme={onToggleTheme}
          dark={theme === 'dark'}
          onVault={openVaultManager}
          onBackground={() => setBackgroundOpen(true)}
          onAiSettings={() => setAiSettingsOpen(true)}
          onMarkSettings={() => setMarkSettingsOpen(true)}
          onAiAnnotationSettings={() => setAiAnnotationSettingsOpen(true)}
          onLanguage={() => setLanguageOpen(true)}
          onTour={onTour}
          onGuide={() => {
            const current = layoutRef.current
            const pane = current.panes.find((item) => item.id === guidePaneId)
              ?? current.panes.find((item) => !item.pageId)
              ?? current.panes.find((item) => item.id === current.activePaneId)
              ?? current.panes[0]
            if (!pane) return
            activatePane(pane.id)
            setGuidePaneId(pane.id)
          }}
        />

        <div className="nb-right">
          {!detached ? <button className="icon-btn" title={t("恢复布局")} aria-label={t("恢复布局")} onClick={() => {
            void flushEditors().then(() => commitLayout(restorePreset(layoutRef.current)))
              .catch((cause) => showToast(errorMessage(cause)))
          }}>
            <IconRestoreLayout />
          </button> : null}
          <button className="icon-btn" onClick={() => setPageList({})} title={t("打开页面")} aria-label={t("打开页面")}>
            <IconSearch />
          </button>
          <button className="icon-btn icon-btn-accent" onClick={() => void createPage('markdown')}
            title={t("新建页面")} aria-label={t("新建页面")}>
            <IconPlus />
          </button>
          <WindowControls />
        </div>
      </header>

      {draft ? (
        <div className="draft-banner" role="status">
          <span className="draft-dot" aria-hidden="true" />
          <span className="draft-text">
            {t('正在建立 {0} · {1}', draft.pageName, t(RELATION_LABEL[draft.role]))}
          </span>
          <button className="text-btn" onClick={() => setDraftState(null)}>
            {t("取消")}
          </button>
        </div>
      ) : null}

      <main className={`notebook-stage${background.color || background.image?.available ? ' has-workspace-background' : ''}`}
        style={{
          '--wallpaper-color': background.color || undefined,
          '--wallpaper-image': background.image?.available ? `url(${JSON.stringify(background.image.url)})` : undefined,
          '--wallpaper-opacity': background.opacity
        } as CSSProperties}>
        <PaneGrid
          layout={layout}
          wallpaper={Boolean(background.image?.available)}
          guidePaneId={guidePaneId}
          activePaneId={layout.activePaneId ?? layout.panes[0]?.id}
          onActivate={activatePane}
          onLayoutChange={commitLayout}
          onEmptyMenu={(event, point, paneId) => {
            if (detached) return
            setWorkspaceMenu({ x: event.clientX, y: event.clientY, paneId, point: paneId ? undefined : point })
          }}
          renderPane={(pane, frame) => {
            const page = pane.pageId ? pages.find((item) => item.id === pane.pageId) : undefined
            const base = pane.pageId ? details[pane.pageId] : undefined
            const facet =
              base && pane.facetId && pane.facetId !== base.facetId ? facetContents[pane.facetId] : undefined
            const loadingFacet = base && pane.facetId && pane.facetId !== base.facetId
              && !facet && base.facets.some(({ id }) => id === pane.facetId)
            const detail =
              base && facet
                ? {
                    ...base,
                    facetId: facet.facetId,
                    format: facet.format,
                    content: facet.content,
                    asset: facet.asset,
                    originalAsset: facet.originalAsset,
                    web: facet.web,
                    embed: facet.embed,
                    aiGenerated: facet.aiGenerated,
                    updatedAt: facet.updatedAt
                  }
                : loadingFacet ? undefined : base
            return (
              <><Pane
                pane={pane}
                hidden={pane.id === guidePaneId}
                detached={detached}
                poppedOut={!detached && Boolean(page && detachedIds?.includes(page.id))}
                windowOpening={Boolean(page && openingWindow === page.id)}
                onPopOut={detachedIds !== null && !detached ? (detail) => void popOut(detail) : undefined}
                page={page}
                detail={detail}
                facets={base?.facets}
                frame={frame}
                relations={page ? relations[page.id] : undefined}
                draft={draft}
                notebookId={notebookId}
                notebookName={open.notebook.name}
                graphRevision={graphRevision}
                webLive={webLivePanes.has(pane.id)}
                webUncovered={!coveredPanes.has(pane.id)}
                onOpenList={() => setPageList({ paneId: pane.id })}
                onCreatePage={(format) => void createPage(format, { paneId: pane.id })}
                onOpenPage={(pageId) => void openPage(pageId, 'graph')}
                onOpenAnnotation={(pageId, facetId) => void openPage(pageId, 'relation', pane.id, facetId)}
                onRegenerateAnnotation={regenerateAnnotation}
                onUndoAnnotation={(source, mark) => void undoAnnotation(source, mark)}
                onDelete={(id) => void deletePage(id)}
                onFormat={setFormatPage}
                onClosePage={detached ? onExit : closePage}
                onRename={renamePage}
                onEditSummary={openSummary}
                onSaveContent={saveContent}
                onExcerpt={createExcerpt}
                aiNote={aiNote && aiNote.facetId === detail?.facetId ? aiNote : undefined}
                onRelink={relinkAsset}
                onWebExcerpt={(source, ai) => void webExcerpt(source, ai)}
                onWebScreenshot={(source, ai) => void webScreenshot(source, ai)}
                onWebArchive={(source) => void webArchive(source)}
                onWebModeChange={(input) => setWebMode(pane.id, input)}
                onOpenExternal={openExternal}
                onOpenVault={openVault}
                onSelectFacet={selectFacet}
                onMoveFacet={moveFacet}
                onOpenRole={handleChipClick}
                onStartDraft={startDraft}
                onDropRelation={dropRelation}
              />
              {pane.id === guidePaneId ? <UserGuide onClose={() => setGuidePaneId(undefined)} /> : null}</>
            )
          }}
        />
      </main>

      {workspaceMenu ? (
        <WorkspaceMenu x={workspaceMenu.x} y={workspaceMenu.y} onClose={closeWorkspaceMenu}
          onCreate={() => {
            closeWorkspaceMenu()
            void createPage('markdown', workspaceMenu)
          }}
          onOpen={() => {
            closeWorkspaceMenu()
            setPageList(workspaceMenu)
          }} />
      ) : null}

      {markSettingsOpen ? <MarkSettings onClose={() => setMarkSettingsOpen(false)} /> : null}
      {annotationConflict ? <HelpDialog className="format-change" label={t("恢复上一版注释")} onClose={() => setAnnotationConflict(undefined)}>
        <header><strong>{t("恢复上一版注释")}</strong></header>
        <p>{t("重新生成后，这条注释已被编辑。恢复上一版会覆盖这些编辑。")}</p>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" data-initial-focus onClick={() => setAnnotationConflict(undefined)}>{t("取消")}</button>
          <button type="button" className="btn btn-primary" onClick={() => {
            const { source, mark, revision } = annotationConflict
            setAnnotationConflict(undefined)
            void undoAnnotation(source, mark, revision)
          }}>{t("恢复上一版注释")}</button>
        </div>
      </HelpDialog> : null}
      {backgroundOpen ? <WorkspaceBackgroundEditor background={background} onChange={setBackground}
        onClose={() => setBackgroundOpen(false)} /> : null}
      {languageOpen ? <LanguageDialog onClose={() => setLanguageOpen(false)} /> : null}

      {pageList ? (
        <PageList
          pages={pages}
          manage={pageList.manage}
          deletedPages={deletedPages}
          busy={pageMutationBusy}
          onDelete={(id) => void deletePage(id)}
          onRestore={(id) => void restoreDeleted(id)}
          onOpen={(pageId) => {
            setPageList(null)
            void openAtDestination(pageId, pageList)
          }}
          onCreate={() => {
            setPageList(null)
            void createPage('markdown', pageList)
          }}
          onCreateChat={() => {
            setPageList(null)
            void createPage('chat', pageList)
          }}
          onCreateMap={() => {
            setPageList(null)
            void createPage('mindmap', pageList)
          }}
          onImport={() => {
            setPageList(null)
            void importFiles(pageList)
          }}
          onCreateUrl={() => {
            setPageList(null)
            setLinkDestination(pageList)
          }}
          onClose={() => setPageList(null)}
        />
      ) : null}

      {panel && panelPage && relationPanelOpen ? (
        <RelationPanel
          key={`${panel.pageId}:${panel.role}:${panel.mergeTargetId ?? ''}`}
          page={panelPage}
          mergeTarget={mergeTarget}
          facets={details[panelPage.id]?.facets}
          activeFacetId={layout.panes.find(({ pageId }) => pageId === panelPage.id)?.facetId}
          onSelectFacet={(id) => {
            const pane = layoutRef.current.panes.find(({ pageId }) => pageId === panelPage.id)
            if (pane) selectFacet(pane.id, id)
            setPanel(null)
          }}
          role={panel.role}
          bundle={relations[panelPage.id]}
          pages={pages}
          mergedPages={mergedPages}
          anchor={panel.anchor}
          onClose={() => setPanel(null)}
          onCreateLinked={() => void createLinkedPage(panel.role)}
          onToggle={(role, otherPageId, linked) => toggleRelation(panel.pageId, role, otherPageId, linked)}
          onMerge={mergeInto}
          onUnmerge={(pageId) => void unmerge(pageId)}
          onOpenPage={(pageId) => {
            setPanel(null)
            const fromPane = layoutRef.current.panes.find((pane) => pane.pageId === panel.pageId)
            void openPage(pageId, 'relation', fromPane?.id)
          }}
        />
      ) : null}

      {formatPage ? <ChangeFormatDialog page={formatPage} onChange={changeFormat} onClose={() => setFormatPage(null)} /> : null}

      {linkDestination ? <LinkPageDialog onCreate={(draft) => createLinkPage(draft, linkDestination)}
        onClose={() => setLinkDestination(null)} /> : null}

      {webCapture ? (
        <WebCaptureDialog name={webCapture.source.name} dataUrl={webCapture.dataUrl} onClose={() => setWebCapture(null)}
          onContinue={(excerpt) => {
            setWebCapture(null)
            void createExcerpt(webCapture.source, excerpt, true)
          }} />
      ) : null}
      {aiAnnotationDraft ? (
        <div hidden={aiSettingsOpen}>
          <AiAnnotationDialog draft={aiAnnotationDraft} onGenerate={(prompt) => void generateAnnotation(prompt)}
            onClose={() => setAiAnnotationDraft(null)} />
        </div>
      ) : null}
      {aiSettingsOpen ? <AiSettings providers={aiProviders} onChange={loadAiProviders} onClose={() => setAiSettingsOpen(false)} /> : null}
      {aiAnnotationSettingsOpen ? <AiAnnotationSettings onClose={() => setAiAnnotationSettingsOpen(false)} /> : null}

      {vaultOpen ? (
        <VaultDialog
          target={vaultTarget}
          onClose={() => {
            setVaultOpen(false)
            setVaultTarget(undefined)
          }}
          onToast={showToast}
        />
      ) : null}

      {summaryPage ? (
        <div className="summary-drawer" role="dialog" aria-label={t("页面摘要")}>
          <div className="drawer-head">
            <h3>{summaryPage.name}</h3>
          </div>
          <textarea
            value={summaryDraft}
            maxLength={4000}
            placeholder={t("摘要")}
            onChange={(event) => setSummaryDraft(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') void saveSummary()
            }}
          />
          <div className="drawer-foot">
            <div className="drawer-actions">
              <button className="btn btn-ghost" onClick={() => setSummaryPageId(null)}>
                {t("取消")}
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => void saveSummary()}>
                {t("保存摘要")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {dropActive ? (
        <div className="drop-veil" aria-hidden="true">
          <div className="drop-card">
            <span>{t("松开导入")}</span>
            <span className="drop-formats mono">PDF · DOCX · PPTX · IMG · VIDEO · MD</span>
          </div>
        </div>
      ) : null}

      {importing && importProgress && <div className="toast" role="status">
        <span>{importProgress.name}</span>
        <progress value={importProgress.total ? importProgress.bytes : undefined} max={importProgress.total || undefined}
          aria-label={t('导入进度')} />
        <button className="toast-action" onClick={() => void window.pagemesh.files.cancelImport()}>{t('取消')}</button>
      </div>}
      {toast && !(importing && importProgress) ? (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.action ? (
            <button
              className="toast-action"
              onClick={() => {
                toast.action?.run()
                setToast(null)
              }}
            >
              {toast.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
  return (
    <AiWorkspaceContext.Provider value={{
      providers: aiProviders, providerId, pages, operationPermission, onProvider: setAiProvider,
      onOperationPermission: setOperationPermission,
      onReferenceOverlay: setReferenceOverlay,
      onProviderOptions: setAiProviderOptions,
      onSettings: () => setAiSettingsOpen(true), onToast: showToast, onSaveChat: saveChat,
      onOperationUpdate: updateAiOperation, onOpenOperationPage: openOperationPage
    }}>
      {body}
    </AiWorkspaceContext.Provider>
  )
}
