// Smooth the outline where a letter joins its neighbours: corners between the letter's curves and the flat
// connector are rounded (Chaikin corner cutting), while the cut end itself stays exactly where neighbours meet.
type Cmd = any
type P = [number, number]

function flattenContour(cs: Cmd[]): P[] {
  const pts: P[] = []
  let cx = 0, cy = 0
  for (const c of cs) {
    if (c.type === 'M' || c.type === 'L') { pts.push([c.x, c.y]); cx = c.x; cy = c.y }
    else if (c.type === 'Q') {
      for (let i = 1; i <= 6; i++) {
        const t = i / 6, u = 1 - t
        pts.push([u * u * cx + 2 * u * t * c.x1 + t * t * c.x, u * u * cy + 2 * u * t * c.y1 + t * t * c.y])
      }
      cx = c.x; cy = c.y
    } else if (c.type === 'C') {
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, u = 1 - t
        pts.push([
          u * u * u * cx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * cy + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
        ])
      }
      cx = c.x; cy = c.y
    }
  }
  return pts
}

function chaikinOpen(seq: P[], iters: number): P[] {
  let s = seq
  for (let k = 0; k < iters; k++) {
    if (s.length < 3) return s
    const out: P[] = [s[0]]
    for (let i = 0; i < s.length - 1; i++) {
      const a = s[i], b = s[i + 1]
      if (i > 0) out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]])
      if (i < s.length - 2) out.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]])
    }
    out.push(s[s.length - 1])
    s = out
  }
  return s
}

/** Thickness and centre line of the cut end of a joining letter (the vertical edge where the neighbour starts). */
export function endProfile(cmds: Cmd[], adv: number, side: 'left' | 'right'): { th: number; c: number } | null {
  let lo = Infinity, hi = -Infinity
  let cx = 0, cy = 0
  const take = (x: number, y: number) => { if ((side === 'left' ? x <= 4 : x >= adv - 4) && Math.abs(y) <= 120) { lo = Math.min(lo, y); hi = Math.max(hi, y) } } // the connector sits on the line: ignore marks and body far from it
  for (const c of cmds) {
    if ('x' in c) { take(c.x, c.y); cx = c.x; cy = c.y }
  }
  void cx; void cy
  return hi > lo ? { th: hi - lo, c: (hi + lo) / 2 } : null
}

const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u) }

/**
 * Round the outline near a letter's joins. With `thick` (the same for every letter), the stretch next to each join is also
 * brought to that thickness and centred on the line, so two neighbours meet without a step.
 */
export function smoothJoinZones(cmds: Cmd[], adv: number, left: boolean, right: boolean, thick?: number, zone = 140, iters = 2): Cmd[] {
  if (!left && !right) return cmds
  const pL = left ? endProfile(cmds, adv, 'left') : null, pR = right ? endProfile(cmds, adv, 'right') : null
  const okRatio = (pr: { th: number } | null) => !!pr && thick !== undefined && thick / pr.th > 0.55 && thick / pr.th < 1.8
  const matchEnd = (p: P, pr: { th: number; c: number }, dist: number): P => {
    const e = ease(1 - dist / zone)
    const near = 1 - ease((Math.abs(p[1] - pr.c) - pr.th) / (2 * pr.th)) // only the stretch around the connector, not the body above it
    const w = e * near
    return [p[0], p[1] + (((p[1] - pr.c) * thick!) / pr.th - (p[1] - pr.c)) * w - pr.c * w]
  }
  const reshape = (p: P): P => {
    let q = p
    if (okRatio(pL) && p[0] <= zone) q = matchEnd(q, pL!, p[0])
    if (okRatio(pR) && p[0] >= adv - zone) q = matchEnd(q, pR!, adv - p[0])
    return q
  }
  const fixed = (p: P) => (left && p[0] <= 3) || (right && p[0] >= adv - 3)
  const inZone = (p: P) => (left && p[0] <= zone) || (right && p[0] >= adv - zone)
  const smoothable = (p: P) => inZone(p) && !fixed(p)

  const doContour = (cs: Cmd[]): Cmd[] => {
    const raw = flattenContour(cs)
    const reshaped = okRatio(pL) || okRatio(pR)
    const pts = reshaped ? raw.map(reshape) : raw
    if (pts.length < 4 || (!reshaped && !pts.some(smoothable))) return cs
    const start = pts.findIndex((p) => !smoothable(p))
    if (start < 0) return reshaped ? polyline(pts) : cs
    const rot = [...pts.slice(start), ...pts.slice(0, start)]
    const out: P[] = []
    let i = 0
    while (i < rot.length) {
      if (!smoothable(rot[i])) { out.push(rot[i]); i++; continue }
      let j = i
      while (j < rot.length && smoothable(rot[j])) j++
      const a = rot[i - 1], b = rot[j % rot.length]
      const run = chaikinOpen([a, ...rot.slice(i, j), b], iters)
      out.push(...run.slice(1, run.length - 1))
      i = j
    }
    return polyline(out)
  }
  const polyline = (out: P[]): Cmd[] => [{ type: 'M', x: out[0][0], y: out[0][1] }, ...out.slice(1).map((p) => ({ type: 'L', x: p[0], y: p[1] })), { type: 'Z' }]

  const res: Cmd[] = []
  let cur: Cmd[] = []
  const flush = () => { if (cur.length) res.push(...doContour(cur)); cur = [] }
  for (const c of cmds) {
    if (c.type === 'M') flush()
    cur.push(c)
    if (c.type === 'Z') flush()
  }
  flush()
  return res
}
