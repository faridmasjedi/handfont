// Which way does a drawn letter leave and arrive? Used to pick, from several versions of a letter, the one whose
// ends continue the neighbouring letters' lines smoothly.
import { autoAnchors, mainStrokes, strokesFromPath, type Pt } from './skeleton'

export type Slope = 'u' | 'f' | 'd' // rising / flat / falling towards the left (the writing direction)

/** Slope class at one end of the letter's body, measured over ~40 px of the stroke. */
function slopeAt(body: Pt[], end: Pt, sideLeft: boolean): Slope {
  const pts = body.filter((p) => (sideLeft ? p[0] >= end[0] - 2 && p[0] <= end[0] + 40 : p[0] <= end[0] + 2 && p[0] >= end[0] - 40))
  if (pts.length < 4) return 'f'
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length
  let sxx = 0, sxy = 0
  for (const p of pts) { sxx += (p[0] - mx) ** 2; sxy += (p[0] - mx) * (p[1] - my) }
  if (sxx < 1) return 'f'
  const deg = (Math.atan(sxy / sxx) * 180) / Math.PI // y grows downwards: positive = rising towards the left
  return deg > 14 ? 'u' : deg < -14 ? 'd' : 'f'
}

export function endSlopes(d: string, anchors?: { L?: Pt; R?: Pt }): { inS: Slope; outS: Slope } {
  try {
    const st = strokesFromPath(d)
    const ext = (s: Pt[]) => {
      const xs = s.map((p) => p[0]), ys = s.map((p) => p[1])
      return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    }
    const big = st.filter((s) => ext(s) >= 35)
    const body = mainStrokes(big.length ? big : st, 3).flat()
    if (!body.length) return { inS: 'f', outS: 'f' }
    const auto = autoAnchors(d)
    const R = anchors?.R ?? auto?.R, L = anchors?.L ?? auto?.L
    return { inS: R ? slopeAt(body, R, false) : 'f', outS: L ? slopeAt(body, L, true) : 'f' }
  } catch {
    return { inS: 'f', outS: 'f' }
  }
}
