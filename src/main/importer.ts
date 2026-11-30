import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { nativeImage } from 'electron'
import { detectImportFormat, pageNameFromFile } from '../shared/import'
import type { ImportResult } from '../shared/types'
import { AppError, type AssetInput, type Store } from './store'
import { MAX_DOCUMENT, MAX_VIDEO, type WorkFile } from './work-file'
import { importLegacyPresentation } from './ppt-conversion'
import type { ImportProgress } from '../shared/api'

const MAX_FILE_BYTES = 512 * 1024 * 1024
const MAX_TEXT_BYTES = 5 * 1024 * 1024
const MAX_SNAPSHOT_BYTES = 16 * 1024 * 1024

function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function hashBuffer(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

async function writeAssetFile(userData: string, relPath: string, sourcePath?: string, buffer?: Buffer): Promise<void> {
  const target = join(userData, relPath)
  await mkdir(dirname(target), { recursive: true })
  try {
    await stat(target)
    return
  } catch {
    // 目标不存在，写入
  }
  const temp = `${target}.${randomUUID()}.tmp`
  try {
    if (buffer) await writeFile(temp, buffer)
    else if (sourcePath) await copyFile(sourcePath, temp)
    else throw new AppError('INVALID_ASSET', '缺少文件来源')
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

function imageSize(input: string | Buffer, fromBuffer: boolean): { width: number; height: number } {
  try {
    const image = fromBuffer
      ? nativeImage.createFromBuffer(input as Buffer)
      : nativeImage.createFromPath(input as string)
    if (image.isEmpty()) return { width: 0, height: 0 }
    return image.getSize()
  } catch {
    return { width: 0, height: 0 }
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return String(error)
}

/** 把本地文件复制进资产库；同内容只存一份，返回可直接入库的资产信息。 */
export async function importBackgroundImage(userData: string, path: string): Promise<AssetInput> {
  const format = detectImportFormat(path)
  if (format?.format !== 'image') throw new AppError('INVALID_IMAGE', '请选择受支持的图片')
  return assetFromFile(userData, path, format.ext)
}

async function assetFromFile(userData: string, filePath: string, ext: string): Promise<AssetInput> {
  const info = await stat(filePath)
  if (!info.isFile()) throw new AppError('NOT_A_FILE', '只能导入文件')
  if (info.size > MAX_FILE_BYTES) throw new AppError('FILE_TOO_LARGE', '文件超过 512MB 上限')
  const sha256 = await hashFile(filePath)
  const relPath = `assets/${sha256.slice(0, 2)}/${sha256}.${ext}`
  await writeAssetFile(userData, relPath, filePath)
  const size = imageSize(filePath, false)
  return {
    sha256,
    relPath,
    mime: detectImportFormat(`x.${ext}`)?.mime ?? 'application/octet-stream',
    bytes: info.size,
    width: size.width,
    height: size.height,
    originalName: basename(filePath),
    storage: 'copy'
  }
}

export async function importPaths(
  store: Store,
  notebookId: string,
  paths: string[],
  embedded: { work: WorkFile; signal: AbortSignal; progress: (value: ImportProgress) => void }
): Promise<ImportResult> {
  // 不存在时尽早失败，避免逐个文件报同一个错
  store.listPages(notebookId)

  const pages: ImportResult['pages'] = []
  const errors: ImportResult['errors'] = []

  for (const filePath of paths) {
    const fileName = basename(filePath)
    try {
      embedded.signal.throwIfAborted()
      const detected = detectImportFormat(fileName)
      if (!detected) throw new AppError('UNSUPPORTED_TYPE', '不支持这种文件类型')
      const info = await stat(filePath)
      const name = pageNameFromFile(fileName)

      if (detected.text) {
        if (info.size > MAX_TEXT_BYTES) throw new AppError('TEXT_TOO_LARGE', '文本超过 5MB 上限')
        const raw = await readFile(filePath, { encoding: 'utf8', signal: embedded.signal })
        const detail = store.importPage(notebookId, {
          name,
          format: detected.format,
          content: raw.replace(/^\uFEFF/, '')
        })
        pages.push(detail)
        continue
      }

      if (detected.ext === 'ppt') {
        await embedded.work.importAssets(
          (stage) => {
            embedded.progress({ name: fileName, bytes: 0, total: 0 })
            return importLegacyPresentation(filePath, MAX_DOCUMENT, embedded.signal, (original, preview, previewMime) => stage([
              { path: preview, mime: previewMime, name: name + '.pptx', maxBytes: MAX_DOCUMENT },
              { path: original, mime: detected.mime, name: fileName, maxBytes: MAX_DOCUMENT }
            ]))
          },
          embedded.signal, (bytes, total) => embedded.progress({ name: fileName, bytes, total }),
          ([asset, originalAsset]) => {
            pages.push(store.importPage(notebookId, { name, format: 'pptx', asset, originalAsset }))
          }
        )
        continue
      }

      const maxBytes = detected.format === 'video' ? MAX_VIDEO : detected.format === 'image' ? 64 * 1024 ** 2 : MAX_DOCUMENT
      await embedded.work.importAsset(filePath, detected.mime, maxBytes, embedded.signal,
        (bytes, total) => embedded.progress({ name: fileName, bytes, total }),
        (asset) => { pages.push(store.importPage(notebookId, { name, format: detected.format, asset })) })
    } catch (error) {
      errors.push({ name: fileName, message: embedded.signal.aborted ? '已取消导入。' : errorText(error) })
      if (embedded.signal.aborted) break
    }
  }

  return { pages, errors }
}

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/

/** 保存二进制资产（网页截图 / PDF 存档）。 */
export async function saveBufferAsset(
  userData: string,
  buffer: Buffer,
  mime: string,
  originalName: string
): Promise<AssetInput> {
  if (buffer.byteLength === 0) throw new AppError('INVALID_ASSET', '内容为空')
  if (buffer.byteLength > MAX_SNAPSHOT_BYTES) throw new AppError('ASSET_TOO_LARGE', '快照超过 16MB 上限')
  const ext =
    mime === 'application/pdf' ? 'pdf' : mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
  const folder = mime === 'application/pdf' ? 'archives' : 'snapshots'
  const sha256 = hashBuffer(buffer)
  const relPath = `${folder}/${sha256.slice(0, 2)}/${sha256}.${ext}`
  await writeAssetFile(userData, relPath, undefined, buffer)
  const size = imageSize(buffer, true)
  return {
    sha256,
    relPath,
    mime,
    bytes: buffer.byteLength,
    width: mime === 'application/pdf' ? 0 : size.width,
    height: mime === 'application/pdf' ? 0 : size.height,
    originalName,
    storage: 'copy'
  }
}

/** 保存图片/视频帧快照，返回资产信息。 */
export async function saveDataUrlAsset(userData: string, dataUrl: string, originalName: string): Promise<AssetInput> {
  const match = DATA_URL.exec(dataUrl)
  if (!match) throw new AppError('INVALID_IMAGE', '截图格式不支持')
  const mime = match[1] as string
  const base64 = match[2] as string
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.byteLength === 0) throw new AppError('INVALID_IMAGE', '截图内容为空')
  return saveBufferAsset(userData, buffer, mime, originalName)
}
