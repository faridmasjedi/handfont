// Reads a photo of handwritten words and cuts it into single letters, using the text the person was asked to write.
//
// The text tells us exactly which letters to expect, in which order and which are joined, so the job is
// "find these N letters" rather than "recognise unknown writing":
//   lines -> words -> connected pieces (sub-words) -> letters (cut where the joining stroke is thinnest)
import { wordLetters } from '../../langs/fa'
import { BOX_H, BOX_W } from '../geometry'
import { photoToInk } from '../vectorize'
import { components, type Comp } from './cc'
import { polygonOf, selectionPath, type Shape } from '../selection'
import type { Look } from './templates'

/** How a point of the picture the letter was taken from maps onto the pad: pad = (A + B*u, C + B*v). */
export interface Place {
  A: number
  C: number
  B: number
}

/** The photo of one word, kept so a letter can be picked from it by hand later. */
export interface WordSrc {
  cv: HTMLCanvasElement // the photo of the word (colour)
  ink: Uint8Array // the writing found in it, 1 = ink (same size as cv)
  w: number
  h: number
  baseline: number
  scale: number // pad pixels per pixel of this crop
  cs: number // crop pixels per pixel of the original photo
  word: string
}

export interface Piece {
  key: string // glyph slot this letter belongs to, e.g. "628:init"
  conf: number // 0..1 how sure we are that this is the right cut
  box: [number, number, number, number] // in the photo (x1, y1, x2, y2)
  canvas: HTMLCanvasElement | null // black ink on a white BOX_W x BOX_H pad (null if the word could not be read)
  why?: string
  baselineY?: number // where the writing line sits on the pad (400 unless the letter needed to move up or down)
  src?: WordSrc // the word this letter came from (when words were marked by hand)
  look?: Look // how it compares with letters from installed fonts
  shapeConf?: number // the confidence from the cutting alone
}

export interface Analysis {
  photoScale?: number // pad pixels per pixel of the original photo (same for every letter from this photo)
  w: number
  h: number
  gray: Uint8ClampedArray
  pieces: Piece[]
  cuts: { x: number; y1: number; y2: number; conf: number }[]
  problems: string[] // things that stopped us reading a whole line or word
}

// How wide each letter normally is compared with the others (only the ratios matter). Used to guess where to cut.
const W: Record<string, [number, number, number, number]> = {
  // [isolated, final, initial, medial]
  '627': [0.35, 0.35, 0.35, 0.35], '622': [0.4, 0.4, 0.4, 0.4],
  '62f': [0.6, 0.6, 0.6, 0.6], '630': [0.6, 0.6, 0.6, 0.6], '631': [0.6, 0.6, 0.6, 0.6], '632': [0.6, 0.6, 0.6, 0.6], '698': [0.6, 0.6, 0.6, 0.6],
  '648': [0.7, 0.7, 0.7, 0.7],
  '628': [1, 1, 0.55, 0.55], '67e': [1, 1, 0.55, 0.55], '62a': [1, 1, 0.55, 0.55], '62b': [1, 1, 0.55, 0.55], '646': [1, 1, 0.55, 0.55], '6cc': [1, 1, 0.55, 0.6],
  '62c': [1.1, 1.1, 0.8, 0.8], '686': [1.1, 1.1, 0.8, 0.8], '62d': [1.1, 1.1, 0.8, 0.8], '62e': [1.1, 1.1, 0.8, 0.8],
  '633': [1.8, 1.8, 1.1, 1.1], '634': [1.8, 1.8, 1.1, 1.1],
  '635': [1.6, 1.6, 1.1, 1.1], '636': [1.6, 1.6, 1.1, 1.1],
  '637': [1, 1, 0.8, 0.8], '638': [1, 1, 0.8, 0.8],
  '639': [1, 1, 0.7, 0.7], '63a': [1, 1, 0.7, 0.7], '641': [1, 1, 0.7, 0.7], '642': [1, 1, 0.7, 0.7],
  '6a9': [1.2, 1.2, 0.8, 0.8], '6af': [1.2, 1.2, 0.8, 0.8],
  '644': [0.5, 0.6, 0.4, 0.4], '645': [1, 1, 0.6, 0.6], '647': [0.8, 0.8, 0.7, 0.7],
}
const FORM_IDX: Record<string, number> = { isol: 0, fina: 1, init: 2, medi: 3 }
function expectedWidth(key: string): number {
  const [base, form] = key.split(':')
  return W[base]?.[FORM_IDX[form] ?? 0] ?? 0.8
}

// Dots every letter normally has: how many and on which side of the writing line (Persian). 'a' above, 'b' below.
const DOTS: Record<string, [number, 'a' | 'b'] | ((form: string) => [number, 'a' | 'b'] | null)> = {
  '628': [1, 'b'], '67e': [3, 'b'], '62a': [2, 'a'], '62b': [3, 'a'], '62c': [1, 'b'], '686': [3, 'b'],
  '62e': [1, 'a'], '630': [1, 'a'], '632': [1, 'a'], '698': [3, 'a'], '634': [3, 'a'], '636': [1, 'a'], '638': [1, 'a'],
  '63a': [1, 'a'], '641': [1, 'a'], '642': [2, 'a'], '646': [1, 'a'],
  '6cc': (f) => (f === 'init' || f === 'medi' ? [2, 'b'] : null),
}
function expectedDots(key: string): [number, 'a' | 'b'] | null {
  const [base, form] = key.split(':')
  const d = DOTS[base]
  if (!d) return null
  return typeof d === 'function' ? d(form) : d
}

interface Word {
  letters: { key: string; sub: number }[]
  subs: { key: string }[][] // the letters of each connected piece, in reading order (right to left)
}

function parseWord(text: string): Word {
  const letters = wordLetters(text)
  const subs: { key: string }[][] = []
  for (const l of letters) (subs[l.sub] ??= []).push({ key: l.key })
  return { letters, subs: subs.filter(Boolean) }
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}
const bboxOf = (c: Comp): [number, number, number, number] => [c.x1, c.y1, c.x2, c.y2]
const merge = (a: Comp, b: Comp): Comp => ({
  id: a.id,
  n: a.n + b.n,
  idx: a.idx.concat(b.idx),
  x1: Math.min(a.x1, b.x1),
  y1: Math.min(a.y1, b.y1),
  x2: Math.max(a.x2, b.x2),
  y2: Math.max(a.y2, b.y2),
})

/** Cut one connected piece into `k` letters. Returns the boundaries in reading order (right to left), as column indexes. */
function cutPiece(
  c: Comp,
  w: number,
  body: Uint8Array, // 1 where this piece's own ink is
  keys: string[],
  baseline: number,
  H: number,
): { bounds: number[]; confs: number[]; cutX: number[] } {
  const k = keys.length
  const Wc = c.x2 - c.x1 + 1
  // ink per column, read right to left (u = 0 is the right-hand end, where the first letter starts)
  const cnt = new Float32Array(Wc)
  const cy = new Float32Array(Wc)
  const ymin = new Float32Array(Wc).fill(1e9)
  const ymax = new Float32Array(Wc).fill(-1)
  for (const i of c.idx) {
    if (!body[i]) continue
    const x = i % w, y = (i - x) / w
    const u = c.x2 - x
    cnt[u]++
    cy[u] += y
    if (y < ymin[u]) ymin[u] = y
    if (y > ymax[u]) ymax[u] = y
  }
  for (let u = 0; u < Wc; u++) cy[u] = cnt[u] ? cy[u] / cnt[u] : baseline
  // pen thickness: how much ink a plain horizontal stroke has per column
  const flat = [...cnt].filter((v, u) => v > 0 && (ymax[u] - ymin[u]) / H < 0.3 + 0.5 * (v / H)).sort((a, b) => a - b)
  const nz = [...cnt].filter((v) => v > 0).sort((a, b) => a - b)
  const T = Math.max(2, (flat.length >= 5 ? flat[Math.floor(flat.length * 0.5)] : nz[Math.floor(nz.length * 0.2)]) ?? 2)

  const e = keys.map(expectedWidth)
  const total = e.reduce((a, b) => a + b, 0)
  const s = Wc / total
  // a real join is one thin stroke lying on the baseline: thin, low, and not tall
  const cutCost = (u: number) => {
    if (!cnt[u]) return 0.3 // a gap: fine, but a join normally has ink
    const thick = Math.max(0, cnt[u] / T - 1.25)
    const off = Math.abs(cy[u] - baseline) / H
    const tall = Math.max(0, (ymax[u] - ymin[u]) / H - 0.22)
    return 0.45 * thick + 6 * off + 2 * tall
  }
  const ALPHA = 1.0, BETA = 1.2

  // dynamic programming: choose k-1 cut columns minimising "thick cut" + "unlikely piece width"
  const INF = 1e18
  const f: Float64Array[] = Array.from({ length: k + 1 }, () => new Float64Array(Wc + 1).fill(INF))
  const from: Int32Array[] = Array.from({ length: k + 1 }, () => new Int32Array(Wc + 1).fill(-1))
  f[0][0] = 0
  for (let i = 1; i <= k; i++) {
    const ei = e[i - 1] * s
    const minW = Math.max(3, 0.3 * ei), maxW = 3 * ei
    for (let b = 1; b <= Wc; b++) {
      if (i === k && b !== Wc) continue
      for (let a = Math.max(0, Math.floor(b - maxW)); a <= b - minW; a++) {
        if (f[i - 1][a] >= INF) continue
        const wd = b - a
        let cost = f[i - 1][a] + BETA * Math.log(wd / ei) ** 2
        if (i < k) cost += ALPHA * cutCost(Math.min(b, Wc - 1))
        if (cost < f[i][b]) {
          f[i][b] = cost
          from[i][b] = a
        }
      }
    }
  }
  const bounds = new Array<number>(k + 1)
  bounds[k] = Wc
  for (let i = k; i >= 1; i--) bounds[i - 1] = from[i][bounds[i]]
  if (bounds.some((b) => b === undefined || b < 0)) {
    // no legal split (piece far too narrow/wide for that many letters): fall back to equal-ish shares
    let acc = 0
    for (let i = 0; i <= k; i++) {
      bounds[i] = Math.round((acc / total) * Wc)
      acc += e[i] ?? 0
    }
  }
  const confs: number[] = []
  const cutX: number[] = []
  for (let j = 1; j < k; j++) {
    const u = Math.min(bounds[j], Wc - 1)
    confs.push(Math.exp(-cutCost(u) / 0.7))
    cutX.push(c.x2 - u)
  }
  // how believable each piece's width is
  const wfit = keys.map((_, i) => {
    const wd = Math.max(1, bounds[i + 1] - bounds[i])
    return Math.exp(-(Math.log(wd / (e[i] * s)) ** 2) / 0.8)
  })
  const pieceConf = keys.map((_, i) => {
    const l = i > 0 ? confs[i - 1] : 1
    const r = i < k - 1 ? confs[i] : 1
    return Math.min(l, r) * (0.5 + 0.5 * wfit[i])
  })
  return { bounds, confs: pieceConf, cutX }
}

/** Draw some ink pixels (photo coordinates) onto a fresh pad canvas, sitting on the baseline. */
export function toPad(
  pts: number[],
  w: number,
  baseline: number,
  scale: number,
): { canvas: HTMLCanvasElement; box: [number, number, number, number]; baselineY: number; place: Place } | null {
  if (!pts.length) return null
  let x1 = 1e9, y1 = 1e9, x2 = -1, y2 = -1
  for (const i of pts) {
    const x = i % w, y = (i - x) / w
    if (x < x1) x1 = x
    if (x > x2) x2 = x
    if (y < y1) y1 = y
    if (y > y2) y2 = y
  }
  const bw = x2 - x1 + 1, bh = y2 - y1 + 1
  const src = document.createElement('canvas')
  src.width = bw
  src.height = bh
  const sc = src.getContext('2d')!
  const im = sc.createImageData(bw, bh)
  for (let p = 0; p < im.data.length; p += 4) im.data[p] = im.data[p + 1] = im.data[p + 2] = im.data[p + 3] = 255
  for (const i of pts) {
    const x = i % w, y = (i - x) / w
    const o = ((y - y1) * bw + (x - x1)) * 4
    im.data[o] = im.data[o + 1] = im.data[o + 2] = 0
  }
  sc.putImageData(im, 0, 0)

  // Every letter keeps the same scale. A letter with a long tail (or a very tall one) that would not fit above and
  // below the usual line is simply placed higher (or lower) on the pad, and its own writing line is remembered.
  const up = Math.max(1, baseline - y1), down = Math.max(1, y2 - baseline)
  let s = scale
  if (bw * s > BOX_W - 24) s = (BOX_W - 24) / bw // only a letter wider than the whole pad is ever shrunk
  if ((up + down) * s > BOX_H - 16) s = (BOX_H - 16) / (up + down)
  const baselineY = Math.round(Math.min(Math.max(400, 8 + up * s), BOX_H - 8 - down * s))
  const pad = document.createElement('canvas')
  pad.width = BOX_W
  pad.height = BOX_H
  const ctx = pad.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, BOX_W, BOX_H)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, BOX_W / 2 - (bw * s) / 2, baselineY + (y1 - baseline) * s, bw * s, bh * s)
  const img = ctx.getImageData(0, 0, BOX_W, BOX_H)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = img.data[i] < 150 ? 0 : 255
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  const left = BOX_W / 2 - (bw * s) / 2
  return { canvas: pad, box: [x1, y1, x2, y2], baselineY, place: { A: left - x1 * s, C: baselineY - baseline * s, B: s } }
}

interface Raw {
  key: string
  conf: number
  why?: string
  pts: number[] // ink pixels (indexes into the photo) that make up this letter
  baseline: number
  w: number
  box: [number, number, number, number]
}
interface Segmented {
  H: number
  raws: Raw[]
  cuts: Analysis['cuts']
  problems: string[]
}

/** Cut the writing of an ink photo into letters. `lines` is what was written: lines of words. */
function segmentInk(ph: { w: number; h: number; ink: Uint8Array }, lines: string[][]): Segmented {
  const { w, h, ink } = ph
  const out: Segmented = { H: 1, raws: [], cuts: [], problems: [] }
  const all = components(ink, w, h)
  if (!all.length) return out

  // typical letter size, then split the pieces into letters (big) and dots/marks (small)
  const hs = all.map((c) => c.y2 - c.y1 + 1).sort((a, b) => b - a)
  const H = median(hs.slice(0, Math.max(1, Math.ceil(hs.length * 0.5))))
  out.H = H
  const isMark = (c: Comp) => Math.max(c.x2 - c.x1, c.y2 - c.y1) + 1 < 0.38 * H
  const bodies = all.filter((c) => !isMark(c))
  const marks = all.filter(isMark)
  if (!bodies.length) return out

  // ---- lines: rows of the photo that contain writing, top to bottom ----
  const L = lines.length
  const sorted = [...bodies].sort((a, b) => a.y1 - b.y1)
  let bands: { y1: number; y2: number; comps: Comp[] }[] = []
  for (const c of sorted) {
    const last = bands[bands.length - 1]
    if (L > 1 && last && c.y1 < last.y2 - 0.35 * H) {
      last.y2 = Math.max(last.y2, c.y2)
      last.comps.push(c)
    } else if (L === 1 && last) {
      last.y1 = Math.min(last.y1, c.y1)
      last.y2 = Math.max(last.y2, c.y2)
      last.comps.push(c)
    } else bands.push({ y1: c.y1, y2: c.y2, comps: [c] })
  }
  while (bands.length > L && bands.length > 1) {
    let bi = 0, bg = 1e9
    for (let i = 0; i < bands.length - 1; i++) {
      const g = bands[i + 1].y1 - bands[i].y2
      if (g < bg) { bg = g; bi = i }
    }
    const a = bands[bi], b = bands[bi + 1]
    bands.splice(bi, 2, { y1: a.y1, y2: Math.max(a.y2, b.y2), comps: a.comps.concat(b.comps) })
  }
  if (bands.length < L) {
    out.problems.push(`I found ${bands.length} line(s) of writing but expected ${L}. Leave a clear gap between lines.`)
    bands = bands.slice(0, L)
  }

  for (let li = 0; li < Math.min(L, bands.length); li++) {
    const band = bands[li]
    const words = lines[li].map(parseWord)
    const comps = [...band.comps].sort((a, b) => (b.x1 + b.x2) / 2 - (a.x1 + a.x2) / 2)
    const need = words.reduce((n, wd) => n + wd.subs.length, 0)
    const where = lines.length === 1 && words.length === 1 ? `“${lines[0][0]}”` : `Line ${li + 1}`

    // baseline: the row where most ink sits (the joining strokes run along it)
    const proj = new Float32Array(band.y2 - band.y1 + 1)
    for (const c of comps) for (const i of c.idx) proj[Math.floor(i / w) - band.y1]++
    let baseline = band.y1, bestP = -1
    for (let y = 0; y < proj.length; y++) {
      const p = (proj[y - 2] ?? 0) + (proj[y - 1] ?? 0) + proj[y] + (proj[y + 1] ?? 0) + (proj[y + 2] ?? 0)
      if (p > bestP) { bestP = p; baseline = band.y1 + y }
    }

    // too many pieces: a stroke broke in two. Join the closest ones.
    const gapOf = (a: Comp, b: Comp) => a.x1 - b.x2 // a is right of b
    while (comps.length > need) {
      let bi = 0, bg = 1e9
      for (let i = 0; i < comps.length - 1; i++) {
        const g = gapOf(comps[i], comps[i + 1])
        if (g < bg) { bg = g; bi = i }
      }
      if (bg > 0.25 * H) break
      comps.splice(bi, 2, merge(comps[bi], comps[bi + 1]))
    }

    // which pieces belong to which word
    let groups: Comp[][]
    let exact = comps.length === need
    if (exact) {
      let p = 0
      groups = words.map((wd) => comps.slice(p, (p += wd.subs.length)))
    } else if (words.length === 1) {
      groups = [comps]
    } else {
      const gaps = comps.slice(0, -1).map((c, i) => ({ i, g: gapOf(c, comps[i + 1]) }))
      const cutAt = new Set(gaps.sort((a, b) => b.g - a.g).slice(0, Math.max(0, words.length - 1)).map((x) => x.i))
      groups = [[]]
      comps.forEach((c, i) => {
        groups[groups.length - 1].push(c)
        if (cutAt.has(i)) groups.push([])
      })
    }
    if (!exact) out.problems.push(`${where}: found ${comps.length} connected pieces, expected ${need}. I cut the word by shape instead; check these letters.`)

    // one connected piece (or, if pieces are missing/extra, the whole word as one stream) -> letters
    const doPiece = (c: Comp, letters: { key: string }[], wc: Comp[], penalty: number) => {
      const bodyMask = new Uint8Array(w * h)
      for (const i of c.idx) bodyMask[i] = 1
      const k = letters.length
      const mine = marks.filter((m) => {
        const cx = (m.x1 + m.x2) / 2, cyy = (m.y1 + m.y2) / 2
        const dx = Math.max(c.x1 - cx, 0, cx - c.x2), dyy = Math.max(c.y1 - 0.9 * H - cyy, 0, cyy - (c.y2 + 0.9 * H))
        if (Math.hypot(dx, dyy) > 0.5 * H) return false
        return !wc.some((o) => {
          if (o === c) return false
          const dx2 = Math.max(o.x1 - cx, 0, cx - o.x2)
          return dx2 < dx
        })
      })
      let bounds = [0, c.x2 - c.x1 + 1], pconf = [0.9]
      if (k > 1) {
        const r = cutPiece(c, w, bodyMask, letters.map((l) => l.key), baseline, H)
        bounds = r.bounds
        pconf = r.confs
        for (let j = 0; j < r.cutX.length; j++) out.cuts.push({ x: r.cutX[j], y1: c.y1, y2: c.y2, conf: Math.min(pconf[j], pconf[j + 1]) })
      }
      for (let j = 0; j < k; j++) {
        const xHi = c.x2 - bounds[j], xLo = c.x2 - bounds[j + 1] + 1
        const pts: number[] = []
        for (const i of c.idx) {
          const x = i % w
          if (x >= xLo && x <= xHi + (j === 0 ? 1 : 0)) pts.push(i)
        }
        const inThis = (m: Comp) => {
          const mx = (m.x1 + m.x2) / 2
          return mx >= xLo - (j === k - 1 ? 1e9 : 0) && mx <= xHi + (j === 0 ? 1e9 : 0)
        }
        const myMarks = mine.filter(inThis)
        for (const m of myMarks) for (const i of m.idx) pts.push(i)
        let conf = pconf[j] * penalty
        // dots: a ب must have one below, a ت two above, a ا none ... a wrong cut usually loses or gains dots
        const exp = expectedDots(letters[j].key)
        const above = myMarks.filter((m) => (m.y1 + m.y2) / 2 < baseline - 0.2 * H).length
        const below = myMarks.length - above
        let dotScore = 1
        if (exp) {
          const right = exp[1] === 'a' ? above : below
          const wrong = exp[1] === 'a' ? below : above
          if (right === 0) dotScore = 0.15
          else if (wrong > 0) dotScore = 0.4
        } else if (myMarks.length > 0 && !/^(6a9|6af|627|622|621)$/.test(letters[j].key.split(':')[0])) dotScore = 0.4
        conf *= dotScore
        let x1 = 1e9, y1 = 1e9, x2 = -1, y2 = -1
        for (const i of pts) {
          const x = i % w, y = (i - x) / w
          if (x < x1) x1 = x
          if (x > x2) x2 = x
          if (y < y1) y1 = y
          if (y > y2) y2 = y
        }
        out.raws.push({
          key: letters[j].key,
          conf: pts.length ? conf : 0,
          why: pts.length ? (conf < 0.5 ? 'not sure where this letter starts and ends' : undefined) : 'nothing found',
          pts, baseline, w,
          box: pts.length ? [x1, y1, x2, y2] : bboxOf(c),
        })
      }
    }

    words.forEach((wd, wi) => {
      const wc = groups[wi]
      if (!wc || !wc.length) {
        for (const l of wd.letters) out.raws.push({ key: l.key, conf: 0, why: 'word not found', pts: [], baseline, w, box: [0, 0, 0, 0] })
        return
      }
      if (wc.length === wd.subs.length) {
        wd.subs.forEach((letters, si) => doPiece(wc[si], letters, wc, 1))
      } else {
        // pieces do not match the word: treat everything in the word as one stream of letters
        const whole = wc.reduce((a, b) => merge(a, b))
        doPiece(whole, wd.letters, [whole], 0.8)
      }
    })
  }
  return out
}

/** Turn the cut letters into pad canvases. `scale` is pad pixels per photo pixel (same for every letter, so sizes stay comparable). */
function render(raws: Raw[], scale: number): Piece[] {
  return raws.map((r) => {
    const pad = r.pts.length ? toPad(r.pts, r.w, r.baseline, scale) : null
    return { key: r.key, conf: pad ? r.conf : 0, box: pad ? pad.box : r.box, canvas: pad ? pad.canvas : null, baselineY: pad?.baselineY, why: pad ? r.why : (r.why ?? 'nothing found') }
  })
}

/** Make a pad letter from the ink inside a hand-made selection of the word photo. */
export interface Letter {
  canvas: HTMLCanvasElement
  baselineY: number
  place: Place // where the letter sits relative to the picture it was taken from (for Start/End markers)
}

export function letterFromSelection(src: WordSrc, selected: Uint8Array): Letter | null {
  const pts: number[] = []
  for (let i = 0; i < src.ink.length; i++) if (src.ink[i] && selected[i]) pts.push(i)
  const r = pts.length ? toPad(pts, src.w, src.baseline, src.scale) : null
  return r ? { canvas: r.canvas, baselineY: r.baselineY, place: r.place } : null
}

/**
 * Make a letter from a hand-made selection on a whole photo (zoomed in on a word). Only the neighbourhood of the
 * selection is read, at full photo resolution. `photoScale` = pad pixels per photo pixel, taken from the photo the
 * other letters came from so that all letters keep the same size; for a brand new photo it is worked out from the selection.
 */
export async function letterFromPhoto(
  img: HTMLImageElement,
  shapes: Shape[],
  photoScale: number | null,
): Promise<Letter | null> {
  const xs: number[] = [], ys: number[] = []
  for (const sh of shapes) for (const [x, y] of polygonOf(sh)) { xs.push(x); ys.push(y) }
  if (!xs.length) return null
  const bx1 = Math.min(...xs), bx2 = Math.max(...xs), by1 = Math.min(...ys), by2 = Math.max(...ys)
  // include some of the word around it: its joining stroke is how the writing line is found
  const px = Math.max(30, (bx2 - bx1) * 0.6), py = Math.max(30, (by2 - by1) * 0.6)
  const x1 = Math.max(0, Math.floor(bx1 - px)), y1 = Math.max(0, Math.floor(by1 - py))
  const x2 = Math.min(img.naturalWidth, Math.ceil(bx2 + px)), y2 = Math.min(img.naturalHeight, Math.ceil(by2 + py))
  const cw = x2 - x1, ch = y2 - y1
  if (cw < 8 || ch < 8) return null
  const cs = Math.min(1, 1400 / Math.max(cw, ch))
  const cv = document.createElement('canvas')
  cv.width = Math.max(8, Math.round(cw * cs))
  cv.height = Math.max(8, Math.round(ch * cs))
  cv.getContext('2d')!.drawImage(img, x1, y1, cw, ch, 0, 0, cv.width, cv.height)
  const ph = await photoToInk(cv, { maxSide: 1400, minAbs: 6, minRel: 0, dropEdge: false, rules: true })
  if (!ph) return null
  // the selection, in the pixels of this crop
  const m = document.createElement('canvas')
  m.width = ph.w
  m.height = ph.h
  const mc = m.getContext('2d', { willReadFrequently: true })!
  mc.setTransform(cs, 0, 0, cs, -x1 * cs, -y1 * cs)
  mc.fillStyle = '#000'
  mc.fill(selectionPath(shapes))
  const md = mc.getImageData(0, 0, ph.w, ph.h).data
  const pts: number[] = []
  for (let i = 0; i < ph.ink.length; i++) if (ph.ink[i] && md[i * 4 + 3] > 127) pts.push(i)
  if (!pts.length) return null
  // writing line = the row with the most ink in the whole crop
  const proj = new Float32Array(ph.h)
  for (let i = 0; i < ph.ink.length; i++) if (ph.ink[i]) proj[Math.floor(i / ph.w)]++
  let baseline = 0, best = -1
  for (let y = 0; y < ph.h; y++) {
    const v = (proj[y - 2] ?? 0) + (proj[y - 1] ?? 0) + proj[y] + (proj[y + 1] ?? 0) + (proj[y + 2] ?? 0)
    if (v > best) { best = v; baseline = y }
  }
  let scale = photoScale != null ? photoScale / cs : 0
  if (!scale) {
    let ymin = 1e9, ymax = -1
    for (const i of pts) { const y = Math.floor(i / ph.w); if (y < ymin) ymin = y; if (y > ymax) ymax = y }
    scale = 150 / Math.max(1, ymax - ymin + 1) // no earlier photo to match: fit to a normal letter height
  }
  const r = toPad(pts, ph.w, baseline, scale)
  if (!r) return null
  // crop pixels -> pixels of the whole photo: u = x1 + x / cs
  const { A, C, B } = r.place
  return { canvas: r.canvas, baselineY: r.baselineY, place: { A: A - B * cs * x1, C: C - B * cs * y1, B: B * cs } }
}

/** Whole page: find the lines and words by itself. */
export async function analyzePhoto(file: Blob, lines: string[][], sensitivity = 0.8): Promise<Analysis | null> {
  const ph = await photoToInk(file, { sensitivity, maxSide: 1700, minAbs: 10, minRel: 0 })
  if (!ph) return null
  const seg = segmentInk(ph, lines)
  return { w: ph.w, h: ph.h, gray: ph.gray, pieces: render(seg.raws, 170 / seg.H), cuts: seg.cuts, problems: seg.problems }
}

export interface WordBox {
  word: string
  /** where the person marked this word on the photo, as fractions of the photo (0..1): x1, y1, x2, y2 */
  box: [number, number, number, number]
}

/** Words the person has marked on the photo: look only inside each box. */
export async function analyzeBoxes(img: HTMLImageElement, boxes: WordBox[], sensitivity = 0.8): Promise<Analysis | null> {
  const W = img.naturalWidth, H0 = img.naturalHeight
  // overview of the whole photo, to draw the result on
  const ov = Math.min(1, 1100 / Math.max(W, H0))
  const oc = document.createElement('canvas')
  oc.width = Math.round(W * ov)
  oc.height = Math.round(H0 * ov)
  const octx = oc.getContext('2d', { willReadFrequently: true })!
  octx.drawImage(img, 0, 0, oc.width, oc.height)
  const od = octx.getImageData(0, 0, oc.width, oc.height).data
  const gray = new Uint8ClampedArray(oc.width * oc.height)
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * od[i * 4] + 0.587 * od[i * 4 + 1] + 0.114 * od[i * 4 + 2]

  const segs: { seg: Segmented; ox: number; oy: number; cs: number; src: WordSrc }[] = []
  const problems: string[] = []
  for (const b of boxes) {
    const bw = (b.box[2] - b.box[0]) * W, bh = (b.box[3] - b.box[1]) * H0
    const padX = Math.max(8, bw * 0.12), padY = Math.max(8, bh * 0.15)
    const x1 = Math.max(0, Math.floor(b.box[0] * W - padX)), y1 = Math.max(0, Math.floor(b.box[1] * H0 - padY))
    const x2 = Math.min(W, Math.ceil(b.box[2] * W + padX)), y2 = Math.min(H0, Math.ceil(b.box[3] * H0 + padY))
    const cw = x2 - x1, ch = y2 - y1
    if (cw < 8 || ch < 8) continue
    const cs = Math.min(1, 1400 / Math.max(cw, ch))
    const cv = document.createElement('canvas')
    cv.width = Math.max(8, Math.round(cw * cs))
    cv.height = Math.max(8, Math.round(ch * cs))
    cv.getContext('2d')!.drawImage(img, x1, y1, cw, ch, 0, 0, cv.width, cv.height)
    const ph = await photoToInk(cv, { sensitivity, maxSide: 1400, minAbs: 6, minRel: 0, dropEdge: false, rules: true })
    if (!ph) {
      problems.push(`“${b.word}”: I could not see any writing in that box.`)
      const src0: WordSrc = { cv, ink: new Uint8Array(cv.width * cv.height), w: cv.width, h: cv.height, baseline: Math.round(cv.height * 0.65), scale: 1, cs, word: b.word }
      segs.push({ seg: { H: 1, raws: wordLetters(b.word).map((l) => ({ key: l.key, conf: 0, why: 'no writing in box', pts: [], baseline: 0, w: 1, box: [0, 0, 0, 0] as [number, number, number, number] })), cuts: [], problems: [] }, ox: x1, oy: y1, cs, src: src0 })
      continue
    }
    // ignore anything whose centre lies outside the box that was drawn (a neighbour word's dots and strokes)
    {
      const m = 0.06
      const rx1 = (b.box[0] * W - x1) * cs - m * (b.box[2] - b.box[0]) * W * cs, rx2 = (b.box[2] * W - x1) * cs + m * (b.box[2] - b.box[0]) * W * cs
      const ry1 = (b.box[1] * H0 - y1) * cs - m * (b.box[3] - b.box[1]) * H0 * cs * 2, ry2 = (b.box[3] * H0 - y1) * cs + m * (b.box[3] - b.box[1]) * H0 * cs * 2
      for (const c of components(ph.ink, ph.w, ph.h)) {
        const cx = (c.x1 + c.x2) / 2, cyy = (c.y1 + c.y2) / 2
        if (cx < rx1 || cx > rx2 || cyy < ry1 || cyy > ry2) for (const i of c.idx) ph.ink[i] = 0
      }
    }
    const seg = segmentInk(ph, [[b.word]])
    problems.push(...seg.problems)
    segs.push({ seg, ox: x1, oy: y1, cs, src: { cv, ink: ph.ink, w: ph.w, h: ph.h, baseline: seg.raws[0]?.baseline ?? Math.round(ph.h * 0.65), scale: 1, cs, word: b.word } })
  }
  if (!segs.length) return null
  // same scale for every word, so letters keep their relative sizes
  const Hs = segs.map((s) => s.seg.H).filter((v) => v > 1)
  const scale = 170 / (Hs.length ? median(Hs) : 100)
  const pieces: Piece[] = []
  for (const { seg, ox, oy, cs, src } of segs) {
    src.scale = scale
    for (const p of render(seg.raws, scale)) {
      p.src = src
      // draw the result on the overview of the whole photo
      if (p.canvas) p.box = [(ox + p.box[0] / cs) * ov, (oy + p.box[1] / cs) * ov, (ox + p.box[2] / cs) * ov, (oy + p.box[3] / cs) * ov]
      pieces.push(p)
    }
  }
  const perPx = segs.filter((s) => s.src.cs > 0).map((s) => s.src.scale / s.src.cs)
  return { w: oc.width, h: oc.height, gray, pieces, cuts: [], problems, photoScale: perPx.length ? median(perPx) : undefined }
}
