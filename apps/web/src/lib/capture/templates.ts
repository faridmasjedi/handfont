// Reference shapes for every letter, taken from fonts installed on the computer (and from letters the person
// already drew). A cut-out letter is compared with them: how close is it to the letter it should be, and which
// letter does it look most like?
import type { GlyphSlot } from '../../langs/fa'

const FONT_NAMES = [
  'Geeza Pro', 'Al Bayan', 'Baghdad', 'Farisi', 'Nadeem', 'Damascus', 'DecoType Naskh', 'KufiStandardGK', 'Diwan Kufi',
  'Tahoma', 'Arial', 'Times New Roman', 'Noto Naskh Arabic', 'Noto Sans Arabic', 'Vazirmatn', 'Sahel', 'Segoe UI', 'Courier New',
]
const N = 32 // descriptor size

export interface Template {
  key: string
  source: string // font name, or 'mine'
  vec: Float32Array // normalised (zero mean, unit length) blurred ink density
  asp: number // width / height of the ink
}

/** Ink density of a canvas, fitted to N x N by its bounding box. */
export function describe(cv: HTMLCanvasElement): { vec: Float32Array; asp: number } | null {
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data
  let x1 = cv.width, y1 = cv.height, x2 = -1, y2 = -1
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 140) {
      const k = i / 4, x = k % cv.width, y = (k - x) / cv.width
      if (x < x1) x1 = x
      if (x > x2) x2 = x
      if (y < y1) y1 = y
      if (y > y2) y2 = y
    }
  }
  if (x2 < 0) return null
  const bw = x2 - x1 + 1, bh = y2 - y1 + 1
  const o = document.createElement('canvas')
  o.width = o.height = N
  const c = o.getContext('2d', { willReadFrequently: true })!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, N, N)
  c.imageSmoothingQuality = 'high'
  c.drawImage(cv, x1, y1, bw, bh, 1, 1, N - 2, N - 2)
  const q = c.getImageData(0, 0, N, N).data
  let g = new Float32Array(N * N)
  for (let i = 0; i < g.length; i++) g[i] = 1 - q[i * 4] / 255
  // one soft blur so a thin handwritten stroke and a thick printed stroke look alike
  const b = new Float32Array(N * N)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0, n = 0
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy
      if (xx >= 0 && yy >= 0 && xx < N && yy < N) { s += g[yy * N + xx]; n++ }
    }
    b[y * N + x] = s / n
  }
  g = b
  let mean = 0
  for (const v of g) mean += v
  mean /= g.length
  let nrm = 0
  for (let i = 0; i < g.length; i++) { g[i] -= mean; nrm += g[i] * g[i] }
  nrm = Math.sqrt(nrm) || 1
  for (let i = 0; i < g.length; i++) g[i] /= nrm
  return { vec: g, asp: bw / bh }
}

const similarity = (a: { vec: Float32Array; asp: number }, b: { vec: Float32Array; asp: number }) => {
  let dot = 0
  for (let i = 0; i < a.vec.length; i++) dot += a.vec[i] * b.vec[i]
  const r = Math.min(a.asp, b.asp) / Math.max(a.asp, b.asp)
  return dot * Math.sqrt(r) // shape match, a little less if the proportions differ
}

let cache: Template[] | null = null

/** Draw one letter in a font, sitting on a baseline at y=400 of a 400x500 pad (so it can also be used as a glyph). */
export function drawFontLetter(ch: string, font: string, size = 200): HTMLCanvasElement {
  const cv = document.createElement('canvas')
  cv.width = 400
  cv.height = 500
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 400, 500)
  ctx.fillStyle = '#000'
  ctx.font = `${size}px "${font}", serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.direction = 'rtl'
  ctx.fillText(ch, 200, 400)
  return cv
}

export function buildTemplates(slots: GlyphSlot[], mine: Record<string, string> = {}): Template[] {
  if (!cache) {
    cache = []
    for (const s of slots) {
      if (s.form === 'single' && !/^x:6f/.test(s.key)) continue // lam-alef etc. have no simple reference
      const seen = new Set<string>()
      for (const font of FONT_NAMES) {
        const d = describe(drawFontLetter(String.fromCodePoint(s.code), font))
        if (!d) continue
        const sig = Array.from(d.vec, (v) => Math.round(v * 40)).join(',') // fonts that fall back to the same one look identical: keep one
        if (seen.has(sig)) continue
        seen.add(sig)
        cache.push({ key: s.key, source: font, vec: d.vec, asp: d.asp })
      }
    }
  }
  const out = [...cache]
  for (const [key, path] of Object.entries(mine)) {
    const cv = document.createElement('canvas')
    cv.width = 400
    cv.height = 500
    const ctx = cv.getContext('2d', { willReadFrequently: true })!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 400, 500)
    ctx.fillStyle = '#000'
    ctx.fill(new Path2D(path), 'nonzero')
    const d = describe(cv)
    if (d) out.push({ key, source: 'mine', vec: d.vec, asp: d.asp })
  }
  return out
}

export interface Look {
  score: number // 0..1 how close to the letter it should be
  nearest: string // key of the letter it looks most like
  nearestScore: number
  rank: number // 1 = the expected letter is the closest of all
  font?: string // the font whose letter is closest to the expected letter
}

/** Compare a cut-out letter with all references. */
export function lookLike(cv: HTMLCanvasElement, expected: string, templates: Template[]): Look | null {
  const d = describe(cv)
  if (!d) return null
  const bestBy = new Map<string, { s: number; font: string }>()
  for (const t of templates) {
    const s = similarity(d, t)
    const cur = bestBy.get(t.key)
    if (!cur || s > cur.s) bestBy.set(t.key, { s, font: t.source })
  }
  const exp = bestBy.get(expected)
  if (!exp) return null
  const sorted = [...bestBy.entries()].sort((a, b) => b[1].s - a[1].s)
  const rank = sorted.findIndex(([k]) => k === expected) + 1
  const score = Math.max(0, Math.min(1, (exp.s - 0.2) / 0.45))
  return { score, nearest: sorted[0][0], nearestScore: sorted[0][1].s, rank, font: exp.font }
}
