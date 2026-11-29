import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { DatabaseSync, backup } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { AppError, Store } from './store'
import { imageDimensions } from './image-header'
import { WORK_ASSET_BATCH, WORK_ASSET_CHUNK, WORK_MAX_BYTES } from '../shared/work-file'

export type WorkIoRequest =
  | { kind: 'asset'; id: string; path: string; mime: string; maxBytes: number; cancelled: SharedArrayBuffer }
  | { kind: 'cleanup'; id?: string }
  | { kind: 'copy'; path: string; cancelled: SharedArrayBuffer }

export type WorkIoResult = { sha256: string; bytes: number; width: number; height: number } | undefined
export type WorkIoMessage =
  | { id: number; progress: number; total: number }
  | { id: number; result: WorkIoResult }
  | { id: number; error: { code?: string; message: string; errcode?: number } }

const port = parentPort!
const db = new DatabaseSync(workerData as string, { timeout: 1500, allowExtension: false })
db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA synchronous=EXTRA;')
const pageSize = Number(db.prepare('PRAGMA page_size').get()?.page_size)
db.exec('PRAGMA max_page_count=' + Math.floor(WORK_MAX_BYTES / pageSize))

const stageBlob = db.prepare('INSERT INTO work_blobs VALUES (?, ?)')
const writeChunk = db.prepare('INSERT INTO work_chunks VALUES (?, ?, ?)')
const store = new Store(db)

function checkCancelled(flag: SharedArrayBuffer): void {
  if (Atomics.load(new Int32Array(flag), 0)) throw new AppError('PAGEM_CANCELLED', '已取消导入。')
}

function removeBlobs(target: DatabaseSync, only?: string): void {
  const orphans = target.prepare('SELECT id FROM work_blobs WHERE NOT EXISTS (SELECT 1 FROM assets WHERE rel_path=work_blobs.id)')
  const ids = only ? [{ id: only }] : orphans.all() as { id: string }[]
  const deleteBatch = target.prepare('DELETE FROM work_chunks WHERE blob_id=? AND ordinal IN' +
    ' (SELECT ordinal FROM work_chunks WHERE blob_id=? ORDER BY ordinal LIMIT ?)')
  const remove = target.prepare('DELETE FROM work_blobs WHERE id=?')
  for (const { id } of ids) {
    while (Number(deleteBatch.run(id, id, WORK_ASSET_BATCH).changes) > 0) {
      // Keep each rollback journal bounded even when a cancelled import spans gigabytes.
    }
    remove.run(id)
  }
}

async function stageFile(
  request: Extract<WorkIoRequest, { kind: 'asset' }>, progress: (bytes: number, total: number) => void
): Promise<WorkIoResult> {
  const file = await open(request.path, 'r')
  try {
    const info = await file.stat()
    if (!info.isFile()) throw new AppError('NOT_A_FILE', '只能导入文件')
    if (info.size < 1 || info.size > request.maxBytes) {
      throw new AppError('PAGEM_ASSET_LIMIT', '附件为空或超过大小上限（' + request.maxBytes / WORK_ASSET_CHUNK + ' MiB）。')
    }
    checkCancelled(request.cancelled)
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(Math.min(info.size, WORK_ASSET_BATCH * WORK_ASSET_CHUNK))
    let offset = 0
    let width = 0
    let height = 0
    let lastProgress = Date.now()
    stageBlob.run(request.id, info.size)
    progress(0, info.size)
    while (offset < info.size) {
      checkCancelled(request.cancelled)
      const size = Math.min(buffer.length, info.size - offset)
      let read = 0
      while (read < size) {
        const next = await file.read(buffer, read, size - read, offset + read)
        if (!next.bytesRead) throw new AppError('PAGEM_ASSET_CHANGED', '导入过程中原文件发生变化。')
        read += next.bytesRead
      }
      if (!offset && request.mime.startsWith('image/')) {
        const dimensions = imageDimensions(request.mime, buffer.subarray(0, size))
        if (!dimensions || dimensions.width < 1 || dimensions.height < 1) {
          throw new AppError('PAGEM_IMAGE_HEADER', '无法读取图片尺寸，请检查文件格式。')
        }
        if (dimensions.width > 32768 || dimensions.height > 32768 || dimensions.width * dimensions.height > 64_000_000) {
          throw new AppError('PAGEM_IMAGE_PIXELS', '图片超过尺寸上限（6400 万像素或单边 32768 像素）。')
        }
        width = dimensions.width
        height = dimensions.height
      }
      hash.update(buffer.subarray(0, size))
      store.tx(() => {
        for (let start = 0; start < size; start += WORK_ASSET_CHUNK) {
          writeChunk.run(request.id, (offset + start) / WORK_ASSET_CHUNK, buffer.subarray(start, Math.min(start + WORK_ASSET_CHUNK, size)))
        }
      })
      offset += size
      const now = Date.now()
      if (now - lastProgress >= 100 || offset === info.size) {
        progress(offset, info.size)
        lastProgress = now
      }
    }
    const after = await file.stat()
    if (after.mtimeMs !== info.mtimeMs || after.size !== info.size) {
      throw new AppError('PAGEM_ASSET_CHANGED', '导入过程中原文件发生变化。')
    }
    checkCancelled(request.cancelled)
    return { sha256: hash.digest('hex'), bytes: info.size, width, height }
  } finally {
    await file.close()
  }
}

async function saveCopy(
  request: Extract<WorkIoRequest, { kind: 'copy' }>, progress: (done: number, total: number) => void
): Promise<void> {
  checkCancelled(request.cancelled)
  let lastProgress = 0
  await backup(db, request.path, { rate: 1024, progress: ({ totalPages, remainingPages }) => {
    const now = Date.now()
    if (now - lastProgress >= 125) {
      progress(totalPages - remainingPages, totalPages)
      lastProgress = now
    }
  } })
  checkCancelled(request.cancelled)
  const output = new DatabaseSync(request.path, { allowExtension: false })
  try {
    output.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA synchronous=EXTRA;')
    const copy = new Store(output)
    copy.purgeDeletedPages()
    copy.releaseUnusedAssets(() => true, false)
    removeBlobs(output)
    checkCancelled(request.cancelled)
    output.exec('VACUUM')
    checkCancelled(request.cancelled)
  } finally {
    output.close()
  }
}

port.on('message', async ({ id, request }: { id: number; request: WorkIoRequest }) => {
  const progress = (done: number, total: number): void => port.postMessage({ id, progress: done, total })
  try {
    let result: WorkIoResult
    if (request.kind === 'asset') result = await stageFile(request, progress)
    else if (request.kind === 'copy') await saveCopy(request, progress)
    else removeBlobs(db, request.id)
    port.postMessage({ id, result })
  } catch (cause) {
    const error = cause as Error & { code?: string; errcode?: number }
    port.postMessage({ id, error: { code: error.code, message: error.message, errcode: error.errcode } })
  }
})

