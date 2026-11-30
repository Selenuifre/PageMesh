import type { Db } from './db'
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { createDefaultLayout, makePane, rewriteLayoutForMerge } from '../shared/layout'
import { pruneLayoutPages } from '../shared/openRules'
import { nextPageName, normalizeName, OVERVIEW_PAGE_NAME, uniquePageName, validateName } from '../shared/naming'
import { RELATION_LABEL, toStorageEdge } from '../shared/relations'
import { assetUrl } from '../shared/assets'
import { DEFAULT_MARK_STYLE, type MarkStyle, type TextMark, type TextExcerptSelector } from '../shared/types'
import type { ReadingCheckpoint } from '../shared/reading'
import { buildExcerptContent } from '../shared/excerpt'
import { detectImportFormat, urlVideoName } from '../shared/import'
import { isPublisherUrl, parseWebUrl } from '../shared/web'
import { EDITABLE_FORMATS, EDITABLE_FORMAT_NAMES, FORMAT_MARK, type ChangeFormatInput } from '../shared/formats'
import { parseMindMap } from '../shared/mindmap'
import type { AiOperationItem, AiOperationLink, AiOperationResult } from '../shared/ai-operation'
import { openLabel, operationTargets, writeLabel, writeTargets, type OperationPlan, type OperationTarget } from './ai-operation-plan'
import { SAMPLE_NOTEBOOK, type SampleLanguage } from './sample-notebook'
import {
  PAGE_FORMATS,
  type AssetRef,
  type AssetStorage,
  type CreateExcerptInput,
  type CreateRelationInput,
  type CreateUrlPageInput,
  type CreateWebPageInput,
  type CredentialSummary,
  type EmbedMeta,
  type ExcerptResult,
  type ExcerptMark,
  type ExcerptSelector,
  type WorkspaceBackground,
  type WorkspaceBackgroundInput,
  type DeletedPage,
  type FacetContent,
  type FacetSummary,
  type GraphData,
  type GraphEdge,
  type GraphNode,
  type LayoutDoc,
  type MergePagesInput,
  type MergeResult,
  type MergedPageSummary,
  type MoveFacetInput,
  type NotebookOpen,
  type NotebookSummary,
  type PageDetail,
  type PageFormat,
  type PageSummary,
  type RelationBundle,
  type RelationEdge,
  type RelationKind,
  type RelationRole,
  type SetWebModeInput,
  type UndoResult,
  type WebMeta,
  type WebPageState
} from '../shared/types'

export class AppError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'AppError'
    this.code = code
  }
}

interface NotebookRow {
  id: string
  name: string
  created_at: number
  updated_at: number
  last_opened_at: number | null
  page_count: number
  relation_count: number
}

interface PageRow {
  id: string
  notebook_id: string
  name: string
  summary: string
  created_at: number
  updated_at: number
  last_opened_at: number | null
  facet_id: string
  format: PageFormat
  content_inline: string | null
  facet_meta: string | null
  asset_id: string | null
  asset_rel_path: string | null
  asset_mime: string | null
  asset_bytes: number | null
  asset_width: number | null
  asset_height: number | null
  asset_name: string | null
  asset_storage: AssetStorage | null
  asset_source_path: string | null
}

export interface AssetInput {
  sha256: string
  relPath: string
  mime: string
  bytes: number
  width: number
  height: number
  originalName: string
  storage?: AssetStorage
  sourcePath?: string | null
}

export interface CredentialRecord {
  id: string
  origin: string
  site: string
  username: string
  passwordEnc: Buffer
  note: string
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
}

export interface CredentialWrite {
  id?: string
  origin: string
  site: string
  username: string
  passwordEnc: Buffer
  note: string
}

interface CredentialRow {
  id: string
  origin: string
  site: string
  username: string
  password_enc: Uint8Array
  note: string
  created_at: number
  updated_at: number
  last_used_at: number | null
}

export interface ImportPageInput {
  name: string
  format: PageFormat
  asset?: AssetInput
  originalAsset?: AssetInput
  content?: string
}

interface AnnotationVersion {
  facetId: string
  relationId: string
  content: string
  aiGenerated: boolean
  generated: string
}

const annotationHistory = new Map<string, AnnotationVersion[]>()

const MAX_PAGE_CONTENT = 5 * 1024 * 1024
const MAX_SUMMARY = 4000
const MAX_UNDO = 40
// 保留系统页原来的存储名称，避免和已有同名笔记页冲突。
const OVERVIEW_STORAGE_NAME = '概览'

interface RelationRow {
  id: string
  notebook_id: string
  from_page: string
  to_page: string
  kind: RelationKind
  excerpt_id: string | null
  created_at: number
  meta: string
}

interface PageLite {
  id: string
  notebook_id: string
  name: string
  summary: string
  merged_into: string | null
  meta: string
}

interface AliasRow {
  id: string
  page_id: string
  alias: string
  alias_norm: string
}

interface UndoEntry {
  operationId?: string
  notebookId: string
  label: string
  affectedPages?: string[]
  deletedPages?: ReadonlySet<string>
  run: () => void
}

function newId(): string {
  return crypto.randomUUID()
}

function hashString(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function rowToNotebook(row: NotebookRow): NotebookSummary {
  return {
    id: row.id,
    name: row.name,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    lastOpenedAt: row.last_opened_at === null ? null : Number(row.last_opened_at),
    pageCount: Number(row.page_count),
    relationCount: Number(row.relation_count)
  }
}

function rowToPage(row: PageRow): PageSummary {
  const isOverview = row.format === 'overview'
  return {
    id: row.id,
    notebookId: row.notebook_id,
    name: isOverview ? OVERVIEW_PAGE_NAME : row.name,
    summary: row.summary,
    format: row.format,
    facetId: row.facet_id,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    lastOpenedAt: row.last_opened_at === null ? null : Number(row.last_opened_at),
    isOverview
  }
}

function credentialSummary(row: CredentialRow): CredentialSummary {
  return {
    id: row.id,
    origin: row.origin,
    site: row.site,
    username: row.username,
    note: row.note,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    lastUsedAt: row.last_used_at === null ? null : Number(row.last_used_at)
  }
}

function rowToRelationEdge(row: RelationRow, perspectivePageId: string, otherName: string): RelationEdge {
  const outgoing = row.from_page === perspectivePageId
  let role: RelationRole
  if (row.kind === 'reference') role = outgoing ? 'reasoning' : 'reference'
  else role = outgoing ? 'source' : 'annotation'
  return {
    id: row.id,
    kind: row.kind,
    role,
    pageId: outgoing ? row.to_page : row.from_page,
    pageName: otherName,
    excerptId: row.excerpt_id,
    createdAt: Number(row.created_at)
  }
}

function rowToAssetRef(row: PageRow): AssetRef | undefined {
  if (!row.asset_id || !row.asset_rel_path || !row.asset_storage) return undefined
  const storage = row.asset_storage
  const sourcePath = row.asset_source_path ?? null
  return {
    id: row.asset_id,
    url: storage === 'url' ? (sourcePath ?? '') : assetUrl(row.asset_id),
    mime: row.asset_mime ?? 'application/octet-stream',
    name: row.asset_name ?? '',
    bytes: Number(row.asset_bytes ?? 0),
    width: Number(row.asset_width ?? 0),
    height: Number(row.asset_height ?? 0),
    storage,
    available: storage === 'link' ? Boolean(sourcePath && existsSync(sourcePath)) : true
  }
}

const ASSET_COLUMNS = `a.id AS asset_id, a.rel_path AS asset_rel_path, a.mime AS asset_mime,
  a.bytes AS asset_bytes, a.width AS asset_width, a.height AS asset_height, a.original_name AS asset_name,
  a.storage AS asset_storage, a.source_path AS asset_source_path`

export class Store {
  private lastTimestamp = 0
  private undoStack: UndoEntry[] = []

  constructor(private readonly db: Db, private readonly documentKey = "") {}

  private nextTs(): number {
    this.lastTimestamp = Math.max(Date.now(), this.lastTimestamp + 1)
    return this.lastTimestamp
  }

  tx<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // ignore rollback failure
      }
      throw error
    }
  }

  private nameTaken(notebookId: string, norm: string, excludePageId?: string): boolean {
    const page = this.db
      .prepare(
        `SELECT 1 AS hit FROM pages
         WHERE notebook_id = ? AND name_norm = ? AND merged_into IS NULL
           AND (? IS NULL OR id <> ?)
         LIMIT 1`
      )
      .get(notebookId, norm, excludePageId ?? null, excludePageId ?? null)
    if (page) return true
    const alias = this.db
      .prepare('SELECT 1 AS hit FROM page_aliases WHERE notebook_id = ? AND alias_norm = ? LIMIT 1')
      .get(notebookId, norm)
    return Boolean(alias)
  }

  private requireNotebook(notebookId: string): NotebookRow {
    const row = this.db
      .prepare(
        `SELECT n.id, n.name, n.created_at, n.updated_at, n.last_opened_at,
           (SELECT COUNT(*) FROM pages p WHERE p.notebook_id = n.id AND p.merged_into IS NULL AND p.deleted_at IS NULL) AS page_count,
           (SELECT COUNT(*) FROM relations r WHERE r.notebook_id = n.id) AS relation_count
         FROM notebooks n WHERE n.id = ?`
      )
      .get(notebookId) as NotebookRow | undefined
    if (!row) throw new AppError('NOTEBOOK_NOT_FOUND', '笔记本不存在或已被删除')
    return row
  }

  listNotebooks(): NotebookSummary[] {
    const rows = this.db
      .prepare(
        `SELECT n.id, n.name, n.created_at, n.updated_at, n.last_opened_at,
           (SELECT COUNT(*) FROM pages p WHERE p.notebook_id = n.id AND p.merged_into IS NULL AND p.deleted_at IS NULL) AS page_count,
           (SELECT COUNT(*) FROM relations r WHERE r.notebook_id = n.id) AS relation_count
         FROM notebooks n
         ORDER BY COALESCE(n.last_opened_at, n.updated_at) DESC, n.created_at DESC`
      )
      .all() as unknown as NotebookRow[]
    return rows.map(rowToNotebook)
  }

  createNotebook(rawName: string): NotebookOpen {
    const value = validateName(rawName)
    if (!value.ok) throw new AppError('INVALID_NAME', value.message)

    const notebookId = newId()
    const overviewId = newId()
    const facetId = newId()
    const ts = this.nextTs()

    return this.tx(() => {
      this.db
        .prepare(
          'INSERT INTO notebooks (id, name, created_at, updated_at, last_opened_at, settings) VALUES (?, ?, ?, ?, NULL, ?)'
        )
        .run(notebookId, value.value.name, ts, ts, '{}')
      this.db
        .prepare(
          `INSERT INTO pages (id, notebook_id, name, name_norm, summary, created_at, updated_at, meta)
           VALUES (?, ?, ?, ?, '', ?, ?, '{}')`
        )
        .run(overviewId, notebookId, OVERVIEW_STORAGE_NAME, OVERVIEW_STORAGE_NAME, ts, ts)
      this.db
        .prepare(
          `INSERT INTO facets (id, page_id, format, content_inline, meta, created_at, updated_at)
           VALUES (?, ?, 'overview', '', '{}', ?, ?)`
        )
        .run(facetId, overviewId, ts, ts)

      const layout = createDefaultLayout(overviewId)
      const first = layout.panes.find((pane) => pane.pageId === overviewId)
      if (first) {
        first.facetId = facetId
        first.nav = { entries: [{ pageId: overviewId, facetId }], index: 0 }
      }
      this.db
        .prepare('INSERT INTO layouts (id, notebook_id, name, is_builtin, data, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
        .run(newId(), notebookId, '默认', JSON.stringify(layout), ts)

      return this.openNotebook(notebookId)
    })
  }

  renameNotebook(notebookId: string, rawName: string): string {
    const name = validateName(rawName)
    if (!name.ok) throw new AppError('INVALID_NAME', name.message)
    this.requireNotebook(notebookId)
    this.db.prepare('UPDATE notebooks SET name = ?, updated_at = ? WHERE id = ?')
      .run(name.value.name, this.nextTs(), notebookId)
    return name.value.name
  }

  createSampleNotebook(language: SampleLanguage): NotebookOpen {
    const sample = SAMPLE_NOTEBOOK[language]
    return this.tx(() => {
      const names = new Set(this.listNotebooks().map(({ name }) => normalizeName(name)))
      const { notebook, layout } = this.createNotebook(uniquePageName(sample.name, (name) => names.has(name)))
      const source = this.createPage(notebook.id, 'markdown', sample.sourceTitle)
      const content = sample.source(sample.quote)
      this.updateContent(source.facetId, content)
      const guide = this.createPage(notebook.id, 'markdown', sample.guideTitle)
      this.updateContent(guide.facetId, sample.guide)
      const map = this.changeFacetFormat({ facetId: guide.facetId, format: 'mindmap', mode: 'append' })
      const root = 'node-0'
      const nodes = sample.nodes.map((label, index) => ({
        id: `node-${index}`, label, x: index ? 280 : 0, y: index ? (index - 2) * 100 : 0
      }))
      this.updateContent(map.facetId, JSON.stringify({
        version: 1, layout: 'manual', arrangement: 'tree', root, nodes,
        edges: nodes.slice(1).map(({ id }) => ({ source: root, target: id, kind: 'tree' }))
      }))
      this.insertRelation({ fromPageId: guide.id, toPageId: source.id, role: 'reference' })
      const offset = content.indexOf(sample.quote)
      const end = offset + sample.quote.length
      this.createExcerpt({
        kind: 'text', sourcePageId: source.id, sourceFacetId: source.facetId, text: sample.quote,
        selector: { type: 'text', quote: sample.quote, offset,
          prefix: content.slice(Math.max(0, offset - 64), offset), suffix: content.slice(end, end + 64) }
      }, undefined, { recordUndo: false })
      this.saveLayout(notebook.id, {
        ...layout,
        panes: layout.panes.map((pane, index) => {
          const page = index === 0 ? source : guide
          return makePane(index, pane.rect, { pageId: page.id, facetId: page.facetId })
        })
      })
      return this.openNotebook(notebook.id)
    })
  }

  openNotebook(notebookId: string): NotebookOpen {
    const notebook = this.requireNotebook(notebookId)
    const pages = this.listPages(notebookId)
    const overview = pages.find((page) => page.isOverview)

    const row = this.db
      .prepare("SELECT data FROM layouts WHERE notebook_id = ? AND name = '默认' LIMIT 1")
      .get(notebookId) as { data?: string } | undefined

    let layout: LayoutDoc
    try {
      layout = row?.data ? (JSON.parse(row.data) as LayoutDoc) : createDefaultLayout(overview?.id ?? pages[0]?.id ?? '')
    } catch {
      layout = createDefaultLayout(overview?.id ?? pages[0]?.id ?? '')
    }

    layout = pruneLayoutPages(layout, new Set(pages.map((page) => page.id)))
    // 兼容旧布局：确保每个窗格的 facetId 与页面一致
    for (const pane of layout.panes) {
      if (!pane.pageId) continue
      const page = pages.find((item) => item.id === pane.pageId)
      if (page && pane.facetId !== page.facetId) {
        const assigned = pane.facetId && this.db.prepare('SELECT 1 FROM facets WHERE id = ? AND page_id = ?')
          .get(pane.facetId, page.id)
        if (!assigned) pane.facetId = page.facetId
      }
    }

    const ts = this.nextTs()
    this.db.prepare('UPDATE notebooks SET last_opened_at = ? WHERE id = ?').run(ts, notebookId)

    return {
      notebook: { ...rowToNotebook(notebook), lastOpenedAt: ts },
      pages,
      layout,
      overviewPageId: overview?.id ?? ''
    }
  }

  listPages(notebookId: string): PageSummary[] {
    this.requireNotebook(notebookId)
    const rows = this.db
      .prepare(
        `SELECT p.id, p.notebook_id, p.name, p.summary, p.created_at, p.updated_at, p.last_opened_at,
           (SELECT f.id FROM facets f WHERE f.page_id = p.id ORDER BY f.created_at LIMIT 1) AS facet_id,
           (SELECT f.format FROM facets f WHERE f.page_id = p.id ORDER BY f.created_at LIMIT 1) AS format
         FROM pages p
         WHERE p.notebook_id = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL
         ORDER BY p.created_at ASC`
      )
      .all(notebookId) as unknown as PageRow[]
    return rows
      .filter((row) => Boolean(row.facet_id) && Boolean(row.format))
      .map((row) => rowToPage({ ...row, content_inline: null }))
  }

  listDeletedPages(notebookId: string): DeletedPage[] {
    this.requireNotebook(notebookId)
    return this.db.prepare(`SELECT id, name, deleted_at AS deletedAt FROM pages
      WHERE notebook_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC, id`)
      .all(notebookId) as unknown as DeletedPage[]
  }

  deletePage(pageId: string): void {
    const page = this.getPage(pageId)
    if (page.isOverview) throw new AppError('SYSTEM_PAGE', `${OVERVIEW_PAGE_NAME}页不可删除`)
    this.requireAiExcerptReady(pageId)
    const ts = this.nextTs()
    this.tx(() => {
      this.db.prepare('UPDATE pages SET deleted_at = ? WHERE id = ?').run(ts, pageId)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, page.notebookId)
    })
  }

  restorePage(pageId: string): PageDetail {
    const ts = this.nextTs()
    this.tx(() => {
      const restored = this.db.prepare('UPDATE pages SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL')
        .run(pageId)
      if (!restored.changes) throw new AppError('PAGE_NOT_FOUND', '待恢复的页面不存在')
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = (SELECT notebook_id FROM pages WHERE id = ?)')
        .run(ts, pageId)
    })
    return this.getPage(pageId)
  }

  purgeDeletedPages(): void {
    this.tx(() => {
      const rows = this.db.prepare(`WITH RECURSIVE removed(id, depth) AS (
        SELECT id, 0 FROM pages WHERE deleted_at IS NOT NULL
        UNION ALL SELECT p.id, removed.depth + 1 FROM pages p JOIN removed ON p.merged_into = removed.id
      ) SELECT id FROM removed ORDER BY depth DESC`).all() as { id: string }[]
      for (const { id } of rows) {
        this.db.prepare(`DELETE FROM ai_requests WHERE thread_id IN (SELECT id FROM ai_threads WHERE page_id = ?)
          OR excerpt_id IN (SELECT id FROM excerpts WHERE source_page = ? OR annotation_page = ?)`).run(id, id, id)
        this.db.prepare('DELETE FROM ai_threads WHERE page_id = ?').run(id)
        this.db.prepare(`DELETE FROM relations WHERE excerpt_id IN
          (SELECT id FROM excerpts WHERE source_page = ? OR annotation_page = ?)`).run(id, id)
        this.db.prepare('DELETE FROM excerpts WHERE source_page = ? OR annotation_page = ?').run(id, id)
        this.db.prepare('DELETE FROM pages WHERE id = ?').run(id)
      }
      const layouts = this.db.prepare('SELECT id, data, notebook_id FROM layouts').all() as
        { id: string; data: string; notebook_id: string }[]
      if (rows.length) for (const layout of layouts) {
        try {
          const before = JSON.parse(layout.data) as LayoutDoc
          const ids = new Set(this.listPages(layout.notebook_id).map(({ id }) => id))
          const after = pruneLayoutPages(before, ids)
          const serialized = JSON.stringify(after)
          if (layout.data !== serialized) this.db.prepare('UPDATE layouts SET data = ? WHERE id = ?').run(serialized, layout.id)
        } catch {
          // 无法读取的旧布局由 openNotebook 处理。
        }
      }
    })
  }

  releaseUnusedAssets(removeCopy: (path: string) => boolean, includeSettings = true): void {
    const orphans = this.db.prepare(`SELECT id, rel_path, storage FROM assets a
      WHERE NOT EXISTS (SELECT 1 FROM facets f WHERE f.content_ref = a.id OR instr(f.meta, a.id) > 0
        OR instr(f.content_inline, a.id) > 0)
        AND NOT EXISTS (SELECT 1 FROM excerpts e WHERE e.snapshot_asset = a.id)
        ${includeSettings ? 'AND NOT EXISTS (SELECT 1 FROM settings s WHERE instr(s.value, a.id) > 0)' : ''}
    `).all() as { id: string; rel_path: string; storage: AssetStorage }[]
    const remove = this.db.prepare('DELETE FROM assets WHERE id = ?')
    for (const asset of orphans) {
      if (asset.storage !== 'copy' || removeCopy(asset.rel_path)) remove.run(asset.id)
    }
  }

  changeFacetFormat(input: ChangeFormatInput): { page: PageDetail; facetId: string } {
    if (!EDITABLE_FORMATS.includes(input.format)) throw new AppError('INVALID_FORMAT', '请选择可新建的页面格式')
    const facet = this.getFacet(input.facetId)
    const page = this.getPage(facet.pageId)
    if (page.isOverview) throw new AppError('SYSTEM_PAGE', `${OVERVIEW_PAGE_NAME}页不可更改格式`)
    this.requireAiExcerptReady(page.id)
    if (input.mode !== 'append' && facet.format === input.format) return { page, facetId: facet.facetId }
    const ts = this.nextTs()
    const facetId = input.mode === 'append' ? newId() : facet.facetId

    this.tx(() => {
      if (input.mode === 'append') {
        this.db.prepare(`INSERT INTO facets (id, page_id, format, content_inline, created_at, updated_at)
          VALUES (?, ?, ?, '', ?, ?)`).run(facetId, page.id, input.format, ts, ts)
      } else {
        const messages = this.db.prepare(`SELECT 1 FROM ai_messages WHERE thread_id IN
          (SELECT id FROM ai_threads WHERE facet_id = ?) LIMIT 1`).get(facetId)
        const marks = this.db.prepare('SELECT 1 FROM excerpts WHERE source_facet = ? OR annotation_facet = ? LIMIT 1')
          .get(facetId, facetId)
        let hasText = Boolean(facet.content.trim())
        if (input.mode === 'empty' && hasText && facet.format === 'mindmap') {
          try {
            const map = parseMindMap(facet.content, page.name)
            hasText = map.nodes.length !== 1 || map.edges.length !== 0 || map.nodes[0]?.label !== page.name
          } catch {
            // 损坏的正文也需要确认后才能清除。
          }
        }
        if (input.mode === 'empty' && (hasText || facet.asset || facet.web || facet.embed || messages || marks)) {
          throw new AppError('FORMAT_HAS_CONTENT', '当前页面已有内容')
        }
        this.db.prepare(`DELETE FROM ai_requests WHERE thread_id IN (SELECT id FROM ai_threads WHERE facet_id = ?)
          OR excerpt_id IN (SELECT id FROM excerpts WHERE source_facet = ? OR annotation_facet = ?)`).run(facetId, facetId, facetId)
        this.db.prepare('DELETE FROM ai_threads WHERE facet_id = ?').run(facetId)
        this.db.prepare(`DELETE FROM relations WHERE excerpt_id IN
          (SELECT id FROM excerpts WHERE source_facet = ? OR annotation_facet = ?)`).run(facetId, facetId)
        this.db.prepare('DELETE FROM excerpts WHERE source_facet = ? OR annotation_facet = ?').run(facetId, facetId)
        this.db.prepare(`UPDATE facets SET format = ?, content_inline = '', content_ref = NULL, mime = NULL,
          meta = '{}', updated_at = ? WHERE id = ?`).run(input.format, ts, facetId)
      }
      this.db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?').run(ts, page.id)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, page.notebookId)
    })
    if (input.mode === 'clear') {
      // 结构撤回不能把已清除内容的摘录重新挂到新格式上。
      this.undoStack = this.undoStack.filter((entry) => !(entry.affectedPages ?? []).includes(page.id))
    }
    return { page: this.getPage(page.id), facetId }
  }

  getPage(pageId: string): PageDetail {
    const row = this.db
      .prepare(
        `SELECT p.id, p.notebook_id, p.name, p.summary, p.created_at, p.updated_at, p.last_opened_at,
           f.id AS facet_id, f.format, f.content_inline, f.meta AS facet_meta,
           ${ASSET_COLUMNS}
         FROM pages p
         JOIN facets f ON f.page_id = p.id
         LEFT JOIN assets a ON a.id = f.content_ref
         WHERE p.id = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL
         ORDER BY f.created_at ASC
         LIMIT 1`
      )
      .get(pageId) as PageRow | undefined
    if (!row) throw new AppError('PAGE_NOT_FOUND', '页面不存在或已被删除')

    this.db.prepare('UPDATE pages SET last_opened_at = ? WHERE id = ?').run(this.nextTs(), pageId)
    const asset = rowToAssetRef(row)
    return {
      ...rowToPage(row),
      content: row.content_inline ?? '',
      facets: this.listFacets(pageId),
      ...(asset ? { asset } : {}),
      ...this.facetExtras(row.format, row.facet_meta)
    }
  }

  private orderedFacetRows(pageId: string): Array<FacetSummary & { sortKey: string }> {
    // Each slot has a unique key, including when legacy content pages share a creation time.
    return this.db
      .prepare(
        `SELECT f.id, f.format, f.created_at AS createdAt,
           COALESCE(f.sort_key, printf('%020d:%s', f.created_at, f.id)) AS sortKey
         FROM facets f
         JOIN pages p ON p.id = f.page_id
         WHERE f.page_id = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL
         ORDER BY sortKey`
      )
      .all(pageId) as unknown as Array<FacetSummary & { sortKey: string }>
  }

  listFacets(pageId: string): FacetSummary[] {
    return this.orderedFacetRows(pageId).map(({ id, format, createdAt }) => ({ id, format, createdAt }))
  }

  moveFacet({ pageId, facetId, offset }: MoveFacetInput): { facets: FacetSummary[]; updatedAt: number } {
    return this.tx(() => {
      const page = this.loadPageLite(pageId)
      const rows = this.orderedFacetRows(pageId)
      const index = rows.findIndex(({ id }) => id === facetId)
      const current = rows[index]
      if (!current) throw new AppError('FACET_NOT_FOUND', '该组合页中没有这个内容页')
      const neighbor = rows[index + offset]
      if (!neighbor) throw new AppError('FACET_ORDER_BOUNDARY', '内容页已在这一方向的末端')

      const update = this.db.prepare('UPDATE facets SET sort_key = ? WHERE id = ?')
      update.run(neighbor.sortKey, current.id)
      update.run(current.sortKey, neighbor.id)
      const updatedAt = this.nextTs()
      this.db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?').run(updatedAt, pageId)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(updatedAt, page.notebook_id)
      return { facets: this.listFacets(pageId), updatedAt }
    })
  }

  getFacet(facetId: string): FacetContent {
    const row = this.db
      .prepare(
        `SELECT f.id, f.page_id, f.format, f.content_inline, f.updated_at, f.meta AS facet_meta,
           ${ASSET_COLUMNS}
         FROM facets f
         JOIN pages p ON p.id = f.page_id
         LEFT JOIN assets a ON a.id = f.content_ref
         WHERE f.id = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL`
      )
      .get(facetId) as
      | {
          id: string
          page_id: string
          format: PageFormat
          content_inline: string | null
          updated_at: number
          facet_meta: string | null
          asset_id: string | null
          asset_rel_path: string | null
          asset_mime: string | null
          asset_bytes: number | null
          asset_width: number | null
          asset_height: number | null
          asset_name: string | null
          asset_storage: AssetStorage | null
          asset_source_path: string | null
        }
      | undefined
    if (!row) throw new AppError('FACET_NOT_FOUND', '页面内容不存在')
    const asset = rowToAssetRef(row as unknown as PageRow)
    return {
      facetId: row.id,
      pageId: row.page_id,
      format: row.format,
      content: row.content_inline ?? '',
      updatedAt: Number(row.updated_at),
      ...(asset ? { asset } : {}),
      ...this.facetExtras(row.format, row.facet_meta)
    }
  }

  private assetRefById(assetId: string): AssetRef | undefined {
    const row = this.db
      .prepare(
        `SELECT id, rel_path, mime, bytes, width, height, original_name, storage, source_path
         FROM assets WHERE id = ?`
      )
      .get(assetId) as
      | {
          id: string
          rel_path: string
          mime: string | null
          bytes: number | null
          width: number | null
          height: number | null
          original_name: string | null
          storage: AssetStorage
          source_path: string | null
        }
      | undefined
    if (!row) return undefined
    const storage = row.storage
    return {
      id: row.id,
      url: storage === 'url' ? (row.source_path ?? '') : assetUrl(row.id),
      mime: row.mime ?? 'application/octet-stream',
      name: row.original_name ?? '',
      bytes: Number(row.bytes ?? 0),
      width: Number(row.width ?? 0),
      height: Number(row.height ?? 0),
      storage,
      available: storage === 'link' ? Boolean(row.source_path && existsSync(row.source_path)) : true
    }
  }

  private facetExtras(format: PageFormat, metaRaw: string | null): Pick<FacetContent, 'web' | 'embed' | 'aiGenerated' | 'originalAsset'> {
    const meta = this.parseMeta(metaRaw ?? '{}')
    if (format === 'pptx' && typeof meta.originalAssetId === 'string') {
      return { originalAsset: this.assetRefById(meta.originalAssetId) }
    }
    if (format !== 'web' && format !== 'embed') {
      return format === 'markdown' && meta.aiGenerated === true ? { aiGenerated: true } : {}
    }
    if (format === 'embed' && meta.embed && typeof meta.embed === 'object') {
      return { embed: meta.embed as unknown as EmbedMeta }
    }
    if (format !== 'web' || !meta.web || typeof meta.web !== 'object') return {}

    const raw = meta.web as Record<string, unknown>
    const snapshotId = typeof raw.snapshotAssetId === 'string' ? raw.snapshotAssetId : ''
    const archiveId = typeof raw.archiveAssetId === 'string' ? raw.archiveAssetId : ''
    const state: WebPageState = raw.state === 'archived' ? 'archived' : 'cold'
    const web: WebMeta = {
      mode: raw.mode === 'browser' ? 'browser' : raw.mode === 'bookmark' ? 'bookmark' : 'live',
      url: typeof raw.url === 'string' ? raw.url : '',
      title: typeof raw.title === 'string' ? raw.title : '',
      site: typeof raw.site === 'string' ? raw.site : '',
      favicon: typeof raw.favicon === 'string' ? raw.favicon : '',
      state,
      ...(snapshotId ? { snapshot: this.assetRefById(snapshotId) } : {}),
      ...(archiveId ? { archive: this.assetRefById(archiveId) } : {})
    }
    return { web }
  }

  getAsset(assetId: string): {
    id: string
    relPath: string
    mime: string
    bytes: number
    name: string
    storage: AssetStorage
    sourcePath: string | null
  } {
    const row = this.db
      .prepare('SELECT id, rel_path, mime, bytes, original_name, storage, source_path FROM assets WHERE id = ?')
      .get(assetId) as
      | {
          id: string
          rel_path: string
          mime: string | null
          bytes: number | null
          original_name: string | null
          storage: AssetStorage
          source_path: string | null
        }
      | undefined
    if (!row) throw new AppError('ASSET_NOT_FOUND', '文件不存在')
    return {
      id: row.id,
      relPath: row.rel_path,
      mime: row.mime ?? 'application/octet-stream',
      bytes: Number(row.bytes ?? 0),
      name: row.original_name ?? '',
      storage: row.storage,
      sourcePath: row.source_path
    }
  }

  private ensureAsset(input: AssetInput): string {
    const existing = this.db.prepare('SELECT id FROM assets WHERE sha256 = ?').get(input.sha256) as
      { id: string } | undefined
    if (existing) return existing.id
    const id = newId()
    this.db
      .prepare(
        `INSERT INTO assets (id, sha256, rel_path, mime, bytes, width, height, original_name, storage, source_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.sha256,
        input.relPath,
        input.mime,
        input.bytes,
        input.width,
        input.height,
        input.originalName,
        input.storage ?? 'copy',
        input.sourcePath ?? null,
        this.nextTs()
      )
    return id
  }

  /** 导入文件或新建带资产的内容页；名称按文件名唯一化。 */
  importPage(notebookId: string, input: ImportPageInput): PageDetail {
    this.requireNotebook(notebookId)
    if (!PAGE_FORMATS.includes(input.format)) throw new AppError('INVALID_FORMAT', '不支持的页面格式')
    if (input.format === 'overview') throw new AppError('INVALID_FORMAT', `${OVERVIEW_PAGE_NAME}页不可导入`)
    const content = input.content ?? ''
    if (content.length > MAX_PAGE_CONTENT) throw new AppError('CONTENT_TOO_LARGE', '导入内容超过 5MB 上限')

    const name = uniquePageName(input.name, (norm) => this.nameTaken(notebookId, norm))
    const pageId = newId()
    const facetId = newId()
    const ts = this.nextTs()

    this.tx(() => {
      const assetId = input.asset ? this.ensureAsset(input.asset) : null
      const meta = input.originalAsset ? { originalAssetId: this.ensureAsset(input.originalAsset) } : {}
      this.db
        .prepare(
          `INSERT INTO pages (id, notebook_id, name, name_norm, summary, created_at, updated_at, meta)
           VALUES (?, ?, ?, ?, '', ?, ?, '{}')`
        )
        .run(pageId, notebookId, name, normalizeName(name), ts, ts)
      this.db
        .prepare(
          `INSERT INTO facets (id, page_id, format, content_ref, content_inline, mime, meta, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          facetId,
          pageId,
          input.format,
          assetId,
          content,
          input.asset?.mime ?? (input.format === 'markdown' ? 'text/markdown' : null),
          JSON.stringify(meta),
          ts,
          ts
        )
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, notebookId)
    })

    return this.getPage(pageId)
  }

  createPage(notebookId: string, format: PageFormat, rawName?: string): PageDetail {
    this.requireNotebook(notebookId)
    if (!PAGE_FORMATS.includes(format)) throw new AppError('INVALID_FORMAT', '不支持的页面格式')
    if (format === 'overview') throw new AppError('INVALID_FORMAT', `${OVERVIEW_PAGE_NAME}页不可手动创建`)

    let name: string
    if (rawName && rawName.trim()) {
      const value = validateName(rawName)
      if (!value.ok) throw new AppError('INVALID_NAME', value.message)
      if (this.nameTaken(notebookId, value.value.norm)) {
        throw new AppError('NAME_TAKEN', `页面名「${value.value.name}」已存在`)
      }
      name = value.value.name
    } else {
      name = format === 'chat' ? uniquePageName('AI 对话', (norm) => this.nameTaken(notebookId, norm))
        : nextPageName((norm) => this.nameTaken(notebookId, norm))
    }

    const pageId = newId()
    const facetId = newId()
    const ts = this.nextTs()
    const norm = normalizeName(name)

    this.tx(() => {
      this.db
        .prepare(
          `INSERT INTO pages (id, notebook_id, name, name_norm, summary, created_at, updated_at, meta)
           VALUES (?, ?, ?, ?, '', ?, ?, '{}')`
        )
        .run(pageId, notebookId, name, norm, ts, ts)
      this.db
        .prepare(
          `INSERT INTO facets (id, page_id, format, content_inline, meta, created_at, updated_at)
           VALUES (?, ?, ?, '', '{}', ?, ?)`
        )
        .run(facetId, pageId, format, ts, ts)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, notebookId)
    })

    return this.getPage(pageId)
  }

  /** 创建一页只引用网络地址的图片 / 视频，不落地文件。 */
  createUrlPage(input: CreateUrlPageInput): PageDetail {
    this.requireNotebook(input.notebookId)
    if (input.format !== 'video') {
      throw new AppError('INVALID_FORMAT', '媒体链接只支持视频')
    }
    const raw = input.url.trim()
    let parsed: URL
    try {
      parsed = new URL(raw)
    } catch {
      throw new AppError('INVALID_URL', '请输入完整的 http(s) 地址')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new AppError('INVALID_URL', '只支持 http(s) 地址')
    }
    if (raw.length > 2048) throw new AppError('INVALID_URL', '地址过长')

    const detected = detectImportFormat(parsed.pathname)
    const mime = detected?.format === 'video' ? detected.mime : 'video/*'
    const originalName = urlVideoName(raw)
    const name = uniquePageName(input.name?.trim() || originalName, (norm) => this.nameTaken(input.notebookId, norm))
    const pageId = newId()
    const facetId = newId()
    const ts = this.nextTs()
    const assetInput: AssetInput = {
      sha256: hashString(`url:${raw}`),
      relPath: raw,
      mime,
      bytes: 0,
      width: 0,
      height: 0,
      originalName,
      storage: 'url',
      sourcePath: raw
    }

    this.tx(() => {
      const assetId = this.ensureAsset(assetInput)
      this.db
        .prepare(
          `INSERT INTO pages (id, notebook_id, name, name_norm, summary, created_at, updated_at, meta)
           VALUES (?, ?, ?, ?, '', ?, ?, '{}')`
        )
        .run(pageId, input.notebookId, name, normalizeName(name), ts, ts)
      this.db
        .prepare(
          `INSERT INTO facets (id, page_id, format, content_ref, content_inline, mime, meta, created_at, updated_at)
           VALUES (?, ?, ?, ?, '', ?, '{}', ?, ?)`
        )
        .run(facetId, pageId, input.format, assetId, mime, ts, ts)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, input.notebookId)
    })

    return this.getPage(pageId)
  }

  /** 出版方长文 / 普通书签 / 视频平台官方 Embed，统一从 URL 建立。 */
  createWebPage(input: CreateWebPageInput): PageDetail {
    this.requireNotebook(input.notebookId)
    let info: ReturnType<typeof parseWebUrl>
    try {
      info = parseWebUrl(input.url.trim(), input.mode)
    } catch {
      throw new AppError('INVALID_URL', '请输入完整的 http(s) 地址')
    }
    if (info.url.length > 2048) throw new AppError('INVALID_URL', '地址过长')

    const name = uniquePageName(input.name?.trim() || info.titleHint, (norm) => this.nameTaken(input.notebookId, norm))
    const pageId = newId()
    const facetId = newId()
    const ts = this.nextTs()
    const format: PageFormat = info.mode === 'embed' ? 'embed' : 'web'
    const meta =
      info.mode === 'embed'
        ? {
            embed: {
              provider: info.provider,
              url: info.url,
              embedUrl: info.embedUrl,
              title: name
            }
          }
        : {
            web: {
              mode: info.mode,
              url: info.url,
              title: name,
              site: info.site,
              favicon: '',
              state: 'cold'
            }
          }

    this.tx(() => {
      this.db
        .prepare(
          `INSERT INTO pages (id, notebook_id, name, name_norm, summary, created_at, updated_at, meta)
           VALUES (?, ?, ?, ?, '', ?, ?, '{}')`
        )
        .run(pageId, input.notebookId, name, normalizeName(name), ts, ts)
      this.db
        .prepare(
          `INSERT INTO facets (id, page_id, format, content_inline, mime, meta, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'text/html', ?, ?, ?)`
        )
        .run(facetId, pageId, format, info.url, JSON.stringify(meta), ts, ts)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, input.notebookId)
    })

    return this.getPage(pageId)
  }

  setWebMode({ facetId, mode }: SetWebModeInput): FacetContent {
    const facet = this.getFacet(facetId)
    if (!facet.web || facet.web.mode === 'bookmark' || !isPublisherUrl(facet.web.url)) {
      throw new AppError('NOT_PUBLISHER_PAGE', '此链接不支持切换长文阅读模式')
    }
    if (facet.web.mode === mode) return facet
    return this.updateWebMeta(facetId, { mode })
  }

  updateWebMeta(
    facetId: string,
    patch: Partial<Pick<WebMeta, 'title' | 'site' | 'favicon' | 'state' | 'mode'>>
  ): FacetContent {
    const row = this.db
      .prepare('SELECT f.meta, f.page_id, p.notebook_id FROM facets f JOIN pages p ON p.id = f.page_id WHERE f.id = ? AND p.deleted_at IS NULL')
      .get(facetId) as { meta: string; page_id: string; notebook_id: string } | undefined
    if (!row) throw new AppError('FACET_NOT_FOUND', '页面内容不存在')
    const meta = this.parseMeta(row.meta)
    const current = (meta.web ?? {}) as Record<string, unknown>
    const next = { ...meta, web: { ...current, ...patch } }
    const ts = this.nextTs()
    this.tx(() => {
      this.db.prepare('UPDATE facets SET meta = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(next), ts, facetId)
      this.db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?').run(ts, row.page_id)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, row.notebook_id)
    })
    return this.getFacet(facetId)
  }

  /** 保存网页视口快照或 PDF 存档，并把状态写回 meta。 */
  attachWebAsset(facetId: string, kind: 'snapshot' | 'archive', input: AssetInput): FacetContent {
    const ts = this.nextTs()
    let assetId = ''
    const row = this.db
      .prepare('SELECT f.meta, f.page_id, p.notebook_id FROM facets f JOIN pages p ON p.id = f.page_id WHERE f.id = ? AND p.deleted_at IS NULL')
      .get(facetId) as { meta: string; page_id: string; notebook_id: string } | undefined
    if (!row) throw new AppError('FACET_NOT_FOUND', '页面内容不存在')
    const meta = this.parseMeta(row.meta)
    const current = (meta.web ?? {}) as Record<string, unknown>
    if (kind === 'snapshot' && current.state === 'archived') return this.getFacet(facetId)

    this.tx(() => {
      assetId = this.ensureAsset(input)
      const web: Record<string, unknown> = {
        ...current,
        ...(kind === 'snapshot' ? { snapshotAssetId: assetId } : { archiveAssetId: assetId, state: 'archived' })
      }
      if (kind === 'snapshot') web.state = 'cold'
      this.db
        .prepare('UPDATE facets SET meta = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify({ ...meta, web }), ts, facetId)
      this.db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?').run(ts, row.page_id)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, row.notebook_id)
    })
    return this.getFacet(facetId)
  }

  /** 把断掉的本地链接指向新文件；资产 id 与页面引用保持不变。 */
  relinkAsset(assetId: string, rawPath: string): AssetRef {
    const row = this.db.prepare('SELECT id, mime, storage FROM assets WHERE id = ?').get(assetId) as
      { id: string; mime: string | null; storage: AssetStorage } | undefined
    if (!row) throw new AppError('ASSET_NOT_FOUND', '文件不存在')
    if (row.storage !== 'link') throw new AppError('NOT_LINK', '只有本地链接可以重新链接')

    const filePath = resolve(rawPath)
    const info = statSync(filePath, { throwIfNoEntry: false })
    if (!info?.isFile()) throw new AppError('FILE_NOT_FOUND', '文件不存在')
    const detected = detectImportFormat(filePath)
    const mime = row.mime ?? ''
    const family = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : ''
    if (!detected || (family ? detected.format !== family : detected.mime !== mime)) {
      throw new AppError('INVALID_FILE', '文件类型与页面不匹配')
    }

    const sha = hashString(`link:${filePath}`)
    try {
      this.db
        .prepare(
          `UPDATE assets SET sha256 = ?, rel_path = ?, source_path = ?, mime = ?, bytes = ?, width = 0, height = 0,
             original_name = ? WHERE id = ?`
        )
        .run(sha, filePath, filePath, detected.mime, Number(info.size), basename(filePath), assetId)
    } catch {
      throw new AppError('ASSET_CONFLICT', '这个文件已被另一页链接')
    }

    return {
      id: assetId,
      url: assetUrl(assetId),
      mime: detected.mime,
      name: basename(filePath),
      bytes: Number(info.size),
      width: 0,
      height: 0,
      storage: 'link',
      available: true
    }
  }

  updateContent(facetId: string, content: string): { updatedAt: number } {
    if (typeof content !== 'string') throw new AppError('INVALID_CONTENT', '内容必须是字符串')
    if (content.length > MAX_PAGE_CONTENT) throw new AppError('CONTENT_TOO_LARGE', '页面内容超过 5MB 上限')
    const ts = this.nextTs()
    const facet = this.db.prepare('SELECT page_id, format FROM facets WHERE id = ?').get(facetId) as
      { page_id: string; format: PageFormat } | undefined
    if (!facet) throw new AppError('FACET_NOT_FOUND', '页面内容不存在')
    if (facet.format === 'mindmap' && content.trim()) {
      try {
        parseMindMap(content, '')
      } catch {
        throw new AppError('INVALID_MINDMAP', '导图的节点或连线无效')
      }
    }
    this.requireAiExcerptReady(facet.page_id)
    this.tx(() => {
      this.db.prepare('UPDATE facets SET content_inline = ?, updated_at = ? WHERE id = ?').run(content, ts, facetId)
      this.db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?').run(ts, facet.page_id)
      this.db
        .prepare(
          `UPDATE notebooks SET updated_at = ?
           WHERE id = (SELECT notebook_id FROM pages WHERE id = ?)`
        )
        .run(ts, facet.page_id)
    })
    return { updatedAt: ts }
  }

  renamePage(pageId: string, rawName: string): PageDetail {
    const page = this.db
      .prepare('SELECT id, notebook_id, name FROM pages WHERE id = ? AND merged_into IS NULL AND deleted_at IS NULL')
      .get(pageId) as { id: string; notebook_id: string; name: string } | undefined
    if (!page) throw new AppError('PAGE_NOT_FOUND', '页面不存在或已被删除')
    if (page.name === OVERVIEW_STORAGE_NAME) throw new AppError('SYSTEM_PAGE', `${OVERVIEW_PAGE_NAME}页名称不可修改`)

    const value = validateName(rawName)
    if (!value.ok) throw new AppError('INVALID_NAME', value.message)
    if (this.nameTaken(page.notebook_id, value.value.norm, pageId)) {
      throw new AppError('NAME_TAKEN', `页面名「${value.value.name}」已存在`)
    }
    this.db
      .prepare('UPDATE pages SET name = ?, name_norm = ?, updated_at = ? WHERE id = ?')
      .run(value.value.name, value.value.norm, this.nextTs(), pageId)
    return this.getPage(pageId)
  }

  setSummary(pageId: string, summary: string): { updatedAt: number } {
    if (typeof summary !== 'string') throw new AppError('INVALID_SUMMARY', '摘要必须是字符串')
    if (summary.length > MAX_SUMMARY) throw new AppError('SUMMARY_TOO_LARGE', `摘要不能超过 ${MAX_SUMMARY} 字`)
    const ts = this.nextTs()
    const result = this.db.prepare('UPDATE pages SET summary = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(summary, ts, pageId)
    if (Number(result.changes) === 0) throw new AppError('PAGE_NOT_FOUND', '页面不存在或已被删除')
    this.db
      .prepare('UPDATE notebooks SET updated_at = ? WHERE id = (SELECT notebook_id FROM pages WHERE id = ?)')
      .run(ts, pageId)
    return { updatedAt: ts }
  }

  saveLayout(notebookId: string, layout: LayoutDoc): void {
    this.requireNotebook(notebookId)
    if (!layout || layout.version !== 1 || !Array.isArray(layout.panes)) {
      throw new AppError('INVALID_LAYOUT', '布局数据不合法')
    }
    const ts = this.nextTs()
    this.db
      .prepare(
        `INSERT INTO layouts (id, notebook_id, name, is_builtin, data, updated_at)
         VALUES (?, ?, '默认', 1, ?, ?)
         ON CONFLICT(notebook_id, name) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
      )
      .run(newId(), notebookId, JSON.stringify(layout), ts)
    this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, notebookId)
  }

  removeNotebook(notebookId: string): void {
    const result = this.db.prepare('DELETE FROM notebooks WHERE id = ?').run(notebookId)
    if (Number(result.changes) === 0) throw new AppError('NOTEBOOK_NOT_FOUND', '笔记本不存在或已被删除')
  }

  // ── 关系 ────────────────────────────────────────────────────────────────

  private loadPageLite(pageId: string): PageLite {
    const row = this.db
      .prepare('SELECT id, notebook_id, name, summary, merged_into, meta FROM pages WHERE id = ? AND deleted_at IS NULL')
      .get(pageId) as PageLite | undefined
    if (!row) throw new AppError('PAGE_NOT_FOUND', '页面不存在或已被删除')
    if (row.merged_into) throw new AppError('PAGE_MERGED', '该页面已被合并')
    return row
  }

  private pushUndo(entry: UndoEntry): void {
    this.undoStack.push(entry)
    while (this.undoStack.length > MAX_UNDO) this.undoStack.shift()
  }

  undoLast(notebookId: string, beforeUndo?: (pageIds: string[]) => void): UndoResult {
    for (let index = this.undoStack.length - 1; index >= 0; index -= 1) {
      const entry = this.undoStack[index]
      if (!entry || entry.notebookId !== notebookId) continue
      return this.undoEntry(index, entry, beforeUndo)
    }
    return { undone: false }
  }

  canUndoAiOperation(id: string): boolean {
    return this.undoStack.some((entry) => entry.operationId === id)
  }

  undoAiOperation(id: string, notebookId: string, beforeUndo: (pageIds: string[]) => void): UndoResult {
    const index = this.undoStack.findIndex((entry) => entry.operationId === id && entry.notebookId === notebookId)
    const entry = this.undoStack[index]
    if (!entry) throw new AppError('AI_OPERATION_STALE', '此操作的撤回记录已失效')
    return this.undoEntry(index, entry, beforeUndo)
  }

  private undoEntry(index: number, entry: UndoEntry, beforeUndo?: (pageIds: string[]) => void): UndoResult {
    beforeUndo?.(entry.affectedPages ?? [])
    if (entry.affectedPages?.some((id) => !entry.deletedPages?.has(id) &&
      this.db.prepare('SELECT 1 FROM pages WHERE id = ? AND deleted_at IS NOT NULL').get(id))) {
      throw new AppError('PAGE_DELETED', '请先从已删除列表恢复相关页面')
    }
    entry.run()
    this.undoStack.splice(index, 1)
    return { undone: true, label: entry.label }
  }

  private relationEdgeById(relationId: string, perspectivePageId: string): RelationEdge {
    const row = this.db
      .prepare(
        `SELECT r.id, r.notebook_id, r.from_page, r.to_page, r.kind, r.excerpt_id, r.created_at, r.meta,
           pf.name AS from_name, pt.name AS to_name
         FROM relations r
         JOIN pages pf ON pf.id = r.from_page
         JOIN pages pt ON pt.id = r.to_page
         WHERE r.id = ?`
      )
      .get(relationId) as (RelationRow & { from_name: string; to_name: string }) | undefined
    if (!row) throw new AppError('RELATION_NOT_FOUND', '关系不存在或已被删除')
    const otherName = row.from_page === perspectivePageId ? row.to_name : row.from_name
    return rowToRelationEdge(row, perspectivePageId, otherName)
  }

  listRelations(pageId: string): RelationBundle {
    this.loadPageLite(pageId)
    const rows = this.db
      .prepare(
        `SELECT r.id, r.notebook_id, r.from_page, r.to_page, r.kind, r.excerpt_id, r.created_at, r.meta,
           pf.name AS from_name, pt.name AS to_name
         FROM relations r
         JOIN pages pf ON pf.id = r.from_page
         JOIN pages pt ON pt.id = r.to_page
         WHERE (r.from_page = ? OR r.to_page = ?)
           AND pf.merged_into IS NULL AND pt.merged_into IS NULL AND pf.deleted_at IS NULL AND pt.deleted_at IS NULL
         ORDER BY r.created_at ASC, r.id ASC`
      )
      .all(pageId, pageId) as unknown as Array<RelationRow & { from_name: string; to_name: string }>

    const bundle: RelationBundle = { pageId, reference: [], reasoning: [], annotation: [], source: [] }
    for (const row of rows) {
      const otherName = row.from_page === pageId ? row.to_name : row.from_name
      const edge = rowToRelationEdge(row, pageId, otherName)
      if (edge.role === 'common') continue
      bundle[edge.role].push(edge)
    }
    return bundle
  }

  createRelation(input: CreateRelationInput): RelationEdge {
    return this.insertRelation(input, (id, from, to) => {
      this.pushUndo({
        notebookId: from.notebook_id,
        label: `建立关系：${from.name} · ${to.name}`,
        affectedPages: [from.id, to.id],
        run: () => { this.db.prepare('DELETE FROM relations WHERE id = ?').run(id) }
      })
    })
  }

  private insertRelation(input: CreateRelationInput, created?: (id: string, from: PageLite, to: PageLite) => void): RelationEdge {
    this.requireAiExcerptReady(input.fromPageId)
    this.requireAiExcerptReady(input.toPageId)
    const from = this.loadPageLite(input.fromPageId)
    const to = this.loadPageLite(input.toPageId)
    if (from.notebook_id !== to.notebook_id) throw new AppError('INVALID_RELATION', '只能在同一个笔记本内建立关系')
    if (from.id === to.id) throw new AppError('SELF_RELATION', '不能与自身建立关系')
    if (input.role === 'common') throw new AppError('INVALID_RELATION', '请使用「合并页面」创建组合页')
    if (from.name === OVERVIEW_STORAGE_NAME || to.name === OVERVIEW_STORAGE_NAME) {
      throw new AppError('SYSTEM_PAGE', `${OVERVIEW_PAGE_NAME}页不参与页面关系`)
    }
    const edge = toStorageEdge(input.role, from.id, to.id)
    if (!edge) throw new AppError('INVALID_RELATION', '不支持的关系类型')

    const existing = this.db
      .prepare(
        `SELECT id FROM relations
         WHERE notebook_id = ? AND from_page = ? AND to_page = ? AND kind = ? AND COALESCE(excerpt_id, '') = ''
         LIMIT 1`
      )
      .get(from.notebook_id, edge.fromPageId, edge.toPageId, edge.kind) as { id: string } | undefined
    if (existing) return this.relationEdgeById(existing.id, from.id)

    const relationId = newId()
    const ts = this.nextTs()
    this.db
      .prepare(
        `INSERT INTO relations (id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta)
         VALUES (?, ?, ?, ?, ?, NULL, ?, '{}')`
      )
      .run(relationId, from.notebook_id, edge.fromPageId, edge.toPageId, edge.kind, ts)
    this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, from.notebook_id)

    created?.(relationId, from, to)

    return this.relationEdgeById(relationId, from.id)
  }

  checkAiOperationTargets(notebookId: string, plan: OperationPlan): void {
    const targets = operationTargets(plan).filter((target) => 'pageId' in target)
    if (!targets.length) return
    const pages = new Map(this.listPages(notebookId).map((page) => [page.id, page]))
    for (const target of targets) {
      const page = pages.get(target.pageId)
      if (!page || page.isOverview || page.updatedAt !== target.updatedAt) {
        throw new AppError('AI_OPERATION_STALE', `「${target.name}」已变动，请重新发送指令`)
      }
    }
    for (const write of plan.writes) {
      if (write.kind !== 'unrelate') continue
      const { from, to, role } = write
      if (!('pageId' in from && 'pageId' in to)) continue
      const edge = this.listRelations(from.pageId)[role].find(({ pageId, excerptId }) => pageId === to.pageId && !excerptId)
      if (edge?.id !== write.relationId) throw new AppError('AI_OPERATION_STALE', '待移除的关系已变动，请重新发送指令')
    }
  }

  private aiInspection(page: AiOperationLink, scope: OperationPlan['inspections'][number]['scope']): AiOperationItem[] {
    if (scope === 'summary') {
      const { summary } = this.getPage(page.pageId)
      return [{ label: `「${page.name}」的摘要`, detail: summary || '暂无摘要', links: [page] }]
    }
    if (scope === 'contents') {
      return this.listFacets(page.pageId).map(({ id, format }, index) => ({
        label: `「${page.name}」第 ${index + 1} 个内容页 · ${format in EDITABLE_FORMAT_NAMES
          ? EDITABLE_FORMAT_NAMES[format as keyof typeof EDITABLE_FORMAT_NAMES] : FORMAT_MARK[format]}`,
        links: [{ ...page, facetId: id }]
      }))
    }
    const related = this.listRelations(page.pageId)
    const items = (['reference', 'reasoning', 'annotation', 'source'] as const).flatMap((role) => related[role].length ? [{
      label: `「${page.name}」的${RELATION_LABEL[role]} · ${related[role].length}`,
      links: related[role].slice(0, 50).map(({ pageId, pageName }) => ({ pageId, name: pageName }))
    }] : [])
    return items.length ? items : [{ label: `「${page.name}」暂无页面关系`, links: [page] }]
  }

  applyAiOperation(
    id: string, notebookId: string, plan: OperationPlan,
    save: (result: AiOperationResult) => void, saveUndo: () => void
  ): AiOperationResult {
    const newPages = new Map<string, AiOperationLink>()
    const revisions = new Map<string, number>()
    const appended = new Map<string, { pageId: string; updatedAt: number }>()
    const newRelations = new Map<string, string>()
    const removedRelations = new Map<string, RelationRow>()
    const deleted = new Map<string, number>()
    const renamed = new Map<string, { before: string; after: string }>()
    const summaries = new Map<string, { before: string; after: string }>()
    const revised = new Map<string, { pageId: string; before: string; updatedAt: number }>()
    const latestFacet = new Map<string, string>()
    const affected = new Set<string>()
    const resolve = (target: OperationTarget): AiOperationLink => {
      if ('pageId' in target) return { pageId: target.pageId, name: renamed.get(target.pageId)?.after ?? target.name }
      const created = newPages.get(target.key)
      if (!created) throw new AppError('AI_OPERATION_INVALID', '方案中的新建页不可用')
      return created
    }

    const result = this.tx(() => {
      this.checkAiOperationTargets(notebookId, plan)
      const items: AiOperationItem[] = [...plan.found]
      for (const write of plan.writes) {
        const label = writeLabel(write)
        for (const target of writeTargets(write)) affected.add(resolve(target).pageId)
        if (write.kind === 'unrelate') {
          const from = resolve(write.from)
          const to = resolve(write.to)
          this.requireAiExcerptReady(from.pageId)
          this.requireAiExcerptReady(to.pageId)
          const row = this.db.prepare('SELECT * FROM relations WHERE id = ?').get(write.relationId ?? '') as RelationRow | undefined
          if (!row) throw new AppError('AI_OPERATION_STALE', '待移除的关系已变动，请重新发送指令')
          this.db.prepare('DELETE FROM relations WHERE id = ?').run(row.id)
          removedRelations.set(row.id, row)
          items.push({ label, links: [from, to] })
          continue
        }
        if (write.kind === 'relate') {
          const from = resolve(write.from)
          const to = resolve(write.to)
          let wasCreated = false
          const edge = this.insertRelation({ fromPageId: from.pageId, toPageId: to.pageId, role: write.role }, () => { wasCreated = true })
          if (wasCreated) {
            const row = this.db.prepare('SELECT from_page, to_page FROM relations WHERE id = ?').get(edge.id)
            newRelations.set(edge.id, JSON.stringify(row))
          }
          items.push({ label: wasCreated ? label : `${label}（已存在）`, links: [from, to] })
          continue
        }
        if (write.kind === 'rename') {
          const link = resolve(write.target)
          const page = this.renamePage(link.pageId, write.name)
          if ('pageId' in write.target) {
            const before = renamed.get(link.pageId)?.before ?? link.name
            renamed.set(link.pageId, { before, after: page.name })
          } else newPages.set(write.target.key, { ...link, name: page.name })
          items.push({ label, links: [{ ...link, name: page.name }] })
          continue
        }
        if (write.kind === 'summarize') {
          const link = resolve(write.target)
          const before = summaries.get(link.pageId)?.before ?? this.getPage(link.pageId).summary
          this.setSummary(link.pageId, write.content)
          if ('pageId' in write.target) summaries.set(link.pageId, { before, after: write.content })
          items.push({ label, links: [link] })
          continue
        }
        if (write.kind === 'revise') {
          const link = resolve(write.target)
          const facet = this.getFacet(write.facetId ?? '')
          if (facet.pageId !== link.pageId || facet.format !== 'markdown') {
            throw new AppError('AI_OPERATION_STALE', '待改写的内容页已变动，请重新发送指令')
          }
          const before = revised.get(facet.facetId)?.before ?? facet.content
          const { updatedAt } = this.updateContent(facet.facetId, write.content)
          revised.set(facet.facetId, { pageId: link.pageId, before, updatedAt })
          items.push({ label, links: [{ ...link, facetId: facet.facetId }] })
          continue
        }
        if (write.kind === 'delete') {
          const link = resolve(write.target)
          this.deletePage(link.pageId)
          const row = this.db.prepare('SELECT deleted_at FROM pages WHERE id = ?').get(link.pageId)!
          deleted.set(link.pageId, Number(row.deleted_at))
          items.push({ label })
          continue
        }
        let link: AiOperationLink
        if (write.kind === 'create' || write.kind === 'create_link') {
          const page = write.kind === 'create_link'
            ? this.createWebPage({ notebookId, mode: 'browser', name: write.name, url: write.url })
            : this.createPage(notebookId, write.format, write.name)
          if (page.name !== write.name) throw new AppError('NAME_TAKEN', `页面名「${write.name}」已存在`)
          link = { name: page.name, pageId: page.id, facetId: page.facetId }
          newPages.set(write.key, link)
        } else {
          const destination = resolve(write.target)
          const page = this.getPage(destination.pageId)
          const { facetId } = this.changeFacetFormat({ facetId: page.facetId, format: write.format, mode: 'append' })
          link = { ...destination, facetId }
        }
        const facetId = link.facetId!
        if (write.kind !== 'create_link') {
          const { updatedAt } = this.updateContent(facetId, write.content)
          if (write.kind === 'append') appended.set(facetId, { pageId: link.pageId, updatedAt })
        }
        latestFacet.set(link.pageId, facetId)
        affected.add(link.pageId)
        items.push({ label, links: [link] })
      }
      for (const { pageId } of newPages.values()) revisions.set(pageId, this.getPage(pageId).updatedAt)
      if (removedRelations.size) this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(this.nextTs(), notebookId)
      for (const { target, scope } of plan.inspections) items.push(...this.aiInspection(resolve(target), scope))
      for (const item of items) {
        for (const link of item.links ?? []) link.name = renamed.get(link.pageId)?.after ?? link.name
      }
      let open: AiOperationLink | undefined
      if (plan.open) {
        const destination = resolve(plan.open.target)
        let facetId = latestFacet.get(destination.pageId) ?? destination.facetId
        if (plan.open.number) {
          facetId = this.listFacets(destination.pageId)[plan.open.number - 1]?.id
          if (!facetId) throw new AppError('FACET_NOT_FOUND', `「${destination.name}」没有第 ${plan.open.number} 个内容页`)
        }
        open = { ...destination, facetId }
        items.push({ label: openLabel(plan.open, open.name), links: [open] })
      }
      const canUndo = Boolean(revisions.size || appended.size || newRelations.size || removedRelations.size ||
        deleted.size || renamed.size || summaries.size || revised.size)
      const result: AiOperationResult = { receipt: { id, items, status: plan.writes.length ? 'applied' : 'completed', canUndo }, open }
      save(result)
      return result
    })
    if (result.receipt.canUndo) this.pushUndo({
      operationId: id, notebookId, label: 'AI 操作', affectedPages: [...affected], deletedPages: new Set(deleted.keys()),
      run: () => this.tx(() => {
        const conflict = (): never => { throw new AppError('AI_UNDO_CONFLICT', '相关页面或关系已有后续修改，已保留当前内容') }
        // 后续撤销记录可能需要重新引用这批新建的页面。
        const position = this.undoStack.findIndex((entry) => entry.operationId === id)
        if (this.undoStack.slice(position + 1).some((entry) => entry.affectedPages?.some((pageId) => revisions.has(pageId)))) conflict()
        for (const [pageId, updatedAt] of revisions) {
          const row = this.db.prepare(`SELECT updated_at FROM pages WHERE id = ? AND merged_into IS NULL AND deleted_at IS NULL`).get(pageId)
          const used = this.db.prepare('SELECT id FROM relations WHERE from_page = ? OR to_page = ?').all(pageId, pageId)
          const linked = this.db.prepare(`SELECT 1 FROM excerpts WHERE source_page = ? OR annotation_page = ?`).get(pageId, pageId)
          if (row?.updated_at !== updatedAt || used.some(({ id }) => !newRelations.has(String(id))) || linked) conflict()
        }
        for (const [facetId, facet] of appended) {
          const current = this.db.prepare(`SELECT f.page_id, f.updated_at FROM facets f JOIN pages p ON p.id = f.page_id
            WHERE f.id = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL`).get(facetId)
          const used = this.db.prepare('SELECT 1 FROM excerpts WHERE source_facet = ? OR annotation_facet = ?').get(facetId, facetId)
          if (current?.page_id !== facet.pageId || current.updated_at !== facet.updatedAt || used) conflict()
        }
        for (const [facetId, facet] of revised) {
          const current = this.getFacet(facetId)
          const used = this.db.prepare(`SELECT 1 FROM excerpts WHERE created_at > ? AND
            (source_facet = ? OR annotation_facet = ?)`).get(facet.updatedAt, facetId, facetId)
          if (current.pageId !== facet.pageId || current.updatedAt !== facet.updatedAt || used) conflict()
        }
        for (const [pageId, change] of renamed) if (this.getPage(pageId).name !== change.after) conflict()
        for (const [pageId, change] of summaries) if (this.getPage(pageId).summary !== change.after) conflict()
        for (const [pageId, stamp] of deleted) {
          if (this.db.prepare('SELECT deleted_at FROM pages WHERE id = ?').get(pageId)?.deleted_at !== stamp) conflict()
        }
        for (const row of removedRelations.values()) {
          this.loadPageLite(row.from_page)
          this.loadPageLite(row.to_page)
          const occupying = this.db.prepare(`SELECT id FROM relations WHERE from_page = ? AND to_page = ?
            AND kind = ? AND COALESCE(excerpt_id, '') = ''`).get(row.from_page, row.to_page, row.kind)
          if (occupying && !newRelations.has(String(occupying.id))) conflict()
        }
        for (const [relationId, snapshot] of newRelations) {
          const current = this.db.prepare('SELECT from_page, to_page FROM relations WHERE id = ?').get(relationId)
          if (current && JSON.stringify(current) !== snapshot) conflict()
          this.db.prepare('DELETE FROM relations WHERE id = ?').run(relationId)
        }
        const ts = this.nextTs()
        for (const [facetId, { pageId }] of appended) {
          this.db.prepare('DELETE FROM facets WHERE id = ?').run(facetId)
          this.db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?').run(ts, pageId)
        }
        for (const pageId of revisions.keys()) this.db.prepare('DELETE FROM pages WHERE id = ?').run(pageId)
        for (const row of removedRelations.values()) {
          this.db.prepare(`INSERT INTO relations (id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(row.id, row.notebook_id, row.from_page, row.to_page, row.kind,
            row.excerpt_id, row.created_at, row.meta)
        }
        for (const [facetId, facet] of revised) this.updateContent(facetId, facet.before)
        for (const [pageId, change] of [...renamed].reverse()) this.renamePage(pageId, change.before)
        for (const [pageId, change] of summaries) this.setSummary(pageId, change.before)
        for (const pageId of deleted.keys()) this.restorePage(pageId)
        this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, notebookId)
        saveUndo()
      })
    })
    return result
  }

  removeRelation(relationId: string): void {
    const row = this.db
      .prepare(
        `SELECT r.id, r.notebook_id, r.from_page, r.to_page, r.kind, r.excerpt_id, r.created_at, r.meta,
           pf.name AS from_name, pt.name AS to_name
         FROM relations r
         JOIN pages pf ON pf.id = r.from_page
         JOIN pages pt ON pt.id = r.to_page
         WHERE r.id = ?`
      )
      .get(relationId) as (RelationRow & { from_name: string; to_name: string }) | undefined
    if (!row) throw new AppError('RELATION_NOT_FOUND', '关系不存在或已被删除')
    this.loadPageLite(row.from_page)
    this.loadPageLite(row.to_page)
    this.requireAiExcerptReady(row.from_page)
    this.requireAiExcerptReady(row.to_page)

    this.db.prepare('DELETE FROM relations WHERE id = ?').run(relationId)
    this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(this.nextTs(), row.notebook_id)

    this.pushUndo({
      notebookId: row.notebook_id,
      label: `移除关系：${row.from_name} · ${row.to_name}`,
      affectedPages: [row.from_page, row.to_page],
      run: () => {
        this.db
          .prepare(
            `INSERT OR REPLACE INTO relations (id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            row.id,
            row.notebook_id,
            row.from_page,
            row.to_page,
            row.kind,
            row.excerpt_id,
            row.created_at,
            row.meta
          )
      }
    })
  }

  listExcerptMarks(facetId: string): ExcerptMark[] {
    const rows = this.db.prepare(
      `SELECT e.id, f.id AS facetId, p.id AS pageId, p.name, e.selector FROM excerpts e
        JOIN facets f ON f.id = e.annotation_facet
        JOIN pages p ON p.id = f.page_id AND p.merged_into IS NULL AND p.deleted_at IS NULL
        WHERE e.source_facet = ? AND NOT EXISTS (SELECT 1 FROM pages s WHERE s.id = e.source_page AND s.deleted_at IS NOT NULL) AND EXISTS (SELECT 1 FROM relations r WHERE r.excerpt_id = e.id)
        ORDER BY e.created_at, e.id`
    ).all(facetId) as unknown as Array<{ id: string; facetId: string; pageId: string; name: string; selector: string }>
    return rows.flatMap((row) => {
      try {
        const selector = JSON.parse(row.selector) as ExcerptSelector
        return selector ? [{ ...row, selector }] : []
      } catch {
        return []
      }
    })
  }

  private backgroundRecord(): { color: string; opacity: number; assetId?: string } {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = 'workspace.background'").get() as
      { value: string } | undefined
    if (row) return this.parseMeta(row.value) as { color: string; opacity: number; assetId?: string }

    // 升级时沿用最近编辑、且设置了背景的内容页。以后只读取全局设置。
    const legacy = this.db.prepare(`
      WITH valid_facets AS (
        SELECT id, updated_at, CASE WHEN json_valid(meta) THEN meta ELSE '{}' END AS meta FROM facets
      )
      SELECT json_extract(meta, '$.background') AS value
      FROM valid_facets
      WHERE (json_extract(meta, '$.background.color') GLOB '#??????'
        OR typeof(json_extract(meta, '$.background.assetId')) = 'text')
      ORDER BY updated_at DESC, id LIMIT 1
    `).get() as { value: string } | undefined
    const value = this.parseMeta(legacy?.value ?? '{}')
    const background = {
      color: typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color) ? value.color : '',
      opacity: typeof value.opacity === 'number' && value.opacity >= 0 && value.opacity <= 1 ? value.opacity : 0.25,
      assetId: typeof value.assetId === 'string' ? value.assetId : undefined
    }
    this.db.prepare("INSERT INTO settings (key, value) VALUES ('workspace.background', ?)").run(JSON.stringify(background))
    return background
  }

  getBackground(): WorkspaceBackground {
    const { color, opacity, assetId } = this.backgroundRecord()
    return { color, opacity, image: assetId ? this.assetRefById(assetId) : undefined }
  }

  setBackground(input: WorkspaceBackgroundInput, image?: AssetInput): WorkspaceBackground {
    this.tx(() => {
      const assetId = image ? this.ensureAsset(image) : input.removeImage ? undefined : this.backgroundRecord().assetId
      this.db.prepare(`INSERT INTO settings (key, value) VALUES ('workspace.background', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(JSON.stringify({
          color: input.color, opacity: input.opacity, assetId
        }))
    })
    return this.getBackground()
  }

  createExcerpt(
    input: CreateExcerptInput,
    snapshot?: AssetInput,
    options?: { aiRequestId?: string; chatMarkdown?: string; recordUndo?: boolean }
  ): ExcerptResult {
    const source = this.db
      .prepare(
        `SELECT f.id AS facet_id, f.format, f.page_id, p.name, p.notebook_id
         FROM facets f
         JOIN pages p ON p.id = f.page_id
         WHERE f.id = ? AND f.page_id = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL`
      )
      .get(input.sourceFacetId, input.sourcePageId) as
      { facet_id: string; format: PageFormat; page_id: string; name: string; notebook_id: string } | undefined
    if (!source) throw new AppError('FACET_NOT_FOUND', '原文页面不存在')

    const allowed: Record<string, PageFormat[]> = {
      text: ['pdf', 'docx', 'pptx', 'markdown', 'web', 'mindmap'],
      image: ['image', 'web'],
      video: ['video']
    }
    const chatExport = options?.chatMarkdown !== undefined && source.format === 'chat' && input.kind === 'text'
    if (!(allowed[input.kind] ?? []).includes(source.format) && !chatExport) {
      throw new AppError('INVALID_EXCERPT', '该页面不能这样摘录')
    }
    if (input.selector.type !== input.kind) throw new AppError('INVALID_EXCERPT', '摘录选择器类型不匹配')

    const quote = (input.text ?? (input.selector.type === 'text' ? input.selector.quote : '')).trim()
    if (input.kind === 'text' && !quote) throw new AppError('INVALID_EXCERPT', '摘录内容为空')
    if (quote.length > 20000) throw new AppError('EXCERPT_TOO_LARGE', '摘录内容过长')
    if (input.kind !== 'text' && !snapshot) throw new AppError('INVALID_EXCERPT', '缺少截图')

    const label = options?.aiRequestId ? 'AI 注释' : '摘录'
    const name = uniquePageName(`${label} · ${source.name}`, (norm) => this.nameTaken(source.notebook_id, norm))
    const pageId = newId()
    const facetId = newId()
    const excerptId = newId()
    const relationId = newId()
    const ts = this.nextTs()
    let content = ''

    this.tx(() => {
      let snapshotId: string | null = null
      if (snapshot) snapshotId = this.ensureAsset(snapshot)
      if (input.kind === 'text') {
        content = buildExcerptContent({ kind: 'text', sourceName: source.name, quote })
      } else if (input.kind === 'image') {
        content = buildExcerptContent({
          kind: 'image',
          sourceName: source.name,
          imageUrl: assetUrl(snapshotId as string)
        })
      } else {
        const time = input.selector.type === 'video' ? input.selector.time : 0
        content = buildExcerptContent({
          kind: 'video',
          sourceName: source.name,
          imageUrl: assetUrl(snapshotId as string),
          time
        })
      }
      if (chatExport && options?.chatMarkdown !== undefined) content = options.chatMarkdown

      this.db
        .prepare(
          `INSERT INTO pages (id, notebook_id, name, name_norm, summary, created_at, updated_at, meta)
           VALUES (?, ?, ?, ?, '', ?, ?, '{}')`
        )
        .run(pageId, source.notebook_id, name, normalizeName(name), ts, ts)
      this.db
        .prepare(
          `INSERT INTO facets (id, page_id, format, content_inline, mime, meta, created_at, updated_at)
           VALUES (?, ?, 'markdown', ?, 'text/markdown', ?, ?, ?)`
        )
        .run(facetId, pageId, content, options?.aiRequestId || chatExport ? '{"aiGenerated":true}' : '{}', ts, ts)
      this.db
        .prepare(
          `INSERT INTO excerpts (id, notebook_id, source_page, source_facet, annotation_page, annotation_facet,
             kind, selector, text, snapshot_asset, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          excerptId,
          source.notebook_id,
          source.page_id,
          source.facet_id,
          pageId,
          facetId,
          input.kind,
          JSON.stringify(input.selector),
          quote || null,
          snapshot ? (snapshotId as string) : null,
          ts
        )
      this.db
        .prepare(
          `INSERT INTO relations (id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta)
           VALUES (?, ?, ?, ?, 'annotation', ?, ?, '{}')`
        )
        .run(relationId, source.notebook_id, pageId, source.page_id, excerptId, ts)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, source.notebook_id)
      if (options?.aiRequestId) {
        this.db.prepare('UPDATE ai_requests SET excerpt_id = ? WHERE id = ?').run(excerptId, options.aiRequestId)
      }
    })

    if (!options?.aiRequestId && options?.recordUndo !== false) {
      this.registerExcerptUndo(source.notebook_id, source.name, pageId, excerptId)
    }
    return { page: this.getPage(pageId), relation: this.relationEdgeById(relationId, pageId) }
  }

  private registerExcerptUndo(notebookId: string, sourceName: string, pageId: string, excerptId: string): void {
    this.pushUndo({
      notebookId,
      label: `摘录：${sourceName}`,
      affectedPages: [pageId],
      run: () => this.tx(() => this.deleteExcerptPage(notebookId, pageId, excerptId))
    })
  }

  private localValue(key: string): unknown {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
    return row ? JSON.parse(String(row.value)) : null
  }

  private saveLocalValue(key: string, value: unknown): void {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value))
  }

  getReading(identity: string, facetId: string): ReadingCheckpoint | null {
    return this.localValue('reading:' + identity + ':' + facetId) as ReadingCheckpoint | null
  }

  saveReading(identity: string, facetId: string, value: ReadingCheckpoint): void {
    const previous = this.getReading(identity, facetId)
    if (!previous || previous.observedAt <= value.observedAt) this.saveLocalValue('reading:' + identity + ':' + facetId, value)
  }

  getMarkStyle(): MarkStyle {
    return (this.localValue('marks.style') as MarkStyle | null) ?? DEFAULT_MARK_STYLE
  }

  saveMarkStyle(style: MarkStyle): MarkStyle {
    this.saveLocalValue('marks.style', style)
    return style
  }

  private facetMetadata(facetId: string): Record<string, unknown> {
    this.getFacet(facetId)
    const value = this.db.prepare('SELECT meta FROM facets WHERE id = ?').get(facetId)?.meta
    return this.parseMeta(String(value ?? '{}'))
  }

  listTextMarks(facetId: string): TextMark[] {
    const marks = this.facetMetadata(facetId).textMarks
    return Array.isArray(marks) ? marks as TextMark[] : []
  }

  changeTextMarks(facetId: string, selector: TextExcerptSelector, removeId?: string): TextMark[] {
    return this.tx(() => {
      const meta = this.facetMetadata(facetId)
      const marks = Array.isArray(meta.textMarks) ? meta.textMarks as TextMark[] : []
      if (!removeId && marks.some((mark) => JSON.stringify(mark.selector) === JSON.stringify(selector))) return marks
      if (!removeId && marks.length >= 2000) throw new AppError('MARK_LIMIT', '此内容页已达到标记数量上限。')
      const next = removeId ? marks.filter(({ id }) => id !== removeId) : [...marks, { id: newId(), selector }]
      this.db.prepare('UPDATE facets SET meta = ? WHERE id = ?').run(JSON.stringify({ ...meta, textMarks: next }), facetId)
      return next
    })
  }

  private annotationHistoryKey(excerptId: string): string {
    return this.documentKey + ':' + excerptId
  }

  canUndoAnnotation(excerptId: string): boolean {
    return Boolean(annotationHistory.get(this.annotationHistoryKey(excerptId))?.length)
  }

  undoAnnotation(excerptId: string, facetId: string, authorize: (id: string) => void, expectedRevision?: number) {
    const key = this.annotationHistoryKey(excerptId)
    const history = annotationHistory.get(key)
    const prior = history?.at(-1)
    if (!history || !prior) throw new AppError('AI_EXCERPT', '没有可撤回的注释版本。')
    const result = this.tx(() => {
      const { target, relationId } = this.annotationSource(excerptId, facetId)
      authorize(target.pageId)
      if (target.facetId !== prior.facetId || relationId !== prior.relationId) {
        throw new AppError('AI_EXCERPT', '注释页已变动')
      }
      if (target.content !== prior.generated && expectedRevision !== target.updatedAt) {
        return { conflict: target.updatedAt } as const
      }
      this.updateContent(target.facetId, prior.content)
      const meta = this.facetMetadata(target.facetId)
      this.db.prepare('UPDATE facets SET meta = ? WHERE id = ?').run(
        JSON.stringify({ ...meta, aiGenerated: prior.aiGenerated }), target.facetId)
      return { result: { page: this.getPage(target.pageId), relation: this.relationEdgeById(relationId, target.pageId) } }
    })
    if ('result' in result) {
      history.pop()
      if (!history.length) annotationHistory.delete(key)
    }
    return result
  }

  annotationSource(excerptId: string, sourceFacetId: string) {
    const row = this.db.prepare(`SELECT e.id, e.kind, e.text, e.selector, e.snapshot_asset,
      e.annotation_facet, e.annotation_page, s.name AS source_name, s.id AS source_page, r.id AS relation_id
      FROM excerpts e JOIN facets f ON f.id = e.source_facet AND f.page_id = e.source_page
      JOIN pages s ON s.id = f.page_id AND s.deleted_at IS NULL AND s.merged_into IS NULL
      JOIN relations r ON r.excerpt_id = e.id AND r.kind = 'annotation'
      WHERE e.id = ? AND e.source_facet = ?`).get(excerptId, sourceFacetId) as {
        id: string; kind: CreateExcerptInput['kind']; text: string | null; selector: string; snapshot_asset: string | null;
        annotation_facet: string; annotation_page: string; source_name: string; source_page: string; relation_id: string
      } | undefined
    if (!row) throw new AppError('AI_EXCERPT', '原文片段或注释关系已不存在')
    this.requireAiExcerptReady(row.annotation_page)
    const target = this.getFacet(row.annotation_facet)
    if (target.pageId !== row.annotation_page || target.format !== 'markdown') throw new AppError('AI_EXCERPT', '注释页已变动')
    const selector = JSON.parse(row.selector) as ExcerptSelector
    const quote = row.text ?? (selector.type === 'text' ? selector.quote : '')
    const image = row.snapshot_asset ? this.getAsset(row.snapshot_asset) : undefined
    if (row.kind !== 'text' && !image) throw new AppError('AI_IMAGE', '原摘录的截图已找不到')
    const original = buildExcerptContent({ kind: row.kind, sourceName: row.source_name, quote,
      imageUrl: image ? assetUrl(image.id) : undefined, time: selector.type === 'video' ? selector.time : undefined })
    return { target, quote, image, original, sourceName: row.source_name, relationId: row.relation_id }
  }

  replaceAiAnnotation(excerptId: string, sourceFacetId: string, expected: ReturnType<Store['annotationSource']>, content: string): ExcerptResult {
    const result = this.tx(() => {
      const current = this.annotationSource(excerptId, sourceFacetId)
      const { target, relationId } = current
      if (target.facetId !== expected.target.facetId || target.pageId !== expected.target.pageId ||
          target.updatedAt !== expected.target.updatedAt || relationId !== expected.relationId) {
        throw new AppError('AI_EXCERPT', '注释页在生成期间已变动，请重新尝试')
      }
      this.updateContent(target.facetId, content)
      const meta = this.db.prepare('SELECT meta FROM facets WHERE id = ?').get(target.facetId)?.meta
      this.db.prepare('UPDATE facets SET meta = ? WHERE id = ?').run(
        JSON.stringify({ ...this.parseMeta(String(meta ?? '{}')), aiGenerated: true }), target.facetId)
      return { page: this.getPage(target.pageId), relation: this.relationEdgeById(relationId, target.pageId) }
    })
    const key = this.annotationHistoryKey(excerptId)
    const history = annotationHistory.get(key) ?? []
    history.push({
      facetId: expected.target.facetId,
      relationId: expected.relationId,
      content: expected.target.content,
      aiGenerated: Boolean(expected.target.aiGenerated),
      generated: content
    })
    annotationHistory.set(key, history)
    return result
  }

  private deleteExcerptPage(notebookId: string, pageId: string, excerptId: string): void {
    this.db.prepare('DELETE FROM relations WHERE excerpt_id = ?').run(excerptId)
    this.db.prepare('DELETE FROM excerpts WHERE id = ?').run(excerptId)
    this.db.prepare('DELETE FROM pages WHERE id = ?').run(pageId)
    this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(this.nextTs(), notebookId)
  }

  private pendingAiExcerpt(requestId: string) {
    return this.db.prepare(
      `SELECT e.id, e.notebook_id, e.annotation_page, e.annotation_facet, p.name AS source_name
       FROM ai_requests r JOIN excerpts e ON e.id = r.excerpt_id LEFT JOIN pages p ON p.id = e.source_page
       WHERE r.id = ? AND r.status = 'running'`
    ).get(requestId) as {
      id: string; notebook_id: string; annotation_page: string; annotation_facet: string; source_name: string | null
    } | undefined
  }

  completeAiExcerpt(requestId: string, content: string): ExcerptResult {
    const draft = this.pendingAiExcerpt(requestId)
    if (!draft?.source_name) throw new AppError('AI_EXCERPT', '注释页或原文已不存在')
    const relation = this.db.prepare('SELECT id FROM relations WHERE excerpt_id = ?').get(draft.id) as
      { id: string } | undefined
    if (!relation) throw new AppError('AI_EXCERPT', '注释关系已不存在')
    const ts = this.nextTs()
    this.tx(() => {
      this.db.prepare('UPDATE facets SET content_inline = ?, updated_at = ? WHERE id = ?')
        .run(content, ts, draft.annotation_facet)
      this.db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?').run(ts, draft.annotation_page)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, draft.notebook_id)
      this.db.prepare("UPDATE ai_requests SET status = 'completed', ended_at = ? WHERE id = ?").run(ts, requestId)
    })
    this.registerExcerptUndo(draft.notebook_id, draft.source_name, draft.annotation_page, draft.id)
    return { page: this.getPage(draft.annotation_page), relation: this.relationEdgeById(relation.id, draft.annotation_page) }
  }

  discardAiExcerpt(requestId: string): void {
    const draft = this.pendingAiExcerpt(requestId)
    if (draft) this.tx(() => this.deleteExcerptPage(draft.notebook_id, draft.annotation_page, draft.id))
  }

  writeAiExcerptDraft(requestId: string, content: string): void {
    const draft = this.pendingAiExcerpt(requestId)
    if (!draft) throw new AppError('AI_EXCERPT', '注释页已不存在')
    this.db.prepare('UPDATE facets SET content_inline = ? WHERE id = ?').run(content, draft.annotation_facet)
  }

  private requireAiExcerptReady(pageId: string): void {
    const pending = this.db.prepare(
      `SELECT 1 FROM ai_requests r JOIN excerpts e ON e.id = r.excerpt_id
       WHERE r.status = 'running' AND e.annotation_page = ?`
    ).get(pageId)
    if (pending) throw new AppError('AI_BUSY', '请等待 AI 注释生成结束')
  }

  listMergedPages(notebookId: string): MergedPageSummary[] {
    this.requireNotebook(notebookId)
    const rows = this.db
      .prepare(
        `SELECT p.id, p.notebook_id, p.name, p.summary, p.created_at, p.updated_at, p.last_opened_at,
           p.merged_into, s.name AS survivor_name,
           (SELECT f.id FROM facets f WHERE f.page_id = p.id ORDER BY f.created_at LIMIT 1) AS facet_id,
           (SELECT f.format FROM facets f WHERE f.page_id = p.id ORDER BY f.created_at LIMIT 1) AS format
         FROM pages p
         JOIN pages s ON s.id = p.merged_into
         WHERE p.notebook_id = ? AND p.merged_into IS NOT NULL AND s.deleted_at IS NULL
         ORDER BY p.updated_at DESC`
      )
      .all(notebookId) as unknown as Array<PageRow & { merged_into: string; survivor_name: string }>
    return rows.map((row) => ({
      ...rowToPage({ ...row, content_inline: null }),
      mergedInto: row.merged_into,
      mergedIntoName: row.survivor_name,
      alias: row.name
    }))
  }

  mergePages(input: MergePagesInput): MergeResult {
    this.requireAiExcerptReady(input.survivorId)
    this.requireAiExcerptReady(input.absorberId)
    const survivor = this.loadPageLite(input.survivorId)
    const absorber = this.loadPageLite(input.absorberId)
    if (survivor.notebook_id !== absorber.notebook_id) throw new AppError('INVALID_MERGE', '只能合并同一个笔记本内的页面')
    if (survivor.id === absorber.id) throw new AppError('INVALID_MERGE', '不能与自身合并')
    if (survivor.name === OVERVIEW_STORAGE_NAME || absorber.name === OVERVIEW_STORAGE_NAME) {
      throw new AppError('SYSTEM_PAGE', `${OVERVIEW_PAGE_NAME}页不可合并`)
    }

    const notebookId = survivor.notebook_id
    const ts = this.nextTs()
    const label = `合并「${absorber.name}」→「${survivor.name}」`
    const pending: { run: (() => void) | null } = { run: null }

    const result = this.tx((): MergeResult => {
      const facetRows = this.db
        .prepare('SELECT id, page_id FROM facets WHERE page_id = ? ORDER BY created_at ASC')
        .all(absorber.id) as unknown as Array<{ id: string; page_id: string }>

      const relationColumns = 'r.id, r.notebook_id, r.from_page, r.to_page, r.kind, r.excerpt_id, r.created_at, r.meta'

      const between = this.db
        .prepare(
          `SELECT ${relationColumns} FROM relations r
           WHERE r.notebook_id = ?
             AND ((r.from_page = ? AND r.to_page = ?) OR (r.from_page = ? AND r.to_page = ?))`
        )
        .all(notebookId, survivor.id, absorber.id, absorber.id, survivor.id) as unknown as RelationRow[]

      const duplicatesFrom = this.db
        .prepare(
          `SELECT ${relationColumns} FROM relations r
           WHERE r.notebook_id = ? AND r.from_page = ? AND r.to_page <> ?
             AND EXISTS (
               SELECT 1 FROM relations s
               WHERE s.notebook_id = r.notebook_id AND s.from_page = ?
                 AND s.to_page = r.to_page AND s.kind = r.kind
                 AND COALESCE(s.excerpt_id, '') = COALESCE(r.excerpt_id, '')
             )`
        )
        .all(notebookId, absorber.id, survivor.id, survivor.id) as unknown as RelationRow[]

      const duplicatesTo = this.db
        .prepare(
          `SELECT ${relationColumns} FROM relations r
           WHERE r.notebook_id = ? AND r.to_page = ? AND r.from_page <> ?
             AND EXISTS (
               SELECT 1 FROM relations s
               WHERE s.notebook_id = r.notebook_id AND s.from_page = r.from_page
                 AND s.to_page = ? AND s.kind = r.kind
                 AND COALESCE(s.excerpt_id, '') = COALESCE(r.excerpt_id, '')
             )`
        )
        .all(notebookId, absorber.id, survivor.id, survivor.id) as unknown as RelationRow[]

      const rewired = this.db
        .prepare(
          `SELECT id, from_page, to_page FROM relations
           WHERE notebook_id = ? AND (from_page = ? OR to_page = ?)`
        )
        .all(notebookId, absorber.id, absorber.id) as unknown as Array<{
        id: string
        from_page: string
        to_page: string
      }>

      const deleted = [...between, ...duplicatesFrom, ...duplicatesTo]
      for (const row of deleted) {
        this.db.prepare('DELETE FROM relations WHERE id = ?').run(row.id)
      }

      const moved = rewired.filter(
        (row) =>
          !deleted.some((removed) => removed.id === row.id) &&
          (row.from_page === absorber.id || row.to_page === absorber.id)
      )
      for (const row of moved) {
        this.db
          .prepare('UPDATE relations SET from_page = ?, to_page = ? WHERE id = ?')
          .run(
            row.from_page === absorber.id ? survivor.id : row.from_page,
            row.to_page === absorber.id ? survivor.id : row.to_page,
            row.id
          )
      }

      const excerpts = this.db
        .prepare(
          `SELECT id, source_page, annotation_page FROM excerpts
           WHERE notebook_id = ? AND (source_page = ? OR annotation_page = ?)`
        )
        .all(notebookId, absorber.id, absorber.id) as unknown as Array<{
        id: string
        source_page: string
        annotation_page: string | null
      }>
      for (const row of excerpts) {
        this.db
          .prepare('UPDATE excerpts SET source_page = ?, annotation_page = ? WHERE id = ?')
          .run(
            row.source_page === absorber.id ? survivor.id : row.source_page,
            row.annotation_page === absorber.id ? survivor.id : row.annotation_page,
            row.id
          )
      }

      const aliases = this.db
        .prepare('SELECT id, page_id, alias, alias_norm FROM page_aliases WHERE notebook_id = ? AND page_id = ?')
        .all(notebookId, absorber.id) as unknown as AliasRow[]
      for (const alias of aliases) {
        this.db.prepare('UPDATE page_aliases SET page_id = ? WHERE id = ?').run(survivor.id, alias.id)
      }

      const aliasNorm = normalizeName(absorber.name)
      const existingAlias = this.db
        .prepare('SELECT id FROM page_aliases WHERE notebook_id = ? AND alias_norm = ? LIMIT 1')
        .get(notebookId, aliasNorm) as { id: string } | undefined
      let insertedAliasId: string | null = null
      if (!existingAlias) {
        insertedAliasId = newId()
        this.db
          .prepare('INSERT INTO page_aliases (id, notebook_id, page_id, alias, alias_norm) VALUES (?, ?, ?, ?, ?)')
          .run(insertedAliasId, notebookId, survivor.id, absorber.name, aliasNorm)
      }

      for (const facet of facetRows) {
        this.db.prepare('UPDATE facets SET page_id = ? WHERE id = ?').run(survivor.id, facet.id)
      }

      const layouts = this.db
        .prepare('SELECT id, data FROM layouts WHERE notebook_id = ?')
        .all(notebookId) as unknown as Array<{ id: string; data: string }>
      const layoutBackups: Array<{ id: string; data: string }> = []
      for (const layout of layouts) {
        try {
          const parsed = JSON.parse(layout.data) as LayoutDoc
          const next = rewriteLayoutForMerge(parsed, absorber.id, survivor.id)
          const serialized = JSON.stringify(next)
          if (serialized !== layout.data) {
            layoutBackups.push({ id: layout.id, data: layout.data })
            this.db.prepare('UPDATE layouts SET data = ?, updated_at = ? WHERE id = ?').run(serialized, ts, layout.id)
          }
        } catch {
          // 忽略无法解析的旧布局
        }
      }

      const absorberMeta = this.parseMeta(absorber.meta)
      const nextMeta = {
        ...absorberMeta,
        merge: {
          survivorId: survivor.id,
          facetIds: facetRows.map((facet) => facet.id),
          aliasId: insertedAliasId,
          alias: absorber.name,
          at: ts
        }
      }
      this.db
        .prepare('UPDATE pages SET merged_into = ?, updated_at = ?, meta = ? WHERE id = ?')
        .run(survivor.id, ts, JSON.stringify(nextMeta), absorber.id)

      if (!survivor.summary.trim() && absorber.summary.trim()) {
        this.db.prepare('UPDATE pages SET summary = ? WHERE id = ?').run(absorber.summary, survivor.id)
      }
      this.db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?').run(ts, survivor.id)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, notebookId)

      const undoRun = (): void => {
        this.tx(() => {
          for (const facet of facetRows) {
            this.db.prepare('UPDATE facets SET page_id = ? WHERE id = ?').run(facet.page_id, facet.id)
          }
          for (const row of moved) {
            this.db
              .prepare('UPDATE relations SET from_page = ?, to_page = ? WHERE id = ?')
              .run(row.from_page, row.to_page, row.id)
          }
          for (const row of deleted) {
            this.db
              .prepare(
                `INSERT OR REPLACE INTO relations (id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                row.id,
                row.notebook_id,
                row.from_page,
                row.to_page,
                row.kind,
                row.excerpt_id,
                row.created_at,
                row.meta
              )
          }
          for (const row of excerpts) {
            this.db
              .prepare('UPDATE excerpts SET source_page = ?, annotation_page = ? WHERE id = ?')
              .run(row.source_page, row.annotation_page, row.id)
          }
          for (const alias of aliases) {
            this.db.prepare('UPDATE page_aliases SET page_id = ? WHERE id = ?').run(alias.page_id, alias.id)
          }
          if (insertedAliasId) this.db.prepare('DELETE FROM page_aliases WHERE id = ?').run(insertedAliasId)
          for (const layout of layoutBackups) {
            this.db
              .prepare('UPDATE layouts SET data = ?, updated_at = ? WHERE id = ?')
              .run(layout.data, this.nextTs(), layout.id)
          }
          this.db
            .prepare('UPDATE pages SET merged_into = NULL, updated_at = ?, meta = ? WHERE id = ?')
            .run(this.nextTs(), absorber.meta, absorber.id)
          this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(this.nextTs(), notebookId)
        })
      }

      pending.run = undoRun

      return {
        survivorId: survivor.id,
        absorberId: absorber.id,
        survivorName: survivor.name,
        absorberName: absorber.name,
        undoLabel: label
      }
    })

    if (pending.run) this.pushUndo({ notebookId, label, run: pending.run, affectedPages: [input.survivorId, input.absorberId] })

    return result
  }

  private parseMeta(raw: string): Record<string, unknown> {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }

  getMergeSurvivor(pageId: string): string | null {
    const row = this.db.prepare('SELECT merged_into FROM pages WHERE id = ?').get(pageId) as
      { merged_into: string | null } | undefined
    return row?.merged_into ?? null
  }

  unmergePage(absorberId: string): PageDetail {
    const row = this.db
      .prepare('SELECT id, notebook_id, name, summary, merged_into, meta FROM pages WHERE id = ? AND deleted_at IS NULL')
      .get(absorberId) as PageLite | undefined
    if (!row) throw new AppError('PAGE_NOT_FOUND', '页面不存在或已被删除')
    if (!row.merged_into) throw new AppError('NOT_MERGED', '该页面没有被合并')
    const meta = this.parseMeta(row.meta)
    const record = meta.merge as { survivorId?: string; facetIds?: string[]; aliasId?: string | null } | undefined
    if (!record?.survivorId) throw new AppError('NOT_MERGED', '缺少合并记录，无法拆开')
    this.loadPageLite(record.survivorId)

    const ts = this.nextTs()
    this.tx(() => {
      for (const facetId of record.facetIds ?? []) {
        this.db
          .prepare('UPDATE facets SET page_id = ? WHERE id = ? AND page_id = ?')
          .run(absorberId, facetId, record.survivorId as string)
      }
      if (record.aliasId) this.db.prepare('DELETE FROM page_aliases WHERE id = ?').run(record.aliasId)
      this.db
        .prepare('UPDATE page_aliases SET page_id = ? WHERE notebook_id = ? AND page_id = ? AND alias = ?')
        .run(absorberId, row.notebook_id, record.survivorId as string, row.name)

      // 名称可能已被新页面占用：拆开时自动改用第一个空闲默认名
      const taken = this.db
        .prepare(
          'SELECT 1 AS hit FROM pages WHERE notebook_id = ? AND name_norm = ? AND merged_into IS NULL AND id <> ? LIMIT 1'
        )
        .get(row.notebook_id, normalizeName(row.name), absorberId)
      let name = row.name
      let nameNorm = normalizeName(row.name)
      if (taken) {
        name = nextPageName((norm) => this.nameTaken(row.notebook_id, norm))
        nameNorm = normalizeName(name)
      }

      const nextMeta = { ...meta }
      delete nextMeta.merge
      this.db
        .prepare('UPDATE pages SET merged_into = NULL, name = ?, name_norm = ?, updated_at = ?, meta = ? WHERE id = ?')
        .run(name, nameNorm, ts, JSON.stringify(nextMeta), absorberId)
      this.db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(ts, row.notebook_id)
    })
    return this.getPage(absorberId)
  }

  listGraph(notebookId: string): GraphData {
    this.requireNotebook(notebookId)
    const pages = this.db
      .prepare(
        `SELECT p.id, p.name, p.summary, p.created_at,
           (SELECT f.format FROM facets f WHERE f.page_id = p.id ORDER BY f.created_at LIMIT 1) AS format
         FROM pages p
         WHERE p.notebook_id = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL
         ORDER BY p.created_at ASC, p.id ASC`
      )
      .all(notebookId) as unknown as Array<{
      id: string
      name: string
      summary: string
      created_at: number
      format: PageFormat
    }>

    const relations = this.db
      .prepare(
        `SELECT r.id, r.from_page, r.to_page, r.kind
         FROM relations r
         JOIN pages pf ON pf.id = r.from_page
         JOIN pages pt ON pt.id = r.to_page
         WHERE r.notebook_id = ? AND pf.merged_into IS NULL AND pt.merged_into IS NULL AND pf.deleted_at IS NULL AND pt.deleted_at IS NULL
         ORDER BY r.created_at ASC, r.id ASC`
      )
      .all(notebookId) as unknown as Array<{ id: string; from_page: string; to_page: string; kind: RelationKind }>

    const active = pages.filter((row) => Boolean(row.format) && row.format !== 'overview')
    const nodes: GraphNode[] = []
    let tone = 0
    for (const row of active) {
      tone += 1
      nodes.push({
        id: row.id,
        name: row.name,
        summary: row.summary,
        format: row.format,
        tone: ((tone - 1) % 12) + 1,
        createdAt: Number(row.created_at),
        isOverview: false
      })
    }

    const byId = new Set(nodes.map((node) => node.id))
    const edges: GraphEdge[] = relations
      .filter((row) => byId.has(row.from_page) && byId.has(row.to_page))
      .map((row) => ({ id: row.id, from: row.from_page, to: row.to_page, kind: row.kind }))

    return { notebookId, nodes, edges }
  }

  listCredentials(): CredentialSummary[] {
    const rows = this.db
      .prepare(
        `SELECT id, origin, site, username, password_enc, note, created_at, updated_at, last_used_at
         FROM credentials
         ORDER BY COALESCE(last_used_at, updated_at) DESC, updated_at DESC`
      )
      .all() as unknown as CredentialRow[]
    return rows.map(credentialSummary)
  }

  credentialCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM credentials').get() as { count: number }
    return Number(row.count)
  }

  getCredential(id: string): CredentialRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, origin, site, username, password_enc, note, created_at, updated_at, last_used_at
         FROM credentials WHERE id = ?`
      )
      .get(id) as CredentialRow | undefined
    if (!row) return null
    return {
      id: row.id,
      origin: row.origin,
      site: row.site,
      username: row.username,
      passwordEnc: Buffer.from(row.password_enc),
      note: row.note,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      lastUsedAt: row.last_used_at === null ? null : Number(row.last_used_at)
    }
  }

  saveCredential(input: CredentialWrite): CredentialSummary {
    const ts = Date.now()
    if (input.id) {
      const existing = this.getCredential(input.id)
      if (!existing) throw new AppError('CREDENTIAL_NOT_FOUND', '凭据不存在')
      this.db
        .prepare(
          `UPDATE credentials
           SET origin = ?, site = ?, username = ?, password_enc = ?, note = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(input.origin, input.site, input.username, input.passwordEnc, input.note, ts, input.id)
      const updated = this.getCredential(input.id)
      if (!updated) throw new AppError('CREDENTIAL_NOT_FOUND', '凭据不存在')
      return {
        id: updated.id,
        origin: updated.origin,
        site: updated.site,
        username: updated.username,
        note: updated.note,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
        lastUsedAt: updated.lastUsedAt
      }
    }

    const id = newId()
    this.db
      .prepare(
        `INSERT INTO credentials (id, origin, site, username, password_enc, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(origin, username) DO UPDATE SET
           site = excluded.site,
           password_enc = excluded.password_enc,
           note = excluded.note,
           updated_at = excluded.updated_at`
      )
      .run(id, input.origin, input.site, input.username, input.passwordEnc, input.note, ts, ts)
    const row = this.db
      .prepare(
        `SELECT id, origin, site, username, password_enc, note, created_at, updated_at, last_used_at
         FROM credentials WHERE origin = ? AND username = ?`
      )
      .get(input.origin, input.username) as unknown as CredentialRow
    return credentialSummary(row)
  }

  removeCredential(id: string): void {
    this.db.prepare('DELETE FROM credentials WHERE id = ?').run(id)
  }

  touchCredential(id: string): void {
    const ts = Date.now()
    this.db.prepare('UPDATE credentials SET last_used_at = ?, updated_at = ? WHERE id = ?').run(ts, ts, id)
  }
}
