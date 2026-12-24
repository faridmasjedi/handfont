// Stored glyph outline (SVG path from trace.ts: M / Q / L / Z, pixel coords, y down)
// -> centre-line strokes. Used so every glyph can be re-drawn with the same pen thickness.

export type Pt = [number, number]

const cache = new Map<string, Pt[][]>()
const thickCache = new Map<string, number>()

function flatten(d: string): Pt[][] {
  const toks = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []
  const polys: Pt[][] = []
  let cur: Pt[] = []
  let i = 0
  let last: Pt = [0, 0]
  const num = () => parseFloat(toks[i++])
  let cmd = ''
  while (i < toks.length) {
    const t = toks[i]
    if (/[MLQCZ]/i.test(t)) { cmd = t.toUpperCase(); i++; if (cmd === 'Z') { if (cur.length) polys.push(cur); cur = [] } ; continue }
    if (cmd === 'M') { if (cur.length) polys.push(cur); cur = []; last = [num(), num()]; cur.push(last); cmd = 'L' }
    else if (cmd === 'L') { last = [num(), num()]; cur.push(last) }
    else if (cmd === 'Q') {
      const c: Pt = [num(), num()], e: Pt = [num(), num()]
      for (let k = 1; k <= 6; k++) {
        const u = k / 6
        cur.push([(1 - u) ** 2 * last[0] + 2 * (1 - u) * u * c[0] + u * u * e[0], (1 - u) ** 2 * last[1] + 2 * (1 - u) * u * c[1] + u * u * e[1]])
      }
      last = e
    } else if (cmd === 'C') {
      const c1: Pt = [num(), num()], c2: Pt = [num(), num()], e: Pt = [num(), num()]
      for (let k = 1; k <= 6; k++) {
        const u = k / 6, v = 1 - u
        cur.push([v ** 3 * last[0] + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u ** 3 * e[0], v ** 3 * last[1] + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u ** 3 * e[1]])
      }
      last = e
    } else i++
  }
  if (cur.length) polys.push(cur)
  return polys
}

/** Non-zero scanline fill of closed polygons. */
export function fill(polys: Pt[][], w: number, h: number): Uint8Array {
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5
    const xs: [number, number][] = []
    for (const p of polys) {
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length]
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) {
          xs.push([a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), b[1] > a[1] ? 1 : -1])
        }
      }
    }
    xs.sort((p, q) => p[0] - q[0])
    let wind = 0
    for (let i = 0; i < xs.length - 1; i++) {
      wind += xs[i][1]
      if (wind !== 0) {
        const x0 = Math.max(0, Math.round(xs[i][0])), x1 = Math.min(w, Math.round(xs[i + 1][0]))
        for (let x = x0; x < x1; x++) mask[y * w + x] = 1
      }
    }
  }
  return mask
}

/** Zhang-Suen thinning, in place. */
function thin(m: Uint8Array, w: number, h: number) {
  const idx = (x: number, y: number) => y * w + x
  let changed = true
  const del: number[] = []
  while (changed) {
    changed = false
    for (let step = 0; step < 2; step++) {
      del.length = 0
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          if (!m[idx(x, y)]) continue
          const p2 = m[idx(x, y - 1)], p3 = m[idx(x + 1, y - 1)], p4 = m[idx(x + 1, y)], p5 = m[idx(x + 1, y + 1)]
          const p6 = m[idx(x, y + 1)], p7 = m[idx(x - 1, y + 1)], p8 = m[idx(x - 1, y)], p9 = m[idx(x - 1, y - 1)]
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
          if (B < 2 || B > 6) continue
          const A = (+(!p2 && !!p3)) + (+(!p3 && !!p4)) + (+(!p4 && !!p5)) + (+(!p5 && !!p6)) + (+(!p6 && !!p7)) + (+(!p7 && !!p8)) + (+(!p8 && !!p9)) + (+(!p9 && !!p2))
          if (A !== 1) continue
          if (step === 0 ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0 : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0) del.push(idx(x, y))
        }
      }
      if (del.length) { changed = true; for (const i of del) m[i] = 0 }
    }
  }
}

const N8: Pt[] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]]

function traceSkeleton(m: Uint8Array, w: number, h: number): Pt[][] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1
  const crossing = (x: number, y: number) => {
    let c = 0
    for (let k = 0; k < 8; k++) {
      const a = on(x + N8[k][0], y + N8[k][1]), b = on(x + N8[(k + 1) % 8][0], y + N8[(k + 1) % 8][1])
      if (!a && b) c++
    }
    return c
  }
  const isNode = new Uint8Array(w * h)
  const pixels: number[] = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue
    pixels.push(y * w + x)
    const c = crossing(x, y)
    if (c !== 2) isNode[y * w + x] = 1 // end point (0/1) or junction (3+)
  }
  const visited = new Uint8Array(w * h)
  const strokes: Pt[][] = []
  const nbrs = (x: number, y: number) => N8.map(([dx, dy]) => [x + dx, y + dy] as Pt).filter(([a, b]) => on(a, b))

  const walk = (start: Pt, first: Pt) => {
    const path: Pt[] = [start, first]
    let prev = start, cur = first
    while (!isNode[cur[1] * w + cur[0]]) {
      visited[cur[1] * w + cur[0]] = 1
      const cand = nbrs(cur[0], cur[1]).filter(([a, b]) => !(a === prev[0] && b === prev[1]))
      const next = cand.find(([a, b]) => !visited[b * w + a] && !isNode[b * w + a]) ?? cand.find(([a, b]) => isNode[b * w + a] && !(a === start[0] && b === start[1] && path.length < 3))
      if (!next) break
      path.push(next)
      prev = cur
      cur = next
    }
    return path
  }
  for (const p of pixels) {
    if (!isNode[p]) continue
    const x = p % w, y = (p - x) / w
    const ns = nbrs(x, y)
    if (!ns.length) { strokes.push([[x, y]]); continue }
    for (const n of ns) {
      if (!isNode[n[1] * w + n[0]] && visited[n[1] * w + n[0]]) continue
      if (isNode[n[1] * w + n[0]]) { if (p < n[1] * w + n[0]) strokes.push([[x, y], n]); continue }
      strokes.push(walk([x, y], n))
    }
  }
  // closed loops with no nodes
  for (const p of pixels) {
    if (visited[p] || isNode[p]) continue
    const x = p % w, y = (p - x) / w
    visited[p] = 1
    const ns = nbrs(x, y)
    if (!ns.length) continue
    const path = walk([x, y], ns[0])
    path.push([x, y])
    strokes.push(path)
  }
  return strokes
}

function dpSimplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts
  const [a, b] = [pts[0], pts[pts.length - 1]]
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy
  let md = 0, mi = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const t = l2 ? Math.max(0, Math.min(1, ((pts[i][0] - a[0]) * dx + (pts[i][1] - a[1]) * dy) / l2)) : 0
    const d = Math.hypot(pts[i][0] - (a[0] + t * dx), pts[i][1] - (a[1] + t * dy))
    if (d > md) { md = d; mi = i }
  }
  if (md <= tol) return [a, b]
  return [...dpSimplify(pts.slice(0, mi + 1), tol).slice(0, -1), ...dpSimplify(pts.slice(mi), tol)]
}

function chaikin(pts: Pt[], rounds = 2): Pt[] {
  let p = pts
  for (let r = 0; r < rounds; r++) {
    if (p.length < 3) return p
    const q: Pt[] = [p[0]]
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1]
      q.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]])
    }
    q.push(p[p.length - 1])
    p = q
  }
  return p
}

const SPUR = 7
const length = (p: Pt[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0)

/** Chamfer distance to the nearest empty pixel (approximate Euclidean, in pixels). */
function distance(m: Uint8Array, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h)
  const BIG = 1e6
  for (let i = 0; i < d.length; i++) d[i] = m[i] ? BIG : 0
  const A = 1, B = Math.SQRT2
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    if (!d[i]) continue
    let v = d[i]
    if (x > 0) v = Math.min(v, d[i - 1] + A)
    if (y > 0) {
      v = Math.min(v, d[i - w] + A)
      if (x > 0) v = Math.min(v, d[i - w - 1] + B)
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + B)
    }
    d[i] = v
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x
    if (!d[i]) continue
    let v = d[i]
    if (x < w - 1) v = Math.min(v, d[i + 1] + A)
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + A)
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + B)
      if (x > 0) v = Math.min(v, d[i + w - 1] + B)
    }
    d[i] = v
  }
  return d
}

/** Typical stroke thickness of a stored glyph, in pixels (works for any pen size or a photo). */
export function strokeThicknessPx(d: string, w = 400, h = 500): number {
  strokesFromPath(d, w, h)
  return thickCache.get(d) ?? 14
}

/** Centre-line strokes (pixel coords, y down) of a stored glyph path. */
export function strokesFromPath(d: string, w = 400, h = 500): Pt[][] {
  const hit = cache.get(d)
  if (hit) return hit
  const mask = fill(flatten(d), w, h)
  const dist = distance(mask, w, h)
  thin(mask, w, h)
  {
    const vals: number[] = []
    for (let i = 0; i < mask.length; i++) if (mask[i]) vals.push(dist[i])
    vals.sort((a, b) => a - b)
    thickCache.set(d, vals.length ? Math.max(2, 2 * vals[Math.floor(vals.length / 2)] - 1) : 14)
  }
  let strokes = traceSkeleton(mask, w, h)
  // drop tiny spurs (short strokes hanging off the skeleton), but keep real dots/short marks
  if (strokes.length > 1) {
    const big = strokes.some((s) => length(s) > 25)
    strokes = strokes.filter((s) => !(big && s.length > 1 && length(s) < SPUR))
  }
  const out = strokes.map((s) => (s.length > 2 ? chaikin(dpSimplify(s, 1.0)) : s))
  cache.set(d, out)
  return out
}

/**
 * The letter's main connected stroke: of all strokes that touch each other, the group with the most
 * ink. Separate marks (the slash on top of ک, dots, hamza) are left out, so they can't be mistaken
 * for where the letter starts or ends.
 */
export function mainStrokes(strokes: Pt[][], tol: number): Pt[][] {
  const n = strokes.length
  const parent = strokes.map((_, i) => i)
  const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a])))
  const near = (a: Pt[], b: Pt[]) => {
    for (const p of a) for (const q of b) if (Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol) return true
    return false
  }
  const ends = (s: Pt[]) => (s.length > 2 ? [s[0], s[s.length - 1]] : s)
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    // strokes of one drawing touch at their ends (junctions) or cross each other
    if (near(ends(strokes[i]), strokes[j]) || near(ends(strokes[j]), strokes[i])) parent[find(i)] = find(j)
  }
  const len = (s: Pt[]) => s.reduce((a, p, k) => (k ? a + Math.hypot(p[0] - s[k - 1][0], p[1] - s[k - 1][1]) : 0), 0)
  const score = new Map<number, number>()
  strokes.forEach((s, i) => score.set(find(i), (score.get(find(i)) ?? 0) + len(s)))
  let best = -1, bs = -1
  score.forEach((v, k) => { if (v > bs) { bs = v; best = k } })
  return strokes.filter((_, i) => find(i) === best)
}

/** Furthest-left and furthest-right points of the letter's main stroke (dots and loose marks ignored), pixel coords. */
export function autoAnchors(d: string): { L: Pt; R: Pt } | null {
  const st = strokesFromPath(d)
  const ext = (s: Pt[]) => {
    const xs = s.map((p) => p[0]), ys = s.map((p) => p[1])
    return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  }
  const big = st.filter((s) => ext(s) >= 35)
  const body = mainStrokes(big.length ? big : st, 3).flat()
  if (!body.length) return null
  const L = body.reduce((a, b) => (b[0] < a[0] ? b : a))
  const R = body.reduce((a, b) => (b[0] > a[0] ? b : a))
  return { L, R }
}

const distCache = new Map<string, Float32Array>()
/** Thickness of the stroke around a point (pixels), read from the stored glyph path. Returns a lookup function. */
export function widthLookup(d: string, w = 400, h = 500): (x: number, y: number) => number {
  let dist = distCache.get(d)
  if (!dist) {
    dist = distance(fill(flatten(d), w, h), w, h)
    if (distCache.size >= 4) distCache.delete(distCache.keys().next().value!)
    distCache.set(d, dist)
  }
  const dm = dist
  return (x, y) => {
    let best = 0
    const cx = Math.round(x), cy = Math.round(y)
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = cx + dx, yy = cy + dy
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) best = Math.max(best, dm[yy * w + xx])
    }
    return Math.max(2, 2 * best - 1)
  }
}
