import { traceLoops } from './trace'
import { fill, type Pt } from './skeleton'

const R = 2 // font units per raster pixel

/** Draw strokes with a round pen of the given thickness; returns opentype path commands (y up). */
export function strokesToCommands(strokes: Pt[][], thickness: number, dotScale = 1.3): any[] {
  if (!strokes.length) return []
  const rad = thickness / 2
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
  for (const s of strokes) for (const [x, y] of s) {
    x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y)
  }
  const m = rad * dotScale + 4
  const ox = x1 - m, oy = y2 + m // raster origin (top-left); raster y runs downwards
  const w = Math.ceil((x2 - x1 + 2 * m) / R) + 2
  const h = Math.ceil((y2 - y1 + 2 * m) / R) + 2
  const mask = new Uint8Array(w * h)
  const ext = (s: Pt[]) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity
    for (const [x, y] of s) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y) }
    return Math.max(c - a, d - b)
  }
  const capsule = (a: Pt, b: Pt, r: number) => {
    const ax = (a[0] - ox) / R, ay = (oy - a[1]) / R, bx = (b[0] - ox) / R, by = (oy - b[1]) / R, rr = r / R
    const px0 = Math.max(0, Math.floor(Math.min(ax, bx) - rr - 1)), px1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + rr + 1))
    const py0 = Math.max(0, Math.floor(Math.min(ay, by) - rr - 1)), py1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + rr + 1))
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy
    for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
      const t = l2 ? Math.max(0, Math.min(1, ((px + 0.5 - ax) * dx + (py + 0.5 - ay) * dy) / l2)) : 0
      const ex = px + 0.5 - (ax + t * dx), ey = py + 0.5 - (ay + t * dy)
      if (ex * ex + ey * ey <= rr * rr) mask[py * w + px] = 1
    }
  }
  for (const s of strokes) {
    const isDot = ext(s) < 70
    const r = isDot ? rad * dotScale : rad
    if (s.length === 1) capsule(s[0], s[0], r)
    for (let i = 0; i < s.length - 1; i++) capsule(s[i], s[i + 1], r)
  }
  const cmds: any[] = []
  const pt = (p: Pt): Pt => [ox + p[0] * R, oy - p[1] * R]
  for (const loop of traceLoops(mask, w, h, 0.7, 6)) {
    const n = loop.length
    const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const m0 = pt(mid(loop[n - 1], loop[0]))
    cmds.push({ type: 'M', x: m0[0], y: m0[1] })
    for (let i = 0; i < n; i++) {
      const c = pt(loop[i]), e = pt(mid(loop[i], loop[(i + 1) % n]))
      cmds.push({ type: 'Q', x1: c[0], y1: c[1], x: e[0], y: e[1] })
    }
    cmds.push({ type: 'Z' })
  }
  return cmds
}

/** Thicken (extra > 0) or thin (extra < 0) an outline (opentype commands, y up) by |extra| font units in total. */
export function dilateCommands(cmds: any[], extra: number): any[] {
  if (Math.abs(extra) < 0.5 || !cmds.length) return cmds
  const erode = extra < 0
  extra = Math.abs(extra)
  // flatten to polygons
  const polys: Pt[][] = []
  let cur: Pt[] = []
  let last: Pt = [0, 0]
  for (const c of cmds) {
    if (c.type === 'M') { if (cur.length) polys.push(cur); cur = [[c.x, c.y]]; last = [c.x, c.y] }
    else if (c.type === 'L') { cur.push([c.x, c.y]); last = [c.x, c.y] }
    else if (c.type === 'Q') {
      for (let k = 1; k <= 6; k++) {
        const u = k / 6
        cur.push([(1 - u) ** 2 * last[0] + 2 * (1 - u) * u * c.x1 + u * u * c.x, (1 - u) ** 2 * last[1] + 2 * (1 - u) * u * c.y1 + u * u * c.y])
      }
      last = [c.x, c.y]
    } else if (c.type === 'C') {
      for (let k = 1; k <= 6; k++) {
        const u = k / 6, v = 1 - u
        cur.push([v ** 3 * last[0] + 3 * v * v * u * c.x1 + 3 * v * u * u * c.x2 + u ** 3 * c.x, v ** 3 * last[1] + 3 * v * v * u * c.y1 + 3 * v * u * u * c.y2 + u ** 3 * c.y])
      }
      last = [c.x, c.y]
    } else if (c.type === 'Z') { if (cur.length) polys.push(cur); cur = [] }
  }
  if (cur.length) polys.push(cur)
  const rad = extra / 2
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
  for (const p of polys) for (const [x, y] of p) { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y) }
  const m = rad + 6
  const ox = x1 - m, oy = y2 + m
  const w = Math.ceil((x2 - x1 + 2 * m) / R) + 2
  const h = Math.ceil((y2 - y1 + 2 * m) / R) + 2
  const raster = polys.map((p) => p.map(([x, y]): Pt => [(x - ox) / R, (oy - y) / R]))
  const mask = fill(raster, w, h)
  const rr = rad / R
  for (const p of raster) {
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length]
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy
      const px0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - rr - 1)), px1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + rr + 1))
      const py0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - rr - 1)), py1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + rr + 1))
      for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
        const t = l2 ? Math.max(0, Math.min(1, ((px + 0.5 - a[0]) * dx + (py + 0.5 - a[1]) * dy) / l2)) : 0
        const ex = px + 0.5 - (a[0] + t * dx), ey = py + 0.5 - (a[1] + t * dy)
        if (ex * ex + ey * ey <= rr * rr) mask[py * w + px] = erode ? 0 : 1
      }
    }
  }
  const out: any[] = []
  const pt = (p: Pt): Pt => [ox + p[0] * R, oy - p[1] * R]
  for (const loop of traceLoops(mask, w, h, 0.7, 6)) {
    const n = loop.length
    const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const m0 = pt(mid(loop[n - 1], loop[0]))
    out.push({ type: 'M', x: m0[0], y: m0[1] })
    for (let i = 0; i < n; i++) {
      const c = pt(loop[i]), e = pt(mid(loop[i], loop[(i + 1) % n]))
      out.push({ type: 'Q', x1: c[0], y1: c[1], x: e[0], y: e[1] })
    }
    out.push({ type: 'Z' })
  }
  return out
}
