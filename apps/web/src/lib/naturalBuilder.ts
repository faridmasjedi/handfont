// "Natural" style: keeps the user's own drawn outlines (their real stroke weight and shape),
// only normalising size, putting letters on the baseline and making joins meet.
import opentype from 'opentype.js'
import type { GlyphSlot } from '../langs/fa'
import { BASELINE_Y, SCALE } from './geometry'
import { mainBoxOf, type Box } from './parts'
import { mainStrokes, strokeThicknessPx, strokesFromPath, type Pt } from './skeleton'

const PAD = 40
const OVERLAP = 12
const TARGET_H = 330
const HANG_TOP = 230
const DOT = 100
const EDGE = 40
export const PEN = 14 * SCALE
const BAR_LEN = 50

export const naturalFailed: string[] = []
export interface Item {
  slot: GlyphSlot
  d: string
  anchors?: { L?: Pt; R?: Pt } // start/end points chosen by the user (pad pixel coords)
  baseline?: number // where the user put the writing line for this letter (pad pixel y)
  mainAt?: [number, number] // a point on the part you chose as the main one (default: the part on the line)
  pad?: [number, number] // extra space left / right of the letter (pad pixels), only on sides that do not join
}
export interface Done {
  cmds: any[]
  advance: number
  k: number // total scale applied to this glyph
  g: number // global scale
  thick: number // stroke thickness of this glyph now (font units)
}

function toUnits(d: string) {
  const src = opentype.Path.fromSVG(d, { flipY: false })
  const path = new opentype.Path()
  for (const c of src.commands) {
    const o: any = { type: c.type }
    if ('x' in c) { o.x = c.x * SCALE; o.y = (BASELINE_Y - c.y) * SCALE }
    if ('x1' in c) { o.x1 = c.x1 * SCALE; o.y1 = (BASELINE_Y - c.y1) * SCALE }
    if ('x2' in c) { o.x2 = c.x2 * SCALE; o.y2 = (BASELINE_Y - c.y2) * SCALE }
    path.commands.push(o)
  }
  return path
}

function mapPath(path: any, fx: (x: number) => number, fy: (y: number) => number) {
  for (const c of path.commands) {
    if ('x' in c) { c.x = fx(c.x); c.y = fy(c.y) }
    if ('x1' in c) { c.x1 = fx(c.x1); c.y1 = fy(c.y1) }
    if ('x2' in c) { c.x2 = fx(c.x2); c.y2 = fy(c.y2) }
  }
}

function edgeY(path: any, side: 'left' | 'right', bb: any): number {
  const ys: number[] = []
  for (const c of path.commands) {
    for (const [x, y] of [[c.x, c.y], [c.x1, c.y1], [c.x2, c.y2]]) {
      if (x === undefined) continue
      if (side === 'left' ? x <= bb.x1 + EDGE : x >= bb.x2 - EDGE) ys.push(y)
    }
  }
  return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0
}

function bodyBox(path: any) {
  const boxes: { x1: number; y1: number; x2: number; y2: number }[] = []
  let cur: any = null
  for (const c of path.commands) {
    if (c.type === 'M') {
      cur = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity }
      boxes.push(cur)
    }
    if (!cur) continue
    for (const [x, y] of [[c.x, c.y], [c.x1, c.y1], [c.x2, c.y2]]) {
      if (x === undefined) continue
      cur.x1 = Math.min(cur.x1, x); cur.x2 = Math.max(cur.x2, x)
      cur.y1 = Math.min(cur.y1, y); cur.y2 = Math.max(cur.y2, y)
    }
  }
  const big = boxes.filter((b) => b.x2 - b.x1 >= DOT || b.y2 - b.y1 >= DOT)
  const use = big.length ? big : boxes
  return { y1: Math.min(...use.map((b) => b.y1)), y2: Math.max(...use.map((b) => b.y2)) }
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}
const groupKey = (s: GlyphSlot) => (s.cls === 'digit' ? 'digit' : `${s.form}:${s.cls}`)

function area(pts: [number, number][]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const q = pts[(i + 1) % pts.length]
    a += pts[i][0] * q[1] - q[0] * pts[i][1]
  }
  return a / 2
}
function inkWinding(path: any): number {
  let best = 0
  let pts: [number, number][] = []
  const flush = () => {
    if (pts.length > 2) { const a = area(pts); if (Math.abs(a) > Math.abs(best)) best = a }
    pts = []
  }
  for (const c of path.commands) {
    if (c.type === 'M') flush()
    if (c.x !== undefined) pts.push([c.x, c.y])
  }
  flush()
  return best >= 0 ? 1 : -1
}
function addBar(path: any, x1: number, x2: number, thick: number, winding: number) {
  const h = thick / 2
  const pts: [number, number][] = [[x1, -h], [x2, -h], [x2, h], [x1, h]]
  if (area(pts) * winding < 0) pts.reverse()
  path.commands.push({ type: 'M', x: pts[0][0], y: pts[0][1] })
  for (const p of pts.slice(1)) path.commands.push({ type: 'L', x: p[0], y: p[1] })
  path.commands.push({ type: 'Z' })
}

const DOT_UNITS = 70 // centre-line strokes shorter than this are dots, not letter body

interface Anchor {
  x: number
  y: number
  edge: number // furthest ink on this side (whole letter body), so neighbours never overlap it
  u: Pt | null // unit vector pointing from the anchor into the stroke (null if not a stroke end)
}

/**
 * Where the letter body reaches furthest left and right (dots ignored), taken from its centre line.
 * Those two points are where it joins the previous / next letter. Font units, y up.
 */
function bodyAnchors(d: string, manual?: { L?: Pt; R?: Pt }, main?: Box | null): { L: Anchor; R: Anchor } | null {
  const st = strokesFromPath(d).map((s) => s.map(([x, y]): Pt => [x * SCALE, (BASELINE_Y - y) * SCALE]))
  const ext = (s: Pt[]) => {
    const xs = s.map((p) => p[0]), ys = s.map((p) => p[1])
    return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  }
  const big = st.filter((s) => ext(s) >= DOT_UNITS)
  let all = big.length ? big : st
  if (main) {
    // several parts: the joins and the length of the letter follow the main part only; the others just hang on it
    const m = 5
    const inMain = (q: Pt) => q[0] >= (main.x1 - m) * SCALE && q[0] <= (main.x2 + m) * SCALE && q[1] <= (BASELINE_Y - main.y1 + m) * SCALE && q[1] >= (BASELINE_Y - main.y2 - m) * SCALE
    const mine = all.filter((s) => s.filter(inMain).length >= s.length * 0.5)
    if (mine.length) all = mine
  }
  const body = mainStrokes(all, 6)
  const allPts = all.flat()
  const minAll = Math.min(...allPts.map((q) => q[0]))
  const maxAll = Math.max(...allPts.map((q) => q[0]))
  let L: { s: Pt[]; i: number } | null = null
  let R: { s: Pt[]; i: number } | null = null
  for (const s of body) {
    s.forEach((p, i) => {
      if (!L || p[0] < L.s[L.i][0]) L = { s, i }
      if (!R || p[0] > R.s[R.i][0]) R = { s, i }
    })
  }
  if (!L || !R) return null
  // a point the user placed by hand wins: snap it to the nearest spot on the centre line
  const nearest = (pt: Pt) => {
    let best: { s: Pt[]; i: number } | null = null
    let bd = Infinity
    for (const s of body) s.forEach((p, i) => {
      const dd = Math.hypot(p[0] - pt[0], p[1] - pt[1])
      if (dd < bd) { bd = dd; best = { s, i } }
    })
    return best as { s: Pt[]; i: number } | null
  }
  const toUnitsPt = (p: Pt): Pt => [p[0] * SCALE, (BASELINE_Y - p[1]) * SCALE]
  if (manual?.L) L = nearest(toUnitsPt(manual.L)) ?? L
  if (manual?.R) R = nearest(toUnitsPt(manual.R)) ?? R
  const exact = (pt: Pt | undefined): Pt | null => (pt ? toUnitsPt(pt) : null)
  const exactL = exact(manual?.L), exactR = exact(manual?.R)
  const mk = (h: { s: Pt[]; i: number }, toward: 1 | -1): Anchor => {
    const { s, i } = h
    const p = s[i]
    let u: Pt | null = null
    if (s.length > 1) {
      // follow the stroke ~50 units in each direction and keep the way that heads into the letter
      const look = (step: 1 | -1): Pt | null => {
        let acc = 0
        let j = i
        while (j + step >= 0 && j + step < s.length && acc < 50) {
          acc += Math.hypot(s[j + step][0] - s[j][0], s[j + step][1] - s[j][1])
          j += step
        }
        const dx = s[j][0] - p[0], dy = s[j][1] - p[1], l = Math.hypot(dx, dy)
        return l > 8 ? [dx / l, dy / l] : null
      }
      const isEnd = i === 0 || i === s.length - 1
      const f = look(1), b = look(-1)
      if (isEnd) u = i === 0 ? f : b
      else if (manual) u = f && b ? (f[0] * toward >= b[0] * toward ? f : b) : f ?? b
    }
    // a point you placed yourself is used exactly where you put it (not moved onto the centre line)
    const ex = toward === 1 ? exactL : exactR
    const x = ex ? ex[0] : p[0], y = ex ? ex[1] : p[1]
    return { x, y, u, edge: toward === 1 ? Math.min(x, minAll) : Math.max(x, maxAll) }
  }
  return { L: mk(L, 1), R: mk(R, -1) }
}

/** Pull the stretch of stroke near a connection point by `dy` (smoothly fading out over `span`). side: which end. */
function bendEnd(path: any, side: 'left' | 'right', edgeX: number, dy: number, span: number) {
  if (Math.abs(dy) < 0.5) return
  const f = (x: number, y: number) => {
    const d = side === 'left' ? x - edgeX : edgeX - x
    const t = Math.min(1, Math.max(0, 1 - d / span))
    return y - dy * t * t * (3 - 2 * t)
  }
  for (const c of path.commands) {
    if ('x' in c) c.y = f(c.x, c.y)
    if ('x1' in c) c.y1 = f(c.x1, c.y1)
    if ('x2' in c) c.y2 = f(c.x2, c.y2)
  }
}

/** Rotate the stretch of stroke near a connection point so it arrives/leaves horizontally on the line. */
function flattenEnd(path: any, ex: number, u: Pt | null, towardX: 1 | -1, span = 140, maxDeg = 50) {
  if (!u) return
  const hx = towardX
  let theta = Math.atan2(u[0] * 0 - u[1] * hx, u[0] * hx) // angle from u to h=(hx,0)
  const lim = (maxDeg * Math.PI) / 180
  theta = Math.max(-lim, Math.min(lim, theta))
  const move = (x: number, y: number): [number, number] => {
    const dx = x - ex, dy = y
    const t = Math.max(0, 1 - Math.hypot(dx, dy) / span)
    const a = theta * t * t * (3 - 2 * t)
    return [ex + dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]
  }
  for (const c of path.commands) {
    if ('x' in c) [c.x, c.y] = move(c.x, c.y)
    if ('x1' in c) [c.x1, c.y1] = move(c.x1, c.y1)
    if ('x2' in c) [c.x2, c.y2] = move(c.x2, c.y2)
  }
}

export function finishNatural(items: Item[], sizes: Record<string, number> = {}, evenAll = false): Map<string, Done> {
  naturalFailed.length = 0
  const ps = items.map((it) => ({
    ...it,
    anchors: it.anchors,
    path: toUnits(it.d),
    main: mainBoxOf(it.d, it.baseline ?? BASELINE_Y, it.mainAt),
    anc: bodyAnchors(it.d, it.anchors, mainBoxOf(it.d, it.baseline ?? BASELINE_Y, it.mainAt)),
    k: 1,
    t: strokeThicknessPx(it.d) * SCALE, // its own pen thickness (font units, scales with the glyph)
    // height of the user's own writing line, in font units (0 = the default line)
    base: it.baseline === undefined ? (it.slot.onLine ? 0 : undefined) : (BASELINE_Y - it.baseline) * SCALE,
  }))
  const hs = ps
    .filter((i) => i.slot.form !== 'single')
    .map((i) => { const b = i.path.getBoundingBox(); return b.y2 - b.y1 })
    .filter((h) => h > 20)
  const g = hs.length ? Math.min(3, Math.max(0.5, TARGET_H / median(hs))) : 1
  const scaleAll = (p: (typeof ps)[number], f: number) => {
    mapPath(p.path, (x) => x * f, (y) => y * f)
    if (p.anc) {
      p.anc = {
        L: { ...p.anc.L, x: p.anc.L.x * f, y: p.anc.L.y * f, edge: p.anc.L.edge * f },
        R: { ...p.anc.R, x: p.anc.R.x * f, y: p.anc.R.y * f, edge: p.anc.R.edge * f },
      }
    }
    p.k *= f
    p.t *= f
    if (p.base !== undefined) p.base *= f
  }
  for (const p of ps) scaleAll(p, g)

  const groups = new Map<string, number[]>()
  const hOf = new Map<any, number>()
  for (const p of ps) {
    const b = bodyBox(p.path)
    hOf.set(p, b.y2 - b.y1)
    groups.set(groupKey(p.slot), [...(groups.get(groupKey(p.slot)) ?? []), b.y2 - b.y1])
  }
  if (evenAll) {
    // every letter of a kind gets the same height, whatever its form (alone / start / middle / end):
    // height of the main part (marks and dots do not count), compared with the median of its kind (normal, tall, hanging)
    const heightOf = (p: (typeof ps)[number]) => (p.main ? (p.main.y2 - p.main.y1) * SCALE * p.k : bodyBox(p.path).y2 - bodyBox(p.path).y1)
    const byCls = new Map<string, number[]>()
    for (const p of ps) {
      if (p.slot.cls === 'digit') continue
      const h = heightOf(p)
      if (h > 20) byCls.set(p.slot.cls, [...(byCls.get(p.slot.cls) ?? []), h])
    }
    const all = [...byCls.values()].flat()
    const normal = byCls.get('normal')
    for (const p of ps) {
      if (p.slot.cls === 'digit') continue
      const h = heightOf(p)
      const list = byCls.get(p.slot.cls)
      const target = list && list.length >= 3 ? median(list) : median(normal ?? all)
      if (h > 20 && h > median(all) * 0.3) scaleAll(p, Math.min(2.2, Math.max(0.45, target / h))) // dots and commas are left alone
    }
  }
  for (const p of ps) {
    if (evenAll) break
    if (p.slot.onLine) continue // letters of non-joining scripts keep the size they were drawn at
    const list = groups.get(groupKey(p.slot))!
    const h = hOf.get(p)!
    if (list.length < 3 || h < 20) continue
    scaleAll(p, Math.min(1.5, Math.max(0.7, median(list) / h)))
  }
  // manual per-glyph size (percent), set by the user
  for (const p of ps) {
    if (evenAll) break // "same size for all letters" wins over single-letter sizes
    const pct = sizes[p.slot.key]
    if (pct && pct !== 100) scaleAll(p, pct / 100)
  }

  const out = new Map<string, Done>()
  for (const p of ps) {
   try {
    const { path, slot } = p
    let bb = path.getBoundingBox()
    const joins = slot.joinsLeft || slot.joinsRight
    let xl = bb.x1, xr = bb.x2
    let xlEdge = bb.x1, xrEdge = bb.x2
    let usedEnds = false
    if (joins && p.anc) {
      const { L, R } = p.anc
      xl = L.x
      xr = R.x
      xlEdge = L.edge
      xrEdge = R.edge
      usedEnds = true
      if (p.base !== undefined) {
        // you placed the writing line yourself: the letter sits on it, and only the ends that connect are
        // brought down/up onto the line so neighbours still meet
        mapPath(path, (x) => x, (yy) => yy - p.base!)
        const span = Math.max(60, Math.min(150, 0.6 * Math.abs(xr - xl)))
        if (slot.joinsLeft) bendEnd(path, 'left', xl, L.y - p.base, span)
        if (slot.joinsRight) bendEnd(path, 'right', xr, R.y - p.base, span)
      } else if (slot.joinsLeft && slot.joinsRight && xr - xl > 60) {
        // medial: the exit (left end) goes on the baseline. The entry (right end) may start higher or
        // lower in handwriting (ج ح خ ...), so bend only the stretch near it down to the baseline.
        mapPath(path, (x) => x, (yy) => yy - L.y)
        const dR = R.y - L.y
        const span = Math.min(150, 0.45 * (xr - xl))
        const bend = (x: number, y: number) => {
          const t = Math.min(1, Math.max(0, (x - (xr - span)) / span))
          return y - t * t * (3 - 2 * t) * dR
        }
        for (const c of path.commands) {
          if ('x' in c) c.y = bend(c.x, c.y)
          if ('x1' in c) c.y1 = bend(c.x1, c.y1)
          if ('x2' in c) c.y2 = bend(c.x2, c.y2)
        }
      } else if (slot.joinsLeft && p.anchors?.R && xr - xl > 60) {
        // first letter of a word: its exit sits on the baseline, and the start you marked is brought onto the line too
        mapPath(path, (x) => x, (yy) => yy - L.y)
        const dR = R.y - L.y
        const span = Math.min(150, 0.45 * (xr - xl))
        const bend = (x: number, y: number) => {
          const t = Math.min(1, Math.max(0, (x - (xr - span)) / span))
          return y - t * t * (3 - 2 * t) * dR
        }
        for (const c of path.commands) {
          if ('x' in c) c.y = bend(c.x, c.y)
          if ('x1' in c) c.y1 = bend(c.x1, c.y1)
          if ('x2' in c) c.y2 = bend(c.x2, c.y2)
        }
      } else {
        const y = slot.joinsLeft && slot.joinsRight ? (L.y + R.y) / 2 : slot.joinsLeft ? L.y : R.y
        mapPath(path, (x) => x, (yy) => yy - y)
      }
      // make every join leave/arrive flat on the line, so angles never build up from letter to letter
      if (slot.joinsLeft) flattenEnd(path, xl, L.u, 1)
      if (slot.joinsRight) flattenEnd(path, xr, R.u, -1)
    } else if (joins) {
      // no centre line found: fall back to the outline near the edge
      const ys: number[] = []
      if (slot.joinsLeft) ys.push(edgeY(path, 'left', bb))
      if (slot.joinsRight) ys.push(edgeY(path, 'right', bb))
      const dy = -ys.reduce((a, b) => a + b, 0) / ys.length
      mapPath(path, (x) => x, (y) => y + dy)
    } else if (p.base !== undefined) {
      mapPath(path, (x) => x, (yy) => yy - p.base!) // letter on its own: sits on the line you set
    } else if (p.anc && p.anchors?.R) {
      // letter on its own: the start point you marked sits on the line
      mapPath(path, (x) => x, (yy) => yy - p.anc!.R.y)
    } else {
      const body = bodyBox(path)
      const dy = slot.anchor === 'top' ? HANG_TOP - body.y2 : -body.y1
      mapPath(path, (x) => x, (y) => y + dy)
    }
    bb = path.getBoundingBox()
    if (joins) {
      const win = inkWinding(path)
      const thick = p.t
      // the bar also bridges any gap between the join point and the furthest ink of the letter
      // extra space on a joining side is filled with a longer connector, so the letters still touch
      const eL = Math.max(0, (p.pad?.[0] ?? 0) * SCALE * p.k), eR = Math.max(0, (p.pad?.[1] ?? 0) * SCALE * p.k)
      if (slot.joinsLeft) addBar(path, (usedEnds ? xlEdge : xl) - thick / 2 - eL, xl + BAR_LEN, thick, win)
      if (slot.joinsRight) addBar(path, xr - BAR_LEN, (usedEnds ? xrEdge : xr) + thick / 2 + eR, thick, win)
      bb = path.getBoundingBox()
    }
    // joining ends sit exactly on their connection point, so the next letter starts where this one ends
    const px = SCALE * p.k // user spacing is in pad pixels of the letter as drawn
    // with several parts the letter's length is the main part's: marks above/below hang over the neighbours
    const mx1 = p.main ? p.main.x1 * px : bb.x1, mx2 = p.main ? p.main.x2 * px : bb.x2
    const left = (slot.joinsLeft ? (usedEnds ? xlEdge : mx1 + OVERLAP) : mx1 - PAD) - (p.pad?.[0] ?? 0) * px
    const right = (slot.joinsRight ? (usedEnds ? xrEdge : mx2 - OVERLAP) : mx2 + PAD) + (p.pad?.[1] ?? 0) * px
    mapPath(path, (x) => x - left, (y) => y)
    out.set(slot.key, { cmds: path.commands, advance: Math.max(100, Math.round(right - left)), k: p.k, g, thick: p.t })
   } catch (e) {
    naturalFailed.push(p.slot.key + ': ' + (e as Error).message)
   }
  }
  return out
}
