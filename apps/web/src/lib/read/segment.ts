// Cuts a picture of typed text into lines of separate pieces (ink = 1). Which pieces make a word is decided later, by reading.
import { components } from '../capture/cc'

export interface Box { x1: number; y1: number; x2: number; y2: number }
export interface WordCut extends Box { idx: number[] }

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }

/** The gap size that separates "small" gaps from "large" ones: where the sorted gaps jump the most (or `fallback`). */
export function gapThreshold(gaps: number[], fallback: number, minJump = 0.5): number {
  if (gaps.length < 4) return fallback
  const g = [...gaps].sort((a, b) => a - b)
  let best = 0, at = -1
  for (let i = 0; i + 1 < g.length; i++) {
    const jump = Math.log(g[i + 1] + 2) - Math.log(g[i] + 2)
    if (jump > best) { best = jump; at = i }
  }
  return at >= 0 && best > minJump ? (g[at] + g[at + 1]) / 2 : fallback
}

/**
 * Lines of pieces, in reading order (right to left for `rtl`). Pieces that sit above each other (the dots of a letter) are one piece.
 * `gaps[i]` is the empty space before piece i+1 of the line (so the reader can use it as a hint for where words end).
 */
export function segmentLines(ink: Uint8Array, w: number, h: number, rtl: boolean): { lines: { pieces: WordCut[]; gaps: number[] }[]; unit: number } {
  const comps = components(ink, w, h).filter((c) => c.n >= 5)
  if (!comps.length) return { lines: [], unit: 0 }
  const big = comps.filter((c) => c.n >= median(comps.map((x) => x.n)) * 0.5)
  const unit = median(big.map((c) => c.y2 - c.y1 + 1)) || 20 // a typical letter height

  // lines: bands of rows that have ink. Gaps inside a line (a dot far above its letter) are small, gaps between lines are large.
  const proj = new Float32Array(h)
  for (const c of comps) for (const i of c.idx) proj[Math.floor(i / w)]++
  const thr = Math.max(1, Math.max(...proj) * 0.02)
  const runs: [number, number][] = []
  let start = -1
  for (let y = 0; y <= h; y++) {
    const on = y < h && proj[y] > thr
    if (on && start < 0) start = y
    if (!on && start >= 0) { runs.push([start, y - 1]); start = -1 }
  }
  const rowGaps = runs.slice(1).map((r, i) => r[0] - runs[i][1])
  const T = gapThreshold(rowGaps, unit * 0.6, 0.45)
  const bands: [number, number][] = []
  for (const r of runs) {
    const last = bands[bands.length - 1]
    if (last && r[0] - last[1] <= T) last[1] = r[1]
    else bands.push([r[0], r[1]])
  }
  // a band with hardly any ink (dots that float high above their letters, or marks that hang far below) belongs to the nearest line
  const inkIn = (b: [number, number]) => { let n = 0; for (let y = b[0]; y <= b[1]; y++) n += proj[y]; return n }
  for (let guard = 0; guard < 50 && bands.length > 1; guard++) {
    const ink = bands.map(inkIn)
    const typical = median(ink)
    const k = ink.findIndex((v) => v < typical * 0.03)
    if (k < 0) break
    const dUp = k > 0 ? bands[k][0] - bands[k - 1][1] : Infinity
    const dDown = k + 1 < bands.length ? bands[k + 1][0] - bands[k][1] : Infinity
    if (Math.min(dUp, dDown) > unit * 1.6) break
    if (dUp <= dDown) { bands[k - 1][1] = bands[k][1]; bands.splice(k, 1) } else { bands[k + 1][0] = bands[k][0]; bands.splice(k, 1) }
  }
  const lineOf = (cy: number) => bands.findIndex((b) => cy >= b[0] - 2 && cy <= b[1] + 2)
  const perLine: typeof comps[] = bands.map(() => [])
  for (const c of comps) {
    const li = lineOf((c.y1 + c.y2) / 2)
    if (li >= 0) perLine[li].push(c)
  }

  // pieces: components that overlap in x are one piece
  const piecesOf = (cs: typeof comps): WordCut[] => {
    const ps: WordCut[] = cs.map((c) => ({ x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, idx: c.idx }))
    let merged = true
    while (merged) {
      merged = false
      ps.sort((a, b) => a.x1 - b.x1)
      for (let i = 0; i < ps.length && !merged; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          if (ps[j].x1 > ps[i].x2 + 1) break
          ps[i] = { x1: Math.min(ps[i].x1, ps[j].x1), y1: Math.min(ps[i].y1, ps[j].y1), x2: Math.max(ps[i].x2, ps[j].x2), y2: Math.max(ps[i].y2, ps[j].y2), idx: ps[i].idx.concat(ps[j].idx) }
          ps.splice(j, 1)
          merged = true
          break
        }
      }
    }
    return ps.sort((a, b) => (rtl ? b.x2 - a.x2 : a.x1 - b.x1))
  }
  const lines = perLine.map((cs) => {
    const pieces = piecesOf(cs)
    const gaps: number[] = []
    for (let i = 0; i + 1 < pieces.length; i++) gaps.push(Math.max(0, rtl ? pieces[i].x1 - pieces[i + 1].x2 : pieces[i + 1].x1 - pieces[i].x2))
    return { pieces, gaps }
  }).filter((l) => l.pieces.length)
  return { lines, unit }
}

export const unionOf = (ps: WordCut[]): WordCut => ps.reduce((a, x) => ({ x1: Math.min(a.x1, x.x1), y1: Math.min(a.y1, x.y1), x2: Math.max(a.x2, x.x2), y2: Math.max(a.y2, x.y2), idx: [] }), { x1: 1e9, y1: 1e9, x2: -1, y2: -1, idx: [] })

/**
 * Words and lines of loosely written text (handwriting on a page): ink pieces that are close to each other are one word, words
 * whose middles are at about the same height are one line. Large dark areas (a shadow at the edge of the photo) are ignored.
 */
export function segmentWords(ink: Uint8Array, w: number, h: number, rtl: boolean): { lines: WordCut[][]; unit: number } {
  const all = components(ink, w, h).filter((c) => c.n >= 8)
  const comps = all.filter((c) => !((c.x2 - c.x1 > w * 0.35 || c.y2 - c.y1 > h * 0.35) || (c.n > w * h * 0.01 && (c.x1 <= 2 || c.x2 >= w - 3 || c.y1 <= 2 || c.y2 >= h - 3))))
  if (!comps.length) return { lines: [], unit: 0 }
  const sizes = comps.filter((c) => c.n >= median(comps.map((x) => x.n)) * 0.5).map((c) => Math.max(c.y2 - c.y1 + 1, (c.x2 - c.x1 + 1) / 3))
  const unit = median(sizes) || 20
  // link pieces that are near each other
  const parent = comps.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const gapX = unit * 0.9, gapY = unit * 1.0
  for (let i = 0; i < comps.length; i++) {
    for (let j = i + 1; j < comps.length; j++) {
      const a = comps[i], b = comps[j]
      const dx = Math.max(0, Math.max(a.x1, b.x1) - Math.min(a.x2, b.x2))
      const dy = Math.max(0, Math.max(a.y1, b.y1) - Math.min(a.y2, b.y2))
      if (dx <= gapX && dy <= gapY * 0.55 + (dx === 0 ? gapY * 0.45 : 0)) parent[find(i)] = find(j)
    }
  }
  const groups = new Map<number, WordCut>()
  comps.forEach((c, i) => {
    const r = find(i)
    const g = groups.get(r)
    if (!g) groups.set(r, { x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, idx: [] })
    else { g.x1 = Math.min(g.x1, c.x1); g.y1 = Math.min(g.y1, c.y1); g.x2 = Math.max(g.x2, c.x2); g.y2 = Math.max(g.y2, c.y2) }
  })
  // tiny groups (a stray dot) are not words
  const words = [...groups.values()].filter((g) => (g.x2 - g.x1 + 1) * (g.y2 - g.y1 + 1) > unit * unit * 0.12)
  // lines: first find how much the page is tilted (the tilt that makes the words fall into the fewest, fullest rows)
  const cx = (g: WordCut) => (g.x1 + g.x2) / 2, cy = (g: WordCut) => (g.y1 + g.y2) / 2
  let tilt = 0, bestScore = -1
  for (let deg = -12; deg <= 12; deg += 0.5) {
    const t = (deg * Math.PI) / 180
    const bins = new Map<number, number>()
    for (const g of words) { const k = Math.round((cy(g) * Math.cos(t) - cx(g) * Math.sin(t)) / (unit * 0.6)); bins.set(k, (bins.get(k) ?? 0) + 1) }
    let sc = 0
    for (const v of bins.values()) sc += v * v
    if (sc > bestScore) { bestScore = sc; tilt = t }
  }
  const mid = (g: WordCut) => cy(g) * Math.cos(tilt) - cx(g) * Math.sin(tilt)
  words.sort((a, b) => mid(a) - mid(b))
  const lines: WordCut[][] = []
  let last = -Infinity
  for (const g of words) {
    if (!lines.length || mid(g) - last > unit * 1.0) lines.push([])
    lines[lines.length - 1].push(g)
    last = mid(g)
  }
  for (const ln of lines) ln.sort((a, b) => (rtl ? b.x2 - a.x2 : a.x1 - b.x1))
  return { lines, unit }
}
