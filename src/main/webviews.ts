import { WebContentsView, Menu, clipboard } from 'electron'
import type { BrowserWindow, Rectangle } from 'electron'
import { IPC } from '../shared/api'
import type { AssetRef, WebActivateInput, WebPageState, WebStateEvent } from '../shared/types'
import { AppError, type Store } from './store'
import { openExternalUrl } from './external'
import { saveBufferAsset, saveDataUrlAsset } from './importer'
import type { WorkFile } from './work-file'
import { encodeWebScreenshot } from './web-screenshot'

const MAX_LIVE = 2
const COLD_MS = 5 * 60 * 1000

/** 跨站但属于登录流程的宿主：留在整页视图内，避免把 OAuth 踢到外部浏览器。 */
const AUTH_HOSTS = [
  'accounts.google.com',
  'login.microsoftonline.com',
  'login.live.com',
  'appleid.apple.com',
  'www.facebook.com',
  'm.facebook.com',
  'github.com',
  'auth0.com',
  'okta.com',
  'duosecurity.com'
] as const

function isAuthHost(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase()
    return AUTH_HOSTS.some((item) => host === item || host.endsWith(`.${item}`))
  } catch {
    return false
  }
}

function fillLoginScript(username: string, password: string): string {
  return `(() => {
  const visible = (el) => {
    if (!(el instanceof HTMLInputElement) || el.disabled || el.readOnly || el.type === 'hidden') return false
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false
    const rect = el.getBoundingClientRect()
    return rect.width > 1 && rect.height > 1
  }
  const setValue = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(el, value)
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const inputs = [...document.querySelectorAll('input')].filter(visible)
  const passwordInput = inputs.find((el) => el.type === 'password')
  const before = passwordInput
    ? inputs.filter((el) => el !== passwordInput &&
        Boolean(el.compareDocumentPosition(passwordInput) & Node.DOCUMENT_POSITION_FOLLOWING))
    : []
  const score = (el) => {
    const text = [el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute('aria-label') || '']
      .join(' ').toLowerCase()
    let value = 0
    if (el.type === 'email') value += 8
    if (el.autocomplete === 'username') value += 10
    if (/user|email|login|account|phone|mail/.test(text)) value += 5
    if (el.type === 'text' || el.type === 'tel') value += 2
    if (el.type === 'search') value -= 20
    return value
  }
  const userInput = (passwordInput ? before : inputs)
    .filter((el) => ['text', 'email', 'tel', 'number', ''].includes(el.type))
    .filter((el) => Boolean(passwordInput) || score(el) >= 5)
    .sort((a, b) => score(b) - score(a))[0]
  if (!passwordInput && !userInput) return { username: false, password: false }
  if (userInput) {
    setValue(userInput, ${JSON.stringify(username)})
    userInput.focus()
  }
  if (passwordInput) {
    setValue(passwordInput, ${JSON.stringify(password)})
    passwordInput.focus()
  }
  return { username: Boolean(userInput), password: Boolean(passwordInput) }
})()`
}

function baseDomain(host: string): string {
  const parts = host
    .toLowerCase()
    .replace(/^www\./, '')
    .split('.')
  return parts.slice(-2).join('.')
}

function sameSite(from: string, to: string): boolean {
  try {
    return baseDomain(new URL(from).hostname) === baseDomain(new URL(to).hostname)
  } catch {
    return false
  }
}

interface Entry {
  facetId: string
  pageId: string
  url: string
  title: string
  favicon: string
  view: WebContentsView
  state: 'active' | 'warm'
  lastActive: number
  coldTimer?: NodeJS.Timeout
}

export interface WebControllerOptions {
  store: Store
  getWindow: () => BrowserWindow | null
  userData: string
  work?: WorkFile
}

/**
 * 出版方长文的整页视图。最多 2 个 live（active + warm），其余销毁后只留快照。
 * 原生视图不在 DOM 里，由渲染层报告内容区矩形，主进程同步 bounds。
 */
export class WebController {
  private entries = new Map<string, Entry>()
  private obscured = false
  private chain: Promise<unknown> = Promise.resolve()

  constructor(private readonly options: WebControllerOptions) {}

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task, task)
    this.chain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  private window(): BrowserWindow | null {
    const win = this.options.getWindow()
    return win && !win.isDestroyed() ? win : null
  }

  private send(event: WebStateEvent): void {
    this.window()?.webContents.send(IPC.webState, event)
  }

  private emit(facetId: string, state: WebPageState, entry?: Entry): void {
    try {
      const facet = this.options.store.getFacet(facetId)
      const web = facet.web
      this.send({
        facetId,
        state,
        canCapture: state === 'active' && Boolean(entry && this.canCapture(entry)),
        title: web?.title ?? entry?.title ?? '',
        favicon: web?.favicon ?? entry?.favicon ?? '',
        ...(web?.snapshot ? { snapshot: web.snapshot } : {}),
        ...(web?.archive ? { archive: web.archive } : {})
      })
    } catch {
      // 页面可能在状态切换时被合并或删除
    }
  }

  private clampBounds(input: WebActivateInput['bounds']): Rectangle {
    const win = this.window()
    if (!win) return { x: 0, y: 0, width: 1, height: 1 }
    const size = win.getContentSize()
    const width = size[0] ?? 0
    const height = size[1] ?? 0
    const zoom = win.webContents.getZoomFactor()
    const x = Math.max(0, Math.min(Math.round(input.x * zoom), Math.max(0, width - 1)))
    const y = Math.max(0, Math.min(Math.round(input.y * zoom), Math.max(0, height - 1)))
    return {
      x,
      y,
      width: Math.max(1, Math.min(Math.round(input.width * zoom), width - x)),
      height: Math.max(1, Math.min(Math.round(input.height * zoom), height - y))
    }
  }

  private configure(entry: Entry): void {
    const contents = entry.view.webContents
    const session = contents.session
    session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    session.setPermissionCheckHandler(() => false)

    contents.setWindowOpenHandler(({ url }) => {
      if (isAuthHost(url)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 720,
            autoHideMenuBar: true,
            webPreferences: {
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              partition: 'persist:pagemesh-web'
            }
          }
        }
      }
      if (/^https?:\/\//i.test(url)) {
        void openExternalUrl(url).catch((error) => console.error('[web] open external failed', url, error))
      }
      return { action: 'deny' }
    })

    const handleNavigation = (event: Electron.Event, url: string): void => {
      if (
        url === entry.url ||
        url.startsWith(`${entry.url}#`) ||
        sameSite(entry.url, url) ||
        isAuthHost(url)
      ) {
        return
      }
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) {
        void openExternalUrl(url).catch((error) => console.error('[web] open external failed', url, error))
      }
    }
    contents.on('will-navigate', (event, url) => handleNavigation(event, url))
    contents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
      if (isMainFrame) handleNavigation(event, url)
    })

    // iframe 里的外链不会触发 will-navigate。只接管同站 / srcdoc 文章框，
    // 跳过跨站广告框，避免页面加载时自动弹出浏览器。
    contents.on('will-frame-navigate', (details) => {
      if (details.isMainFrame) return
      const url = details.url
      if (!/^https?:\/\//i.test(url)) return
      const frameUrl = details.frame?.url ?? ''
      if (frameUrl && !frameUrl.startsWith('about:') && !sameSite(entry.url, frameUrl)) return
      if (sameSite(entry.url, url) || isAuthHost(url)) return
      details.preventDefault()
      void openExternalUrl(url).catch((error) => console.error('[web] open external failed', url, error))
    })

    contents.on('context-menu', (_event, params) => {
      const url = params.linkURL
      if (!/^https?:\/\//i.test(url)) return
      const win = this.window()
      Menu.buildFromTemplate([
        {
          label: '在外部浏览器打开链接',
          click: () => {
            void openExternalUrl(url).catch((error) => console.error('[web] open external failed', url, error))
          }
        },
        {
          label: '复制链接',
          click: () => {
            void clipboard.writeText(url)
          }
        }
      ]).popup(win ? { window: win } : undefined)
    })

    contents.on('page-title-updated', (_event, title) => {      const value = title.trim()
      if (!value) return
      entry.title = value
      try {
        this.options.store.updateWebMeta(entry.facetId, { title: value })
      } catch {
        // ignore
      }
      this.emit(entry.facetId, entry.state, entry)
    })

    contents.on('did-finish-load', () => {
      const title = contents.getTitle().trim()
      if (title) {
        entry.title = title
        try {
          this.options.store.updateWebMeta(entry.facetId, { title })
        } catch {
          // ignore
        }
      }
      if (entry.state === 'active' && !this.obscured) this.attach(entry)
      void this.installExternalLinkCatcher(contents)
      this.emit(entry.facetId, entry.state, entry)
    })
    contents.on('did-start-loading', () => this.emit(entry.facetId, entry.state, entry))
    contents.on('did-stop-loading', () => this.emit(entry.facetId, entry.state, entry))

    contents.on('page-favicon-updated', (_event, favicons) => {
      const favicon = favicons[0]
      if (!favicon) return
      entry.favicon = favicon
      try {
        this.options.store.updateWebMeta(entry.facetId, { favicon })
      } catch {
        // ignore
      }
      this.emit(entry.facetId, entry.state, entry)
    })

    contents.on('render-process-gone', () => {
      this.drop(entry, 'cold')
    })
  }

  private async installExternalLinkCatcher(contents: Electron.WebContents): Promise<void> {
    const script = `(() => {
  if (window.__pagemeshExternalCatcher) return
  window.__pagemeshExternalCatcher = true
  const authHosts = ${JSON.stringify(AUTH_HOSTS)}
  const base = (host) => host.toLowerCase().replace(/^www\\./, '').split('.').slice(-2).join('.')
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return
    const target = event.target
    const anchor = target instanceof Element ? target.closest('a[href]') : null
    if (!anchor) return
    const href = anchor.href
    if (!/^https?:\\/\\//i.test(href)) return
    let parsed
    try {
      parsed = new URL(href)
    } catch {
      return
    }
    const host = parsed.hostname.toLowerCase()
    const here = location.hostname.toLowerCase()
    if (host === here || base(host) === base(here)) return
    if (authHosts.some((item) => host === item || host.endsWith('.' + item))) return
    event.preventDefault()
    event.stopPropagation()
    try {
      window.open(href, '_blank', 'noopener')
    } catch {
      // 页面禁用弹窗时保持原导航，交给主进程的 will-navigate / 右键处理
    }
  }, true)
})()`
    try {
      await contents.executeJavaScript(script, true)
    } catch {
      // 页面可能正在卸载；下一次 did-finish-load 会重新注入
    }
  }

  private attach(entry: Entry): void {
    const win = this.window()
    if (!win) return
    win.contentView.addChildView(entry.view)
  }

  private detach(entry: Entry): void {
    const win = this.window()
    if (!win) return
    try {
      win.contentView.removeChildView(entry.view)
    } catch {
      // ignore
    }
  }

  async activate(input: WebActivateInput): Promise<void> {
    return this.enqueue(async () => {
      const win = this.window()
      if (!win) throw new AppError('WINDOW_GONE', '窗口已关闭')
      const facet = this.options.store.getFacet(input.facetId)
      if (facet.format !== 'web' || facet.web?.mode !== 'live') {
        throw new AppError('NOT_WEB_PAGE', '这不是可整页阅读的网页')
      }
      if (facet.pageId !== input.pageId) throw new AppError('INVALID_PAGE', '页面不匹配')
      if (facet.web.state === 'archived') throw new AppError('WEB_ARCHIVED', '网页已存档为 PDF')

      const existing = this.entries.get(input.facetId)
      if (existing) {
        existing.view.setBounds(this.clampBounds(input.bounds))
        existing.state = 'active'
        existing.lastActive = Date.now()
        if (existing.coldTimer) clearTimeout(existing.coldTimer)
        existing.coldTimer = undefined
        existing.view.webContents.setBackgroundThrottling(false)
        existing.view.setVisible(!this.obscured)
        if (!this.obscured) this.attach(existing)
        existing.view.webContents.focus()
        this.emit(input.facetId, 'active', existing)
        return
      }

      await this.ensureCapacity(input.facetId)
      if (!this.window()) throw new AppError('WINDOW_GONE', '窗口已关闭')

      const view = new WebContentsView({
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          partition: 'persist:pagemesh-web',
          backgroundThrottling: true
        }
      })
      view.setBackgroundColor('#ffffff')
      view.setBounds(this.clampBounds(input.bounds))
      view.setVisible(!this.obscured)

      const entry: Entry = {
        facetId: input.facetId,
        pageId: input.pageId,
        url: facet.web.url,
        title: facet.web.title,
        favicon: facet.web.favicon,
        view,
        state: 'active',
        lastActive: Date.now()
      }
      this.entries.set(input.facetId, entry)
      if (!this.obscured) this.attach(entry)
      this.configure(entry)
      void view.webContents.loadURL(entry.url).catch(() => undefined)
      view.webContents.focus()
      this.emit(input.facetId, 'active', entry)
    })
  }

  async deactivate(facetId: string): Promise<void> {
    return this.enqueue(async () => {
      const entry = this.entries.get(facetId)
      if (!entry) return
      if (entry.state === 'active') await this.snapshot(entry)
      entry.state = 'warm'
      entry.view.setVisible(false)
      entry.view.webContents.setBackgroundThrottling(true)
      this.detach(entry)
      this.emit(facetId, 'warm', entry)
      if (entry.coldTimer) clearTimeout(entry.coldTimer)
      entry.coldTimer = setTimeout(() => {
        void this.enqueue(async () => {
          const current = this.entries.get(facetId)
          if (current?.state === 'warm') await this.makeCold(current)
        })
      }, COLD_MS)
    })
  }

  setObscured(obscured: boolean): void {
    this.obscured = obscured
    for (const entry of this.entries.values()) {
      if (obscured) {
        entry.view.setVisible(false)
        this.detach(entry)
      } else if (entry.state === 'active') {
        entry.view.setVisible(true)
        this.attach(entry)
      }
    }
  }

  originForFacet(facetId: string): string {
    const entry = this.entries.get(facetId)
    if (!entry) throw new AppError('WEB_INACTIVE', '网页尚未加载')
    const raw = entry.view.webContents.getURL() || entry.url
    try {
      return new URL(raw).origin
    } catch {
      throw new AppError('WEB_INACTIVE', '网页地址无效')
    }
  }

  async fillLogin(
    facetId: string,
    username: string,
    password: string
  ): Promise<{ username: boolean; password: boolean }> {
    const entry = this.entries.get(facetId)
    if (!entry) throw new AppError('WEB_INACTIVE', '网页尚未加载')
    const result = (await entry.view.webContents.executeJavaScript(fillLoginScript(username, password), true)) as {
      username?: boolean
      password?: boolean
    } | null
    if (!result || (!result.username && !result.password)) {
      throw new AppError('LOGIN_FORM_NOT_FOUND', '当前页面没有找到可填写的登录框')
    }
    return { username: Boolean(result.username), password: Boolean(result.password) }
  }

  async excerpt(facetId: string): Promise<{ text: string; title: string; url: string }> {
    const entry = this.entries.get(facetId)
    if (!entry) throw new AppError('WEB_INACTIVE', '网页尚未加载')
    const text = (await entry.view.webContents.executeJavaScript(
      'window.getSelection ? window.getSelection().toString() : ""',
      true
    )) as string
    return { text: (text ?? '').trim(), title: entry.title, url: entry.url }
  }

  private canCapture(entry: Entry): boolean {
    const contents = entry.view.webContents
    return entry.state === 'active' && !contents.isDestroyed()
      && /^https?:/i.test(contents.getURL()) && !contents.isLoadingMainFrame()
  }

  async screenshot(facetId: string): Promise<string> {
    const entry = this.entries.get(facetId)
    if (!entry || this.obscured || !this.canCapture(entry))
      throw new AppError('WEB_INACTIVE', '请先在窗格中打开网页，再截图。')
    const image = await entry.view.webContents.capturePage()
    if (this.entries.get(facetId) !== entry || this.obscured || !this.canCapture(entry))
      throw new AppError('WEB_INACTIVE', '请先在窗格中打开网页，再截图。')
    return encodeWebScreenshot(image)
  }

  async archive(facetId: string): Promise<AssetRef> {
    const entry = this.entries.get(facetId)
    if (!entry) throw new AppError('WEB_INACTIVE', '网页尚未加载')
    const facet = this.options.store.getFacet(facetId)
    const pdf = await entry.view.webContents.printToPDF({ printBackground: true, pageSize: 'A4' })
    const name = `${facet.web?.title || entry.title || 'web-page'}.pdf`
    const asset = this.options.work?.saveBuffer(pdf, 'application/pdf', name) ??
      await saveBufferAsset(this.options.userData, pdf, 'application/pdf', name)
    this.options.store.attachWebAsset(facetId, 'archive', asset)
    this.destroy(entry)
    const archive = this.options.store.getFacet(facetId).web?.archive
    this.emit(facetId, 'archived', entry)
    if (!archive) throw new AppError('ARCHIVE_FAILED', '快照保存失败')
    return archive
  }

  destroyAll(): void {
    for (const entry of [...this.entries.values()]) this.destroy(entry)
    this.entries.clear()
  }

  private async ensureCapacity(currentFacetId: string): Promise<void> {
    while (this.entries.size >= MAX_LIVE) {
      const candidates = [...this.entries.values()]
        .filter((entry) => entry.facetId !== currentFacetId)
        .sort((a, b) => (a.state === b.state ? a.lastActive - b.lastActive : a.state === 'warm' ? -1 : 1))
      const victim = candidates[0]
      if (!victim) return
      await this.makeCold(victim)
    }
  }

  private async snapshot(entry: Entry): Promise<void> {
    try {
      const image = await entry.view.webContents.capturePage()
      const data = image.toDataURL()
      const name = `${entry.title || 'web-page'}.png`
      const asset = this.options.work?.saveDataUrl(data, name) ?? await saveDataUrlAsset(this.options.userData, data, name)
      this.options.store.attachWebAsset(entry.facetId, 'snapshot', asset)
    } catch {
      // 页面可能正在导航或已崩溃；保持已有快照
    }
  }

  private async makeCold(entry: Entry): Promise<void> {
    if (entry.coldTimer) clearTimeout(entry.coldTimer)
    entry.coldTimer = undefined
    if (entry.state === 'active') await this.snapshot(entry)
    this.destroy(entry)
    this.emit(entry.facetId, 'cold', entry)
  }

  private destroy(entry: Entry): void {
    if (entry.coldTimer) clearTimeout(entry.coldTimer)
    entry.coldTimer = undefined
    this.entries.delete(entry.facetId)
    try {
      const win = this.window()
      win?.contentView.removeChildView(entry.view)
    } catch {
      // ignore
    }
    try {
      entry.view.webContents.close()
    } catch {
      // ignore
    }
  }

  private drop(entry: Entry, state: WebPageState): void {
    this.destroy(entry)
    this.emit(entry.facetId, state, entry)
  }
}
