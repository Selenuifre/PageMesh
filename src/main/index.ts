import * as electron from 'electron'
import type { BrowserWindow as ElectronBrowserWindow } from 'electron'
import { mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { IPC, type PageWindowContext, type PageWindowTarget, type UiPreferences } from '../shared/api'
import { openDatabase, migrate, type Db } from './db'
import { describeWindow, registerIpc } from './ipc'
import { handleAssetProtocol, registerAssetPrivileges } from './protocol'
import { WebController } from './webviews'
import { BrowserController } from './browser'
import { AppError, Store } from './store'
import { Vault } from './vault'
import { AiService } from './ai'
import { openExternalUrl } from './external'
import { createWorkFile, identifyWorkFile, packageFileArgument, WorkFile } from './work-file'
import { ASSET_SCHEME } from '../shared/assets'
import { emptyLayout } from '../shared/layout'
import { setPanePage } from '../shared/openRules'
import type { NotebookOpen, NotebookSummary } from '../shared/types'
import windowIcon from '../../build/icon.png?asset'

const { app, BrowserWindow, Menu, screen, session } = electron

const currentDir = dirname(fileURLToPath(import.meta.url))

app.setName('PageMesh')
registerAssetPrivileges()

// Chromium 在 ready 之前就会使用 userData（GPU cache / crashpad / 单实例锁）。
// 某些 Windows 环境对 %APPDATA% 的写入受限；开发时默认使用工作区内的 .appdata，
// 打包后使用 %LOCALAPPDATA%\PageMesh，也可以通过 PAGEMESH_USER_DATA 显式覆盖。
function resolveDataDir(): string {
  const override = process.env.PAGEMESH_USER_DATA?.trim()
  if (override) return override
  if (!app.isPackaged) return join(process.cwd(), '.appdata')
  return join(process.env.LOCALAPPDATA ?? app.getPath('appData'), 'PageMesh')
}

try {
  const dataDir = resolveDataDir()
  app.setPath('userData', dataDir)
  app.setPath('sessionData', dataDir)
  mkdirSync(dataDir, { recursive: true })
} catch (error) {
  console.error('[main] failed to prepare userData directory', error)
}

let mainWindow: ElectronBrowserWindow | null = null
let database: Db | null = null
let store: Store | null = null
let localAi: AiService | null = null
let vault: Vault | null = null
let hostedBrowser: BrowserController | undefined
let lastShellError = ''

interface DocumentSession {
  key: string
  work: WorkFile
  session: Electron.Session
  ai: AiService
  startAtOverview: boolean
  closing?: Promise<void>
}

interface ManagedWindow {
  window: ElectronBrowserWindow
  page?: PageWindowContext
  document?: DocumentSession
  web: WebController
  browser: BrowserController
  finishClose: (ready: boolean) => Promise<boolean>
}

const windows = new Map<number, ManagedWindow>()
const detached = new Map<string, ManagedWindow>()

function detachedIds(document: DocumentSession): string[] {
  return [...detached.values()].filter((entry) => entry.document === document).map((entry) => entry.page!.pageId)
}

function publishDetached(document: DocumentSession): void {
  const ids = detachedIds(document)
  for (const entry of windows.values()) {
    if (entry.document === document && !entry.window.isDestroyed()) entry.window.webContents.send(IPC.windowDetachedPages, ids)
  }
}

function getWindow(): ElectronBrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

function initStore(): Store {
  const userData = app.getPath('userData')
  mkdirSync(userData, { recursive: true })
  const db = openDatabase({ file: join(userData, 'pagemesh.db') })
  migrate(db)
  database = db
  store = new Store(db)
  return store
}

function createWindow(document?: DocumentSession, page?: PageWindowContext, title = 'PageMesh'): ManagedWindow {
  const window = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: page ? 540 : 900,
    minHeight: page ? 380 : 600,
    show: false,
    backgroundColor: '#ececee',
    icon: windowIcon,
    title,
    frame: false,
    webPreferences: {
      preload: join(currentDir, '../preload/index.cjs'),
      session: document?.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  if (!document) mainWindow = window
  const contents = window.webContents
  const owner = contents.id
  const currentWindow = (): ElectronBrowserWindow | null => window.isDestroyed() ? null : window
  const scopedStore = document?.work.store ?? store!
  const ai = document?.ai ?? localAi!
  const web = new WebController({ store: scopedStore, getWindow: currentWindow, userData: app.getPath('userData'), work: document?.work })
  const browser = new BrowserController(scopedStore, currentWindow)
  const refreshBrowser = (): void => browser.refreshWindowState()
  const resizeBrowser = (): void => browser.refreshWindowState(false)
  window.on('focus', refreshBrowser)
  window.on('blur', refreshBrowser)
  window.on('minimize', refreshBrowser)
  window.on('restore', refreshBrowser)
  window.on('show', refreshBrowser)
  window.on('hide', refreshBrowser)
  window.on('move', resizeBrowser)
  screen.on('display-metrics-changed', resizeBrowser)
  let closeState: 'idle' | 'requested' | 'disposing' | 'closing' = 'idle'
  let closeTimer: NodeJS.Timeout | undefined
  let loadComplete = false
  const finishClose = async (ready: boolean): Promise<boolean> => {
    if (closeState !== 'requested') return false
    clearTimeout(closeTimer)
    if (!ready) {
      closeState = 'idle'
      return false
    }
    if (document?.work.busy) {
      closeState = 'idle'
      throw new AppError('PAGEM_BUSY', '请等待附件导入或保存副本完成。')
    }
    closeState = 'disposing'
    try {
      await browser.dispose()
    } catch (error) {
      closeState = 'idle'
      throw error
    }
    closeState = 'closing'
    ai?.cancelOwner(owner)
    web.destroyAll()
    currentWindow()?.close()
    return true
  }
  const managed = { window, page, document, web, browser, finishClose }
  windows.set(owner, managed)
  if (document) window.on('page-title-updated', (event) => event.preventDefault())
  if (page) {
    detached.set(document!.key + ':' + page.pageId, managed)
    publishDetached(document!)
  }

  const sendWindowState = (): void => {
    if (!window.webContents.isDestroyed()) window.webContents.send(IPC.windowState, describeWindow(window))
  }
  window.on('maximize', sendWindowState)
  window.on('unmaximize', sendWindowState)
  window.on('enter-full-screen', sendWindowState)
  window.on('leave-full-screen', sendWindowState)

  window.once('ready-to-show', () => window.show())
  window.on('close', (event) => {
    if (closeState === 'closing') return
    event.preventDefault()
    if (closeState !== 'idle') return
    browser.cancelOpening()
    closeState = 'requested'
    if (loadComplete && !contents.isCrashed()) {
      contents.send(IPC.windowCloseRequest)
      closeTimer = setTimeout(() => { closeState = 'idle' }, 10_000)
    } else void finishClose(true).catch(console.error)
  })

  window.on('closed', () => {
    screen.off('display-metrics-changed', resizeBrowser)
    clearTimeout(closeTimer)
    windows.delete(owner)
    if (mainWindow === window) mainWindow = null
    const detachedKey = page && (document!.key + ':' + page.pageId)
    if (detachedKey && detached.get(detachedKey) === managed) {
      detached.delete(detachedKey)
      publishDetached(document!)
    }
    ai.cancelOwner(owner)
    web.destroyAll()
    if (hostedBrowser === browser) hostedBrowser = undefined
    if (closeState !== 'closing') void browser.dispose().catch(console.error)
    if (document && ![...windows.values()].some((entry) => entry.document === document)) {
      document.closing = closeDocument(document)
    }
  })
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) ai?.cancelOwner(owner)
  })
  contents.on('render-process-gone', () => {
    ai?.cancelOwner(owner)
    void finishClose(true).catch(console.error)
  })

  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void openExternalUrl(url).catch((error) => console.error('[shell] open external failed', error))
    }
    return { action: 'deny' }
  })

  registerIpc({
    contents, store: scopedStore, localStore: store!, work: document?.work, vault: vault!, ai,
    getManagedWindow: (id) => id === owner ? windows.get(id) : undefined,
    getDetachedPages: () => document ? detachedIds(document) : [],
    notebookWindows: () => [...windows.values()]
      .filter((entry) => entry.document === document && !entry.window.isDestroyed())
      .map(({ window }) => window),
    loadDocument: () => document ? loadDocument(document, page) : null,
    annotationWindow: (pageId) => {
      const candidates = [...windows.values()].filter((entry) => entry.document === document && !entry.window.isDestroyed())
      return (candidates.find((entry) => entry.page?.pageId === pageId) ?? candidates.find((entry) => !entry.page))?.window
    },
    openDocument: async (pathOrId, recent) => {
      const path = recent ? recentEntries().find(({ id }) => id === pathOrId)?.path : pathOrId
      if (!path) throw new AppError('PAGEM_MISSING', '找不到笔记文件。')
      await openDocument(path)
    },
    createDocument: async (path, name, sample) => {
      await createWorkFile(path, name, sample)
      await openDocument(path, true)
    },
    refreshRecent: () => {
      if (document) {
        remember(document)
        const title = document.work.store.listNotebooks()[0]?.name
        const root = [...windows.values()].find((entry) => entry.document === document && !entry.page)
        if (title) root?.window.setTitle(title + ' · PageMesh')
      }
    },
    listRecent: () => recentEntries().map(({ notebook, id }) => ({ ...notebook, id })),
    forgetRecent: (id) => writeRecent(recentEntries().filter((entry) => entry.id !== id)),
    showLibrary: () => { focusWindow(getWindow() ?? createWindow().window) },
    openPageWindow: (target) => {
      if (document) openPageWindow(document, target)
    },
    getUiPreferences,
    setUiPreferences,
    claimBrowser: (next) => {
      const previous = hostedBrowser !== next ? hostedBrowser?.release() : undefined
      hostedBrowser = next
      return previous
    },
    onNotebookChanged: (sender, localSettings) => {
      for (const [id, entry] of windows) {
        if (entry.document && (localSettings || entry.document === document) && id !== sender && !entry.window.isDestroyed()) {
          entry.window.webContents.send(IPC.windowNotebookChanged)
        }
      }
    }
  })
  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  const loading = rendererUrl
    ? window.loadURL(rendererUrl)
    : window.loadFile(join(currentDir, '../renderer/index.html'))
  void loading.then(() => {
    loadComplete = true
    if (!document && lastShellError) notifyShellError()
  }).catch((error) => {
    console.error('[main] failed to load renderer', error)
    currentWindow()?.destroy()
  })
  return managed
}

function openPageWindow(document: DocumentSession, { pageId, facetId }: PageWindowTarget): void {
  const existing = detached.get(document.key + ':' + pageId)
  if (existing) {
    if (existing.window.isMinimized()) existing.window.restore()
    existing.window.show()
    existing.window.focus()
    return
  }
  const page = document.work.store.getPage(pageId)
  if (!page.facets.some(({ id }) => id === facetId)) throw new AppError('INVALID_PAGE', '页面内容已变更')
  if (page.facets.some((facet) => facet.format === 'chat' && document.ai.chat(facet.id).requestId)) {
    throw new AppError('AI_BUSY', '请等待 AI 回复完成后再弹出窗口')
  }
  createWindow(document, { pageId, facetId, notebookId: page.notebookId }, `${page.name} · PageMesh`)
}

interface RecentEntry {
  id: string
  path: string
  notebook: NotebookSummary
}

function localSetting(key: string): string | undefined {
  return database?.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value as string | undefined
}

function writeLocalSetting(key: string, value: unknown): void {
  database!.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, JSON.stringify(value))
}

function getUiPreferences(): UiPreferences | null {
  const raw = localSetting('work.ui')
  if (!raw) return null
  try {
    return JSON.parse(raw) as UiPreferences
  } catch {
    return null
  }
}

function setUiPreferences(patch: Partial<UiPreferences>): void {
  const current = getUiPreferences()
  const prefs = { language: 'en', theme: 'light', tourSeen: false, ...current, ...patch } satisfies UiPreferences
  if (current && current.language === prefs.language && current.theme === prefs.theme && current.tourSeen === prefs.tourSeen) return
  writeLocalSetting('work.ui', prefs)
  for (const { window } of windows.values()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.windowUiPreferences, prefs)
  }
}

function recentEntries(): RecentEntry[] {
  const raw = localSetting('work.recent')
  if (!raw) return []
  try {
    const list: unknown = JSON.parse(raw)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function writeRecent(list: RecentEntry[]): void {
  writeLocalSetting('work.recent', list.slice(0, 50))
  getWindow()?.webContents.send(IPC.notebooksRecentChanged)
}

function remember(document: DocumentSession): void {
  const notebook = document.work.store.listNotebooks()[0]
  if (!notebook) return
  const entry = { id: document.key, path: document.work.path, notebook }
  writeRecent([entry, ...recentEntries().filter(({ id, path }) => id !== entry.id && path !== entry.path)])
}

const documents = new Map<string, DocumentSession>()
const opening = new Map<string, Promise<void>>()

function focusWindow(window: ElectronBrowserWindow): void {
  if (window.isMinimized()) window.restore()
  if (!window.webContents.isLoading()) window.show()
  window.focus()
}

function loadDocument(document: DocumentSession, page?: PageWindowContext): NotebookOpen {
  const data = document.work.openNotebook()
  if (document.startAtOverview && !page) {
    document.startAtOverview = false
    const layout = emptyLayout()
    const overview = data.pages.find(({ id }) => id === data.overviewPageId)
    data.layout = overview ? setPanePage(layout, layout.panes[0]!.id, overview.id, overview.facetId, 'fill') : layout
  }
  return data
}

async function closeDocument(document: DocumentSession): Promise<void> {
  try {
    await document.ai.waitForIdle()
    while (document.work.busy) await wait(30)
    document.ai.dispose()
    document.session.protocol.unhandle(ASSET_SCHEME)
    await document.work.close()
  } finally {
    documents.delete(document.key)
  }
}

async function openDocument(path: string, created = false): Promise<void> {
  const file = identifyWorkFile(path)
  const pending = opening.get(file.key)
  if (pending) return pending
  const task = (async () => {
    let document = documents.get(file.key)
    if (document?.closing) {
      await document.closing
      document = undefined
    }
    if (document) {
      const root = [...windows.values()].find((entry) => entry.document === document && !entry.page)
      if (root) {
        focusWindow(root.window)
        return
      }
      document.startAtOverview = true
    } else {
      const work = WorkFile.open(file.path, new URL('./work-io.cjs', import.meta.url))
      let scoped: Electron.Session | undefined
      try {
        const ai = new AiService(work.connection, work.store, app.getPath('userData'), database!, work)
        ai.recover()
        scoped = session.fromPartition('work-' + randomUUID())
        handleAssetProtocol(store!, scoped.protocol, work)
        const startAtOverview = !created && !recentEntries().some((item) => item.id === file.key)
        document = { key: file.key, work, ai, session: scoped, startAtOverview }
        documents.set(file.key, document)
        void work.maintain().catch((error) => console.error('[pagem] staging cleanup failed', error))
      } catch (error) {
        scoped?.protocol.unhandle(ASSET_SCHEME)
        await work.close()
        throw error
      }
    }
    try {
      const title = document.work.store.listNotebooks()[0]!.name
      document.work.openNotebook()
      remember(document)
      createWindow(document, undefined, title + ' · PageMesh')
    } catch (error) {
      if (![...windows.values()].some((entry) => entry.document === document)) await closeDocument(document)
      throw error
    }
  })()
  opening.set(file.key, task)
  try {
    await task
  } finally {
    opening.delete(file.key)
  }
}

function notifyShellError(): void {
  const win = getWindow()
  if (!win || win.webContents.isLoading() || !lastShellError) return
  const message = lastShellError
  lastShellError = ''
  void electron.dialog.showMessageBox(win, {
    type: 'error', title: 'PageMesh', message: getUiPreferences()?.language === 'zh-CN' ? '无法打开笔记本' : 'Could not open notebook',
    detail: message
  })
}

const shellQueue: string[] = []
let draining = false
async function drainShellQueue(): Promise<void> {
  if (draining || !store) return
  draining = true
  try {
    for (let file = shellQueue.shift(); file; file = shellQueue.shift()) {
      try {
        await openDocument(file)
      } catch (error) {
        lastShellError = error instanceof Error ? error.message : String(error)
        focusWindow(getWindow() ?? createWindow().window)
        notifyShellError()
      }
    }
  } finally {
    draining = false
  }
}

function queueFile(argv: string[], cwd: string): boolean {
  const file = packageFileArgument(argv, cwd)
  if (!file) return false
  shellQueue.push(file)
  void drainShellQueue()
  return true
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()
else {
  queueFile(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd())
  app.on('second-instance', (_event, argv, cwd) => {
    if (!queueFile(argv.slice(app.isPackaged ? 1 : 2), cwd) && app.isReady() && store) {
      focusWindow(getWindow() ?? createWindow().window)
    }
  })
  app.whenReady().then(async () => {
    const initialized = initStore()
    vault = new Vault(initialized)
    localAi = new AiService(database!, initialized, app.getPath('userData'))
    handleAssetProtocol(initialized)
    Menu.setApplicationMenu(null)
    if (!shellQueue.length) createWindow()
    else await drainShellQueue()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  }).catch((error) => {
    console.error('[main] startup failed', error)
    electron.dialog.showErrorBox('PageMesh', String(error))
    app.quit()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      void Promise.allSettled([...documents.values()].flatMap(({ closing }) => closing ? [closing] : [])).then(() => {
        if (!windows.size && !opening.size) app.quit()
      })
    }
  })

  app.on('will-quit', () => {
    database?.close()
    database = null
    store = null
    localAi = null
  })
}
