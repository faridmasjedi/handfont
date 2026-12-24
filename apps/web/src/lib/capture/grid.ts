// "Write a page" for scripts whose letters do not join (English, Russian, your own keyboard).
//
// The person writes the characters shown on the sheet, one row of the sheet on one row of the paper, with a clear gap between
// characters. We know how many characters each row has, so the job is: find that many groups of ink in the row.
//   1. ink pieces that sit above each other (the dot of an i, the two bars of =, the parts of ! ? : ; %) belong together;
//   2. if there are still too many groups, the closest neighbours are joined; if too few, the widest group is split where it is thinnest;
//   3. the groups are handed to the characters in reading order (right to left for right-to-left scripts).
import { photoToInk } from '../vectorize'
import { components, type Comp } from './cc'
import { toPad, type Analysis, type Piece } from './analyze'

export interface GridRow {
  chars: string[] // what was written in this row, in order
  keys: (string | null)[] // glyph slot key of each character
  /** where the row is on the photo, as fractions (x1, y1, x2, y2); missing = find it automatically */
  box?: [number, number, number, number] | null
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}

interface Group { idx: number[]; x1: number; x2: number; y1: number; y2: number }
const toGroup = (c: Comp): Group => ({ idx: c.idx, x1: c.x1, x2: c.x2, y1: c.y1, y2: c.y2 })
const join = (a: Group, b: Group): Group => ({ idx: a.idx.concat(b.idx), x1: Math.min(a.x1, b.x1), x2: Math.max(a.x2, b.x2), y1: Math.min(a.y1, b.y1), y2: Math.max(a.y2, b.y2) })

/** Cut a row of ink into `n` characters. */
export function groupRow(ink: Uint8Array, w: number, h: number, n: number): { groups: Group[]; exact: boolean; why?: string } {
  let comps = components(ink, w, h)
  const biggest = Math.max(1, ...comps.map((c) => c.n))
  comps = comps.filter((c) => c.n >= Math.max(6, biggest * 0.0008)) // specks are not writing
  let groups: Group[] = comps.map(toGroup).sort((a, b) => a.x1 - b.x1)
  // 1. pieces above each other belong together
  let merged = true
  while (merged) {
    merged = false
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (groups[j].x1 <= groups[i].x2 + 1 && groups[j].x2 >= groups[i].x1 - 1) {
          groups[i] = join(groups[i], groups[j])
          groups.splice(j, 1)
          merged = true
          break
        }
      }
    }
    groups.sort((a, b) => a.x1 - b.x1)
  }
  const found = groups.length
  // 2a. too many: join the closest neighbours (the two ticks of a quote mark, the parts of a letter written in pieces)
  while (groups.length > n && groups.length > 1) {
    let best = 0, gap = Infinity
    for (let i = 0; i + 1 < groups.length; i++) {
      const g = groups[i + 1].x1 - groups[i].x2
      if (g < gap) { gap = g; best = i }
    }
    groups.splice(best, 2, join(groups[best], groups[best + 1]))
  }
  // 2b. too few: split the widest group where it is thinnest (two characters that touch)
  let guard = 0
  while (groups.length < n && groups.length > 0 && guard++ < n) {
    let wi = 0
    for (let i = 1; i < groups.length; i++) if (groups[i].x2 - groups[i].x1 > groups[wi].x2 - groups[wi].x1) wi = i
    const g = groups[wi]
    const gw = g.x2 - g.x1 + 1
    if (gw < 8) break
    const col = new Float32Array(gw)
    for (const i of g.idx) col[(i % w) - g.x1]++
    let cut = Math.floor(gw / 2), v = Infinity
    for (let x = Math.floor(gw * 0.3); x <= Math.ceil(gw * 0.7); x++) if (col[x] < v) { v = col[x]; cut = x }
    const left: number[] = [], right: number[] = []
    for (const i of g.idx) ((i % w) - g.x1 < cut ? left : right).push(i)
    if (!left.length || !right.length) break
    const mk = (idx: number[]): Group => {
      let x1 = w, x2 = 0, y1 = h, y2 = 0
      for (const i of idx) { const x = i % w, y = (i - x) / w; if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y }
      return { idx, x1, x2, y1, y2 }
    }
    groups.splice(wi, 1, mk(left), mk(right))
    groups.sort((a, b) => a.x1 - b.x1)
  }
  const exact = found === n
  return { groups, exact, why: exact ? undefined : `found ${found} separate marks for ${n} characters` }
}

/** Find where the rows are on a photo of a sheet: the n bands of ink separated by the widest gaps. */
export async function findRows(img: HTMLImageElement, n: number, sensitivity = 0.8): Promise<[number, number, number, number][]> {
  const cv = document.createElement('canvas')
  const k = Math.min(1, 1700 / Math.max(img.naturalWidth, img.naturalHeight))
  cv.width = Math.round(img.naturalWidth * k)
  cv.height = Math.round(img.naturalHeight * k)
  cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
  const ph = await photoToInk(cv, { sensitivity, maxSide: 1700, minAbs: 10, minRel: 0 })
  if (!ph) return []
  const proj = new Float32Array(ph.h)
  for (let i = 0; i < ph.ink.length; i++) if (ph.ink[i]) proj[Math.floor(i / ph.w)]++
  const thr = Math.max(2, Math.max(...proj) * 0.04)
  const runs: [number, number][] = []
  let start = -1
  for (let y = 0; y <= ph.h; y++) {
    const on = y < ph.h && proj[y] > thr
    if (on && start < 0) start = y
    if (!on && start >= 0) { runs.push([start, y - 1]); start = -1 }
  }
  // merge tiny gaps (dots above letters), then keep the n bands separated by the widest gaps
  const gaps = runs.slice(1).map((r, i) => ({ i, g: r[0] - runs[i][1] }))
  const cuts = new Set(gaps.sort((a, b) => b.g - a.g).slice(0, Math.max(0, n - 1)).map((x) => x.i))
  const bands: [number, number][] = []
  let cur: [number, number] | null = null
  runs.forEach((r, i) => {
    if (!cur) cur = [r[0], r[1]]
    else cur[1] = r[1]
    if (cuts.has(i) || i === runs.length - 1) { bands.push(cur); cur = null }
  })
  return bands.map(([a, b]) => {
    const pad = Math.max(6, (b - a) * 0.25)
    return [0.01, Math.max(0, a - pad) / ph.h, 0.99, Math.min(ph.h, b + pad) / ph.h] as [number, number, number, number]
  })
}

/** Read a photo of a sheet. Rows without a box are found by themselves. */
export async function analyzeGrid(img: HTMLImageElement, rows: GridRow[], opts: { rtl: boolean; reference?: string[]; sensitivity?: number }): Promise<Analysis | null> {
  const sens = opts.sensitivity ?? 0.8
  const W = img.naturalWidth, H0 = img.naturalHeight
  const ov = Math.min(1, 1100 / Math.max(W, H0))
  const oc = document.createElement('canvas')
  oc.width = Math.round(W * ov)
  oc.height = Math.round(H0 * ov)
  const octx = oc.getContext('2d', { willReadFrequently: true })!
  octx.drawImage(img, 0, 0, oc.width, oc.height)
  const od = octx.getImageData(0, 0, oc.width, oc.height).data
  const gray = new Uint8ClampedArray(oc.width * oc.height)
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * od[i * 4] + 0.587 * od[i * 4 + 1] + 0.114 * od[i * 4 + 2]

  const problems: string[] = []
  let boxes = rows.map((r) => r.box ?? null)
  if (boxes.some((b) => !b)) {
    const found = await findRows(img, rows.length, sens)
    if (found.length !== rows.length) problems.push(`I found ${found.length} rows of writing but the sheet has ${rows.length}. Mark the rows by hand to be sure.`)
    boxes = boxes.map((b, i) => b ?? found[i] ?? null)
  }

  interface Cut { key: string | null; ch: string; g: Group; w: number; baseline: number; cs: number; ox: number; oy: number; exact: boolean; row: number }
  const cuts: Cut[] = []
  for (let ri = 0; ri < rows.length; ri++) {
    const row = rows[ri], b = boxes[ri]
    if (!b) { problems.push(`Row ${ri + 1} (“${row.chars.join(' ')}”): I could not find it on the photo.`); continue }
    const bw = (b[2] - b[0]) * W, bh = (b[3] - b[1]) * H0
    const padX = Math.max(8, bw * 0.03), padY = Math.max(8, bh * 0.12)
    const x1 = Math.max(0, Math.floor(b[0] * W - padX)), y1 = Math.max(0, Math.floor(b[1] * H0 - padY))
    const x2 = Math.min(W, Math.ceil(b[2] * W + padX)), y2 = Math.min(H0, Math.ceil(b[3] * H0 + padY))
    const cw = x2 - x1, ch = y2 - y1
    if (cw < 8 || ch < 8) continue
    const cs = Math.min(1, 1600 / Math.max(cw, ch))
    const cv = document.createElement('canvas')
    cv.width = Math.max(8, Math.round(cw * cs))
    cv.height = Math.max(8, Math.round(ch * cs))
    cv.getContext('2d')!.drawImage(img, x1, y1, cw, ch, 0, 0, cv.width, cv.height)
    const ph = await photoToInk(cv, { sensitivity: sens, maxSide: 1600, minAbs: 6, minRel: 0, dropEdge: false, rules: true })
    if (!ph) { problems.push(`Row ${ri + 1}: I could not see any writing in it.`); continue }
    const { groups, exact, why } = groupRow(ph.ink, ph.w, ph.h, row.chars.length)
    if (!exact) problems.push(`Row ${ri + 1} (“${row.chars.join(' ')}”): ${why}. Leave more space between characters.`)
    // the writing line of the row: where most characters end
    const baseline = median(groups.map((g) => g.y2))
    const ordered = opts.rtl ? [...groups].sort((a, b) => b.x1 - a.x1) : groups
    ordered.forEach((g, i) => {
      if (i < row.chars.length) cuts.push({ key: row.keys[i], ch: row.chars[i], g, w: ph.w, baseline, cs, ox: x1, oy: y1, exact, row: ri })
    })
  }
  if (!cuts.length) return null

  // one scale for the whole photo: the height of the reference letters (x o a) becomes the height of a small letter on the pad
  const ref = new Set(opts.reference ?? [])
  const refHeights = cuts.filter((c) => ref.has(c.ch)).map((c) => (c.g.y2 - c.g.y1 + 1) / c.cs)
  const all = cuts.map((c) => (c.g.y2 - c.g.y1 + 1) / c.cs).sort((a, b) => a - b)
  const small = refHeights.length >= 2 ? median(refHeights) : all[Math.floor(all.length * 0.3)] // without a reference row: the shorter letters
  const perPhotoPx = 125 / small // pad pixels per pixel of the original photo

  const pieces: Piece[] = []
  for (const c of cuts) {
    if (!c.key) continue
    const pad = toPad(c.g.idx, c.w, c.baseline, perPhotoPx * c.cs)
    const box: [number, number, number, number] = [(c.ox + c.g.x1 / c.cs) * ov, (c.oy + c.g.y1 / c.cs) * ov, (c.ox + c.g.x2 / c.cs) * ov, (c.oy + c.g.y2 / c.cs) * ov]
    pieces.push({ key: c.key, conf: pad ? (c.exact ? 0.8 : 0.5) : 0, box: pad ? box : box, canvas: pad ? pad.canvas : null, baselineY: pad?.baselineY, why: c.exact ? undefined : 'the row did not split cleanly' })
  }
  return { w: oc.width, h: oc.height, gray, pieces, cuts: [], problems, photoScale: perPhotoPx }
}
