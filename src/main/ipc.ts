import { EDITABLE_FORMATS } from '../shared/formats'
import * as electron from 'electron'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { IPC, WINDOW_COMMANDS, type PageWindowContext, type PageWindowTarget, type Result, type UiPreferences, type ImportProgress, type WindowMode, type WindowState } from '../shared/api'
import { AI_LIMITS, AI_PROVIDER_KINDS } from '../shared/ai'
import { AI_OPERATION_PERMISSIONS } from '../shared/ai-operation'
import { HOSTED_BROWSERS, RELATION_ROLES } from '../shared/types'
import type {
  CreateExcerptInput,
  CreateUrlPageInput,
  CreateWebPageInput,
  ImportFilesInput,
  LayoutDoc,
  NotebookOpen,
  NotebookSummary,
  PageFormat,
  WebActivateInput
} from '../shared/types'
import { IMPORT_FILTERS, detectImportFormat } from '../shared/import'
import { isHttpUrl } from '../shared/web'
import { AppError } from './store'
import type { Store } from './store'
import type { Vault } from './vault'
import { importPaths, importBackgroundImage } from './importer'
import { openExternalUrl } from './external'
import type { WebController } from './webviews'
import type { BrowserController } from './browser'
import type { AiService } from './ai'
import { packageFilename, pagemFilters, type WorkFile } from './work-file'
import { exportCurrentFile, exportFileSpec, writeEmbeddedAsset } from './file-export'

const { app, dialog, shell } = electron

export function describeWindow(window: BrowserWindow): WindowState {
  return { maximized: window.isMaximized(), fullscreen: window.isFullScreen() }
}

const createNotebookSchema = z.object({ name: z.string() })
const createPageSchema = z.object({
  notebookId: z.string().min(1),
  format: z.string().min(1),
  name: z.string().optional()
})
const updateContentSchema = z.object({
  facetId: z.string().min(1),
  content: z.string()
})
const renamePageSchema = z.object({
  pageId: z.string().min(1),
  name: z.string()
})
const setSummarySchema = z.object({
  pageId: z.string().min(1),
  summary: z.string()
})
const saveLayoutSchema = z.object({
  notebookId: z.string().min(1),
  layout: z.unknown()
})
const createRelationSchema = z.object({
  fromPageId: z.string().min(1),
  toPageId: z.string().min(1),
  role: z.enum(RELATION_ROLES)
})
const mergePagesSchema = z.object({
  survivorId: z.string().min(1),
  absorberId: z.string().min(1)
})
const windowModeSchema = z.enum(['launcher', 'notebook'])
const createUrlPageSchema = z.object({
  notebookId: z.string().min(1),
  format: z.literal('video'),
  url: z.string().min(1).max(2048),
  name: z.string().max(64).optional()
})
const createWebPageSchema = z.object({
  notebookId: z.string().min(1),
  url: z.string().min(1).max(2048),
  name: z.string().max(64).optional(),
  mode: z.enum(['live', 'bookmark', 'browser']).optional()
})
const webBoundsSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number()
})
const webActivateSchema = z.object({
  pageId: z.string().min(1),
  facetId: z.string().min(1),
  bounds: webBoundsSchema
})
const browserActivateSchema = webActivateSchema.extend({ browser: z.enum(HOSTED_BROWSERS).optional() })
const importFilesSchema = z.object({
  notebookId: z.string().min(1),
  paths: z.array(z.string().min(1)).min(1)
})
const rectSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
const normalizedRect = z.object({
  x: z.number().min(0).max(1), y: z.number().min(0).max(1),
  w: z.number().positive().max(1), h: z.number().positive().max(1)
})
const textSelectorSchema = z.object({
  type: z.literal('text'),
  quote: z.string().max(20000),
  page: z.number().int().min(0).optional(),
  slide: z.number().int().min(0).optional(),
  prefix: z.string().max(200).optional(),
  suffix: z.string().max(200).optional(),
  offset: z.number().int().nonnegative().max(5_500_000).optional(),
  nodeId: z.string().max(80).optional(),
  messageId: z.string().max(80).optional(),
  rects: z.array(rectSchema).max(96).optional(),
  segments: z.array(z.object({
    index: z.number().int().positive().max(1_000_000),
    rects: z.array(normalizedRect).min(1).max(256)
  })).min(1).max(128).optional()
})
const fraction = z.number().min(0).max(1)
const assetIdentity = z.string().min(1).max(100)
const viewPosition = { x: z.number().min(-1e8).max(1e8), y: z.number().min(-1e8).max(1e8), zoom: z.number().min(0.001).max(20) }
const readingPosition = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('paged'), assetId: assetIdentity, index: z.number().int().positive().max(1_000_000), fraction }),
  z.object({ kind: z.literal('markdown'), offset: z.number().int().nonnegative().max(5_500_000), paragraph: z.string().max(256), lineDelta: z.number().int().min(-4).max(4).optional(), fraction }),
  z.object({ kind: z.literal('video'), assetId: assetIdentity, seconds: z.number().nonnegative().max(1e10) }),
  z.object({ kind: z.literal('chat'), messageId: z.string().max(100), offset: z.number().min(-1e7).max(1e7), bottom: z.boolean() }),
  z.object({ kind: z.literal('image'), assetId: assetIdentity, ...viewPosition }),
  z.object({ kind: z.literal('mindmap'), ...viewPosition })
])
const markColor = z.string().regex(/^#[0-9a-f]{6}$/i)
const markStyle = z.object({ underline: z.enum(['solid', 'wavy']), underlineColor: markColor, highlightColor: markColor })
const excerptSchema = z.object({
  sourcePageId: z.string().min(1),
  sourceFacetId: z.string().min(1),
  kind: z.enum(['text', 'image', 'video']),
  text: z.string().max(20000).optional(),
  selector: z.discriminatedUnion('type', [
    textSelectorSchema,
    z.object({ type: z.literal('image'), rect: rectSchema }),
    z.object({ type: z.literal('video'), time: z.number().min(0) })
  ]),
  snapshotDataUrl: z.string().max(24_000_000).optional()
})
const credentialSchema = z.object({
  id: z.string().min(1).optional(),
  origin: z.string().min(1).max(2048),
  site: z.string().max(120).optional(),
  username: z.string().max(320),
  password: z.string().max(4096).optional(),
  note: z.string().max(2000).optional()
})
const credentialCopySchema = z.object({
  id: z.string().min(1),
  field: z.enum(['username', 'password'])
})
const credentialFillSchema = z.object({
  facetId: z.string().min(1),
  credentialId: z.string().min(1)
})
const idSchema = z.string().min(1).max(128)
const aiProviderSchema = z.object({
  id: idSchema.optional(),
  kind: z.enum(AI_PROVIDER_KINDS),
  name: z.string().trim().min(1).max(80),
  baseUrl: z.string().trim().min(1).max(2048),
  model: z.string().trim().min(1).max(200),
  key: z.string().max(4096).optional(),
  webSearch: z.boolean().optional(),
  deepThinking: z.boolean().optional()
})
const aiProviderOptionsSchema = aiProviderSchema.pick({ id: true, webSearch: true, deepThinking: true })
  .required({ id: true }).strict()
const aiAnnotationOptionsSchema = aiProviderOptionsSchema.omit({ id: true }).required()
const aiRunSchema = z.object({
  id: z.uuid(),
  providerId: idSchema,
  job: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('test') }),
    z.object({
      kind: z.literal('chat'), facetId: idSchema,
      message: z.string().trim().min(1).max(AI_LIMITS.message),
      contextPageIds: z.array(idSchema).max(AI_LIMITS.contextPages)
    }),
    z.object({
      kind: z.literal('operation'), facetId: idSchema,
      message: z.string().trim().min(1).max(AI_LIMITS.message),
      contextPageIds: z.array(idSchema).max(AI_LIMITS.contextPages)
    }).strict(),
    z.object({ kind: z.literal('regenerate'), facetId: idSchema }),
    z.object({ kind: z.literal('annotation'), excerpt: excerptSchema, prompt: z.string().trim().max(2000).optional() }),
    z.strictObject({ kind: z.literal('regenerate-annotation'), facetId: idSchema, excerptId: idSchema, prompt: z.string().trim().max(2000).optional() }),
    z.object({ kind: z.literal('mindmap'), facetId: idSchema })
  ])
})
function toApiError(error: unknown): { code: string; message: string } {
  if (error instanceof AppError) return { code: error.code, message: error.message }
  if (error instanceof z.ZodError) {
    return { code: 'INVALID_INPUT', message: error.issues.map((issue) => issue.message).join('；') }
  }
  if (error instanceof Error) return { code: 'INTERNAL', message: error.message }
  return { code: 'INTERNAL', message: String(error) }
}

function registerHandler<T>(ipc: Electron.IpcMain, channel: string, handler: (payload: unknown, event: IpcMainInvokeEvent) => T | Promise<T>): void {
  ipc.handle(channel, async (event, payload: unknown): Promise<Result<T>> => {
    try {
      return { ok: true, data: await handler(payload, event) }
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'AI_CANCELLED')) console.error(`[ipc] ${channel} failed`, error)
      return { ok: false, error: toApiError(error) }
    }
  })
}

function parse<T>(schema: z.ZodType<T>, payload: unknown): T {
  return schema.parse(payload)
}

export interface IpcContext {
  contents: Electron.WebContents
  store: Store
  localStore: Store
  work?: WorkFile
  vault: Vault
  ai: AiService
  loadDocument: () => NotebookOpen | null
  openDocument: (pathOrId: string, recent: boolean) => Promise<void>
  createDocument: (path: string, name: string, sample?: 'en' | 'zh-CN') => Promise<void>
  refreshRecent: () => void
  listRecent: () => NotebookSummary[]
  forgetRecent: (id: string) => void
  showLibrary: () => void
  setUiPreferences: (patch: Partial<UiPreferences>) => void
  getUiPreferences: () => UiPreferences | null
  claimBrowser: (browser: BrowserController) => Promise<void> | undefined
  getManagedWindow: (id: number) => {
    window: BrowserWindow
    page?: PageWindowContext
    web: WebController
    browser: BrowserController
    finishClose: (ready: boolean) => Promise<boolean>
  } | undefined
  getDetachedPages: () => string[]
  notebookWindows: () => BrowserWindow[]
  annotationWindow: (pageId: string) => BrowserWindow | undefined
  openPageWindow: (target: PageWindowTarget) => void
  onNotebookChanged: (sender: number, localSettings: boolean) => void
}

const notebookChanges = new Set<string>([
  IPC.pagesDelete, IPC.pagesRestore, IPC.pagesChangeFormat, IPC.pagesCreate, IPC.pagesRename, IPC.pagesSetSummary, IPC.pagesMerge,
  IPC.pagesUnmerge, IPC.pagesMoveFacet, IPC.pagesCreateUrl, IPC.pagesCreateWeb, IPC.relationsCreate, IPC.relationsRemove,
  IPC.backgroundPick, IPC.backgroundSave, IPC.excerptsCreate, IPC.webSetMode, IPC.webArchive, IPC.assetsRelink, IPC.filesPick, IPC.filesImport,
  IPC.aiRun, IPC.aiSaveChat, IPC.aiSaveProvider, IPC.aiSetProviderOptions, IPC.aiRemoveProvider,
  IPC.aiApplyOperation, IPC.aiUndoOperation, IPC.aiSetOperationPermission,
  IPC.historyUndo, IPC.excerptsUndoRegeneration
])

const localSettingsChanges = new Set<string>([
  IPC.aiSaveProvider, IPC.aiSetProviderOptions, IPC.aiRemoveProvider, IPC.aiSetOperationPermission,
  IPC.aiSetAnnotationOptions, IPC.backgroundPick, IPC.backgroundSave
])

const saves = new Map<string, { sender: number; finish: (saved: boolean) => void }>()

const withoutDocument = new Set<string>([
  IPC.aiProviders, IPC.aiSaveProvider, IPC.aiSetProviderOptions, IPC.aiRemoveProvider,
  IPC.aiAnnotationOptions, IPC.aiSetAnnotationOptions, IPC.aiOperationPermission, IPC.aiSetOperationPermission,
  IPC.shellOpenExternal, IPC.appInfo, IPC.marksStyle, IPC.marksSetStyle
])

export function registerIpc({
  contents, store, localStore, work, getManagedWindow, getDetachedPages, openPageWindow, onNotebookChanged,
  vault, ai, notebookWindows, annotationWindow, openDocument, createDocument, listRecent, forgetRecent, showLibrary,
  refreshRecent, loadDocument, setUiPreferences, getUiPreferences, claimBrowser
}: IpcContext): void {

  async function requestSave(window: BrowserWindow, facetIds?: string[]): Promise<void> {
    const sender = window.webContents
    if (sender.isDestroyed()) return
    const token = randomUUID()
    const saved = await new Promise<boolean>((resolve) => {
      const finish = (success: boolean): void => {
        clearTimeout(timer)
        sender.removeListener('destroyed', closed)
        saves.delete(token)
        resolve(success)
      }
      const closed = (): void => finish(false)
      const timer = setTimeout(closed, 15_000)
      sender.once('destroyed', closed)
      saves.set(token, { sender: sender.id, finish })
      try {
        sender.send(IPC.notebooksPackageFlush, { token, facetIds })
      } catch {
        finish(false)
      }
    })
    if (!saved) throw new AppError('PAGEM_UNSAVED', '无法保存当前编辑，请在相关窗口重试保存。')
  }
  const chineseWindows = new WeakSet<Electron.WebContents>()
  const localized = (event: IpcMainInvokeEvent, english: string, chinese: string): string =>
    chineseWindows.has(event.sender) ? chinese : english
  const englishFilters: Record<string, string> = {
    文档与媒体: 'Documents and Media', 图片: 'Images', 视频: 'Videos', 'Markdown / 文本': 'Markdown / Text'
  }

  function requireManaged(event: IpcMainInvokeEvent): NonNullable<ReturnType<IpcContext['getManagedWindow']>> {
    const managed = getManagedWindow(event.sender.id)
    if (!managed || event.senderFrame !== event.sender.mainFrame) throw new AppError('FORBIDDEN', '此操作需要在 PageMesh 窗口中执行')
    return managed
  }

  function handle<T>(channel: string, handler: (payload: unknown, event: IpcMainInvokeEvent) => T | Promise<T>): void {
    registerHandler(contents.ipc, channel, async (payload, event) => {
      requireManaged(event)
      if (!work && !withoutDocument.has(channel) && !/^(?:window|notebooks|vault|background):/.test(channel)) {
        throw new AppError('FORBIDDEN', '请先打开笔记本。')
      }
      if (!work && (channel === IPC.notebooksSaveCopy || channel === IPC.notebooksRename)) {
        throw new AppError('FORBIDDEN', '请先打开笔记本。')
      }
      const result = await handler(payload, event)
      if (notebookChanges.has(channel) || localSettingsChanges.has(channel)) {
        onNotebookChanged(event.sender.id, localSettingsChanges.has(channel))
      }
      return result
    })
  }

  function requirePageOwner(event: IpcMainInvokeEvent, pageId: string): void {
    const { page } = requireManaged(event)
    if (page ? pageId !== page.pageId : getDetachedPages().includes(pageId)) {
      throw new AppError('PAGE_WINDOW', '请在页面所在窗口中操作')
    }
  }

  const requirePagesInNotebook = (ids: string[]): void => {
    if (getDetachedPages().some((id) => ids.includes(id))) {
      throw new AppError('PAGE_WINDOW', '请先关闭相关页面的独立窗口')
    }
  }

  const saveAnnotationTarget = async (pageId: string, facetId: string): Promise<void> => {
    const owner = annotationWindow(pageId)
    if (!owner) throw new AppError('PAGE_WINDOW', '请在页面所在窗口中操作')
    await requestSave(owner, [facetId])
  }

  handle(IPC.aiProviders, () => ai.listProviders())
  handle(IPC.aiSaveProvider, (payload) => ai.saveProvider(parse(aiProviderSchema, payload)))
  handle(IPC.aiSetProviderOptions, (payload) => ai.setProviderOptions(parse(aiProviderOptionsSchema, payload)))
  handle(IPC.aiAnnotationOptions, () => ai.annotationOptions())
  handle(IPC.aiSetAnnotationOptions, (payload) => ai.setAnnotationOptions(parse(aiAnnotationOptionsSchema, payload)))
  handle(IPC.aiRemoveProvider, (payload) => ai.removeProvider(parse(idSchema, payload)))
  handle(IPC.aiChat, (payload, event) => ai.chat(parse(idSchema, payload), event.sender.id))
  handle(IPC.aiRun, async (payload, event) => {
    const input = parse(aiRunSchema, payload)
    if ('facetId' in input.job) requirePageOwner(event, store.getFacet(input.job.facetId).pageId)
    const { port1, port2 } = new electron.MessageChannelMain()
    try {
      event.sender.postMessage(IPC.aiStream, null, [port2])
      return await ai.run(input, event.sender.id, (message) => port1.postMessage(message),
        (id) => requirePageOwner(event, id), saveAnnotationTarget)
    } finally {
      port1.close()
    }
  })
  handle(IPC.aiCancel, (payload, event) => ai.cancel(parse(z.uuid(), payload), event.sender.id))
  handle(IPC.aiRespondToReference, (payload, event) => {
    const { id, allow } = parse(z.strictObject({ id: z.uuid(), allow: z.boolean() }), payload)
    ai.respondToReference(id, event.sender.id, allow)
  })
  handle(IPC.aiOperationPermission, () => ai.operations.permission())
  handle(IPC.aiSetOperationPermission, (payload) => ai.operations.setPermission(parse(z.enum(AI_OPERATION_PERMISSIONS), payload)))
  handle(IPC.aiApplyOperation, (payload, event) => ai.operations.apply(parse(z.uuid(), payload), event.sender.id, (id) => requirePageOwner(event, id)))
  handle(IPC.aiDiscardOperation, (payload, event) => ai.operations.discard(parse(z.uuid(), payload), event.sender.id, (id) => requirePageOwner(event, id)))
  handle(IPC.aiUndoOperation, (payload, event) => ai.operations.undo(parse(z.uuid(), payload), (id) => requirePageOwner(event, id)))
  handle(IPC.aiSaveChat, (payload) => ai.saveChat(parse(z.object({
    facetId: idSchema, messageId: idSchema
  }), payload)))
  handle(IPC.appInfo, () => ({
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    node: process.versions.node,
    chrome: process.versions.chrome ?? '',
    platform: process.platform,
    userData: app.getPath('userData')
  }))

  handle(IPC.notebooksPackageFlushed, (payload, event) => {
    const { token, saved } = parse(z.strictObject({ token: z.uuid(), saved: z.boolean() }), payload)
    const request = saves.get(token)
    if (request?.sender === event.sender.id) request.finish(saved)
  })
  handle(IPC.notebooksList, () => listRecent())
  handle(IPC.notebooksCurrent, () => loadDocument())
  handle(IPC.notebooksShowLibrary, () => showLibrary())
  handle(IPC.notebooksForget, (payload) => forgetRecent(parse(idSchema, payload)))
  handle(IPC.notebooksOpenRecent, (payload) => openDocument(parse(idSchema, payload), true))
  handle(IPC.notebooksOpenFile, async (_payload, event) => {
    const choice = await dialog.showOpenDialog(requireManaged(event).window, {
      title: localized(event, 'Open Notebook', '打开笔记本'), properties: ['openFile'], filters: pagemFilters
    })
    if (choice.canceled || !choice.filePaths[0]) return false
    await openDocument(choice.filePaths[0], false)
    return true
  })
  async function chooseNew(event: IpcMainInvokeEvent, name: string, sample?: 'en' | 'zh-CN'): Promise<boolean> {
    const choice = await dialog.showSaveDialog(requireManaged(event).window, {
      title: localized(event, 'New Notebook', '新建笔记本'),
      defaultPath: packageFilename(name), filters: pagemFilters
    })
    if (choice.canceled || !choice.filePath) return false
    await createDocument(choice.filePath, name, sample)
    return true
  }
  handle(IPC.notebooksCreate, (payload, event) => chooseNew(event, parse(createNotebookSchema, payload).name))
  handle(IPC.notebooksCreateSample, (payload, event) => chooseNew(
    event, localized(event, 'PageMesh Sample', 'PageMesh 示例'), parse(z.enum(['en', 'zh-CN']), payload)
  ))
  handle(IPC.notebooksRename, (payload) => {
    const name = store.renameNotebook(work!.notebookId, parse(z.string().trim().min(1).max(64), payload))
    refreshRecent()
    return name
  })
  let copyController: AbortController | undefined
  handle(IPC.notebooksCancelCopy, () => { copyController?.abort() })
  handle(IPC.notebooksSaveCopy, async (_payload, event) => {
    const { window, page } = requireManaged(event)
    if (!work || page || copyController) throw new AppError('PAGEM_BUSY', '请在笔记本主窗口保存副本。')
    const notebook = work.store.listNotebooks()[0]!
    const choice = await dialog.showSaveDialog(window, {
      title: localized(event, 'Save Copy (Includes AI Chats)', '保存副本（包含 AI 对话）'),
      defaultPath: packageFilename(localized(event, notebook.name + ' - Copy', notebook.name + ' - 副本')), filters: pagemFilters
    })
    if (choice.canceled || !choice.filePath) return false
    const controller = new AbortController()
    copyController = controller
    try {
      await Promise.all(notebookWindows().map((target) => requestSave(target)))
      controller.signal.throwIfAborted()
      ai.requireIdle(store.listPages(work.notebookId).flatMap(({ id }) => store.listFacets(id).map((facet) => facet.id)))
      await work.saveCopy(choice.filePath, controller.signal, (value) => {
        if (!event.sender.isDestroyed()) event.sender.send(IPC.notebooksCopyProgress, value)
      })
      return true
    } catch (error) {
      if (controller.signal.aborted) return false
      throw error
    } finally {
      copyController = undefined
    }
  })
  handle(IPC.pagesList, (payload) => {
    const notebookId = parse(z.string().min(1), payload)
    return store.listPages(notebookId)
  })

  handle(IPC.pagesListDeleted, (payload) => store.listDeletedPages(parse(idSchema, payload)))

  handle(IPC.pagesDelete, (payload, event) => {
    const id = parse(idSchema, payload)
    requirePageOwner(event, id)
    ai.requireIdle(store.listFacets(id).map(({ id }) => id))
    store.deletePage(id)
  })

  handle(IPC.pagesRestore, (payload) => store.restorePage(parse(idSchema, payload)))

  handle(IPC.pagesChangeFormat, (payload, event) => {
    const input = parse(z.object({
      facetId: idSchema, format: z.enum(EDITABLE_FORMATS), mode: z.enum(['empty', 'clear', 'append'])
    }), payload)
    const facet = store.getFacet(input.facetId)
    requirePageOwner(event, facet.pageId)
    ai.requireIdle([facet.facetId])
    return store.changeFacetFormat(input)
  })

  handle(IPC.pagesListMerged, (payload) => {
    const notebookId = parse(z.string().min(1), payload)
    return store.listMergedPages(notebookId)
  })

  handle(IPC.pagesCreate, (payload) => {
    const input = parse(createPageSchema, payload)
    return store.createPage(input.notebookId, input.format as PageFormat, input.name)
  })

  handle(IPC.pagesGet, (payload) => {
    const id = parse(z.string().min(1), payload)
    return store.getPage(id)
  })

  handle(IPC.pagesFacet, (payload) => {
    const id = parse(z.string().min(1), payload)
    return store.getFacet(id)
  })

  handle(IPC.pagesMoveFacet, (payload, event) => {
    const input = parse(z.object({ pageId: idSchema, facetId: idSchema, offset: z.literal([-1, 1]) }), payload)
    requirePageOwner(event, input.pageId)
    return store.moveFacet(input)
  })

  handle(IPC.pagesUpdateContent, (payload, event) => {
    const input = parse(updateContentSchema, payload)
    requirePageOwner(event, store.getFacet(input.facetId).pageId)
    return store.updateContent(input.facetId, input.content)
  })

  handle(IPC.pagesRename, (payload, event) => {
    const input = parse(renamePageSchema, payload)
    requirePageOwner(event, input.pageId)
    const result = store.renamePage(input.pageId, input.name)
    const managed = requireManaged(event)
    if (managed.page) managed.window.setTitle(`${result.name} · PageMesh`)
    return result
  })

  handle(IPC.pagesSetSummary, (payload) => {
    const input = parse(setSummarySchema, payload)
    return store.setSummary(input.pageId, input.summary)
  })

  handle(IPC.pagesMerge, (payload) => {
    const input = parse(mergePagesSchema, payload)
    requirePagesInNotebook([input.survivorId, input.absorberId])
    return store.mergePages(input)
  })

  handle(IPC.pagesUnmerge, (payload) => {
    const id = parse(z.string().min(1), payload)
    requirePagesInNotebook([store.getMergeSurvivor(id) ?? id])
    return store.unmergePage(id)
  })

  handle(IPC.pagesCreateUrl, (payload) => {
    const input = parse(createUrlPageSchema, payload) as CreateUrlPageInput
    return store.createUrlPage(input)
  })

  handle(IPC.pagesCreateWeb, (payload) => {
    const input = parse(createWebPageSchema, payload) as CreateWebPageInput
    return store.createWebPage(input)
  })

  handle(IPC.webSetMode, (payload, event) => {
    const input = parse(z.object({ facetId: z.string().min(1), mode: z.enum(['live', 'browser']) }), payload)
    requirePageOwner(event, store.getFacet(input.facetId).pageId)
    return store.setWebMode(input)
  })

  handle(IPC.webActivate, (payload, event) => {
    const input = parse(webActivateSchema, payload) as WebActivateInput
    requirePageOwner(event, input.pageId)
    return requireManaged(event).web.activate(input)
  })

  handle(IPC.webDeactivate, (payload, event) => {
    const facetId = parse(z.string().min(1), payload)
    return requireManaged(event).web.deactivate(facetId)
  })

  handle(IPC.webSetObscured, (payload, event) => {
    const { web, browser } = requireManaged(event)
    const obscured = parse(z.boolean(), payload)
    web.setObscured(obscured)
    browser.setObscured(obscured)
    return undefined
  })

  handle(IPC.webExcerpt, (payload, event) => {
    const facetId = parse(z.string().min(1), payload)
    return requireManaged(event).web.excerpt(facetId)
  })

  handle(IPC.webScreenshot, (payload, event) => {
    const facetId = parse(idSchema, payload)
    const facet = store.getFacet(facetId)
    requirePageOwner(event, facet.pageId)
    const { web, browser } = requireManaged(event)
    if (facet.web?.state === 'archived') throw new AppError('WEB_INACTIVE', '请先在窗格中打开网页，再截图。')
    if (facet.web?.mode === 'browser') return browser.screenshot(facetId)
    if (facet.web?.mode === 'live') return web.screenshot(facetId)
    throw new AppError('WEB_INACTIVE', '请先在窗格中打开网页，再截图。')
  })

  handle(IPC.webArchive, (payload, event) => {
    const facetId = parse(z.string().min(1), payload)
    return requireManaged(event).web.archive(facetId)
  })

  handle(IPC.browserList, (_payload, event) => requireManaged(event).browser.list())
  handle(IPC.browserActivate, (payload, event) => {
    const input = parse(browserActivateSchema, payload)
    requirePageOwner(event, input.pageId)
    const { browser } = requireManaged(event)
    return browser.activate(input, claimBrowser(browser))
  })
  handle(IPC.browserResize, (payload, event) => {
    const input = parse(browserActivateSchema, payload)
    requirePageOwner(event, input.pageId)
    return requireManaged(event).browser.resize(input)
  })
  handle(IPC.browserHide, (payload, event) => requireManaged(event).browser.hide(parse(z.string().min(1), payload)))
  handle(IPC.browserDetach, (payload, event) => requireManaged(event).browser.detach(parse(z.string().min(1).optional(), payload)))

  handle(IPC.shellOpenExternal, async (payload) => {
    const url = parse(z.string().min(1).max(4096), payload)
    if (!isHttpUrl(url)) throw new AppError('INVALID_URL', '只支持 http(s) 链接')
    await openExternalUrl(url)
    return undefined
  })

  handle(IPC.vaultStatus, () => vault.status())

  handle(IPC.vaultList, () => vault.list())

  handle(IPC.vaultSave, (payload) => {
    const input = parse(credentialSchema, payload)
    return vault.save(input)
  })

  handle(IPC.vaultRemove, (payload) => {
    vault.remove(parse(z.string().min(1), payload))
    return undefined
  })

  handle(IPC.vaultCopy, async (payload) => {
    const input = parse(credentialCopySchema, payload)
    await vault.copy(input.id, input.field)
    return undefined
  })

  handle(IPC.vaultFill, (payload, event) => {
    const input = parse(credentialFillSchema, payload)
    return vault.fill(requireManaged(event).web, input)
  })

  handle(IPC.relationsList, (payload) => {
    const pageId = parse(z.string().min(1), payload)
    return store.listRelations(pageId)
  })

  handle(IPC.relationsCreate, (payload) => {
    const input = parse(createRelationSchema, payload)
    return store.createRelation(input)
  })

  handle(IPC.relationsRemove, (payload) => {
    const relationId = parse(z.string().min(1), payload)
    store.removeRelation(relationId)
    return undefined
  })

  const readingFacet = (sender: IpcMainInvokeEvent, facetId: string) => {
    const facet = store.getFacet(facetId)
    requirePageOwner(sender, facet.pageId)
    return facet
  }

  handle(IPC.readingGet, (payload, event) => {
    const facetId = parse(idSchema, payload)
    readingFacet(event, facetId)
    return localStore.getReading(work!.identity, facetId)?.position ?? null
  })
  handle(IPC.readingSave, (payload, event) => {
    const { facetId, position, observedAt } = parse(z.object({
      facetId: idSchema, position: readingPosition, observedAt: z.number().nonnegative()
    }), payload)
    const facet = readingFacet(event, facetId)
    const asset = facet.asset ?? facet.web?.archive
    const matchesFormat = position.kind === 'paged'
      ? ['pdf', 'docx', 'pptx'].includes(facet.format) || Boolean(facet.web?.archive)
      : facet.format === position.kind
    if (!matchesFormat || ('assetId' in position && asset?.id !== position.assetId)) return
    if (observedAt > Date.now() + 1000) return
    localStore.saveReading(work!.identity, facetId, { position, observedAt })
  })

  handle(IPC.marksList, (payload, event) => {
    const facetId = parse(idSchema, payload)
    readingFacet(event, facetId)
    return store.listTextMarks(facetId)
  })
  handle(IPC.marksChange, (payload, event) => {
    const { facetId, selector, removeId } = parse(z.object({
      facetId: idSchema, selector: textSelectorSchema, removeId: idSchema.optional()
    }), payload)
    const facet = readingFacet(event, facetId)
    const textDocument = ['pdf', 'docx', 'pptx'].includes(facet.format) || Boolean(facet.web?.archive)
    if (!selector.quote.trim() || (facet.format === 'markdown' ? selector.offset === undefined : !textDocument || !selector.segments?.length)) {
      throw new AppError('MARK_SELECTION', '无法定位此选区。请重新选择文字。')
    }
    const result = store.changeTextMarks(facetId, selector, removeId)
    for (const target of notebookWindows()) {
      if (target.webContents.id !== event.sender.id) target.webContents.send(IPC.marksChanged, facetId)
    }
    return result
  })
  handle(IPC.marksStyle, () => localStore.getMarkStyle())
  handle(IPC.marksSetStyle, (payload) => {
    const result = localStore.saveMarkStyle(parse(markStyle, payload))
    for (const target of electron.BrowserWindow.getAllWindows()) target.webContents.send(IPC.marksChanged, null)
    return result
  })

  const annotationVersion = z.object({ facetId: idSchema, excerptId: idSchema, expectedRevision: z.number().int().optional() })
  handle(IPC.excerptsCanUndo, (payload, event) => {
    const { facetId, excerptId } = parse(annotationVersion, payload)
    readingFacet(event, facetId)
    return store.canUndoAnnotation(excerptId)
  })
  handle(IPC.excerptsUndoRegeneration, async (payload, event) => {
    const { facetId, excerptId, expectedRevision } = parse(annotationVersion, payload)
    readingFacet(event, facetId)
    const { target } = store.annotationSource(excerptId, facetId)
    await saveAnnotationTarget(target.pageId, target.facetId)
    return store.undoAnnotation(excerptId, facetId, (id) => {
      if (!annotationWindow(id)) throw new AppError('PAGE_WINDOW', '请在页面所在窗口中操作')
    }, expectedRevision)
  })

  handle(IPC.excerptsList, (payload) => store.listExcerptMarks(parse(idSchema, payload)))
  const backgroundSchema = z.object({
    color: z.string().regex(/^(#[a-f0-9]{6})?$/i),
    opacity: z.number().min(0).max(1), removeImage: z.boolean().optional()
  })
  handle(IPC.backgroundGet, () => localStore.getBackground())
  handle(IPC.backgroundPick, async (payload, event) => {
    const input = parse(backgroundSchema, payload)
    const result = await dialog.showOpenDialog(requireManaged(event).window, {
      title: localized(event, 'Choose Workspace Background', '选择工作区背景图片'), properties: ['openFile'],
      filters: [{ name: localized(event, 'Images', '图片'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'] }]
    })
    const path = result.filePaths[0]
    if (result.canceled || !path) return null
    const image = await importBackgroundImage(app.getPath('userData'), path)
    return localStore.setBackground(input, image)
  })
  handle(IPC.backgroundSave, (payload) => localStore.setBackground(parse(backgroundSchema, payload)))

  handle(IPC.excerptsCreate, async (payload) => {
    const input = parse(excerptSchema, payload) as CreateExcerptInput
    const snapshot = input.snapshotDataUrl
      ? work!.saveDataUrl(input.snapshotDataUrl, `摘录 ${Date.now()}`)
      : undefined
    return store.createExcerpt(input, snapshot)
  })

  handle(IPC.assetsRelink, () => {
    throw new AppError('PAGEM_ASSET_EMBEDDED', '工作文件中的附件已内嵌。')
  })

  let importController: AbortController | undefined
  handle(IPC.filesCancelImport, () => { importController?.abort() })
  async function importIntoWork(notebookId: string, paths: string[], sender: Electron.WebContents) {
    if (importController) throw new AppError('PAGEM_BUSY', '请等待当前导入完成。')
    const controller = new AbortController()
    importController = controller
    const abort = (): void => controller.abort()
    sender.once('destroyed', abort)
    try {
      let last = 0
      return await importPaths(store, notebookId, paths, {
        work: work!, signal: controller.signal, progress: (progress: ImportProgress) => {
          if (sender.isDestroyed()) return
          const now = Date.now()
          if (progress.bytes === 0 || progress.bytes === progress.total || now - last >= 100) {
            sender.send(IPC.filesImportProgress, progress)
            last = now
          }
        }
      })
    } finally {
      sender.removeListener('destroyed', abort)
      importController = undefined
    }
  }

  handle(IPC.filesPick, async (payload, event) => {
    const notebookId = parse(z.string().min(1), payload)
    const win = requireManaged(event).window
    const options: Electron.OpenDialogOptions = {
      title: localized(event, 'Import Files', '导入文件'),
      buttonLabel: localized(event, 'Import', '导入'),
      properties: ['openFile', 'multiSelections'],
      filters: IMPORT_FILTERS.map((filter) => ({
        ...filter, name: localized(event, englishFilters[filter.name] ?? filter.name, filter.name)
      }))
    }
    const result = await dialog.showOpenDialog(win, options)
    if (result.canceled || result.filePaths.length === 0) return { pages: [], errors: [] }
    return importIntoWork(notebookId, result.filePaths, event.sender)
  })

  handle(IPC.filesImport, (payload, event) => {
    const input = parse(importFilesSchema, payload) as ImportFilesInput
    return importIntoWork(input.notebookId, input.paths, event.sender)
  })

  handle(IPC.filesExport, async (payload, event) => {
    const facetId = parse(idSchema, payload)
    const facet = store.getFacet(facetId)
    requirePageOwner(event, facet.pageId)
    const { window } = requireManaged(event)
    const page = store.getPage(facet.pageId)
    const suffix = localized(event, ' - Exported', ' - 导出')
    const spec = exportFileSpec(facet, page.name, suffix)
    const title = localized(event, 'Export Current File', '导出当前文件')
    const choice = await dialog.showSaveDialog(window, {
      title, defaultPath: spec.filename,
      filters: [{ name: spec.extension.toUpperCase(), extensions: [spec.extension] }]
    })
    if (choice.canceled || !choice.filePath) return false
    const notes = facet.format === 'docx' ? store.listExcerptMarks(facetId).map((mark) => mark.facetId) : []
    await Promise.all(notebookWindows().map((target) => requestSave(target, [facetId, ...notes])))
    ai.requireIdle(notes)
    requirePageOwner(event, facet.pageId)
    await exportCurrentFile(store, app.getPath('userData'), facetId, choice.filePath, {
      suffix, appendix: localized(event, 'PageMesh Annotations', 'PageMesh 注释'),
      excerpt: (page) => page === undefined ? localized(event, 'Excerpt', '摘录') :
        localized(event, 'Excerpt · Page ' + page, '摘录 · 第 ' + page + ' 页')
    }, work)
    return true
  })
  handle(IPC.filesOpen, async (payload) => {
    const assetId = parse(z.string().min(1), payload)
    const asset = store.getAsset(assetId)
    const format = detectImportFormat(asset.name)
    if (!work || !format || format.text || format.mime !== asset.mime) throw new AppError('INVALID_ASSET', '该附件不支持使用系统应用打开。')
    const directory = await mkdtemp(join(app.getPath('temp'), 'PageMesh-attachment-'))
    try {
      const path = join(directory, 'PageMesh.' + format.ext)
      await writeEmbeddedAsset(work, asset, path)
      const error = await shell.openPath(path)
      if (error) throw new AppError('OPEN_FAILED', error)
    } catch (error) {
      await rm(directory, { recursive: true, force: true }).catch(console.error)
      throw error
    }
  })

  handle(IPC.graphGet, (payload) => {
    const notebookId = parse(z.string().min(1), payload)
    return store.listGraph(notebookId)
  })

  handle(IPC.historyUndo, (payload) => {
    const notebookId = parse(z.string().min(1), payload)
    return store.undoLast(notebookId, requirePagesInNotebook)
  })

  handle(IPC.layoutSave, (payload) => {
    const input = parse(saveLayoutSchema, payload)
    store.saveLayout(input.notebookId, input.layout as LayoutDoc)
    return undefined
  })

  handle(IPC.windowGetUiPreferences, () => getUiPreferences())
  handle(IPC.windowSetUiPreferences, (payload) => setUiPreferences(parse(z.strictObject({
    language: z.enum(['en', 'zh-CN']).optional(),
    theme: z.enum(['light', 'dark']).optional(),
    tourSeen: z.boolean().optional()
  }), payload)))
  handle(IPC.windowSetLanguage, (payload, event) => {
    const language = parse(z.enum(['en', 'zh-CN']), payload)
    if (language === 'zh-CN') chineseWindows.add(event.sender)
    else chineseWindows.delete(event.sender)
  })
  handle(IPC.windowPageContext, (_payload, event) => requireManaged(event).page ?? null)
  handle(IPC.windowDetachedPages, () => getDetachedPages())
  handle(IPC.windowOpenPage, (payload) => openPageWindow(parse(z.object({ pageId: idSchema, facetId: idSchema }), payload)))
  handle(IPC.windowFinishClose, (payload, event) => requireManaged(event).finishClose(parse(z.boolean(), payload)))
  handle(IPC.windowGetState, (_payload, event) => describeWindow(requireManaged(event).window))
  handle(IPC.windowCommand, (payload, event) => {
    const command = parse(z.enum(WINDOW_COMMANDS), payload)
    const { window } = requireManaged(event)
    const contents = window.webContents
    switch (command) {
      case 'minimize':
        window.minimize()
        break
      case 'maximize':
        if (window.isFullScreen()) window.setFullScreen(false)
        else if (window.isMaximized()) window.unmaximize()
        else window.maximize()
        break
      case 'fullscreen':
        window.setFullScreen(!window.isFullScreen())
        break
      case 'close':
        window.close()
        break
      case 'zoomReset':
        contents.setZoomLevel(0)
        break
      case 'zoomIn':
        contents.setZoomLevel(Math.min(3, contents.getZoomLevel() + 1))
        break
      case 'zoomOut':
        contents.setZoomLevel(Math.max(-3, contents.getZoomLevel() - 1))
        break
      default:
        contents[command]()
    }
  })

  handle(IPC.windowSetMode, (payload, event) => {
    const mode = parse(windowModeSchema, payload) as WindowMode
    const { window: win, page } = requireManaged(event)
    if (page) return undefined
    if (mode === 'notebook') {
      win.maximize()
    } else {
      const resize = (): void => {
        if (win.isDestroyed()) return
        if (win.isMaximized()) win.unmaximize()
        win.setSize(960, 640)
        win.center()
      }
      if (win.isFullScreen()) {
        win.once('leave-full-screen', resize)
        win.setFullScreen(false)
      } else {
        resize()
      }
    }
    return undefined
  })
}
