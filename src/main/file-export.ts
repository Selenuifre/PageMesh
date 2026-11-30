import { createWriteStream } from 'node:fs'
import { copyFile, mkdtemp, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import type { WorkFile } from './work-file'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { openPromise, type Entry, type ZipFile } from 'yauzl'
import { ZipFile as ZipWriter } from 'yazl'
import { buildExcerptContent } from '../shared/excerpt'
import { detectImportFormat, extensionOf, IMPORT_EXTENSIONS } from '../shared/import'
import { filenameForExport } from '../shared/naming'
import type { FacetContent } from '../shared/types'
import { AppError, type Store } from './store'

const WORD_NAMESPACES = [
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main'
]
const MAX_WORD_XML = 32 * 1024 ** 2
const MAX_WORD_CONTENT = 2 * 1024 ** 3

export interface FileExportLabels {
  suffix: string
  appendix: string
  excerpt: (page?: number) => string
}

export function exportFileSpec(facet: FacetContent, pageName: string, suffix: string): { filename: string; extension: string } {
  if (facet.format === 'markdown') return { filename: filenameForExport(pageName + suffix, 'md'), extension: 'md' }
  const { format } = facet
  const asset = facet.originalAsset ?? facet.asset
  if (!asset || asset.storage === 'url') throw new AppError('FILE_EXPORT_UNAVAILABLE', '当前内容页没有可导出的本地文件。')
  const original = basename(asset.name)
  const extension = extensionOf(original)
  const known = detectImportFormat(original)?.format === format ? extension : IMPORT_EXTENSIONS.find((key) => {
    const detected = detectImportFormat('file.' + key)
    return detected?.format === format && detected.mime === asset.mime
  })
  if (!known) throw new AppError('FILE_EXPORT_UNAVAILABLE', '当前内容页没有可导出的本地文件。')
  const stem = original && extension ? original.slice(0, -(extension.length + 1)) : pageName
  return { filename: filenameForExport(stem + suffix, known), extension: known }
}

function isWithin(root: string, target: string): boolean {
  const path = relative(root, target)
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

function badWordFile(): never {
  throw new AppError('WORD_EXPORT_INVALID', '无法在此 Word 文件中写入注释，请检查文档是否损坏或加密。')
}

async function readWordXml(archive: ZipFile, entry: Entry): Promise<string> {
  if (entry.uncompressedSize > MAX_WORD_XML) badWordFile()
  const chunks: Buffer[] = []
  for await (const chunk of await archive.openReadStreamPromise(entry)) chunks.push(chunk as Buffer)
  const data = Buffer.concat(chunks)
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: true }).decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be', { fatal: true }).decode(data)
  return new TextDecoder('utf-8', { fatal: true }).decode(data)
}

function appendWordAnnotations(xml: string, notes: WordNote[], labels: FileExportLabels): Buffer {
  if (/<!DOCTYPE/i.test(xml)) badWordFile()
  // Output bytes are UTF-8 even if the source XML was encoded as UTF-16.
  const source = xml.replace(/^\s*<\?xml\s[^?]*\?>/, '')
  const doc = new DOMParser({ errorHandler: badWordFile }).parseFromString(source, 'application/xml')
  const root = doc.documentElement
  const ns = root?.namespaceURI
  if (!ns || !WORD_NAMESPACES.includes(ns) || root.localName !== 'document') badWordFile()

  const body = doc.getElementsByTagNameNS(ns, 'body').item(0)
  if (!body || body.parentNode !== root) badWordFile()
  const section = body.lastChild && Array.from(body.childNodes).reverse()
    .find((node) => node.nodeType === 1 && (node as Element).namespaceURI === ns && (node as Element).localName === 'sectPr')
  const anchor = section || null
  const element = (name: string): Element => doc.createElementNS(ns, 'w:' + name)
  function paragraph(text: string, style?: 'title' | 'heading' | 'quote'): void {
    const p = element('p')
    if (style === 'title' || style === 'heading') {
      const properties = p.appendChild(element('pPr'))
      const spacing = properties.appendChild(element('spacing'))
      spacing.setAttributeNS(ns, 'w:before', '200')
      spacing.setAttributeNS(ns, 'w:after', '100')
      if (style === 'title') properties.insertBefore(element('pageBreakBefore'), spacing)
    }
    const run = p.appendChild(element('r'))
    if (style) {
      const properties = run.appendChild(element('rPr'))
      if (style === 'quote') properties.appendChild(element('i'))
      else properties.appendChild(element('b'))
      if (style === 'title') properties.appendChild(element('sz')).setAttributeNS(ns, 'w:val', '32')
    }
    const value = run.appendChild(element('t'))
    value.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
    // XML 1.0 forbids some control characters even in escaped text.
    value.appendChild(doc.createTextNode(text.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd')))
    body!.insertBefore(p, anchor)
  }
  paragraph(labels.appendix, 'title')
  for (const note of notes) {
    paragraph(note.name, 'heading')
    if (note.quote) {
      paragraph(labels.excerpt(note.page))
      for (const line of note.quote.split(/\r\n|\n|\r/)) paragraph(line, 'quote')
    }
    for (const line of note.content.split(/\r\n|\n|\r/)) if (line || note.content) paragraph(line)
  }
  const result = Buffer.from(new XMLSerializer().serializeToString(doc, false, undefined, { requireWellFormed: true }))
  if (result.length > MAX_WORD_XML) badWordFile()
  return result
}

interface WordNote {
  name: string
  quote: string
  page?: number
  content: string
}

async function writeAnnotatedWord(source: string, temporary: string, notes: WordNote[], labels: FileExportLabels): Promise<void> {
  let archive: ZipFile | undefined
  try {
    archive = await openPromise(source, { autoClose: false, lazyEntries: true, strictFileNames: true, validateEntrySizes: true })
    const entries = new Map<string, Entry>()
    if (archive.entryCount > 20_000) badWordFile()
    let bytes = 0
    for await (const entry of archive.eachEntry()) {
      bytes += entry.uncompressedSize
      if (bytes > MAX_WORD_CONTENT || entries.has(entry.fileName) || entry.isEncrypted() || !entry.canDecodeFileData()) badWordFile()
      if (entry.fileName.startsWith('_xmlsignatures/')) {
        throw new AppError('WORD_EXPORT_SIGNED', '此 Word 文档带有数字签名。请先准备一份可编辑的副本。')
      }
      entries.set(entry.fileName, entry)
    }
    const relationshipsEntry = entries.get('_rels/.rels')
    if (!relationshipsEntry) badWordFile()
    const relationships = await readWordXml(archive, relationshipsEntry)
    if (/<!DOCTYPE/i.test(relationships)) badWordFile()
    const sourceRelationships = new DOMParser({ errorHandler: badWordFile }).parseFromString(relationships, 'application/xml')
    const main = Array.from(sourceRelationships.getElementsByTagNameNS('http://schemas.openxmlformats.org/package/2006/relationships', 'Relationship'))
      .find((node) => /^(?:http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006|http:\/\/purl\.oclc\.org\/ooxml\/officeDocument)\/relationships\/officeDocument$/
        .test(node.getAttribute('Type') ?? '') && node.getAttribute('TargetMode') !== 'External')
    const name = decodeURIComponent(main?.getAttribute('Target') ?? '').replace(/^\//, '')
    const document = entries.get(name)
    if (!document) badWordFile()
    const xml = appendWordAnnotations(await readWordXml(archive, document), notes, labels)

    const writer = new ZipWriter()
    const output = writer.outputStream as Readable
    writer.on('error', (error: Error) => output.destroy(error))
    const copy = pipeline(output, createWriteStream(temporary, { flags: 'wx' }))
    try {
      for (const [path, entry] of entries) {
        if (path === name) writer.addBuffer(xml, path)
        else if (path.endsWith('/')) writer.addEmptyDirectory(path)
        else writer.addReadStreamLazy(path, { size: entry.uncompressedSize }, (done) => {
          archive!.openReadStreamPromise(entry).then((stream) => done(null, stream), (error) => done(error, null!))
        })
      }
      writer.end()
    } catch (error) {
      output.destroy(error as Error)
    }
    await copy
  } catch (error) {
    if (error instanceof AppError || (error as NodeJS.ErrnoException).path) throw error
    badWordFile()
  } finally {
    archive?.close()
  }
}

function wordNotes(store: Store, facet: FacetContent, name: string): WordNote[] {
  return store.listExcerptMarks(facet.facetId).flatMap((mark) => {
    if (mark.selector.type !== 'text') return []
    const note = store.getFacet(mark.facetId)
    const quote = mark.selector.quote
    const generated = buildExcerptContent({ kind: 'text', sourceName: name, quote })
    return [{ name: mark.name, quote, page: mark.selector.page, content: note.format === 'markdown' && note.content !== generated ? note.content : '' }]
  })
}

export async function writeEmbeddedAsset(work: WorkFile, asset: ReturnType<Store['getAsset']>, path: string): Promise<void> {
  await pipeline(Readable.from(work.read(asset), { objectMode: false, highWaterMark: 128 * 1024 }),
    createWriteStream(path, { flags: 'wx' }))
}

export async function exportCurrentFile(store: Store, userData: string, facetId: string, path: string, labels: FileExportLabels, work?: WorkFile): Promise<void> {
  let staged: string | undefined
  try {
    const facet = store.getFacet(facetId)
    const { name } = store.getPage(facet.pageId)
    const { extension } = exportFileSpec(facet, name, labels.suffix)
    if (extensionOf(path) !== extension) throw new AppError('FILE_EXPORT_EXTENSION', '请选择与内容页相同的文件格式。')

    const root = await realpath(userData)
    const targetDir = await realpath(dirname(path))
    const destination = join(targetDir, basename(path))
    const existing = await realpath(destination).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return destination
    })
    if (isWithin(root, targetDir) || isWithin(root, existing)) {
      throw new AppError('FILE_EXPORT_DESTINATION', '请选择 PageMesh 数据目录之外的保存位置。')
    }

    const reference = facet.originalAsset ?? facet.asset
    const asset = reference && store.getAsset(reference.id)
    let source: string | undefined
    if (asset && !work) {
      source = asset.storage === 'link' ? asset.sourcePath ?? undefined : join(root, asset.relPath)
      const onDisk = source && await realpath(source).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
        return undefined
      })
      if (!onDisk || !(await stat(onDisk)).isFile() || (asset.storage === 'copy' && !isWithin(root, onDisk))) {
        throw new AppError('FILE_EXPORT_MISSING', '找不到要导出的文件。')
      }
      if (relative(onDisk, existing) === '') throw new AppError('FILE_EXPORT_DESTINATION', '请选择不同的文件名或保存位置。')
      source = onDisk
    }

    staged = await mkdtemp(join(targetDir, '.pagem-export-'))
    const temporary = join(staged, 'export')
    if (facet.format === 'markdown') await writeFile(temporary, facet.content, { encoding: 'utf8', flag: 'wx' })
    else if (asset && work) {
      const notes = facet.format === 'docx' ? wordNotes(store, facet, name) : []
      const input = notes.length ? join(staged, 'source.docx') : temporary
      await writeEmbeddedAsset(work, asset, input)
      if (notes.length) await writeAnnotatedWord(input, temporary, notes, labels)
    } else if (source) {
      const notes = facet.format === 'docx' ? wordNotes(store, facet, name) : []
      if (notes.length) await writeAnnotatedWord(source, temporary, notes, labels)
      else await copyFile(source, temporary)
    } else throw new AppError('FILE_EXPORT_UNAVAILABLE', '当前内容页没有可导出的本地文件。')
    await rename(temporary, destination)
  } catch (error) {
    if (error instanceof AppError) throw error
    console.error('[files] export failed', error)
    throw new AppError('FILE_EXPORT_FAILED', '无法导出文件。请检查目标位置、磁盘空间和文件占用情况。')
  } finally {
    if (staged) await rm(staged, { recursive: true, force: true }).catch((error: unknown) => {
      console.error('[files] failed to clean temporary export', error)
    })
  }
}
