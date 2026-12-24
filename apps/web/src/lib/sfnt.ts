// Minimal sfnt (OpenType) helpers: add / read a private table, so a font can carry its source project.

const u32 = (n: number) => n >>> 0

function checksum(b: Uint8Array): number {
  let sum = 0
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const full = b.byteLength - (b.byteLength % 4)
  for (let i = 0; i < full; i += 4) sum = u32(sum + dv.getUint32(i))
  if (b.byteLength % 4) {
    let last = 0
    for (let i = full; i < b.byteLength; i++) last |= b[i] << (24 - 8 * (i - full))
    sum = u32(sum + last)
  }
  return sum
}

interface Rec { tag: string; data: Uint8Array }

function parse(buf: ArrayBuffer): { version: number; recs: Rec[] } {
  const dv = new DataView(buf)
  const n = dv.getUint16(4)
  const recs: Rec[] = []
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16
    const tag = String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3))
    const off = dv.getUint32(o + 8), len = dv.getUint32(o + 12)
    recs.push({ tag, data: new Uint8Array(buf, off, len) })
  }
  return { version: dv.getUint32(0), recs }
}

export function readTable(buf: ArrayBuffer, tag: string): Uint8Array | null {
  try {
    return parse(buf).recs.find((r) => r.tag === tag)?.data ?? null
  } catch {
    return null
  }
}

export function addTable(buf: ArrayBuffer, tag: string, data: Uint8Array): ArrayBuffer {
  const { version, recs } = parse(buf)
  const all = [...recs.filter((r) => r.tag !== tag), { tag, data }].sort((a, b) => (a.tag < b.tag ? -1 : 1))
  const n = all.length
  let po = 1
  while (po * 2 <= n) po *= 2
  const searchRange = po * 16
  let pos = 12 + n * 16
  const offs = all.map((r) => {
    const o = pos
    pos += Math.ceil(r.data.byteLength / 4) * 4
    return o
  })
  const out = new Uint8Array(pos)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, version)
  dv.setUint16(4, n)
  dv.setUint16(6, searchRange)
  dv.setUint16(8, Math.log2(po))
  dv.setUint16(10, n * 16 - searchRange)
  let headAt = -1
  all.forEach((r, i) => {
    const o = 12 + i * 16
    for (let k = 0; k < 4; k++) dv.setUint8(o + k, r.tag.charCodeAt(k))
    out.set(r.data, offs[i])
    if (r.tag === 'head') {
      headAt = offs[i]
      dv.setUint32(offs[i] + 8, 0) // checkSumAdjustment is computed last
    }
    dv.setUint32(o + 4, checksum(out.subarray(offs[i], offs[i] + Math.ceil(r.data.byteLength / 4) * 4)))
    dv.setUint32(o + 8, offs[i])
    dv.setUint32(o + 12, r.data.byteLength)
  })
  if (headAt >= 0) dv.setUint32(headAt + 8, u32(0xb1b0afba - checksum(out)))
  return out.buffer
}

export const textBytes = (s: string) => new TextEncoder().encode(s)
export const bytesText = (b: Uint8Array) => new TextDecoder().decode(b)
