// Pure bitmap -> vector outline tracer (marching squares + simplification).
// Input: ink mask (1 = ink). Output: SVG path in pixel coordinates (y down).

type P = [number, number]

export function traceLoops(mask: Uint8Array, w: number, h: number, tol = 1.0, minArea = 12): P[][] {
  const v = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x])
  const next = new Map<string, P[]>() // start point key -> [end]
  const key = (p: P) => p[0] + ',' + p[1]
  const add = (a: P, b: P) => next.set(key(a), [...(next.get(key(a)) ?? []), b])

  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = v(x, y), tr = v(x + 1, y), br = v(x + 1, y + 1), bl = v(x, y + 1)
      const code = tl * 8 + tr * 4 + br * 2 + bl
      if (code === 0 || code === 15) continue
      const T: P = [x + 1, y + 0.5], R: P = [x + 1.5, y + 1], B: P = [x + 1, y + 1.5], L: P = [x + 0.5, y + 1]
      // each entry: segment endpoints + a reference corner & whether ink lies on that corner's side
      const segs: [P, P, P, boolean][] = []
      const cTL: P = [x + 0.5, y + 0.5], cTR: P = [x + 1.5, y + 0.5], cBR: P = [x + 1.5, y + 1.5], cBL: P = [x + 0.5, y + 1.5]
      const cut = (a: P, b: P, corner: P, cornerInk: number) => segs.push([a, b, corner, cornerInk === 1])
      switch (code) {
        case 1: case 14: cut(L, B, cBL, bl); break
        case 2: case 13: cut(B, R, cBR, br); break
        case 3: case 12: cut(L, R, cTL, tl); break
        case 4: case 11: cut(T, R, cTR, tr); break
        case 6: case 9: cut(T, B, cTL, tl); break
        case 7: case 8: cut(T, L, cTL, tl); break
        case 5: cut(T, L, cTL, tl); cut(B, R, cBR, br); break
        case 10: cut(T, R, cTR, tr); cut(L, B, cBL, bl); break
      }
      for (const [a, b, c, inkOnC] of segs) {
        // orient so ink is on the left of travel (cross > 0 means c is left)
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        const cLeft = cross > 0
        const inkLeft = inkOnC ? cLeft : !cLeft
        if (inkLeft) add(a, b)
        else add(b, a)
      }
    }
  }

  const loops: P[][] = []
  const used = new Set<string>()
  for (const [k, outs] of next) {
    for (let oi = 0; oi < outs.length; oi++) {
      const sid = k + '#' + oi
      if (used.has(sid)) continue
      const start = k.split(',').map(Number) as P
      const loop: P[] = [start]
      let curK = k, idx = oi
      for (let guard = 0; guard < 4_000_000; guard++) {
        used.add(curK + '#' + idx)
        const to = next.get(curK)![idx]
        const toK = key(to)
        if (toK === k) break
        loop.push(to)
        const cand = next.get(toK)
        if (!cand) break
        idx = cand.findIndex((_, i) => !used.has(toK + '#' + i))
        if (idx < 0) break
        curK = toK
      }
      loops.push(loop)
    }
  }

  const res: P[][] = []
  for (const loop of loops) {
    if (Math.abs(area(loop)) < minArea) continue
    const sl = simplifyClosed(loop, tol)
    if (sl.length >= 3) res.push(sl)
  }
  return res
}

export function traceMask(mask: Uint8Array, w: number, h: number, tol = 1.0, minArea = 12): string {
  return traceLoops(mask, w, h, tol, minArea).map(smoothPath).join('')
}

function area(p: P[]) {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i][0] * q[1] - q[0] * p[i][1]
  }
  return a / 2
}

function dist(p: P, a: P, b: P) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l = dx * dx + dy * dy
  if (!l) return Math.hypot(p[0] - a[0], p[1] - a[1])
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

function dp(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts
  let maxD = 0, mi = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(pts[i], pts[0], pts[pts.length - 1])
    if (d > maxD) { maxD = d; mi = i }
  }
  if (maxD <= tol) return [pts[0], pts[pts.length - 1]]
  return [...dp(pts.slice(0, mi + 1), tol).slice(0, -1), ...dp(pts.slice(mi), tol)]
}

function simplifyClosed(loop: P[], tol: number): P[] {
  // split the ring at two far-apart points so Douglas-Peucker has stable anchors
  const n = loop.length
  let far = 0, fd = 0
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1])
    if (d > fd) { fd = d; far = i }
  }
  const a = dp(loop.slice(0, far + 1), tol)
  const b = dp([...loop.slice(far), loop[0]], tol)
  return [...a.slice(0, -1), ...b.slice(0, -1)]
}

// Closed smooth curve: vertices are quadratic control points, edge midpoints are on-curve.
export function smoothPath(p: P[]): string {
  const n = p.length
  const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const f = (n: number) => +n.toFixed(2)
  const m0 = mid(p[n - 1], p[0])
  let d = `M${f(m0[0])} ${f(m0[1])}`
  for (let i = 0; i < n; i++) {
    const m = mid(p[i], p[(i + 1) % n])
    d += `Q${f(p[i][0])} ${f(p[i][1])} ${f(m[0])} ${f(m[1])}`
  }
  return d + 'Z'
}
