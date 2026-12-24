import { BOX_W, BOX_H } from './geometry'
import { traceMask } from './trace'
import { components } from './capture/cc'

/** Turn a black-on-white canvas into an SVG path (pixel coordinates, y down). */
export async function canvasToPath(canvas: HTMLCanvasElement): Promise<string> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const mask = new Uint8Array(canvas.width * canvas.height)
  for (let i = 0; i < mask.length; i++) {
    const lum = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2]
    mask[i] = lum < 128 && img.data[i * 4 + 3] > 0 ? 1 : 0
  }
  return traceMask(mask, canvas.width, canvas.height)
}

/** Mean of a w*h grey image over a (2r+1) square around every pixel (via an integral image). */
function boxMean(g: Float32Array, w: number, h: number, r: number): Float32Array {
  const W = w + 1
  const I = new Float64Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += g[y * w + x]
      I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1)
      const sum = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]
      out[y * w + x] = sum / ((x1 - x0) * (y1 - y0))
    }
  }
  return out
}

export interface PhotoOptions {
  /** 0.5 (picks up faint ink) .. 1 (only dark ink). Default 0.8 */
  sensitivity?: number
  /** keep the letter's own size instead of scaling it to fill the pad */
  keepSize?: boolean
}

export interface InkPhoto {
  w: number
  h: number
  ink: Uint8Array // 1 = writing
  gray: Uint8ClampedArray // the photo in grey, for showing it back to the user
}

/**
 * Find the writing in a photo: evens out shadows and uneven light, drops specks and paper grain,
 * and ignores anything touching the photo's border (table, page edge, corner shadow).
 */
export async function photoToInk(
  file: Blob | HTMLCanvasElement | HTMLImageElement,
  o: {
    sensitivity?: number
    maxSide?: number
    minRel?: number
    minAbs?: number
    /** false for a photo that was cropped on purpose: writing touching the border is kept */
    dropEdge?: boolean
    /** wipe ruled lines of lined paper (lines that run across the whole crop) */
    rules?: boolean
  } = {},
): Promise<InkPhoto | null> {
  const sens = o.sensitivity ?? 0.8
  const bmp: { width: number; height: number } & CanvasImageSource =
    file instanceof Blob ? await createImageBitmap(file) : (file as HTMLCanvasElement)
  const k = Math.min(1, (o.maxSide ?? 1100) / Math.max(bmp.width, bmp.height))
  const w = Math.max(8, Math.round(bmp.width * k)), h = Math.max(8, Math.round(bmp.height * k))
  const work = document.createElement('canvas')
  work.width = w
  work.height = h
  const wctx = work.getContext('2d', { willReadFrequently: true })!
  wctx.drawImage(bmp, 0, 0, w, h)
  const px = wctx.getImageData(0, 0, w, h).data
  const g = new Float32Array(w * h)
  const gray = new Uint8ClampedArray(w * h)
  for (let i = 0; i < g.length; i++) {
    g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]
    gray[i] = g[i]
  }
  const sm = boxMean(g, w, h, 1)
  const bg = boxMean(g, w, h, Math.max(12, Math.round(Math.max(w, h) / 14)))
  const mask = new Uint8Array(w * h)
  const dropEdge = o.dropEdge !== false
  const mx = dropEdge ? Math.round(w * 0.015) : 1, my = dropEdge ? Math.round(h * 0.015) : 1
  // On lined paper the ruled lines are much fainter than the pen: only keep what is dark compared with the darkest ink here.
  let minContrast = 14
  if (o.rules) {
    const cs: number[] = []
    for (let i = 0; i < sm.length; i += 3) cs.push(bg[i] - sm[i])
    cs.sort((a, b) => a - b)
    const peak = cs[Math.floor(cs.length * 0.995)] ?? 0
    minContrast = Math.max(14, peak * 0.45)
  }
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
    const i = y * w + x
    if (sm[i] < bg[i] * sens && bg[i] - sm[i] > minContrast) mask[i] = 1
  }
  if (o.rules) {
    // a ruled line runs through the margins on both sides of the writing; handwriting never does
    const strip = Math.max(2, Math.round(w * 0.05))
    const isRule: boolean[] = new Array(h).fill(false)
    for (let y = 0; y < h; y++) {
      let l = 0, r = 0
      for (let x = 0; x < strip; x++) { l += mask[y * w + x]; r += mask[y * w + w - 1 - x] }
      isRule[y] = l >= strip * 0.7 && r >= strip * 0.7
    }
    for (let y = 0; y < h; y++) {
      if (isRule[y] || isRule[y - 1] || isRule[y + 1]) for (let x = 0; x < w; x++) mask[y * w + x] = 0
    }
  }
  const comps = components(mask, w, h)
  if (!comps.length) return null
  const touches = (c: (typeof comps)[number]) => c.x1 <= mx + 2 || c.y1 <= my + 2 || c.x2 >= w - mx - 3 || c.y2 >= h - my - 3
  if (dropEdge) {
    for (const c of comps) if (touches(c)) c.n = 0
  } else {
    // cropped on purpose: only throw away small fragments of a neighbouring word at the border
    const big = Math.max(0, ...comps.map((c) => c.n))
    for (const c of comps) if (touches(c) && c.n < big * 0.25) c.n = 0
  }
  if (o.rules) {
    // pieces of ruled lines left over (thin, long, flat slivers): much thinner than the pen
    const big0 = Math.max(0, ...comps.map((c) => c.n))
    const runs: number[] = []
    for (const c of comps) {
      if (c.n < big0 * 0.3) continue
      const colRun = new Map<number, number>()
      for (const i of c.idx) colRun.set(i % w, (colRun.get(i % w) ?? 0) + 1)
      runs.push(...colRun.values())
    }
    runs.sort((a, b) => a - b)
    const pen = runs.length ? runs[Math.floor(runs.length / 2)] : 3
    for (const c of comps) {
      const cw = c.x2 - c.x1 + 1, ch = c.y2 - c.y1 + 1
      if (ch < 0.75 * pen && cw >= 3 * ch) c.n = 0
    }
  }
  const biggest = Math.max(0, ...comps.map((c) => c.n))
  if (!biggest) return null
  const minKeep = Math.max(o.minAbs ?? 12, biggest * (o.minRel ?? 0.012))
  const ink = new Uint8Array(w * h)
  for (const c of comps) {
    if (c.n < minKeep) continue
    for (const i of c.idx) ink[i] = 1
  }
  return { w, h, ink, gray }
}

/**
 * Turn a photo of ONE letter into black ink on a white BOX_W x BOX_H pad: crops to the writing and
 * scales it to fit. Returns null if no writing was found.
 */
export async function photoToCanvas(file: Blob, opts: PhotoOptions = {}): Promise<HTMLCanvasElement | null> {
  const ph = await photoToInk(file, { sensitivity: opts.sensitivity })
  if (!ph) return null
  const { w, h, ink: keep } = ph
  let X1 = w, Y1 = h, X2 = 0, Y2 = 0
  for (let i = 0; i < keep.length; i++) {
    if (!keep[i]) continue
    const x = i % w, y = (i - x) / w
    if (x < X1) X1 = x
    if (x > X2) X2 = x
    if (y < Y1) Y1 = y
    if (y > Y2) Y2 = y
  }
  if (X2 <= X1 && Y2 <= Y1) return null

  const bw = X2 - X1 + 1, bh = Y2 - Y1 + 1
  const crop = document.createElement('canvas')
  crop.width = bw
  crop.height = bh
  const cctx = crop.getContext('2d')!
  const out = cctx.createImageData(bw, bh)
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const v = keep[(y + Y1) * w + x + X1] ? 0 : 255
    const o = (y * bw + x) * 4
    out.data[o] = out.data[o + 1] = out.data[o + 2] = v
    out.data[o + 3] = 255
  }
  cctx.putImageData(out, 0, 0)

  const c = document.createElement('canvas')
  c.width = BOX_W
  c.height = BOX_H
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, BOX_W, BOX_H)
  const s = opts.keepSize
    ? Math.min(1, 380 / bw, 440 / bh) * (BOX_W / Math.min(w, 1100))
    : Math.min(320 / bw, 360 / bh)
  const dw = bw * s, dh = bh * s
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(crop, (BOX_W - dw) / 2, (BOX_H - dh) / 2 - 20, dw, dh)
  const img = ctx.getImageData(0, 0, BOX_W, BOX_H)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = img.data[i] < 140 ? 0 : 255
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c
}
