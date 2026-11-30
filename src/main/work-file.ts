import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { closeSync, mkdirSync, openSync, readSync, realpathSync, statSync } from 'node:fs'
import { link, mkdtemp, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { Worker } from 'node:worker_threads'
import type { WorkIoMessage, WorkIoRequest, WorkIoResult } from './work-io'
import { WORK_ASSET_CHUNK as CHUNK, WORK_MAX_BYTES as MAX_FILE } from '../shared/work-file'
import { migrate, type Db } from './db'
import { AppError, Store, type AssetInput } from './store'

const APPLICATION_ID = 0x504d5348
const WORK_VERSION = 1
export const MAX_VIDEO = 20 * 1024 ** 3
export const MAX_DOCUMENT = 512 * 1024 ** 2
export const pagemFilters = [{ name: 'PageMesh (.pagem)', extensions: ['pagem'] }]

export function packageFileArgument(argv: string[], cwd: string): string | undefined {
  const path = argv.find((arg) => !arg.startsWith('-') && extname(arg).toLowerCase() === '.pagem')
  return path ? resolve(cwd, path) : undefined
}

export function packageFilename(name: string): string {
  const stem = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '').slice(0, 100)
  return (stem || 'PageMesh') + '.pagem'
}

function requireExtension(path: string): void {
  if (extname(path).toLowerCase() !== '.pagem') throw new AppError('PAGEM_EXTENSION', '文件名必须以 .pagem 结尾。')
}

function openDb(path: string): Db {
  return new DatabaseSync(path, { allowExtension: false, timeout: 0 })
}

function durability(db: Db): void {
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA synchronous=EXTRA;')
  const mode = db.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode
  if (mode !== 'delete') throw new AppError('PAGEM_BUSY', '笔记文件正在使用。')
  const pageSize = Number(db.prepare('PRAGMA page_size').get()?.page_size)
  db.exec('PRAGMA max_page_count=' + Math.floor(MAX_FILE / pageSize))
}

function installSchema(db: Db): void {
  migrate(db)
  db.exec(
    'DROP TABLE ai_providers; DROP TABLE credentials; DROP TABLE settings;' +
    'CREATE TABLE work_blobs (id TEXT PRIMARY KEY, bytes INTEGER NOT NULL CHECK(bytes >= 0));' +
    'CREATE TABLE work_chunks (blob_id TEXT NOT NULL REFERENCES work_blobs(id) ON DELETE CASCADE,' +
      'ordinal INTEGER NOT NULL CHECK(ordinal >= 0), data BLOB NOT NULL CHECK(length(data) BETWEEN 1 AND 1048576),' +
      'PRIMARY KEY(blob_id, ordinal)) WITHOUT ROWID;' +
    'PRAGMA application_id=' + APPLICATION_ID + '; PRAGMA user_version=' + WORK_VERSION
  )
}

function schemaSignature(db: Db): string {
  return JSON.stringify(db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name').all())
}

let expectedSchema: string | undefined
function validateSchema(db: Db): void {
  if (!expectedSchema) {
    const empty = openDb(':memory:')
    try {
      installSchema(empty)
      expectedSchema = schemaSignature(empty)
    } finally {
      empty.close()
    }
  }
  if (schemaSignature(db) !== expectedSchema) corrupt()
  const badAsset = db.prepare(`SELECT 1 FROM assets a LEFT JOIN work_blobs b ON b.id=a.rel_path
    WHERE a.storage NOT IN ('copy', 'url') OR
      (a.storage='copy' AND (a.source_path IS NOT NULL OR b.id IS NULL OR a.bytes IS NOT b.bytes)) OR
      (a.storage='url' AND (a.source_path IS NULL OR lower(a.source_path) NOT GLOB 'http*://*'))
    LIMIT 1`).get()
  if (badAsset) corrupt()
}

function corrupt(): never {
  throw new AppError('PAGEM_CORRUPT', '笔记文件已损坏或格式无效。')
}

function fileError(error: unknown): never {
  if (error instanceof AppError) throw error
  const { code, errcode } = error as NodeJS.ErrnoException & { errcode?: number }
  const sqliteCode = (errcode ?? 0) & 0xff
  if (code === 'ENOENT') throw new AppError('PAGEM_MISSING', '找不到笔记文件。')
  if (code === 'EEXIST') throw new AppError('PAGEM_EXISTS', '此位置已有同名文件，请选择新文件名。')
  if (sqliteCode === 5 || sqliteCode === 6 || code === 'EBUSY') throw new AppError('PAGEM_BUSY', '笔记文件正在使用。')
  if (sqliteCode === 8 || code === 'EROFS') throw new AppError('PAGEM_READ_ONLY', '笔记文件为只读，请保存到可写位置后打开。')
  if (sqliteCode === 11 || sqliteCode === 26) corrupt()
  if (sqliteCode === 13) throw new AppError('PAGEM_LIMIT', '磁盘空间不足，或笔记文件已达到 32 GiB 上限。')
  console.error('[pagem] disk operation failed', { code, errcode })
  throw new AppError('PAGEM_DISK', '无法读写笔记文件。请检查文件权限、磁盘空间和目标位置。')
}

export function identifyWorkFile(path: string): { path: string; key: string } {
  requireExtension(path)
  try {
    const actual = realpathSync(path)
    const info = statSync(actual, { bigint: true })
    if (!info.isFile()) corrupt()
    return { path: actual, key: info.ino ? info.dev + ':' + info.ino : process.platform === 'win32' ? actual.toLowerCase() : actual }
  } catch (error) {
    fileError(error)
  }
}

function acquireEditLock(key: string): Db {
  const folder = join(tmpdir(), 'PageMesh-work-locks')
  mkdirSync(folder, { recursive: true })
  const filename = createHash('sha256').update(key).digest('hex') + '.lock'
  const lock = openDb(join(folder, filename))
  try {
    lock.exec('PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE;')
    return lock
  } catch (error) {
    lock.close()
    throw error
  }
}

function checkHeader(path: string): void {
  const fd = openSync(path, 'r')
  try {
    const header = Buffer.alloc(100)
    const size = readSync(fd, header, 0, header.length, 0)
    if (header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
      throw new AppError('PAGEM_LEGACY', '这是旧版 ZIP 分享文件，请用支持旧格式的 PageMesh 打开。')
    }
    if (size !== 100 || header.toString('ascii', 0, 16) !== 'SQLite format 3\0' ||
        header.readUInt32BE(68) !== APPLICATION_ID) corrupt()
    if (header.readUInt32BE(60) > WORK_VERSION) {
      throw new AppError('PAGEM_VERSION', '该笔记由更新版本的 PageMesh 创建，请升级程序后打开。')
    }
    if (header.readUInt32BE(60) !== WORK_VERSION || header[18] !== 1 || header[19] !== 1) corrupt()
  } finally {
    closeSync(fd)
  }
}

function purgeUnused(store: Store): void {
  store.purgeDeletedPages()
  store.releaseUnusedAssets(() => true, false)
}

const runFile = promisify(execFile)
const moveWithoutReplace = Buffer.from(
  "$ErrorActionPreference='Stop'; [System.IO.File]::Move($env:PAGEMESH_MOVE_SOURCE, $env:PAGEMESH_MOVE_DESTINATION)",
  'utf16le'
).toString('base64')

async function publishTemporary(source: string, destination: string): Promise<void> {
  if (process.platform !== 'win32') {
    await link(source, destination)
    return
  }
  try {
    await runFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', moveWithoutReplace], {
        windowsHide: true,
        env: { ...process.env, PAGEMESH_MOVE_SOURCE: source, PAGEMESH_MOVE_DESTINATION: destination }
      })
  } catch (error) {
    if (await stat(destination).then(() => true, () => false)) {
      throw new AppError('PAGEM_EXISTS', '此位置已有同名文件，请选择新文件名。')
    }
    throw error
  }
}

async function publishFile(path: string, write: (temporary: string) => Promise<void> | void): Promise<void> {
  requireExtension(path)
  let directory: string | undefined
  try {
    if (await stat(path).then(() => true, (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return false
    })) throw new AppError('PAGEM_EXISTS', '此位置已有同名文件，请选择新文件名。')
    directory = await mkdtemp(join(dirname(path), '.pagem-save-'))
    const temporary = join(directory, 'notebook.pagem')
    await write(temporary)
    await publishTemporary(temporary, path)
  } catch (error) {
    fileError(error)
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(console.error)
  }
}

export async function createWorkFile(path: string, name: string, sample?: 'en' | 'zh-CN'): Promise<void> {
  await publishFile(path, (temporary) => {
    const db = openDb(temporary)
    try {
      durability(db)
      installSchema(db)
      const store = new Store(db)
      if (sample) store.createSampleNotebook(sample)
      else store.createNotebook(name)
    } finally {
      db.close()
    }
  })
}

interface AssetImportFile {
  path: string
  mime: string
  maxBytes: number
  name?: string
}

export class WorkFile {
  readonly store: Store
  readonly notebookId: string
  private readonly writeChunk
  private readonly readChunk
  private readonly stageBlob
  private readonly findAsset
  private worker?: Worker
  private serial = 0
  private readonly pending = new Map<number, {
    resolve: (value: WorkIoResult) => void
    reject: (cause: Error) => void
    progress?: (value: number, total: number) => void
  }>()
  private active = 0
  private closing = false

  private constructor(readonly path: string, readonly identity: string, private readonly db: Db, private readonly editLock: Db, private readonly ioEntry: URL) {
    this.store = new Store(db, identity)
    const notebooks = this.store.listNotebooks()
    if (notebooks.length !== 1) corrupt()
    this.notebookId = notebooks[0]!.id
    this.writeChunk = db.prepare('INSERT INTO work_chunks VALUES (?, ?, ?)')
    this.readChunk = db.prepare('SELECT data FROM work_chunks WHERE blob_id=? AND ordinal=? AND length(data)=?')
    this.stageBlob = db.prepare('INSERT INTO work_blobs VALUES (?, ?)')
    this.findAsset = db.prepare('SELECT rel_path FROM assets WHERE sha256=? AND storage=?')
  }

  static open(path: string, ioEntry: URL): WorkFile {
    try {
      const file = identifyWorkFile(path)
      checkHeader(file.path)
      const lock = acquireEditLock(file.key)
      let db: Db | undefined
      try {
        db = openDb(file.path)
        db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=75;')
        validateSchema(db)
        durability(db)
        return new WorkFile(file.path, file.key, db, lock, ioEntry)
      } catch (error) {
        db?.close()
        lock.close()
        throw error
      }
    } catch (error) {
      fileError(error)
    }
  }

  private io(request: WorkIoRequest, progress?: (value: number, total: number) => void): Promise<WorkIoResult> {
    if (!this.worker) {
      const url = new URL(this.ioEntry.href)
      if (process.versions.electron) url.pathname = url.pathname.replace('/app.asar/', '/app.asar.unpacked/')
      const worker = new Worker(url, { workerData: this.path })
      this.worker = worker
      worker.on('message', (message: WorkIoMessage) => {
        const pending = this.pending.get(message.id)
        if (!pending) return
        if ('progress' in message) {
          pending.progress?.(message.progress, message.total)
          return
        }
        this.pending.delete(message.id)
        if ('error' in message) {
          const { code, message: details, errcode } = message.error
          pending.reject(code?.startsWith('PAGEM_') || code === 'NOT_A_FILE' ? new AppError(code, details) :
            Object.assign(new Error(details), { code, errcode }))
        } else pending.resolve(message.result)
      })
      const failed = (error: Error): void => {
        if (this.worker !== worker) return
        this.worker = undefined
        for (const job of this.pending.values()) job.reject(error)
        this.pending.clear()
      }
      worker.on('error', failed)
      worker.once('exit', (code) => failed(new Error('PageMesh storage worker exited: ' + code)))
    }
    const id = ++this.serial
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, progress })
      this.worker!.postMessage({ id, request })
    })
  }

  private cancellationFlag(signal: AbortSignal): { flag: Int32Array; release: () => void } {
    const flag = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
    const cancel = (): void => { Atomics.store(flag, 0, 1) }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    return { flag, release: () => signal.removeEventListener('abort', cancel) }
  }

  private ensureOpen(): void {
    if (this.closing) throw new AppError('PAGEM_BUSY', '笔记文件正在关闭。')
  }

  async importAsset(
    path: string, mime: string, maxBytes: number, signal: AbortSignal, progress: (bytes: number, total: number) => void,
    commit: (asset: AssetInput) => void
  ): Promise<void> {
    await this.importAssets([{ path, mime, maxBytes }], signal, progress, ([asset]) => commit(asset!))
  }

  async importAssets(
    files: AssetImportFile[] | ((stage: (files: AssetImportFile[]) => Promise<void>) => Promise<void>),
    signal: AbortSignal, progress: (bytes: number, total: number) => void,
    commit: (assets: AssetInput[]) => void
  ): Promise<void> {
    this.ensureOpen()
    if (this.busy) throw new AppError('PAGEM_BUSY', '请等待附件导入或保存副本完成。')
    this.active++
    const staged = new Set<string>()
    const cancelled = this.cancellationFlag(signal)
    const stage = async (inputs: AssetImportFile[]): Promise<void> => {
      const assets: AssetInput[] = []
      for (const { path, mime, maxBytes, name } of inputs) {
        signal.throwIfAborted()
        const id = randomUUID()
        staged.add(id)
        const prepared = await this.io({ kind: 'asset', id, path, mime, maxBytes, cancelled: cancelled.flag.buffer as SharedArrayBuffer }, progress)
        signal.throwIfAborted()
        if (!prepared) corrupt()
        const { sha256, bytes, width, height } = prepared
        const existing = this.findAsset.get(sha256, 'copy')?.rel_path as string | undefined
        assets.push({
          sha256, relPath: existing ?? id, mime, bytes, width, height,
          originalName: name ?? basename(path), storage: 'copy'
        })
      }
      signal.throwIfAborted()
      commit(assets)
      for (const asset of assets) staged.delete(asset.relPath)
    }
    try {
      if (typeof files === 'function') await files(stage)
      else await stage(files)
    } catch (error) {
      if (signal.aborted) throw new AppError('PAGEM_CANCELLED', '已取消导入。')
      fileError(error)
    } finally {
      for (const id of staged) await this.io({ kind: 'cleanup', id }).catch(console.error)
      cancelled.release()
      this.active--
    }
  }
  saveBuffer(buffer: Buffer, mime: string, originalName: string): AssetInput {
    this.ensureOpen()
    if (!buffer.length || buffer.length > 16 * CHUNK) throw new AppError('ASSET_TOO_LARGE', '快照为空或超过 16MB 上限')
    const sha256 = createHash('sha256').update(buffer).digest('hex')
    const existing = this.findAsset.get(sha256, 'copy')?.rel_path as string | undefined
    const id = existing ?? randomUUID()
    if (!existing) this.store.tx(() => {
      this.stageBlob.run(id, buffer.length)
      for (let start = 0; start < buffer.length; start += CHUNK) {
        this.writeChunk.run(id, start / CHUNK, buffer.subarray(start, start + CHUNK))
      }
    })
    return { sha256, relPath: id, mime, bytes: buffer.length, originalName, width: 0, height: 0, storage: 'copy' }
  }

  saveDataUrl(url: string, originalName: string): AssetInput {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i.exec(url)
    if (!match?.[1] || !match[2]) throw new AppError('INVALID_IMAGE', '截图格式不支持')
    return this.saveBuffer(Buffer.from(match[2], 'base64'), match[1], originalName)
  }

  *read(asset: ReturnType<Store['getAsset']>, start = 0, end = asset.bytes - 1): Generator<Uint8Array> {
    if (asset.storage !== 'copy' || !Number.isSafeInteger(asset.bytes) || asset.bytes < 1 || asset.bytes > MAX_VIDEO ||
        !/^[0-9a-f-]{36}$/.test(asset.relPath)) corrupt()
    for (let offset = start; offset <= end;) {
      this.ensureOpen()
      const ordinal = Math.floor(offset / CHUNK)
      const base = ordinal * CHUNK
      const length = Math.min(CHUNK, asset.bytes - base)
      const data = this.readChunk.get(asset.relPath, ordinal, length)?.data
      if (!(data instanceof Uint8Array) || data.length !== length) corrupt()
      const last = Math.min(base + length, end + 1)
      yield data.subarray(offset - base, last - base)
      offset = last
    }
  }

  async saveCopy(path: string, signal: AbortSignal, progress: (value: number) => void): Promise<void> {
    this.ensureOpen()
    if (this.active) throw new AppError('PAGEM_BUSY', '请等待附件导入或保存副本完成。')
    this.active++
    const cancelled = this.cancellationFlag(signal)
    try {
      await publishFile(path, async (temporary) => {
        signal.throwIfAborted()
        await this.io({ kind: 'copy', path: temporary, cancelled: cancelled.flag.buffer as SharedArrayBuffer },
          (done, total) => { if (!signal.aborted && total) progress(0.95 * done / total) })
        signal.throwIfAborted()
      })
    } catch (error) {
      if (signal.aborted) throw new AppError('PAGEM_COPY_CANCELLED', '已取消保存副本。')
      throw error
    } finally {
      cancelled.release()
      this.active--
    }
  }

  async maintain(): Promise<void> {
    this.ensureOpen()
    this.active++
    try {
      purgeUnused(this.store)
      await this.io({ kind: 'cleanup' })
    } finally {
      this.active--
    }
  }
  get busy(): boolean { return this.active > 0 }

  openNotebook(): ReturnType<Store['openNotebook']> {
    try {
      this.ensureOpen()
      return this.store.openNotebook(this.notebookId)
    } catch (error) {
      fileError(error)
    }
  }

  get connection(): Db { return this.db }

  async close(): Promise<void> {
    if (this.busy) throw new AppError('PAGEM_BUSY', '请等待附件导入或保存副本完成。')
    this.closing = true
    const worker = this.worker
    this.worker = undefined
    try {
      await worker?.terminate()
      this.db.close()
    } finally {
      this.editLock.close()
    }
  }
}
