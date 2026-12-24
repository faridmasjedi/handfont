import type { Pt } from './skeleton'

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Same points, evenly spaced along the line. */
function resample(p: Pt[], step: number): Pt[] {
  if (p.length < 2) return p
  const out: Pt[] = [p[0]]
  let carry = 0
  for (let i = 1; i < p.length; i++) {
    let a = p[i - 1]
    const b = p[i]
    let d = dist(a, b)
    while (carry + d >= step) {
      const t = (step - carry) / d
      a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      out.push(a)
      d = dist(a, b)
      carry = 0
    }
    carry += d
  }
  const last = p[p.length - 1]
  if (dist(out[out.length - 1], last) > step * 0.4) out.push(last)
  else out[out.length - 1] = last
  return out
}

/**
 * Smooth hand-drawn strokes: removes wobble and jaggies but keeps the shape and the end points.
 * strength 0..1 (more = smoother, rounder curves).
 */
export function smoothStrokes(strokes: Pt[][], strength: number): Pt[][] {
  const passes = Math.round(3 + strength * 22)
  return strokes.map((s) => {
    if (s.length < 3) return s
    const closed = dist(s[0], s[s.length - 1]) < 6
    let p = resample(s, 4)
    if (p.length < 4) return p
    for (let k = 0; k < passes; k++) {
      const q = p.map((pt) => pt) as Pt[]
      for (let i = 0; i < p.length; i++) {
        const pr = closed ? p[(i - 1 + p.length) % p.length] : p[i - 1]
        const nx = closed ? p[(i + 1) % p.length] : p[i + 1]
        if (!pr || !nx) continue // keep the ends where they are
        q[i] = [(pr[0] + 2 * p[i][0] + nx[0]) / 4, (pr[1] + 2 * p[i][1] + nx[1]) / 4]
      }
      p = q
    }
    return closed ? [...p, p[0]] : p
  })
}
