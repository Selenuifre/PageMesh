import * as electron from 'electron'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { ASSET_SCHEME, parseAssetId } from '../shared/assets'
import type { Store } from './store'
import type { WorkFile } from './work-file'

const { app, protocol } = electron

/** 必须在 app ready 之前调用。 */
export function registerAssetPrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ASSET_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
    }
  ])
}

function parseRange(header: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  const [, rawStart, rawEnd] = match
  if (!rawStart && !rawEnd) return null
  if (!rawStart) {
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    return { start: Math.max(0, size - suffix), end: size - 1 }
  }
  const start = Number(rawStart)
  const end = rawEnd ? Number(rawEnd) : size - 1
  if (!Number.isFinite(start) || start < 0 || start >= size) return null
  return { start, end: Math.min(Number.isFinite(end) ? end : size - 1, size - 1) }
}

export function handleAssetProtocol(store: Store, target: Electron.Protocol = protocol, work?: WorkFile): void {
  target.handle(ASSET_SCHEME, async (request) => {
    try {
      const assetId = parseAssetId(request.url)
      if (!assetId) return new Response('Not found', { status: 404 })
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
      const embedded = work && store.getBackground().image?.id !== assetId
      const asset = embedded ? work.store.getAsset(assetId) : store.getAsset(assetId)
      if (asset.storage !== 'copy') return new Response('Not found', { status: 404 })
      const filePath = embedded ? undefined : join(app.getPath('userData'), asset.relPath)
      const info = filePath ? await stat(filePath) : undefined
      if (info && !info.isFile()) return new Response('Not found', { status: 404 })
      const size = info?.size ?? asset.bytes
      if (!Number.isSafeInteger(size) || size < 1) return new Response('Not found', { status: 404 })
      const safeMime = /^(?:image\/(?:png|jpeg|gif|webp|avif|bmp)|video\/(?:mp4|webm|quicktime|x-m4v|ogg)|application\/(?:pdf|vnd\.openxmlformats-officedocument\.(?:wordprocessingml\.document|presentationml\.presentation)))$/i
      const streamFor = (start: number, end: number) => {
        const stream = filePath ? createReadStream(filePath, { start, end }) :
          Readable.from(work!.read(asset, start, end), { objectMode: false, highWaterMark: 128 * 1024 })
        return Readable.toWeb(stream, { strategy: { highWaterMark: 1024 * 1024, size: (chunk: Uint8Array) => chunk.byteLength } })
      }
      const headers = new Headers({
        'Content-Type': safeMime.test(asset.mime) ? asset.mime : 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=3600',
        'Access-Control-Allow-Origin': '*'
      })

      const rangeHeader = request.headers.get('range')
      if (rangeHeader) {
        const range = parseRange(rangeHeader, size)
        if (!range) {
          headers.set('Content-Range', `bytes */${size}`)
          return new Response(null, { status: 416, headers })
        }
        headers.set('Content-Length', String(range.end - range.start + 1))
        headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
        const stream = request.method === 'HEAD' ? null : streamFor(range.start, range.end)
        return new Response(stream as unknown as ConstructorParameters<typeof Response>[0], {
          status: 206,
          headers
        })
      }

      headers.set('Content-Length', String(size))
      const stream = request.method === 'HEAD' ? null : streamFor(0, size - 1)
      return new Response(stream as unknown as ConstructorParameters<typeof Response>[0], {
        status: 200,
        headers
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}
