// Reads a word by writing candidate words with the person's own font and seeing which one looks most like the picture.
// The text in the picture was set in that same font, so the right word matches almost exactly; a word the list does not
// know matches nothing well, and that is what makes it red.
//
// Two steps keep it fast and exact:
//   1. every candidate is drawn once, in the background, as a very small picture; a cut-out word is compared with all the
//      candidates of about the same proportions (cheap), which gives a short list;
//   2. the words on the short list are drawn again at exactly the size of the cut-out and compared pixel by pixel.
import { components } from '../capture/cc'
import type { WordCut } from './segment'

// settings kept together so they can be tuned
export const cfg = { GW: 48, GH: 16, blur: 1, short: 8, aspectTol: 0.1, prior: 0.004, pieceCost: 0.04 }

export interface Alt { text: string; score: number }
export interface WordResult { text: string; score: number; margin: number; alts: Alt[]; scale: number }

/** Words, plus the marks that stick to the most common ones, the marks alone and numbers. */
export function buildCandidates(words: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const add = (t: string) => { if (!seen.has(t)) { seen.add(t); out.push(t) } }
  const marks = ['.', '،', '؟', '!', ':', '؛', '-', '(', ')', '«', '»', '…']
  const digits = (n: number) => [...String(n)].map((d) => String.fromCodePoint(0x06f0 + +d)).join('')
  for (const w of words.slice(0, 400)) add(w)
  for (const m of marks) add(m)
  for (let n = 0; n < 1000; n++) add(digits(n))
  for (let n = 1300; n < 1450; n++) add(digits(n))
  words.forEach((w, i) => {
    if (i < 25000) add(w)
  })
  // Persian sets some words with a half space (the invisible joiner): می‌کنم, نمی‌دانم, کتاب‌ها. The list has them without it.
  const ZWNJ = '\u200c'
  words.slice(0, 25000).forEach((w) => {
    if (w.length > 3 && w.startsWith('نمی')) add('نمی' + ZWNJ + w.slice(3))
    else if (w.length > 3 && w.startsWith('می')) add('می' + ZWNJ + w.slice(2))
  })
  words.slice(0, 3000).forEach((w) => {
    if (w.length >= 3 && !w.endsWith('ها') && !w.endsWith('ان')) { add(w + ZWNJ + 'ها'); add(w + ZWNJ + 'های') }
  })
  words.slice(0, 2000).forEach((w) => { for (const m of ['.', '،', '؟', '!', ':', '؛']) add(w + m) })
  return out
}

/** Ink (1) or grey picture of a box, cut into a small grid, lightly blurred and normalised (zero mean, length 1). */
function gridOf(src: ArrayLike<number>, w: number, box: { x1: number; y1: number; x2: number; y2: number }, ink: (v: number) => number): Float32Array {
  const { GW, GH } = cfg
  const bw = box.x2 - box.x1 + 1, bh = box.y2 - box.y1 + 1
  const g = new Float32Array(GW * GH)
  const cnt = new Float32Array(GW * GH)
  for (let y = box.y1; y <= box.y2; y++) {
    const gy = Math.min(GH - 1, Math.floor(((y - box.y1) / bh) * GH))
    for (let x = box.x1; x <= box.x2; x++) {
      const gx = Math.min(GW - 1, Math.floor(((x - box.x1) / bw) * GW))
      const k = gy * GW + gx
      cnt[k]++
      g[k] += ink(src[y * w + x])
    }
  }
  for (let i = 0; i < g.length; i++) g[i] = cnt[i] ? g[i] / cnt[i] : 0
  const b = new Float32Array(g.length)
  const r = cfg.blur
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    let s = 0, n = 0
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy
      if (xx >= 0 && xx < GW && yy >= 0 && yy < GH) { const wt = dx === 0 && dy === 0 ? 2 : 1; s += g[yy * GW + xx] * wt; n += wt }
    }
    b[y * GW + x] = s / n
  }
  return normalise(b)
}

function normalise(b: Float32Array): Float32Array {
  let m = 0
  for (const v of b) m += v
  m /= b.length
  let norm = 0
  for (let i = 0; i < b.length; i++) { b[i] -= m; norm += b[i] * b[i] }
  norm = Math.sqrt(norm) || 1
  for (let i = 0; i < b.length; i++) b[i] /= norm
  return b
}

const REF_PX = 64

export class WordReader {
  private family: string
  candidates: string[]
  private cv: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private grids = new Int8Array(0) // each candidate's small picture (scaled to -127..127)
  aspect = new Float32Array(0) // ink width / height of each candidate
  private h64 = new Float32Array(0) // ink height at REF_PX, to draw a candidate at the size of a cut-out
  private pieces = new Uint8Array(0)
  ready = 0 // how many candidates are drawn so far
  /** the empty space between two words of this font at REF_PX (a space plus the margins of the letters beside it) */
  spaceGap = 0.36 * REF_PX
  private fine = new Map<string, Float32Array | null>()
  /** words the person taught us (in the order they were learned); checked together with the list, and slightly preferred */
  private learned: { text: string; g: Int8Array; aspect: number; h64: number; pieces: number }[] = []

  constructor(family: string, candidates: string[]) {
    this.family = family
    this.candidates = candidates
    this.cv = document.createElement('canvas')
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true })!
  }

  /** Draw a text at `px`; returns its ink as a 0/1 picture with its box, or null when nothing was drawn. */
  private draw(text: string, px: number): { ink: Uint8Array; w: number; h: number; box: { x1: number; y1: number; x2: number; y2: number } } | null {
    const c = this.ctx
    c.font = `${px}px "${this.family}"`
    c.direction = 'rtl'
    const m = c.measureText(text)
    const left = Math.ceil(m.actualBoundingBoxLeft) + 6, right = Math.ceil(m.actualBoundingBoxRight) + 6
    const up = Math.ceil(m.actualBoundingBoxAscent) + 6, down = Math.ceil(m.actualBoundingBoxDescent) + 6
    const w = left + right, h = up + down
    if (w < 8 || h < 8 || w > 4000 || h > 1500) return null
    this.cv.width = w
    this.cv.height = h
    c.fillStyle = '#fff'
    c.fillRect(0, 0, w, h)
    c.fillStyle = '#000'
    c.font = `${px}px "${this.family}"`
    c.direction = 'rtl'
    c.textAlign = 'left'
    c.textBaseline = 'alphabetic'
    // with direction rtl and textAlign left, the text starts at x and runs to the right: its left edge is at x - actualBoundingBoxLeft
    c.fillText(text, left, up)
    const d = c.getImageData(0, 0, w, h).data
    const ink = new Uint8Array(w * h)
    let x1 = w, y1 = h, x2 = -1, y2 = -1
    for (let i = 0; i < ink.length; i++) {
      if (d[i * 4] < 140) { ink[i] = 1; const x = i % w, y = (i - x) / w; if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y }
    }
    return x2 < 0 ? null : { ink, w, h, box: { x1, y1, x2, y2 } }
  }

  /** Teach a word: it is drawn now and offered in every reading from here on. Returns false if it is already known or cannot be drawn. */
  learn(text: string): boolean {
    const t = text.trim()
    if (!t || this.learned.some((l) => l.text === t)) return false
    const dr = this.draw(t, REF_PX)
    if (!dr) return false
    const g = gridOf(dr.ink, dr.w, dr.box, (v) => v)
    const q = new Int8Array(g.length)
    for (let k = 0; k < g.length; k++) q[k] = Math.max(-127, Math.min(127, Math.round(g[k] * 127 * 4)))
    const spans = components(dr.ink, dr.w, dr.h).filter((c) => c.n >= 4).map((c) => [c.x1, c.x2]).sort((a, b) => a[0] - b[0])
    let pcs = 0, reach = -1
    for (const [a, b] of spans) { if (a > reach + 1) pcs++; reach = Math.max(reach, b) }
    this.learned.push({ text: t, g: q, aspect: (dr.box.x2 - dr.box.x1 + 1) / (dr.box.y2 - dr.box.y1 + 1), h64: dr.box.y2 - dr.box.y1 + 1, pieces: pcs })
    return true
  }

  /** How alike two cut-outs of the same picture are (1 = the same shape): used to fix the same word everywhere at once. */
  static alike(ink: Uint8Array, w: number, a: WordCut, b: WordCut): number {
    const ra = (a.x2 - a.x1 + 1) / (a.y2 - a.y1 + 1), rb = (b.x2 - b.x1 + 1) / (b.y2 - b.y1 + 1)
    if (Math.abs(Math.log(ra / rb)) > 0.08) return 0
    const ga = gridOf(ink, w, a, (v) => v), gb = gridOf(ink, w, b, (v) => v)
    let s = 0
    for (let k = 0; k < ga.length; k++) s += ga[k] * gb[k]
    return s
  }

  /** Draw every candidate once (a few thousand at a time, so the page stays alive). */
  async prepare(onProgress?: (done: number, total: number) => void, shouldStop?: () => boolean) {
    const { GW, GH } = cfg
    this.ctx.font = `${REF_PX}px "${this.family}"`
    const sp = this.ctx.measureText(' ').width
    if (sp > 1) this.spaceGap = sp + 0.06 * REF_PX
    const n = this.candidates.length
    this.grids = new Int8Array(n * GW * GH)
    this.aspect = new Float32Array(n)
    this.h64 = new Float32Array(n)
    this.pieces = new Uint8Array(n)
    let last = performance.now()
    for (let i = 0; i < n; i++) {
      const dr = this.draw(this.candidates[i], REF_PX)
      if (dr) {
        const { ink, w, box } = dr
        const g = gridOf(ink, w, box, (v) => v)
        for (let k = 0; k < g.length; k++) this.grids[i * GW * GH + k] = Math.max(-127, Math.min(127, Math.round(g[k] * 127 * 4)))
        this.aspect[i] = (box.x2 - box.x1 + 1) / (box.y2 - box.y1 + 1)
        this.h64[i] = box.y2 - box.y1 + 1
        // how many separate pieces: ink parts that overlap in x count as one (the dots of a letter)
        const spans = components(ink, w, dr.h).filter((q) => q.n >= 4).map((q) => [q.x1, q.x2]).sort((a, b) => a[0] - b[0])
        let pcs = 0, reach = -1
        for (const [a, b2] of spans) { if (a > reach + 1) pcs++; reach = Math.max(reach, b2) }
        this.pieces[i] = Math.min(255, pcs)
      }
      this.ready = i + 1
      if (performance.now() - last > 40) {
        onProgress?.(i + 1, n)
        await new Promise((r) => setTimeout(r, 0))
        if (shouldStop?.()) return
        last = performance.now()
      }
    }
    onProgress?.(n, n)
  }

  private textOf(i: number) { return i >= 0 ? this.candidates[i] : this.learned[-1 - i].text }

  /** The candidate drawn at the size of a cut-out (height `h` pixels), as a blurred normalised picture of box size `bw` x `bh`. */
  private fineGrid(i: number, bw: number, bh: number): Float32Array | null {
    const key = `${i}|${bw}x${bh}`
    if (this.fine.has(key)) return this.fine.get(key)!
    const text = this.textOf(i), h64 = i >= 0 ? this.h64[i] : this.learned[-1 - i].h64
    const px = Math.max(8, Math.round((REF_PX * bh) / Math.max(1, h64)))
    const dr = this.draw(text, px)
    let out: Float32Array | null = null
    if (dr) {
      // stretch exactly onto the cut-out's box, then compare as grey
      const bx = document.createElement('canvas')
      bx.width = bw
      bx.height = bh
      const bc = bx.getContext('2d', { willReadFrequently: true })!
      const src = document.createElement('canvas')
      src.width = dr.w
      src.height = dr.h
      const sc = src.getContext('2d')!
      const im = sc.createImageData(dr.w, dr.h)
      for (let k = 0; k < dr.ink.length; k++) { const v = dr.ink[k] ? 0 : 255; im.data[k * 4] = im.data[k * 4 + 1] = im.data[k * 4 + 2] = v; im.data[k * 4 + 3] = 255 }
      sc.putImageData(im, 0, 0)
      bc.fillStyle = '#fff'
      bc.fillRect(0, 0, bw, bh)
      bc.imageSmoothingQuality = 'high'
      bc.drawImage(src, dr.box.x1, dr.box.y1, dr.box.x2 - dr.box.x1 + 1, dr.box.y2 - dr.box.y1 + 1, 0, 0, bw, bh)
      const d = bc.getImageData(0, 0, bw, bh).data
      const g = new Float32Array(bw * bh)
      for (let k = 0; k < g.length; k++) g[k] = (255 - d[k * 4]) / 255
      out = blurNorm(g, bw, bh)
    }
    if (this.fine.size > 4000) this.fine.clear()
    this.fine.set(key, out)
    return out
  }

  /** The best words for one cut-out word of the picture. `pieces`: how many separate pieces it has. */
  read(ink: Uint8Array, w: number, cut: WordCut, pieces = 0): WordResult {
    const bw = cut.x2 - cut.x1 + 1, bh = cut.y2 - cut.y1 + 1
    const obs = gridOf(ink, w, cut, (v) => v)
    const ratio = Math.log(bw / bh)
    const { GW, GH } = cfg
    const size = GW * GH
    // step 1: every drawn candidate of about the right proportions
    const coarse: { i: number; s: number }[] = []
    const lim = Math.min(this.ready, this.candidates.length)
    for (let i = 0; i < lim; i++) {
      const a = this.aspect[i]
      if (a <= 0 || Math.abs(Math.log(a) - ratio) > cfg.aspectTol) continue
      let s = 0
      const off = i * size
      for (let k = 0; k < size; k++) s += this.grids[off + k] * obs[k]
      s /= 127 * 4
      if (pieces) s -= cfg.pieceCost * Math.min(3, Math.abs(this.pieces[i] - pieces))
      coarse.push({ i, s: s - cfg.prior * Math.log(1 + i) })
    }
    // words the person taught us: same comparison, and a bonus because they are known to be used by this person
    const lsize = size
    this.learned.forEach((l, li) => {
      if (Math.abs(Math.log(l.aspect) - ratio) > cfg.aspectTol) return
      let s = 0
      for (let k = 0; k < lsize; k++) s += l.g[k] * obs[k]
      s /= 127 * 4
      if (pieces) s -= cfg.pieceCost * Math.min(3, Math.abs(l.pieces - pieces))
      coarse.push({ i: -1 - li, s: s + 0.05 })
    })
    coarse.sort((a, b) => b.s - a.s)
    // step 2: the best few, drawn at the cut-out's own size and compared pixel by pixel
    const cutInk = new Float32Array(bw * bh)
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) cutInk[y * bw + x] = ink[(cut.y1 + y) * w + cut.x1 + x]
    const obsFine = blurNorm(cutInk, bw, bh)
    const scored: Alt[] = []
    for (const { i, s } of coarse.slice(0, cfg.short)) {
      const f = this.fineGrid(i, bw, bh)
      if (!f) { scored.push({ text: this.textOf(i), score: s * 0.5 }); continue }
      let dot = 0
      for (let k = 0; k < f.length; k++) dot += f[k] * obsFine[k]
      const pcs = i >= 0 ? this.pieces[i] : this.learned[-1 - i].pieces
      const penalty = pieces ? cfg.pieceCost * Math.min(3, Math.abs(pcs - pieces)) : 0
      scored.push({ text: this.textOf(i), score: 0.25 * s + 0.75 * dot - penalty + (i < 0 ? 0.03 : 0) })
    }
    scored.sort((a, b) => b.score - a.score)
    const top = scored.slice(0, 5)
    const bestIdx = top[0] ? this.candidates.indexOf(top[0].text) : -1
    const lrn = top[0] ? this.learned.find((l) => l.text === top[0].text) : undefined
    const scale = bestIdx >= 0 && this.h64[bestIdx] > 0 ? bh / this.h64[bestIdx] : lrn ? bh / lrn.h64 : bh / REF_PX // pixels of the picture per pixel at REF_PX
    return { text: top[0]?.text ?? '', score: top[0]?.score ?? 0, margin: top.length > 1 ? top[0].score - top[1].score : top[0]?.score ?? 0, alts: top, scale }
  }
}

function blurNorm(g: Float32Array, w: number, h: number): Float32Array {
  const b = new Float32Array(g.length)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy
      if (xx >= 0 && xx < w && yy >= 0 && yy < h) { const wt = dx === 0 && dy === 0 ? 2 : 1; s += g[yy * w + xx] * wt; n += wt }
    }
    b[y * w + x] = s / n
  }
  return normalise(b)
}

export type Status = 'sure' | 'maybe' | 'unknown'
export const thresholds = { sure: 0.8, maybe: 0.55, margin: 0.03 }
export const statusOf = (r: WordResult): Status => (r.score >= thresholds.sure && r.margin >= thresholds.margin ? 'sure' : r.score >= thresholds.maybe ? 'maybe' : 'unknown')
