// "Match my handwriting": compare the letters a person wrote with the same letters from the font they started from,
// then give the rest of the font's letters the same size, slant and pen thickness.
import { BOX_H, BOX_W } from './geometry'
import { strokeThicknessPx } from './skeleton'
import { canvasToPath } from './vectorize'

const BASE = 400
const CX = BOX_W / 2

export interface Style {
  scale: number // size relative to the font
  shear: number // slant (tan of the angle) to add
  thicken: number // pen thickness to add, in pad pixels (negative = thinner)
  pairs: number // how many letters were compared
}

function ink(d: string): { cv: HTMLCanvasElement; data: Uint8ClampedArray } {
  const cv = document.createElement('canvas')
  cv.width = BOX_W
  cv.height = BOX_H
  const c = cv.getContext('2d', { willReadFrequently: true })!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, BOX_W, BOX_H)
  c.fillStyle = '#000'
  c.fill(new Path2D(d), 'nonzero')
  return { cv, data: c.getImageData(0, 0, BOX_W, BOX_H).data }
}

function stats(d: string) {
  const { data } = ink(d)
  let n = 0, sx = 0, sy = 0, y1 = 1e9, y2 = -1
  for (let i = 0; i < BOX_W * BOX_H; i++) {
    if (data[i * 4] < 128) {
      const x = i % BOX_W, y = (i - x) / BOX_W
      n++; sx += x; sy += y
      if (y < y1) y1 = y
      if (y > y2) y2 = y
    }
  }
  if (n < 30) return null
  const mx = sx / n, my = sy / n
  let xx = 0, yy = 0, xy = 0
  for (let i = 0; i < BOX_W * BOX_H; i++) {
    if (data[i * 4] < 128) {
      const x = i % BOX_W - mx, y = (i - (i % BOX_W)) / BOX_W - my
      xx += x * x; yy += y * y; xy += x * y
    }
  }
  // how far to the right the letter leans per unit of height (regression of x on y, y points down)
  return { h: y2 - y1 + 1, elong: Math.sqrt(yy / Math.max(1e-6, xx)), lean: -xy / Math.max(1e-6, yy), thick: strokeThicknessPx(d) }
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }

/** Measure how the person's letters differ from the font's. */
export function learnStyle(pairs: { font: string; mine: string; tall: boolean }[]): Style {
  const scale: number[] = [], thick: number[] = [], shear: number[] = []
  for (const p of pairs) {
    const a = stats(p.font), b = stats(p.mine)
    if (!a || !b) continue
    if (a.h > 25 && b.h > 25) scale.push(b.h / a.h)
    thick.push(b.thick - a.thick * (a.h > 25 && b.h > 25 ? b.h / a.h : 1)) // a smaller letter has a thinner pen already
    // slant only from long thin letters (alef, lam): angle of their main axis
    if (p.tall && a.elong > 2 && b.elong > 2) {
      shear.push(b.lean - a.lean)
    }
  }
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  return {
    scale: scale.length ? clamp(median(scale), 0.6, 1.6) : 1,
    shear: shear.length >= 2 ? clamp(median(shear), -0.5, 0.5) : 0,
    thicken: thick.length ? clamp(median(thick), -10, 16) : 0,
    pairs: pairs.length,
  }
}

export function pointMap(s: Style) {
  return (x: number, y: number): [number, number] => [CX + (x - CX) * s.scale + s.shear * (BASE - y) * s.scale, BASE + (y - BASE) * s.scale]
}

/** Move every coordinate of a path (absolute M L C Q Z, as the font importer writes them). */
function mapPath(d: string, f: (x: number, y: number) => [number, number]): string {
  const t = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? []
  const out: string[] = []
  for (let i = 0; i < t.length; ) {
    if (/[A-Za-z]/.test(t[i])) { out.push(t[i++]); continue }
    const [x, y] = f(+t[i], +t[i + 1])
    out.push(x.toFixed(2), y.toFixed(2))
    i += 2
  }
  return out.join(' ')
}

/** The font's letter with the learned size, slant and pen thickness. */
export async function restyle(d: string, s: Style): Promise<string> {
  let out = mapPath(d, pointMap(s))
  if (Math.abs(s.thicken) >= 1) {
    const { cv } = ink(out)
    const c = cv.getContext('2d')!
    c.lineJoin = 'round'
    c.lineWidth = Math.abs(s.thicken)
    c.strokeStyle = s.thicken > 0 ? '#000' : '#fff'
    c.stroke(new Path2D(out))
    out = await canvasToPath(cv)
  }
  return out
}
