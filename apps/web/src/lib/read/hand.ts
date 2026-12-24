// An experiment: reading real handwriting. The font was made from the person's own writing, so a word written by hand looks
// roughly like the same word written with the font, but stretched and bent differently from place to place. Dynamic time
// warping compares two words column by column while allowing exactly that kind of stretching.
import type { WordReader } from './match'
import type { WordCut } from './segment'

const H = 24 // every word is scaled to this height before its columns are described
const BANDS = 6 // each column is described by how much ink there is in each of these horizontal bands, plus where the ink starts and ends

/** A word as a list of columns. Each column: ink in 6 bands, and the top and bottom of the ink (0..1). */
export function columns(ink: Uint8Array, w: number, box: { x1: number; y1: number; x2: number; y2: number }): Float32Array[] {
  const bw = box.x2 - box.x1 + 1, bh = box.y2 - box.y1 + 1
  const s = H / bh
  const W = Math.max(4, Math.round(bw * s))
  const cols: Float32Array[] = []
  for (let x = 0; x < W; x++) {
    const sx1 = box.x1 + Math.floor((x / W) * bw), sx2 = box.x1 + Math.max(Math.floor(((x + 1) / W) * bw), Math.floor((x / W) * bw))
    const f = new Float32Array(BANDS + 2)
    let top = -1, bottom = -1
    for (let b = 0; b < BANDS; b++) {
      const sy1 = box.y1 + Math.floor((b / BANDS) * bh), sy2 = box.y1 + Math.max(Math.floor(((b + 1) / BANDS) * bh) - 1, Math.floor((b / BANDS) * bh))
      let n = 0, t = 0
      for (let yy = sy1; yy <= sy2; yy++) for (let xx = sx1; xx <= sx2; xx++) { t++; if (ink[yy * w + xx]) n++ }
      f[b] = t ? Math.min(1, (n / t) * 1.6) : 0
      if (n && top < 0) top = b
      if (n) bottom = b
    }
    f[BANDS] = top < 0 ? 0.5 : top / (BANDS - 1)
    f[BANDS + 1] = bottom < 0 ? 0.5 : bottom / (BANDS - 1)
    cols.push(f)
  }
  // a little smoothing along the word, so thin strokes in slightly different places still agree
  return cols.map((c, i) => {
    const a = cols[Math.max(0, i - 1)], b = cols[Math.min(cols.length - 1, i + 1)]
    const o = new Float32Array(c.length)
    for (let k = 0; k < c.length; k++) o[k] = 0.25 * a[k] + 0.5 * c[k] + 0.25 * b[k]
    return o
  })
}

/** Distance between two column lists, allowing local stretching (band: how far the paths may drift apart, as a share of the length). */
export function dtw(a: Float32Array[], b: Float32Array[], band = 0.35): number {
  const n = a.length, m = b.length
  const slack = Math.max(Math.abs(n - m), Math.round(Math.max(n, m) * band))
  const INF = 1e9
  let prev = new Float32Array(m + 1).fill(INF)
  let cur = new Float32Array(m + 1).fill(INF)
  prev[0] = 0
  for (let i = 1; i <= n; i++) {
    cur.fill(INF)
    const centre = (i * m) / n
    const j1 = Math.max(1, Math.floor(centre - slack)), j2 = Math.min(m, Math.ceil(centre + slack))
    for (let j = j1; j <= j2; j++) {
      let d = 0
      const x = a[i - 1], y = b[j - 1]
      for (let k = 0; k < x.length; k++) d += Math.abs(x[k] - y[k])
      const best = Math.min(prev[j], prev[j - 1], cur[j - 1])
      cur[j] = d + best
    }
    ;[prev, cur] = [cur, prev]
  }
  return prev[m] / (n + m)
}

export interface HandAlt { text: string; dist: number }

/** Reads handwriting words by warping against every candidate of about the right proportions drawn in the person's font. */
export class HandReader {
  private reader: WordReader
  private cache = new Map<number, Float32Array[] | null>()
  constructor(reader: WordReader) {
    this.reader = reader
  }

  private candidateColumns(i: number): Float32Array[] | null {
    if (this.cache.has(i)) return this.cache.get(i)!
    const dr = this.reader.draw(this.reader.candidates[i], 64)
    const cols = dr ? columns(dr.ink, dr.w, dr.box) : null
    this.cache.set(i, cols)
    return cols
  }

  read(ink: Uint8Array, w: number, cut: WordCut, tol = 0.45, limit = 4000): HandAlt[] {
    const obs = columns(ink, w, cut)
    const ratio = Math.log((cut.x2 - cut.x1 + 1) / (cut.y2 - cut.y1 + 1))
    const near: number[] = []
    for (let i = 0; i < this.reader.candidates.length && near.length < limit; i++) {
      const a = this.reader.aspect[i]
      if (a > 0 && Math.abs(Math.log(a) - ratio) < tol) near.push(i)
    }
    const out: HandAlt[] = []
    for (const i of near) {
      const c = this.candidateColumns(i)
      if (!c) continue
      out.push({ text: this.reader.candidates[i], dist: dtw(obs, c) })
    }
    out.sort((x, y) => x.dist - y.dist)
    return out.slice(0, 8)
  }
}
