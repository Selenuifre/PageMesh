import type { ChangeFormatInput } from './formats'
import type {
  AppInfo,
  DeletedPage,
  BrowserActivateInput,
  BrowserAttachment,
  BrowserStatusEvent,
  BrowserOption,
  AssetRef,
  CreateExcerptInput,
  CreateNotebookInput,
  CreatePageInput,
  CreateRelationInput,
  CreateUrlPageInput,
  CreateWebPageInput,
  CredentialInput,
  CredentialSummary,
  ExcerptResult,
  ExcerptMark,
  WorkspaceBackground,
  WorkspaceBackgroundInput,
  FacetContent,
  FacetSummary,
  FillCredentialInput,
  FillCredentialResult,
  GraphData,
  ImportFilesInput,
  ImportResult,
  LayoutDoc,
  MergePagesInput,
  MergeResult,
  MergedPageSummary,
  MoveFacetInput,
  NotebookOpen,
  NotebookSummary,
  PageDetail,
  PageSummary,
  RelationBundle,
  RelationEdge,
  RenamePageInput,
  SaveLayoutInput,
  SetSummaryInput,
  SetWebModeInput,
  UndoResult,
  UpdateContentInput,
  VaultStatus,
  WebActivateInput,
  WebExcerptResult,
  WebStateEvent
} from './types'
import type {
  AiAnnotationOptions, AiChat, AiProvider, AiProviderInput, AiProviderOptionsInput,
  AiRunInput, AiRunResult, AiSaveChatInput, AiStreamEvent
} from './ai'
import type { AiOperationPermission, AiOperationResult } from './ai-operation'

import type { ReadingCheckpoint, ReadingPosition } from './reading'
import type { MarkStyle, TextExcerptSelector, TextMark } from './types'

export interface ApiError {
  code: string
  message: string
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError }

export type WindowMode = 'launcher' | 'notebook'
export interface WindowState {
  maximized: boolean
  fullscreen: boolean
}

export interface PageWindowTarget {
  pageId: string
  facetId: string
}

export interface PageWindowContext extends PageWindowTarget {
  notebookId: string
}

export const WINDOW_COMMANDS = [
  'minimize', 'maximize', 'fullscreen', 'close', 'zoomIn', 'zoomOut', 'zoomReset',
  'undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'
] as const
export type WindowCommand = (typeof WINDOW_COMMANDS)[number]

export interface ImportProgress {
  name: string
  bytes: number
  total: number
}

export interface UiPreferences {
  language: 'en' | 'zh-CN'
  theme: 'light' | 'dark'
  tourSeen: boolean
}

export interface PageMeshApi {
  app: {
    info(): Promise<Result<AppInfo>>
  }
  notebooks: {
    list(): Promise<Result<NotebookSummary[]>>
    create(input: CreateNotebookInput): Promise<Result<boolean>>
    createSample(language: 'en' | 'zh-CN'): Promise<Result<boolean>>
    current(): Promise<Result<NotebookOpen | null>>
    openRecent(id: string): Promise<Result<void>>
    openFile(): Promise<Result<boolean>>
    showLibrary(): Promise<Result<void>>
    forget(id: string): Promise<Result<void>>
    rename(name: string): Promise<Result<string>>
    saveCopy(): Promise<Result<boolean>>
    onRecentChanged(callback: () => void): () => void
    onCopyProgress(callback: (progress: number) => void): () => void
    cancelCopy(): Promise<Result<void>>
    onPackageFlush(callback: (request: { token: string; facetIds?: string[] }) => void): () => void
    finishPackageFlush(token: string, saved: boolean): Promise<Result<void>>
  }
  pages: {
    list(notebookId: string): Promise<Result<PageSummary[]>>
    listDeleted(notebookId: string): Promise<Result<DeletedPage[]>>
    delete(pageId: string): Promise<Result<void>>
    restore(pageId: string): Promise<Result<PageDetail>>
    changeFormat(input: ChangeFormatInput): Promise<Result<{ page: PageDetail; facetId: string }>>
    listMerged(notebookId: string): Promise<Result<MergedPageSummary[]>>
    create(input: CreatePageInput): Promise<Result<PageDetail>>
    get(id: string): Promise<Result<PageDetail>>
    facet(facetId: string): Promise<Result<FacetContent>>
    moveFacet(input: MoveFacetInput): Promise<Result<{ facets: FacetSummary[]; updatedAt: number }>>
    updateContent(input: UpdateContentInput): Promise<Result<{ updatedAt: number }>>
    rename(input: RenamePageInput): Promise<Result<PageDetail>>
    setSummary(input: SetSummaryInput): Promise<Result<{ updatedAt: number }>>
    merge(input: MergePagesInput): Promise<Result<MergeResult>>
    unmerge(pageId: string): Promise<Result<PageDetail>>
    createUrl(input: CreateUrlPageInput): Promise<Result<PageDetail>>
    createWeb(input: CreateWebPageInput): Promise<Result<PageDetail>>
  }
  relations: {
    list(pageId: string): Promise<Result<RelationBundle>>
    create(input: CreateRelationInput): Promise<Result<RelationEdge>>
    remove(relationId: string): Promise<Result<void>>
  }
  backgrounds: {
    get(): Promise<Result<WorkspaceBackground>>
    pick(input: WorkspaceBackgroundInput): Promise<Result<WorkspaceBackground | null>>
    save(input: WorkspaceBackgroundInput): Promise<Result<WorkspaceBackground>>
  }
  reading: {
    get(facetId: string): Promise<Result<ReadingPosition | null>>
    save(input: ReadingCheckpoint & { facetId: string }): Promise<Result<void>>
  }
  marks: {
    list(facetId: string): Promise<Result<TextMark[]>>
    change(input: { facetId: string; selector: TextExcerptSelector; removeId?: string }): Promise<Result<TextMark[]>>
    style(): Promise<Result<MarkStyle>>
    setStyle(style: MarkStyle): Promise<Result<MarkStyle>>
    onChange(callback: (facetId: string | null) => void): () => void
  }
  excerpts: {
    canUndo(input: { facetId: string; excerptId: string }): Promise<Result<boolean>>
    undoRegeneration(input: { facetId: string; excerptId: string; expectedRevision?: number }): Promise<Result<{ conflict: number } | { result: ExcerptResult }>>
    list(facetId: string): Promise<Result<ExcerptMark[]>>
    create(input: CreateExcerptInput): Promise<Result<ExcerptResult>>
  }
  assets: {
    /** 本地链接文件移动后，重新指向新位置；取消选择时返回 null。 */
    relink(assetId: string): Promise<Result<AssetRef | null>>
  }
  web: {
    setMode(input: SetWebModeInput): Promise<Result<FacetContent>>
    activate(input: WebActivateInput): Promise<Result<void>>
    deactivate(facetId: string): Promise<Result<void>>
    setObscured(obscured: boolean): Promise<Result<void>>
    excerpt(facetId: string): Promise<Result<WebExcerptResult>>
    screenshot(facetId: string): Promise<Result<string>>
    archive(facetId: string): Promise<Result<AssetRef>>
    onState(callback: (event: WebStateEvent) => void): () => void
  }
  browser: {
    list(): Promise<Result<BrowserOption[]>>
    activate(input: BrowserActivateInput): Promise<Result<BrowserAttachment>>
    resize(input: BrowserActivateInput): Promise<Result<BrowserAttachment>>
    hide(facetId: string): Promise<Result<void>>
    detach(facetId?: string): Promise<Result<void>>
    onStatus(callback: (event: BrowserStatusEvent) => void): () => void
  }
  shell: {
    openExternal(url: string): Promise<Result<void>>
  }
  vault: {
    status(): Promise<Result<VaultStatus>>
    list(): Promise<Result<CredentialSummary[]>>
    save(input: CredentialInput): Promise<Result<CredentialSummary>>
    remove(id: string): Promise<Result<void>>
    copy(input: { id: string; field: 'username' | 'password' }): Promise<Result<void>>
    fill(input: FillCredentialInput): Promise<Result<FillCredentialResult>>
  }
  files: {
    cancelImport(): Promise<Result<void>>
    onImportProgress(callback: (progress: ImportProgress) => void): () => void
    export(facetId: string): Promise<Result<boolean>>
    pick(notebookId: string): Promise<Result<ImportResult>>
    paths(input: ImportFilesInput): Promise<Result<ImportResult>>
    open(assetId: string): Promise<Result<void>>
    /** 拖拽文件时取本地路径；Electron 的 File 不暴露 path。 */
    pathFor(file: unknown): string
  }
  graph: {
    get(notebookId: string): Promise<Result<GraphData>>
  }
  ai: {
    providers(): Promise<Result<AiProvider[]>>
    saveProvider(input: AiProviderInput): Promise<Result<AiProvider>>
    setProviderOptions(input: AiProviderOptionsInput): Promise<Result<void>>
    annotationOptions(): Promise<Result<AiAnnotationOptions>>
    setAnnotationOptions(options: AiAnnotationOptions): Promise<Result<void>>
    removeProvider(id: string): Promise<Result<void>>
    chat(facetId: string): Promise<Result<AiChat>>
    run(input: AiRunInput): Promise<Result<AiRunResult>>
    cancel(id: string): Promise<Result<void>>
    saveChat(input: AiSaveChatInput): Promise<Result<ExcerptResult>>
    operationPermission(): Promise<Result<AiOperationPermission>>
    setOperationPermission(permission: AiOperationPermission): Promise<Result<AiOperationPermission>>
    respondToReference(id: string, allow: boolean): Promise<Result<void>>
    applyOperation(id: string): Promise<Result<AiOperationResult>>
    discardOperation(id: string): Promise<Result<void>>
    undoOperation(id: string): Promise<Result<void>>
    onStream(callback: (event: AiStreamEvent) => void): () => void
  }
  history: {
    undo(notebookId: string): Promise<Result<UndoResult>>
  }
  layout: {
    save(input: SaveLayoutInput): Promise<Result<void>>
  }
  window: {
    getUiPreferences(): Promise<Result<UiPreferences | null>>
    setUiPreferences(patch: Partial<UiPreferences>): Promise<Result<void>>
    onUiPreferences(callback: (prefs: UiPreferences) => void): () => void
    setLanguage(language: 'en' | 'zh-CN'): Promise<Result<void>>
    setMode(mode: WindowMode): Promise<Result<void>>
    state(): Promise<Result<WindowState | null>>
    command(command: WindowCommand): Promise<Result<void>>
    onState(callback: (state: WindowState) => void): () => void
    pageContext(): Promise<Result<PageWindowContext | null>>
    openPage(target: PageWindowTarget): Promise<Result<void>>
    detachedPages(): Promise<Result<string[] | null>>
    onDetachedPages(callback: (ids: string[]) => void): () => void
    onNotebookChanged(callback: () => void): () => void
    onCloseRequest(callback: () => void): () => void
    finishClose(ready: boolean): Promise<Result<boolean>>
  }
}

export const IPC = {
  appInfo: 'app:info',
  notebooksList: 'notebooks:list',
  notebooksCreate: 'notebooks:create',
  notebooksCreateSample: 'notebooks:create-sample',
  notebooksCurrent: 'notebooks:current',
  notebooksOpenRecent: 'notebooks:open-recent',
  notebooksOpenFile: 'notebooks:open-file',
  notebooksShowLibrary: 'notebooks:show-library',
  notebooksForget: 'notebooks:forget',
  notebooksRename: 'notebooks:rename',
  notebooksSaveCopy: 'notebooks:save-copy',
  notebooksRecentChanged: 'notebooks:recent-changed',
  notebooksCopyProgress: 'notebooks:copy-progress',
  notebooksCancelCopy: 'notebooks:cancel-copy',
  filesImportProgress: 'files:import-progress',
  filesCancelImport: 'files:cancel-import',
  windowGetUiPreferences: 'window:get-ui-preferences',
  windowSetUiPreferences: 'window:set-ui-preferences',
  windowUiPreferences: 'window:ui-preferences',
  notebooksPackageFlush: 'notebooks:package-flush',
  notebooksPackageFlushed: 'notebooks:package-flushed',
  pagesList: 'pages:list',
  pagesListDeleted: 'pages:list-deleted',
  pagesDelete: 'pages:delete',
  pagesRestore: 'pages:restore',
  pagesChangeFormat: 'pages:change-format',
  pagesListMerged: 'pages:list-merged',
  pagesCreate: 'pages:create',
  pagesGet: 'pages:get',
  pagesFacet: 'pages:facet',
  pagesMoveFacet: 'pages:move-facet',
  pagesUpdateContent: 'pages:update-content',
  pagesRename: 'pages:rename',
  pagesSetSummary: 'pages:set-summary',
  pagesMerge: 'pages:merge',
  pagesUnmerge: 'pages:unmerge',
  pagesCreateUrl: 'pages:create-url',
  pagesCreateWeb: 'pages:create-web',
  relationsList: 'relations:list',
  relationsCreate: 'relations:create',
  relationsRemove: 'relations:remove',
  excerptsList: 'excerpts:list',
  readingGet: 'reading:get',
  readingSave: 'reading:save',
  marksList: 'marks:list',
  marksChange: 'marks:change',
  marksStyle: 'marks:style',
  marksSetStyle: 'marks:set-style',
  marksChanged: 'marks:changed',
  excerptsCanUndo: 'excerpts:can-undo',
  excerptsUndoRegeneration: 'excerpts:undo-regeneration',
  backgroundGet: 'background:get',
  backgroundPick: 'background:pick',
  backgroundSave: 'background:save',
  excerptsCreate: 'excerpts:create',
  assetsRelink: 'assets:relink',
  webActivate: 'web:activate',
  webSetMode: 'web:set-mode',
  webDeactivate: 'web:deactivate',
  webSetObscured: 'web:set-obscured',
  webExcerpt: 'web:excerpt',
  webScreenshot: 'web:screenshot',
  webArchive: 'web:archive',
  webState: 'web:state',
  browserActivate: 'browser:activate',
  browserList: 'browser:list',
  browserResize: 'browser:resize',
  browserHide: 'browser:hide',
  browserDetach: 'browser:detach',
  browserStatus: 'browser:status',
  shellOpenExternal: 'shell:open-external',
  vaultStatus: 'vault:status',
  vaultList: 'vault:list',
  vaultSave: 'vault:save',
  vaultRemove: 'vault:remove',
  vaultCopy: 'vault:copy',
  vaultFill: 'vault:fill',
  filesPick: 'files:pick',
  filesImport: 'files:import',
  filesOpen: 'files:open',
  filesExport: 'files:export',
  graphGet: 'graph:get',
  aiProviders: 'ai:providers',
  aiSaveProvider: 'ai:save-provider',
  aiSetProviderOptions: 'ai:set-provider-options',
  aiAnnotationOptions: 'ai:annotation-options',
  aiSetAnnotationOptions: 'ai:set-annotation-options',
  aiRemoveProvider: 'ai:remove-provider',
  aiChat: 'ai:chat',
  aiRun: 'ai:run',
  aiCancel: 'ai:cancel',
  aiRespondToReference: 'ai:respond-to-reference',
  aiSaveChat: 'ai:save-chat',
  aiOperationPermission: 'ai:operation-permission',
  aiSetOperationPermission: 'ai:set-operation-permission',
  aiApplyOperation: 'ai:apply-operation',
  aiDiscardOperation: 'ai:discard-operation',
  aiUndoOperation: 'ai:undo-operation',
  aiStream: 'ai:stream',
  historyUndo: 'history:undo',
  layoutSave: 'layout:save',
  windowSetMode: 'window:set-mode',
  windowSetLanguage: 'window:set-language',
  windowGetState: 'window:get-state',
  windowCommand: 'window:command',
  windowState: 'window:state',
  windowPageContext: 'window:page-context',
  windowOpenPage: 'window:open-page',
  windowDetachedPages: 'window:detached-pages',
  windowNotebookChanged: 'window:notebook-changed',
  windowCloseRequest: 'window:close-request',
  windowFinishClose: 'window:finish-close'
} as const

export type LayoutPatch = Pick<LayoutDoc, 'version' | 'grid' | 'panes' | 'activePaneId' | 'mru'>
