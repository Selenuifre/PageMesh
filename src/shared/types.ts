export const PAGE_FORMATS = [
  'markdown',
  'image',
  'video',
  'docx',
  'pptx',
  'pdf',
  'chat',
  'mindmap',
  'overview',
  'web',
  'embed'
] as const

export type PageFormat = (typeof PAGE_FORMATS)[number]

export type RelationKind = 'reference' | 'annotation'

/** 用户视角的四种关系角色（组合页是一次合并，不是边）。 */
export const RELATION_ROLES = ['reference', 'reasoning', 'annotation', 'source', 'common'] as const
export type RelationRole = (typeof RELATION_ROLES)[number]

export interface RelationEdge {
  id: string
  kind: RelationKind
  role: RelationRole
  pageId: string
  pageName: string
  excerptId: string | null
  createdAt: number
}

export interface RelationBundle {
  pageId: string
  reference: RelationEdge[]
  reasoning: RelationEdge[]
  annotation: RelationEdge[]
  source: RelationEdge[]
}

export interface CreateRelationInput {
  fromPageId: string
  toPageId: string
  role: RelationRole
}

export interface MergePagesInput {
  survivorId: string
  absorberId: string
}

export interface MergeResult {
  survivorId: string
  absorberId: string
  survivorName: string
  absorberName: string
  undoLabel: string
}

export interface UndoResult {
  undone: boolean
  label?: string
}

export interface GraphNode {
  id: string
  name: string
  summary: string
  format: PageFormat
  tone: number
  createdAt: number
  isOverview: boolean
}

export interface GraphEdge {
  id: string
  from: string
  to: string
  kind: RelationKind
}

export interface GraphData {
  notebookId: string
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export interface GridSize {
  cols: number
  rows: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface NavEntry {
  pageId: string
  facetId?: string
}

/** 兼容旧布局的数据格式。当前页之前的条目用于关闭页面时恢复。 */
export interface PaneNav {
  entries: NavEntry[]
  index: number
}

export interface PaneLayout {
  id: string
  rect: Rect
  pageId?: string
  facetId?: string
  nav: PaneNav
  view?: Record<string, unknown>
}

export interface LayoutDoc {
  version: 1
  presetId?: string
  grid: GridSize
  panes: PaneLayout[]
  activePaneId?: string
  mru: string[]
}

export interface AppInfo {
  version: string
  electron: string
  node: string
  chrome: string
  platform: string
  userData: string
}

export interface NotebookSummary {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  lastOpenedAt: number | null
  pageCount: number
  relationCount: number
}

export interface PageSummary {
  id: string
  notebookId: string
  name: string
  summary: string
  format: PageFormat
  facetId: string
  createdAt: number
  updatedAt: number
  lastOpenedAt: number | null
  isOverview: boolean
}

export interface DeletedPage {
  id: string
  name: string
  deletedAt: number
}

export interface FacetSummary {
  id: string
  format: PageFormat
  createdAt: number
}

export interface MoveFacetInput {
  pageId: string
  facetId: string
  offset: -1 | 1
}

/** 资产的三种来源：拷贝进资产库、链接本地原文件、网络 URL。 */
export type AssetStorage = 'copy' | 'link' | 'url'

/** 资产库中的原文件或快照；url 由主进程的 pagemesh:// 协议提供。 */
export interface AssetRef {
  id: string
  url: string
  mime: string
  name: string
  bytes: number
  width: number
  height: number
  storage: AssetStorage
  /** 本地链接是否仍然存在；拷贝与 URL 视为可用。 */
  available: boolean
}

export type WebMode = 'live' | 'bookmark' | 'browser'
export type WebPageState = 'active' | 'warm' | 'cold' | 'archived'

export interface WebMeta {
  mode: WebMode
  url: string
  title: string
  site: string
  favicon: string
  state: WebPageState
  snapshot?: AssetRef
  archive?: AssetRef
}

export type EmbedProvider = 'youtube' | 'bilibili' | 'vimeo'

export interface EmbedMeta {
  provider: EmbedProvider
  url: string
  embedUrl: string
  title: string
}

export interface CreateWebPageInput {
  notebookId: string
  url: string
  name?: string
  /** 覆盖自动分类；用于用户明确要求页内阅读或仅收藏。 */
  mode?: WebMode
}

export interface SetWebModeInput {
  facetId: string
  mode: Exclude<WebMode, 'bookmark'>
}

export interface WebBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface WebActivateInput {
  pageId: string
  facetId: string
  bounds: WebBounds
}

export const HOSTED_BROWSERS = ['edge', 'chrome', 'brave', 'vivaldi', 'quark'] as const
export type HostedBrowser = (typeof HOSTED_BROWSERS)[number]

export interface BrowserOption {
  id: HostedBrowser
  name: string
}

export interface BrowserActivateInput extends WebActivateInput {
  browser?: HostedBrowser
}

export interface BrowserAttachment {
  attached: boolean
  handle?: string
  browser?: HostedBrowser
}

export interface BrowserStatusEvent {
  facetId: string
  message?: string
}

export interface WebStateEvent {
  facetId: string
  state: WebPageState
  canCapture: boolean
  title: string
  favicon: string
  snapshot?: AssetRef
  archive?: AssetRef
}

export interface WebExcerptResult {
  text: string
  title: string
  url: string
}

export interface FacetContent {
  facetId: string
  pageId: string
  format: PageFormat
  content: string
  updatedAt: number
  asset?: AssetRef
  originalAsset?: AssetRef
  web?: WebMeta
  embed?: EmbedMeta
  aiGenerated?: boolean
}

export interface PageDetail extends PageSummary {
  content: string
  facets: FacetSummary[]
  asset?: AssetRef
  originalAsset?: AssetRef
  web?: WebMeta
  embed?: EmbedMeta
  aiGenerated?: boolean
}

export interface ImportFilesInput {
  notebookId: string
  paths: string[]
}

export interface ImportError {
  name: string
  message: string
}

export interface ImportResult {
  pages: PageDetail[]
  errors: ImportError[]
}

export type ExcerptKind = 'text' | 'image' | 'video'

export interface CreateUrlPageInput {
  notebookId: string
  format: 'video'
  url: string
  name?: string
}

export interface TextExcerptSelector {
  type: 'text'
  quote: string
  page?: number
  slide?: number
  prefix?: string
  suffix?: string
  offset?: number
  nodeId?: string
  messageId?: string
  rects?: Rect[]
  segments?: Array<{ index: number; rects: Rect[] }>
}

export interface TextMark {
  id: string
  selector: TextExcerptSelector
}

export interface MarkStyle {
  underline: 'solid' | 'wavy'
  underlineColor: string
  highlightColor: string
}

export const DEFAULT_MARK_STYLE: MarkStyle = {
  underline: 'solid', underlineColor: '#A46122', highlightColor: '#E7B750'
}

export interface ImageExcerptSelector {
  type: 'image'
  /** 原图像素坐标，用于以后还原矩形。 */
  rect: Rect
}

export interface VideoExcerptSelector {
  type: 'video'
  /** 秒。 */
  time: number
}

export type ExcerptSelector = TextExcerptSelector | ImageExcerptSelector | VideoExcerptSelector

export interface ExcerptMark {
  id: string
  facetId: string
  pageId: string
  name: string
  selector: ExcerptSelector
}

export interface WorkspaceBackground {
  color: string
  opacity: number
  image?: AssetRef
}

export interface WorkspaceBackgroundInput {
  color: string
  opacity: number
  removeImage?: boolean
}

export interface CreateExcerptInput {
  sourcePageId: string
  sourceFacetId: string
  kind: ExcerptKind
  text?: string
  selector: ExcerptSelector
  /** image / video 截图，data:image/...;base64,... */
  snapshotDataUrl?: string
}

export interface ExcerptResult {
  page: PageDetail
  relation: RelationEdge
}

export interface MergedPageSummary extends PageSummary {
  mergedInto: string
  mergedIntoName: string
  alias: string
}

export interface NotebookOpen {
  notebook: NotebookSummary
  pages: PageSummary[]
  layout: LayoutDoc
  overviewPageId: string
}

export interface CreateNotebookInput {
  name: string
}

export interface CreatePageInput {
  notebookId: string
  format: PageFormat
  name?: string
}

export interface UpdateContentInput {
  facetId: string
  content: string
}

export interface RenamePageInput {
  pageId: string
  name: string
}

export interface SetSummaryInput {
  pageId: string
  summary: string
}

export interface SaveLayoutInput {
  notebookId: string
  layout: LayoutDoc
}

export interface PageListQuery {
  notebookId: string
}

export interface OpenContext {
  origin: 'pane' | 'list' | 'relation' | 'graph' | 'launcher'
  fromPaneId?: string
  fromPageId?: string
}

export type OpenTarget =
  | { paneId: string; mode: 'focus' | 'fill' | 'cover' }
  | { paneId: string; mode: 'move'; fromPaneId: string }

/** 密码管理器中的一条登录凭据。密码本身从不离开主进程。 */
export interface CredentialInput {
  id?: string
  /** 精确的 scheme://host[:port]，用于防止把密码填到其他站点。 */
  origin: string
  site?: string
  username: string
  /** 新建时必填；编辑时留空表示沿用原密码。 */
  password?: string
  note?: string
}

export interface CredentialSummary {
  id: string
  origin: string
  site: string
  username: string
  note: string
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
}

export interface VaultStatus {
  available: boolean
  /** Windows 为 dpapi，macOS 为 keychain；不可用时为 unavailable。 */
  backend: string
  count: number
}

export interface FillCredentialInput {
  facetId: string
  credentialId: string
}

export interface FillCredentialResult {
  origin: string
  username: boolean
  password: boolean
}
