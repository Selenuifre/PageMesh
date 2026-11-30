import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC, type PageMeshApi } from '../shared/api'
import type { AiStreamEvent } from '../shared/ai'

const aiListeners = new Set<(message: AiStreamEvent) => void>()
ipcRenderer.on(IPC.aiStream, (event) => {
  const port = event.ports[0]
  if (!port) return
  port.onmessage = ({ data }: { data: AiStreamEvent }) => {
    for (const listener of aiListeners) listener(data)
    if (data.type === 'settled') port.close()
  }
})

function invoke<T>(channel: string, payload?: unknown): Promise<T> {
  return ipcRenderer.invoke(channel, payload) as Promise<T>
}

function listen<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, value: T): void => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: PageMeshApi = {
  app: {
    info: () => invoke(IPC.appInfo)
  },
  notebooks: {
    list: () => invoke(IPC.notebooksList),
    current: () => invoke(IPC.notebooksCurrent),
    openRecent: (id) => invoke(IPC.notebooksOpenRecent, id),
    openFile: () => invoke(IPC.notebooksOpenFile),
    showLibrary: () => invoke(IPC.notebooksShowLibrary),
    forget: (id) => invoke(IPC.notebooksForget, id),
    rename: (name) => invoke(IPC.notebooksRename, name),
    saveCopy: () => invoke(IPC.notebooksSaveCopy),
    onRecentChanged: (callback) => listen(IPC.notebooksRecentChanged, callback),
    onCopyProgress: (callback) => listen(IPC.notebooksCopyProgress, callback),
    cancelCopy: () => invoke(IPC.notebooksCancelCopy),
    onPackageFlush: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, request: Parameters<typeof callback>[0]): void => callback(request)
      ipcRenderer.on(IPC.notebooksPackageFlush, listener)
      return () => ipcRenderer.removeListener(IPC.notebooksPackageFlush, listener)
    },
    finishPackageFlush: (token, saved) => invoke(IPC.notebooksPackageFlushed, { token, saved }),
    create: (input) => invoke(IPC.notebooksCreate, input),
    createSample: (language) => invoke(IPC.notebooksCreateSample, language)
  },
  pages: {
    list: (notebookId) => invoke(IPC.pagesList, notebookId),
    listDeleted: (id) => invoke(IPC.pagesListDeleted, id),
    delete: (id) => invoke(IPC.pagesDelete, id),
    restore: (id) => invoke(IPC.pagesRestore, id),
    changeFormat: (input) => invoke(IPC.pagesChangeFormat, input),
    listMerged: (notebookId) => invoke(IPC.pagesListMerged, notebookId),
    create: (input) => invoke(IPC.pagesCreate, input),
    get: (id) => invoke(IPC.pagesGet, id),
    facet: (facetId) => invoke(IPC.pagesFacet, facetId),
    moveFacet: (input) => invoke(IPC.pagesMoveFacet, input),
    updateContent: (input) => invoke(IPC.pagesUpdateContent, input),
    rename: (input) => invoke(IPC.pagesRename, input),
    setSummary: (input) => invoke(IPC.pagesSetSummary, input),
    merge: (input) => invoke(IPC.pagesMerge, input),
    unmerge: (pageId) => invoke(IPC.pagesUnmerge, pageId),
    createUrl: (input) => invoke(IPC.pagesCreateUrl, input),
    createWeb: (input) => invoke(IPC.pagesCreateWeb, input)
  },
  relations: {
    list: (pageId) => invoke(IPC.relationsList, pageId),
    create: (input) => invoke(IPC.relationsCreate, input),
    remove: (relationId) => invoke(IPC.relationsRemove, relationId)
  },
  backgrounds: {
    get: () => invoke(IPC.backgroundGet),
    pick: (input) => invoke(IPC.backgroundPick, input),
    save: (input) => invoke(IPC.backgroundSave, input)
  },
  reading: {
    get: (id) => invoke(IPC.readingGet, id),
    save: (input) => invoke(IPC.readingSave, input)
  },
  marks: {
    list: (id) => invoke(IPC.marksList, id),
    change: (input) => invoke(IPC.marksChange, input),
    style: () => invoke(IPC.marksStyle),
    setStyle: (input) => invoke(IPC.marksSetStyle, input),
    onChange: (callback) => listen(IPC.marksChanged, callback)
  },
  excerpts: {
    canUndo: (input) => invoke(IPC.excerptsCanUndo, input),
    undoRegeneration: (input) => invoke(IPC.excerptsUndoRegeneration, input),
    list: (id) => invoke(IPC.excerptsList, id),
    create: (input) => invoke(IPC.excerptsCreate, input)
  },
  assets: {
    relink: (assetId) => invoke(IPC.assetsRelink, assetId)
  },
  web: {
    setMode: (input) => invoke(IPC.webSetMode, input),
    activate: (input) => invoke(IPC.webActivate, input),
    deactivate: (facetId) => invoke(IPC.webDeactivate, facetId),
    setObscured: (obscured) => invoke(IPC.webSetObscured, obscured),
    excerpt: (facetId) => invoke(IPC.webExcerpt, facetId),
    screenshot: (facetId) => invoke(IPC.webScreenshot, facetId),
    archive: (facetId) => invoke(IPC.webArchive, facetId),
    onState: (callback) => {
      const listener = (_event: unknown, payload: Parameters<typeof callback>[0]): void => callback(payload)
      ipcRenderer.on(IPC.webState, listener)
      return () => ipcRenderer.removeListener(IPC.webState, listener)
    }
  },
  browser: {
    list: () => invoke(IPC.browserList),
    activate: (input) => invoke(IPC.browserActivate, input),
    resize: (input) => invoke(IPC.browserResize, input),
    hide: (id) => invoke(IPC.browserHide, id),
    detach: (id) => invoke(IPC.browserDetach, id),
    onStatus: (callback) => {
      const listener = (_event: unknown, payload: Parameters<typeof callback>[0]): void => callback(payload)
      ipcRenderer.on(IPC.browserStatus, listener)
      return () => ipcRenderer.removeListener(IPC.browserStatus, listener)
    }
  },
  shell: {
    openExternal: (url) => invoke(IPC.shellOpenExternal, url)
  },
  vault: {
    status: () => invoke(IPC.vaultStatus),
    list: () => invoke(IPC.vaultList),
    save: (input) => invoke(IPC.vaultSave, input),
    remove: (id) => invoke(IPC.vaultRemove, id),
    copy: (input) => invoke(IPC.vaultCopy, input),
    fill: (input) => invoke(IPC.vaultFill, input)
  },
  files: {
    cancelImport: () => invoke(IPC.filesCancelImport),
    onImportProgress: (callback) => listen(IPC.filesImportProgress, callback),
    pick: (notebookId) => invoke(IPC.filesPick, notebookId),
    paths: (input) => invoke(IPC.filesImport, input),
    open: (assetId) => invoke(IPC.filesOpen, assetId),
    export: (facetId) => invoke(IPC.filesExport, facetId),
    pathFor: (file) => webUtils.getPathForFile(file as Parameters<typeof webUtils.getPathForFile>[0])
  },
  graph: {
    get: (notebookId) => invoke(IPC.graphGet, notebookId)
  },
  ai: {
    providers: () => invoke(IPC.aiProviders),
    saveProvider: (input) => invoke(IPC.aiSaveProvider, input),
    setProviderOptions: (input) => invoke(IPC.aiSetProviderOptions, input),
    annotationOptions: () => invoke(IPC.aiAnnotationOptions),
    setAnnotationOptions: (options) => invoke(IPC.aiSetAnnotationOptions, options),
    removeProvider: (id) => invoke(IPC.aiRemoveProvider, id),
    chat: (id) => invoke(IPC.aiChat, id),
    run: (input) => invoke(IPC.aiRun, input),
    cancel: (id) => invoke(IPC.aiCancel, id),
    respondToReference: (id, allow) => invoke(IPC.aiRespondToReference, { id, allow }),
    saveChat: (input) => invoke(IPC.aiSaveChat, input),
    operationPermission: () => invoke(IPC.aiOperationPermission),
    setOperationPermission: (permission) => invoke(IPC.aiSetOperationPermission, permission),
    applyOperation: (id) => invoke(IPC.aiApplyOperation, id),
    discardOperation: (id) => invoke(IPC.aiDiscardOperation, id),
    undoOperation: (id) => invoke(IPC.aiUndoOperation, id),
    onStream: (callback) => {
      aiListeners.add(callback)
      return () => { aiListeners.delete(callback) }
    }
  },
  history: {
    undo: (notebookId) => invoke(IPC.historyUndo, notebookId)
  },
  layout: {
    save: (input) => invoke(IPC.layoutSave, input)
  },
  window: {
    getUiPreferences: () => invoke(IPC.windowGetUiPreferences),
    setUiPreferences: (patch) => invoke(IPC.windowSetUiPreferences, patch),
    onUiPreferences: (callback) => listen(IPC.windowUiPreferences, callback),
    setLanguage: (language) => invoke(IPC.windowSetLanguage, language),
    setMode: (mode) => invoke(IPC.windowSetMode, mode),
    state: () => invoke(IPC.windowGetState),
    command: (command) => invoke(IPC.windowCommand, command),
    pageContext: () => invoke(IPC.windowPageContext),
    openPage: (target) => invoke(IPC.windowOpenPage, target),
    detachedPages: () => invoke(IPC.windowDetachedPages),
    finishClose: (ready) => invoke(IPC.windowFinishClose, ready),
    onDetachedPages: (callback) => {
      const listener = (_event: unknown, ids: string[]): void => callback(ids)
      ipcRenderer.on(IPC.windowDetachedPages, listener)
      return () => ipcRenderer.removeListener(IPC.windowDetachedPages, listener)
    },
    onNotebookChanged: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on(IPC.windowNotebookChanged, listener)
      return () => ipcRenderer.removeListener(IPC.windowNotebookChanged, listener)
    },
    onCloseRequest: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on(IPC.windowCloseRequest, listener)
      return () => ipcRenderer.removeListener(IPC.windowCloseRequest, listener)
    },
    onState: (callback) => {
      const listener = (_event: unknown, state: Parameters<typeof callback>[0]): void => callback(state)
      ipcRenderer.on(IPC.windowState, listener)
      return () => ipcRenderer.removeListener(IPC.windowState, listener)
    }
  }
}

contextBridge.exposeInMainWorld('pagemesh', api)
