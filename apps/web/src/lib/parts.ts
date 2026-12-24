// A drawn letter can have several separate parts (a body on the writing line, a mark above, dots ...).
// The "main" part is the biggest one that touches the writing line: it decides how the letter joins its neighbours.
import { components } from './capture/cc'
import { BOX_H, BOX_W } from './geometry'

export interface Box { x1: number; y1: number; x2: number; y2: number }
export interface PartInfo extends Box { n: number; seed: number; main: boolean }

/** The main part: the one you chose, else the part sitting on the writing line (the closest to it; the biggest if tied). */
export function pickMain(cs: { n: number; x1: number; y1: number; x2: number; y2: number }[], lineY: number, mainAt?: [number, number]): number {
  if (mainAt) {
    let b = -1, bd = 1e9
    cs.forEach((c, i) => {
      const dx = Math.max(c.x1 - mainAt[0], 0, mainAt[0] - c.x2), dy = Math.max(c.y1 - mainAt[1], 0, mainAt[1] - c.y2)
      const d = Math.hypot(dx, dy)
      if (d < bd) { bd = d; b = i }
    })
    if (b >= 0 && bd < 40) return b
  }
  let best = -1, bs = 1e9
  cs.forEach((c, i) => {
    const dist = lineY >= c.y1 && lineY <= c.y2 ? 0 : Math.min(Math.abs(c.y1 - lineY), Math.abs(c.y2 - lineY))
    const score = dist * 1000 - c.n // closest to the line first, then the biggest
    if (score < bs) { bs = score; best = i }
  })
  return best
}

const cache = new Map<string, PartInfo[]>()

/** The parts of a drawing (path in pad pixels), biggest-first not guaranteed; `main` marks the one on the line. */
export function partsOf(d: string, lineY: number, mainAt?: [number, number]): PartInfo[] {
  const key = lineY + '|' + (mainAt ? mainAt.join(',') : '') + '|' + d
  const hit = cache.get(key)
  if (hit) return hit
  const cv = document.createElement('canvas')
  cv.width = BOX_W
  cv.height = BOX_H
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, BOX_W, BOX_H)
  ctx.fillStyle = '#000'
  ctx.fill(new Path2D(d), 'nonzero')
  const px = ctx.getImageData(0, 0, BOX_W, BOX_H).data
  const mask = new Uint8Array(BOX_W * BOX_H)
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4] < 128 ? 1 : 0
  const cs = components(mask, BOX_W, BOX_H).filter((c) => c.n >= 40)
  const best = pickMain(cs, lineY, mainAt)
  const out = cs.map((c, i) => ({ x1: c.x1, y1: c.y1, x2: c.x2 + 1, y2: c.y2 + 1, n: c.n, seed: c.idx[0], main: i === best }))
  if (cache.size > 400) cache.clear()
  cache.set(key, out)
  return out
}

/** Box of the main part, only when the drawing really has several parts (otherwise nothing needs limiting). */
export function mainBoxOf(d: string, lineY: number, mainAt?: [number, number]): Box | null {
  try {
    const ps = partsOf(d, lineY, mainAt)
    return ps.length > 1 ? ps.find((p) => p.main) ?? null : null
  } catch {
    return null
  }
}
