type Dimensions = { width: number; height: number }

function jpeg(data: Buffer): Dimensions | undefined {
  if (data[0] !== 0xff || data[1] !== 0xd8) return
  const frames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
  for (let offset = 2; offset + 4 <= data.length;) {
    if (data[offset++] !== 0xff) return
    while (data[offset] === 0xff) offset++
    const marker = data[offset++]
    if (marker === undefined || marker === 0xda || marker === 0xd9 || offset + 2 > data.length) return
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    const size = data.readUInt16BE(offset)
    if (size < 2 || offset + size > data.length) return
    if (frames.has(marker) && size >= 7) return { width: data.readUInt16BE(offset + 5), height: data.readUInt16BE(offset + 3) }
    offset += size
  }
}

function webp(data: Buffer): Dimensions | undefined {
  if (data.length < 30 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WEBP') return
  const chunk = data.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return { width: 1 + data.readUIntLE(24, 3), height: 1 + data.readUIntLE(27, 3) }
  if (chunk === 'VP8L' && data[20] === 0x2f) {
    const size = data.readUInt32LE(21)
    return { width: 1 + (size & 0x3fff), height: 1 + ((size >>> 14) & 0x3fff) }
  }
  if (chunk === 'VP8 ' && data[23] === 0x9d && data[24] === 0x01 && data[25] === 0x2a) {
    return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff }
  }
}

function avif(data: Buffer): Dimensions | undefined {
  let largest: Dimensions | undefined
  const scan = (from: number, to: number, depth: number): void => {
    if (depth > 4) return
    for (let offset = from; offset + 8 <= to;) {
      const type = data.toString('ascii', offset + 4, offset + 8)
      let header = 8
      let size = data.readUInt32BE(offset)
      if (size === 1) {
        if (offset + 16 > to) return
        header = 16
        size = Number(data.readBigUInt64BE(offset + 8))
      } else if (size === 0) size = to - offset
      if (!Number.isSafeInteger(size) || size < header || size > to - offset) return
      const start = offset + header
      if (type === 'ispe' && size >= header + 12) {
        const width = data.readUInt32BE(start + 4)
        const height = data.readUInt32BE(start + 8)
        if (!largest || width * height > largest.width * largest.height) largest = { width, height }
      } else if (type === 'meta' || type === 'iprp' || type === 'ipco') {
        scan(start + (type === 'meta' ? 4 : 0), offset + size, depth + 1)
      }
      offset += size
    }
  }
  if (data.toString('ascii', 4, 8) === 'ftyp') scan(0, data.length, 0)
  return largest
}

/** Read dimensions from file headers without decoding pixels on the main thread. */
export function imageDimensions(mime: string, data: Buffer): Dimensions | undefined {
  switch (mime) {
    case 'image/png':
      if (data.length >= 24 && data.readBigUInt64BE(0) === 0x89504e470d0a1a0an && data.toString('ascii', 12, 16) === 'IHDR') {
        return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
      }
      break
    case 'image/jpeg':
      return jpeg(data)
    case 'image/gif':
      if (data.length >= 10 && /^GIF8[79]a$/.test(data.toString('ascii', 0, 6))) {
        return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) }
      }
      break
    case 'image/bmp':
      if (data.length >= 26 && data.toString('ascii', 0, 2) === 'BM') {
        return data.readUInt32LE(14) === 12 ? { width: data.readUInt16LE(18), height: data.readUInt16LE(20) } :
          { width: data.readInt32LE(18), height: Math.abs(data.readInt32LE(22)) }
      }
      break
    case 'image/webp':
      return webp(data)
    case 'image/avif':
      return avif(data)
  }
}
