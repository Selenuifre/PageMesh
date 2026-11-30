import { execFile, spawn } from 'node:child_process'
import { access, copyFile, mkdir, mkdtemp, open, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import { openPromise } from 'yauzl'
import { AppError } from './store'

const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
const runFile = promisify(execFile)
const OLE_HEADER = Buffer.from('d0cf11e0a1b11ae1', 'hex')
const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'

async function findConverter(): Promise<string> {
  const roots = [...new Set([process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)']])]
  for (const root of roots) {
    if (!root) continue
    const path = join(root, 'LibreOffice', 'program', 'soffice.com')
    if (await access(path).then(() => true, () => false)) return path
  }
  // The UNO install path also covers installations outside Program Files.
  const registryKey = 'HKLM\\SOFTWARE\\LibreOffice\\UNO\\InstallPath'
  const entries = await Promise.all(['64', '32'].map((view) =>
    runFile(join(system32, 'reg.exe'), ['query', registryKey, '/ve', '/reg:' + view],
      { windowsHide: true, timeout: 1500 }).then(({ stdout }) =>
        /REG_SZ[ \t]+([^\r\n]+)/.exec(stdout)?.[1]?.trim(), () => undefined)
  ))
  for (const directory of entries) {
    if (!directory || !isAbsolute(directory)) continue
    for (const path of [join(directory, 'soffice.com'), join(directory, 'program', 'soffice.com')]) {
      if (await access(path).then(() => true, () => false)) return path
    }
  }
  throw new AppError('PPT_CONVERTER_MISSING', '导入 .ppt 需要安装 LibreOffice。安装后重试。')
}

function convert(executable: string, input: string, folder: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [
      '-env:UserInstallation=' + pathToFileURL(join(folder, 'profile')).href,
      '--headless', '--nologo', '--norestore', '--infilter=MS PowerPoint 97',
      '--convert-to', 'pptx:Impress MS PowerPoint 2007 XML', '--outdir', folder, input
    ], { cwd: folder, stdio: 'ignore', windowsHide: true })
    let failure: Error | undefined
    const stop = (error: Error): void => {
      if (failure) return
      failure = error
      if (!child.pid) return
      const kill = spawn(join(system32, 'taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      kill.on('error', () => child.kill())
      kill.on('exit', (code) => { if (code !== 0) child.kill() })
    }
    const abort = (): void => stop(new AppError('PAGEM_CANCELLED', '已取消导入。'))
    const timeout = setTimeout(() => stop(new AppError('PPT_TIMEOUT', '转换 .ppt 超时，请重试。')), 60_000)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    child.on('error', (error) => { failure ??= error })
    child.once('close', (code) => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      if (failure) reject(failure)
      else if (code === 0) resolve()
      else reject(new AppError('PPT_INVALID', '无法转换此 .ppt。文件可能损坏或受密码保护。'))
    })
  })
}

export async function importLegacyPresentation(
  path: string, maxBytes: number, signal: AbortSignal,
  importFiles: (original: string, preview: string, previewMime: string) => Promise<void>
): Promise<void> {
  const invalid = (): AppError => new AppError('PPT_INVALID', '无法转换此 .ppt。文件可能损坏或受密码保护。')
  const source = await open(path, 'r')
  try {
    const info = await source.stat()
    if (!info.isFile() || !info.size || info.size > maxBytes) {
      throw new AppError('PPT_SIZE', '演示文稿为空或超过 512 MiB 上限。')
    }
    const header = Buffer.alloc(OLE_HEADER.length)
    await source.read(header, 0, header.length, 0)
    if (!header.equals(OLE_HEADER)) throw invalid()
  } finally {
    await source.close()
  }
  const executable = await findConverter()
  const folder = await mkdtemp(join(tmpdir(), 'pagem-impress-'))
  try {
    const input = join(folder, 'presentation.ppt')
    const output = join(folder, 'presentation.pptx')
    const profile = join(folder, 'profile', 'user', 'registrymodifications.xcu')
    await mkdir(dirname(profile), { recursive: true })
    await writeFile(profile, '<?xml version="1.0"?><oor:items xmlns:oor="http://openoffice.org/2001/registry">' +
      '<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>')
    await copyFile(path, input)
    if ((await stat(input)).size > maxBytes) throw new AppError('PPT_SIZE', '演示文稿为空或超过 512 MiB 上限。')
    await convert(executable, input, folder, signal)
    signal.throwIfAborted()
    const preview = await stat(output).catch(() => { throw invalid() })
    if (preview.size > maxBytes) throw new AppError('PPT_SIZE', '演示文稿为空或超过 512 MiB 上限。')
    const archive = await openPromise(output, { autoClose: false, lazyEntries: true }).catch(() => { throw invalid() })
    try {
      const names = new Set<string>()
      let bytes = 0
      if (archive.entryCount > 20_000) throw invalid()
      for await (const entry of archive.eachEntry()) {
        bytes += entry.uncompressedSize
        if (bytes > 2 * 1024 ** 3 || names.has(entry.fileName)) throw invalid()
        names.add(entry.fileName)
      }
      if (!names.has('ppt/presentation.xml') || !names.has('[Content_Types].xml')) throw invalid()
    } finally {
      archive.close()
    }
    await importFiles(input, output, PPTX_MIME)
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }).catch(console.error)
  }
}
