/**
 * Чи є байти справжнім цілим зображенням. Два рівні: структура контейнера (працює будь-де)
 * і справжнє декодування браузером. Викликається до будь-якого запису.
 */
export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp'
export type Decoder = (blob: Blob) => Promise<void>

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(b: Uint8Array) {
  let c = 0xffffffff
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function isWholePng(b: Uint8Array) {
  if (![137, 80, 78, 71, 13, 10, 26, 10].every((x, i) => b[i] === x)) return false
  let data = false
  for (let at = 8; at + 12 <= b.length;) {
    const length = u32(b, at), end = at + 12 + length
    if (end > b.length || crc32(b.subarray(at + 4, end - 4)) !== u32(b, end - 4)) return false
    const type = ascii(b, at + 4, at + 8)
    if (at === 8 && (type !== 'IHDR' || length !== 13 || !u32(b, 16) || !u32(b, 20))) return false
    if (type === 'IDAT') data = true
    if (type === 'IEND') return data && end === b.length
    at = end
  }
  return false
}

/** Початок і кінець потоку JPEG; допускаємо лише нульове доповнення після кінця. */
function isWholeJpeg(b: Uint8Array) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return false
  let end = b.length
  while (end > 0 && b[end - 1] === 0) end--
  return b[end - 2] === 0xff && b[end - 1] === 0xd9
}

function isWholeWebp(b: Uint8Array) {
  if (b.length < 20 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 12) !== 'WEBP') return false
  const size = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0
  return size + 8 === b.length || size + 9 === b.length
}

const CONTAINER: Record<ImageType, (b: Uint8Array) => boolean> = { 'image/png': isWholePng, 'image/jpeg': isWholeJpeg, 'image/webp': isWholeWebp }

export const isWholeImage = (bytes: Uint8Array, type: string) => CONTAINER[type as ImageType]?.(bytes) ?? false

/** Декодування тим самим механізмом, яким фото показуватиметься. Поза браузером його немає. */
export const browserDecoder: Decoder = async (blob) => {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob)
    const ok = bitmap.width > 0 && bitmap.height > 0
    bitmap.close()
    if (!ok) throw new Error('порожнє зображення')
  } else if (typeof Image !== 'undefined') {
    const url = URL.createObjectURL(blob)
    try { const img = new Image(); img.src = url; await img.decode() } finally { URL.revokeObjectURL(url) }
  }
}
