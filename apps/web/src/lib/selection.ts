// A selection made of several pieces: boxes and hand-drawn curves. Used to pick parts of a letter or of a word.
export type Pt2 = [number, number]
export type Shape = { t: 'r'; x1: number; y1: number; x2: number; y2: number } | { t: 'l'; pts: Pt2[] }

const areaOf = (p: Pt2[]) => {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i][0] * q[1] - q[0] * p[i][1]
  }
  return a / 2
}

export function polygonOf(s: Shape): Pt2[] {
  return s.t === 'r' ? [[s.x1, s.y1], [s.x2, s.y1], [s.x2, s.y2], [s.x1, s.y2]] : s.pts
}

/** One path covering all pieces (every piece wound the same way, so overlapping pieces add up instead of cancelling). */
export function selectionPath(shapes: Shape[], dx = 0, dy = 0): Path2D {
  const path = new Path2D()
  for (const s of shapes) {
    let p = polygonOf(s)
    if (p.length < 3) continue
    if (areaOf(p) < 0) p = [...p].reverse()
    path.moveTo(p[0][0] + dx, p[0][1] + dy)
    for (let i = 1; i < p.length; i++) path.lineTo(p[i][0] + dx, p[i][1] + dy)
    path.closePath()
  }
  return path
}

export const translateShapes = (shapes: Shape[], dx: number, dy: number): Shape[] =>
  shapes.map((s) => (s.t === 'r' ? { ...s, x1: s.x1 + dx, x2: s.x2 + dx, y1: s.y1 + dy, y2: s.y2 + dy } : { t: 'l', pts: s.pts.map(([x, y]): Pt2 => [x + dx, y + dy]) }))

/** Turn every piece by `deg` degrees (clockwise on screen) around a point. Boxes become 4-corner shapes. */
export const rotateShapes = (shapes: Shape[], deg: number, cx: number, cy: number): Shape[] => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  return shapes.map((sh): Shape => ({
    t: 'l',
    pts: polygonOf(sh).map(([x, y]): Pt2 => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]),
  }))
}

/** Mirror every piece left-right (h) or up-down around a point. */
export const mirrorShapes = (shapes: Shape[], h: boolean, cx: number, cy: number): Shape[] =>
  shapes.map((sh): Shape => ({ t: 'l', pts: polygonOf(sh).map(([x, y]): Pt2 => (h ? [2 * cx - x, y] : [x, 2 * cy - y])) }))

/** Round off a hand-drawn curve a little (and drop jitter). */
export function smoothCurve(pts: Pt2[]): Pt2[] {
  let p = pts
  for (let r = 0; r < 2; r++) {
    if (p.length < 4) return p
    const q: Pt2[] = []
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length]
      q.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]])
    }
    p = q
  }
  return p
}

export function shapeSvg(s: Shape, key: number) {
  return s.t === 'r'
    ? { key, tag: 'rect' as const, props: { x: s.x1, y: s.y1, width: s.x2 - s.x1, height: s.y2 - s.y1 } }
    : { key, tag: 'polygon' as const, props: { points: s.pts.map((q) => q.join(',')).join(' ') } }
}

/** Finish a drag: the shape to add, or null if it was just a click. */
export function finishDrag(kind: 'rect' | 'lasso', start: Pt2, pts: Pt2[], end: Pt2): Shape | null {
  if (kind === 'rect') {
    const [x1, y1, x2, y2] = [Math.min(start[0], end[0]), Math.min(start[1], end[1]), Math.max(start[0], end[0]), Math.max(start[1], end[1])]
    return x2 - x1 > 8 && y2 - y1 > 8 ? { t: 'r', x1, y1, x2, y2 } : null
  }
  if (pts.length < 6) return null
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1])
  if (Math.max(...xs) - Math.min(...xs) < 8 && Math.max(...ys) - Math.min(...ys) < 8) return null
  return { t: 'l', pts: smoothCurve(pts) }
}
