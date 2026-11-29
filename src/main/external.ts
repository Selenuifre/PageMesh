import { app, shell } from 'electron'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import scriptSource from './win/open-external.ps1?raw'
import { isHttpUrl } from '../shared/web'
import { AppError } from './store'

const helperResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('opened'), browser: z.string().min(1), fallback: z.boolean(), foreground: z.boolean() }),
  z.object({ status: z.literal('failed'), reason: z.string() })
])
let helperPath: string | undefined
const pending = new Map<string, Promise<void>>()

function helperScriptPath(): string {
  if (!helperPath) {
    // Private directory prevents stale scripts and concurrent overwrites.
    const directory = join(app.getPath('userData'), 'helpers')
    mkdirSync(directory, { recursive: true })
    const path = join(mkdtempSync(join(directory, 'external-')), 'open.ps1')
    writeFileSync(path, '\uFEFF' + scriptSource, 'utf8')
    helperPath = path
  }
  return helperPath
}

function openWindows(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let script: string
    try {
      script = helperScriptPath()
    } catch {
      reject(new AppError('OPEN_EXTERNAL_FAILED', '无法准备浏览器启动程序，请重试或复制链接'))
      return
    }
    execFile(
      join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      {
        env: {
          ...process.env,
          PAGEMESH_URL: url,
          PAGEMESH_BROWSER_TEMP: process.env.TEMP ?? '',
          PAGEMESH_BROWSER_TMP: process.env.TMP ?? '',
          TEMP: dirname(script),
          TMP: dirname(script)
        },
        windowsHide: true,
        timeout: 30000,
        maxBuffer: 1024 * 1024,
        encoding: 'utf8'
      },
      (error, stdout) => {
        try {
          const result = helperResult.parse(JSON.parse(String(stdout).trim()))
          if (!error && result.status === 'opened') {
            if (!result.foreground) console.warn('[external] browser opened; Windows refused foreground activation')
            if (result.fallback) console.warn(`[external] opened with alternative browser: ${result.browser}`)
            resolve()
            return
          }
          if (result.status === 'failed' && result.reason === 'low-integrity') {
            reject(
              new AppError(
                'BROWSER_PERMISSION',
                'PageMesh 的运行权限受限，无法打开浏览器。请关闭应用并修复启动权限后重试'
              )
            )
            return
          }
        } catch {
          /* Invalid output is never success. */
        }
        reject(new AppError('OPEN_EXTERNAL_FAILED', '未能确认浏览器已打开链接，请重试或复制链接到浏览器'))
      }
    )
  })
}

/** Deduplicate concurrent clicks across all entry points for the same URL. */
export function openExternalUrl(raw: string): Promise<void> {
  if (!isHttpUrl(raw)) return Promise.reject(new AppError('INVALID_URL', '只支持 http(s) 链接'))
  const url = new URL(raw).href
  const existing = pending.get(url)
  if (existing) return existing
  const task = (async () => {
    if (process.platform === 'win32') {
      // The helper retries browser executables. Never mask failure with an
      // unverified shell promise or rundll32 spawn, which can silently lose URLs.
      await openWindows(url)
    } else {
      try {
        await shell.openExternal(url)
      } catch {
        throw new AppError('OPEN_EXTERNAL_FAILED', '无法打开浏览器，请重试或复制链接')
      }
    }
  })()
  pending.set(url, task)
  void task.finally(() => pending.delete(url)).catch(() => {})
  return task
}
