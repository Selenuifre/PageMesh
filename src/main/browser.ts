import { app, nativeImage, screen, type BrowserWindow } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createServer, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import source from './win/browser-host.ps1?raw'
import { AppError, type Store } from './store'
import { encodeWebScreenshot } from './web-screenshot'
import { IPC } from '../shared/api'
import {
  HOSTED_BROWSERS,
  type BrowserActivateInput,
  type BrowserAttachment,
  type BrowserOption,
  type HostedBrowser
} from '../shared/types'

const BROWSER_NAMES: Record<HostedBrowser, string> = {
  edge: 'Microsoft Edge',
  chrome: 'Google Chrome',
  brave: 'Brave',
  vivaldi: 'Vivaldi',
  quark: '夸克'
}
const suspendedBrowsers = new Set<HostedBrowser>()
const hostStageMessages: Record<string, string> = {
  launch: '无法启动所选浏览器。',
  identify: '未能确认所选浏览器的新窗口。',
  attach: '无法将浏览器窗口嵌入 PageMesh。',
  clip: '无法定位浏览器的网页区域。',
  bounds: '无法更新内嵌浏览器的位置。',
  capture: '无法截取网页画面，请等待网页加载后重试。',
  detach: '无法恢复独立浏览器窗口。',
  cleanup: '无法确认专用浏览器窗口已关闭。'
}

type Bounds = { x: number; y: number; width: number; height: number; scale: number }
type Opening = { input: BrowserActivateInput; browser: HostedBrowser; abort: AbortController }
type Attachment = {
  input: BrowserActivateInput
  browser: HostedBrowser
  result: BrowserAttachment
  wanted: boolean
  applied: Bounds
  visible?: boolean
  dirty: boolean
  sync?: Promise<BrowserAttachment>
}
type Reply = {
  timing?: boolean
  id: string
  ok: boolean
  data: unknown
  stage: string
  reason: string
  uncertain: boolean
  elapsed: number
  browser: string
}

const cancelled = (): AppError => new AppError('BROWSER_CANCELLED', '已取消打开浏览器。')

/** Uses a single rendezvous request. Only a confirmed attachment can release the target URL. */
function createLanding(token: string, target: string) {
  const marker = 'PageMesh-' + token
  const path = '/' + token
  let decision: boolean | undefined
  let waiting: ServerResponse | undefined
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    if (request.method === 'GET' && request.url === path) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end(
        '<!doctype html><title>' + marker + '</title><p>Opening PageMesh…</p><script>' +
        "fetch('" + path + "/go').then(r=>r.json()).then(d=>{if(d.url)location.replace(d.url)}).catch(()=>{})</script>"
      )
      return
    }
    if (request.method === 'GET' && request.url === path + '/go' && !waiting) {
      waiting = response
      if (decision !== undefined) release()
      return
    }
    response.writeHead(404).end()
  })

  const close = (): void => {
    server.close()
    server.closeAllConnections()
  }
  const release = (): void => {
    const response = waiting!
    if (response.destroyed) { close(); return }
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ url: decision ? target : null }), close)
  }

  return {
    marker,
    async listen(): Promise<string> {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
      })
      const address = server.address()
      if (!address || typeof address === 'string') throw new AppError('BROWSER_HOST_FAILED', '无法打开本地浏览器中转页。')
      if (decision === false) close()
      return 'http://127.0.0.1:' + address.port + path
    },
    finish(success: boolean): void {
      if (decision !== undefined) return
      decision = success
      if (waiting) release()
      else if (success) {
        // The window title may be detected before its script sends the request.
        const timer = setTimeout(close, 3000)
        server.once('close', () => clearTimeout(timer))
      } else if (server.listening) close()
    }
  }
}

/** Owns one dedicated Windows browser window. */
export class BrowserController {
  private child?: ChildProcessWithoutNullStreams
  private requests = new Map<
    string,
    { resolve: (data: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
  >()
  private opening?: Opening
  private attachment?: Attachment
  private obscured = false
  private chain: Promise<unknown> = Promise.resolve()
  private disposal?: Promise<void>

  constructor(
    private store: Store,
    private getWindow: () => BrowserWindow | null
  ) {}

  private start(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child
    if (process.platform !== 'win32') throw new AppError('UNSUPPORTED', '浏览器模式需要 Windows 桌面版')
    const root = join(app.getPath('userData'), 'helpers')
    mkdirSync(root, { recursive: true })
    const dir = mkdtempSync(join(root, 'browser-'))
    const script = join(dir, 'host.ps1')
    writeFileSync(script, '﻿' + source)
    const child = spawn(
      join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      {
        windowsHide: true,
        stdio: 'pipe',
        env: {
          ...process.env,
          PAGEMESH_BROWSER_TEMP: process.env.TEMP ?? '',
          PAGEMESH_BROWSER_TMP: process.env.TMP ?? '',
          TEMP: dir,
          TMP: dir
        }
      }
    )
    this.child = child
    const fail = (): void => {
      if (this.child !== child) return
      this.child = undefined
      const error = new AppError('BROWSER_CLOSED', '浏览器辅助进程已退出')
      for (const entry of this.requests.values()) {
        clearTimeout(entry.timer)
        entry.reject(error)
      }
      this.requests.clear()
      const browser = this.attachment?.browser ?? this.opening?.browser
      if (browser) suspendedBrowsers.add(browser)
      if (this.attachment) this.invalidate(this.attachment, error)
    }
    child.on('error', fail)
    child.on('exit', fail)
    child.stdin.on('error', fail)
    // Raw child errors may contain launch arguments, so only the protocol is logged.
    child.stderr.resume()
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.child !== child) return
      let reply: Reply
      try {
        reply = JSON.parse(line) as Reply
        if (reply?.timing && HOSTED_BROWSERS.some((value) => value === reply.browser)) {
          console.info('[browser-host]', reply.browser, reply.stage, reply.elapsed, reply.reason)
          return
        }
        if (!reply || typeof reply.ok !== 'boolean' || typeof reply.id !== 'string') return
      } catch {
        return
      }
      const entry = this.requests.get(reply.id)
      if (!entry) return
      clearTimeout(entry.timer)
      this.requests.delete(reply.id)
      const browser = HOSTED_BROWSERS.find((value) => value === reply.browser)
      if (browser && reply.uncertain) suspendedBrowsers.add(browser)
      if (browser && (!reply.ok || reply.stage === 'bounds' || reply.stage === 'cleanup'))
        console.info('[browser-host]', browser, reply.stage, reply.elapsed, reply.reason || 'ok')
      if (reply.ok) {
        entry.resolve(reply.data)
      } else {
        const code = reply.uncertain ? 'BROWSER_CLEANUP_FAILED' : reply.reason === 'capture-unavailable'
          ? 'BROWSER_CAPTURE_UNAVAILABLE' : 'BROWSER_' + reply.stage.toUpperCase()
        const message = reply.uncertain
          ? '无法确认专用浏览器窗口已关闭。本次会话已暂停内嵌此浏览器。'
          : reply.reason === 'window-closed'
            ? '浏览器窗口已关闭。'
            : hostStageMessages[reply.stage] ?? '内嵌浏览器操作失败。'
        entry.reject(reply.reason === 'cancelled' && !reply.uncertain ? cancelled() : new AppError(code, message))
      }
    })
    return child
  }

  private send<T>(command: string, payload: Record<string, unknown> = {}): Promise<T> {
    const child = this.start()
    return new Promise((resolve, reject) => {
      const id = randomUUID()
      // The independent Windows supervisor enforces the actual operation deadlines.
      const timer = setTimeout(() => {
        this.requests.delete(id)
        reject(new AppError('BROWSER_TIMEOUT', '浏览器辅助进程响应超时。'))
      }, command === 'open' ? 25000 : 8000)
      this.requests.set(id, { resolve: (data) => resolve(data as T), reject, timer })
      child.stdin.write(JSON.stringify({ id, command, ...payload }) + '\n', (error) => {
        if (!error) return
        clearTimeout(timer)
        this.requests.delete(id)
        reject(new AppError('BROWSER_CLOSED', '浏览器辅助进程已退出'))
      })
    })
  }

  async list(): Promise<BrowserOption[]> {
    if (process.platform !== 'win32' || this.disposal) return []
    const { installed } = await this.send<{ installed: string[] }>('list')
    return HOSTED_BROWSERS.filter((id) => installed.includes(id)).map((id) => ({ id, name: BROWSER_NAMES[id] }))
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.chain.then(operation)
    this.chain = run.catch(() => {})
    return run
  }

  private bounds(win: BrowserWindow, input: BrowserActivateInput): Bounds {
    const [width = 1, height = 1] = win.getContentSize()
    const zoom = win.webContents.getZoomFactor()
    const x = Math.max(0, Math.min(Math.round(input.bounds.x * zoom), width - 1))
    const y = Math.max(0, Math.min(Math.round(input.bounds.y * zoom), height - 1))
    const dpi = screen.getDisplayMatching(win.getBounds()).scaleFactor
    return {
      x: Math.round(x * dpi),
      y: Math.round(y * dpi),
      width: Math.max(1, Math.round(Math.min(input.bounds.width * zoom, width - x) * dpi)),
      height: Math.max(1, Math.round(Math.min(input.bounds.height * zoom, height - y) * dpi)),
      scale: zoom * dpi
    }
  }

  activate(input: BrowserActivateInput, previous?: Promise<void>): Promise<BrowserAttachment> {
    this.cancelOpening()
    const opening: Opening = { input, browser: input.browser ?? 'edge', abort: new AbortController() }
    this.opening = opening
    const run = this.enqueue(async () => {
      try {
        await previous
        if (this.disposal || opening.abort.signal.aborted) throw cancelled()
        const facet = this.store.getFacet(input.facetId)
        if (facet.pageId !== input.pageId || facet.web?.mode !== 'browser')
          throw new AppError('INVALID_PAGE', '此链接页未使用浏览器模式')
        if (suspendedBrowsers.has(opening.browser))
          throw new AppError('BROWSER_SUSPENDED', '本次会话已暂停内嵌此浏览器。')
        if (this.matches(this.attachment, input)) {
          this.attachment.wanted = true
          this.attachment.input = input
          // Already in the controller queue. Update directly without queuing behind ourselves.
          return this.applyLayout(this.attachment)
        }
        await this.closeCurrent()
        if (opening.abort.signal.aborted) throw cancelled()
        return await this.open(opening, facet.web.url)
      } finally {
        if (this.opening === opening) this.opening = undefined
      }
    })
    return run
  }

  private async open(opening: Opening, target: string): Promise<BrowserAttachment> {
    const { input, browser, abort } = opening
    const token = randomUUID()
    const landing = createLanding(token, target)
    let sent = false
    let accepted = false
    let cleanup: Promise<unknown> | undefined
    const cancel = (): void => {
      landing.finish(false)
      if (sent && this.child) {
        cleanup = this.send('cancel', { attempt: token }).catch((error: unknown) => {
          suspendedBrowsers.add(browser)
          return error
        })
      }
    }
    abort.signal.addEventListener('abort', cancel, { once: true })
    try {
      const address = await landing.listen()
      if (abort.signal.aborted) throw cancelled()
      const win = this.getWindow()
      if (!win) throw new AppError('WINDOW_GONE', '窗口已关闭')
      const handle = win.getNativeWindowHandle()
      const parent = (handle.length === 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE())).toString()
      const applied = this.bounds(win, input)
      sent = true
      const reply = await this.send<BrowserAttachment>('open', {
        browser, attempt: token, landing: address, marker: landing.marker, parent, ...applied,
        visible: !this.obscured && win.isVisible() && !win.isMinimized()
      })
      if (abort.signal.aborted || this.disposal) throw cancelled()
      const result = { ...reply, browser }
      this.attachment = { input, browser, result, applied, wanted: true, dirty: false }
      accepted = true
      landing.finish(true)
      return result
    } catch (error) {
      if (error instanceof AppError && error.code === 'BROWSER_TIMEOUT') cancel()
      const cancellationError = await cleanup
      throw cancellationError instanceof Error ? cancellationError : error
    } finally {
      abort.signal.removeEventListener('abort', cancel)
      if (!accepted) landing.finish(false)
    }
  }

  private matches(attachment: Attachment | undefined, input: BrowserActivateInput): attachment is Attachment {
    return attachment?.input.facetId === input.facetId && attachment.browser === (input.browser ?? 'edge')
  }

  private async applyLayout(attachment: Attachment): Promise<BrowserAttachment> {
    const win = this.getWindow()
    if (!win || this.attachment !== attachment || this.disposal) return { attached: false }
    await this.updateVisibility(attachment)
    if (!attachment.visible || !win.isFocused()) return attachment.result
    const next = this.bounds(win, attachment.input)
    if (Object.keys(next).some((key) => next[key as keyof Bounds] !== attachment.applied[key as keyof Bounds])) {
      const { deferred } = await this.send<{ deferred?: boolean }>('bounds', next)
      if (!deferred) attachment.applied = next
    }
    return attachment.result
  }

  private async updateVisibility(attachment: Attachment, force = false): Promise<void> {
    const win = this.getWindow()
    if (!win || this.attachment !== attachment || this.disposal) return
    const visible = attachment.wanted && !this.obscured && win.isVisible() && !win.isMinimized()
    if (!force && visible === attachment.visible) return
    attachment.visible = visible
    try {
      // Visibility is handled directly by the supervisor even during a native call.
      await this.send('visible', { visible })
    } catch (error) {
      this.invalidate(attachment, error)
      throw error
    }
  }

  private sync(attachment: Attachment): Promise<BrowserAttachment> {
    attachment.dirty = true
    attachment.sync ??= this.enqueue(async () => {
      try {
        let result: BrowserAttachment = { attached: false }
        while (attachment.dirty && this.attachment === attachment) {
          attachment.dirty = false
          result = await this.applyLayout(attachment)
        }
        return result
      } catch (error) {
        this.invalidate(attachment, error)
        throw error
      } finally {
        attachment.sync = undefined
      }
    })
    return attachment.sync
  }

  resize(input: BrowserActivateInput): Promise<BrowserAttachment> {
    const attachment = this.attachment
    if (!this.matches(attachment, input)) return Promise.resolve({ attached: false })
    attachment.input = input
    attachment.wanted = true
    return this.sync(attachment)
  }

  cancelOpening(facetId?: string): void {
    if (this.opening && (!facetId || this.opening.input.facetId === facetId)) this.opening.abort.abort()
  }

  async hide(facetId: string): Promise<void> {
    this.cancelOpening(facetId)
    const attachment = this.attachment
    if (attachment?.input.facetId !== facetId) return
    attachment.wanted = false
    await this.updateVisibility(attachment)
  }

  screenshot(facetId: string): Promise<string> {
    return this.enqueue(async () => {
      const win = this.getWindow()
      const attachment = this.attachment
      if (attachment?.input.facetId !== facetId || !attachment.wanted || this.obscured || !win?.isVisible() || win.isMinimized())
        throw new AppError('WEB_INACTIVE', '请先在窗格中打开网页，再截图。')
      const { png } = await this.send<{ png: string }>('capture').catch((error: unknown) => {
        if (!(error instanceof AppError) || error.code !== 'BROWSER_CAPTURE_UNAVAILABLE') this.invalidate(attachment, error)
        throw error
      })
      if (this.obscured || this.attachment !== attachment) throw new AppError('WEB_INACTIVE', '请先在窗格中打开网页，再截图。')
      const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
      if (image.resize({ width: 16, height: 16 }).toBitmap().every((value, index) => index % 4 === 3 || value === 0))
        throw new AppError('WEB_CAPTURE_FAILED', '无法截取网页画面，请等待网页加载后重试。')
      return encodeWebScreenshot(image)
    })
  }

  setObscured(value: boolean): void {
    if (this.obscured === value) return
    this.obscured = value
    this.refreshWindowState()
  }

  refreshWindowState(visibility = true): void {
    const attachment = this.attachment
    if (!attachment || this.disposal) return
    if (visibility) void this.updateVisibility(attachment, true).catch(() => {})
    void this.sync(attachment).catch(() => {})
  }

  private invalidate(attachment: Attachment, error?: unknown): void {
    if (this.attachment !== attachment) return
    this.attachment = undefined
    this.getWindow()?.webContents.send(IPC.browserStatus, {
      facetId: attachment.input.facetId,
      message: error instanceof AppError ? error.message : error ? '内嵌浏览器操作失败。' : undefined
    })
  }

  detach(facetId?: string): Promise<void> {
    this.cancelOpening(facetId)
    return this.enqueue(async () => {
      const attachment = this.attachment
      if (!attachment || (facetId && attachment.input.facetId !== facetId)) return
      try {
        await this.send('detach')
        this.attachment = undefined
      } catch (error) {
        this.invalidate(attachment, error)
        throw error
      }
    })
  }

  release(): Promise<void> {
    this.cancelOpening()
    return this.enqueue(() => this.closeCurrent())
  }

  private async closeCurrent(): Promise<void> {
    if (!this.attachment) return
    const attachment = this.attachment
    try {
      await this.send('release')
      this.invalidate(attachment)
    } catch (error) {
      this.invalidate(attachment, error)
      throw error
    }
  }

  dispose(): Promise<void> {
    this.cancelOpening()
    this.disposal ??= this.enqueue(async () => {
      const child = this.child
      if (child) {
        await this.send('shutdown')
        this.attachment = undefined
        child.stdin.end()
      }
    }).catch((error: unknown) => {
      this.disposal = undefined
      throw error
    })
    return this.disposal
  }
}
