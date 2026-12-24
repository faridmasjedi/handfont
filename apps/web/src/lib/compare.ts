// Writes the words of a photo with the finished font and lays them over the photo, then works out
// which letters come out bigger or smaller than in the person's own writing.
import opentype from 'opentype.js'
import type { GlyphSlot } from '../langs/fa'
import { BOX_H, SCALE } from './geometry'
import type { Piece, WordSrc } from './capture/analyze'

/** Ink of the photo in red, the same word written with the font in blue (dark where they overlap). Returns a picture. */
export function overlayWord(src: WordSrc, family: string): { url: string; pw: number; fw: number } {
  const { w, h } = src
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const octx = out.getContext('2d', { willReadFrequently: true })!
  const px = octx.createImageData(w, h)
  px.data.fill(255)
  let pr = -1, pl = w
  for (let i = 0; i < src.ink.length; i++) {
    if (!src.ink[i]) continue
    const x = i % w
    if (x > pr) pr = x
    if (x < pl) pl = x
  }
  // the word written with the font: one em is 500 pad pixels, and src.scale says how many pad pixels one pixel of this picture is
  const em = BOX_H / src.scale
  const tw = Math.ceil(w * 2 + em * 4)
  const t = document.createElement('canvas')
  t.width = tw
  t.height = h
  const tc = t.getContext('2d', { willReadFrequently: true })!
  tc.fillStyle = '#fff'
  tc.fillRect(0, 0, tw, h)
  tc.fillStyle = '#000'
  tc.direction = 'rtl'
  tc.textAlign = 'right'
  tc.textBaseline = 'alphabetic'
  tc.font = `${em}px "${family}"`
  tc.fillText(src.word, tw - 10, src.baseline)
  const td = tc.getImageData(0, 0, tw, h).data
  let fr = -1, fl = tw
  for (let y = 0; y < h; y++) {
    for (let x = tw - 1; x > fr; x--) if (td[(y * tw + x) * 4] < 128) { fr = x; break }
    for (let x = 0; x < fl; x++) if (td[(y * tw + x) * 4] < 128) { fl = x; break }
  }
  const dx = pr >= 0 && fr >= 0 ? pr - fr : 0 // right edges meet (the words start on the right)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < tw; x++) {
      if (td[(y * tw + x) * 4] >= 128) continue
      const X = x + dx
      if (X < 0 || X >= w) continue
      const o = (y * w + X) * 4
      px.data[o] = 40; px.data[o + 1] = 90; px.data[o + 2] = 230
    }
  }
  for (let i = 0; i < src.ink.length; i++) {
    if (!src.ink[i]) continue
    const o = i * 4
    const blue = px.data[o + 2] > 200 && px.data[o] < 100
    // photo only: red; photo on top of the font: dark
    px.data[o] = blue ? 70 : 235; px.data[o + 1] = blue ? 30 : 60; px.data[o + 2] = blue ? 90 : 60
  }
  octx.putImageData(px, 0, 0)
  return { url: out.toDataURL('image/png'), pw: pr >= 0 ? pr - pl + 1 : 0, fw: fr >= 0 ? fr - fl + 1 : 0 }
}

function inkBox(cv: HTMLCanvasElement) {
  const d = cv.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, cv.width, cv.height).data
  let x1 = cv.width, y1 = cv.height, x2 = -1, y2 = -1
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 128) {
      const k = i / 4, x = k % cv.width, y = (k - x) / cv.width
      if (x < x1) x1 = x
      if (x > x2) x2 = x
      if (y < y1) y1 = y
      if (y > y2) y2 = y
    }
  }
  return x2 < 0 ? null : { x1, y1, x2, y2, w: x2 - x1 + 1, h: y2 - y1 + 1 }
}

/** A small picture of a cut letter, for the list of suggestions. */
function thumb(cv: HTMLCanvasElement): string {
  const b = inkBox(cv)
  if (!b) return ''
  const m = 10
  const o = document.createElement('canvas')
  o.width = b.w + 2 * m
  o.height = b.h + 2 * m
  const c = o.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, o.width, o.height)
  c.drawImage(cv, b.x1, b.y1, b.w, b.h, m, m, b.w, b.h)
  return o.toDataURL('image/png')
}

/** How alike two cut letters are (0..1): overlap of their ink after scaling both to the same small box. */
function alike(a: HTMLCanvasElement, b: HTMLCanvasElement): number {
  const mk = (cv: HTMLCanvasElement) => {
    const bb = inkBox(cv)
    const o = document.createElement('canvas')
    o.width = 40
    o.height = 50
    const c = o.getContext('2d', { willReadFrequently: true })!
    c.fillStyle = '#fff'
    c.fillRect(0, 0, 40, 50)
    if (bb) c.drawImage(cv, bb.x1, bb.y1, bb.w, bb.h, 2, 2, 36, 46)
    return c.getImageData(0, 0, 40, 50).data
  }
  const x = mk(a), y = mk(b)
  let both = 0, either = 0
  for (let i = 0; i < x.length; i += 4) {
    const p = x[i] < 128, q = y[i] < 128
    if (p && q) both++
    if (p || q) either++
  }
  return either ? both / either : 1
}

export type Kind = 'size' | 'line' | 'space' | 'version'
export interface Suggestion {
  kind: Kind
  id: string // unique in the list
  key: string // the letter's slot
  label: string
  form: string
  note: string // what is different, in words
  from?: string
  to?: string
  value: number | [number, number] | { canvas: HTMLCanvasElement; baseline: number }
  thumb?: string
}

export interface WordStat { word: string; src: WordSrc; pw: number; fw: number }

export interface Current {
  sizes: Record<string, number>
  baselines: Record<string, number>
  pads: Record<string, [number, number]>
  versions: (key: string) => number // how many versions the letter already has
}

const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }

/** Compare the photo with the built font and list what could be updated: size, writing line, spacing, extra versions. */
export function suggestAll(data: ArrayBuffer, slots: GlyphSlot[], pieces: Piece[], words: WordStat[], cur: Current, opts: { evenAll: boolean }, minConf = 0.5): Suggestion[] {
  const font = opentype.parse(data)
  const gbox = new Map<string, { w: number; h: number; y1: number }>()
  for (let i = 0; i < font.glyphs.length; i++) {
    const g = font.glyphs.get(i)
    if (!g.name) continue
    const b = g.getBoundingBox()
    if (b.x2 > b.x1 && b.y2 > b.y1) gbox.set(g.name, { w: b.x2 - b.x1, h: b.y2 - b.y1, y1: b.y1 })
  }
  const bySlot = new Map(slots.map((x) => [x.key, x]))
  const gname = (x: GlyphSlot) => (x.form === 'isol' || x.form === 'single' ? `u${x.base.toString(16)}` : `u${x.code.toString(16)}`)
  const good = pieces.filter((p) => p.canvas && p.conf >= minConf)
  const best = new Map<string, Piece>()
  for (const p of good) if (!best.has(p.key) || p.conf > best.get(p.key)!.conf) best.set(p.key, p)
  const out: Suggestion[] = []

  // 1. size and 2. writing line, letter by letter
  const rows: { s: GlyphSlot; ratio: number; dy: number }[] = []
  for (const [k, p] of best) {
    const s = bySlot.get(k)
    const gb = s && gbox.get(gname(s))
    const pb = inkBox(p.canvas!)
    if (!s || !gb || !pb || pb.h < 12) continue
    rows.push({ s, ratio: (Math.max(pb.h, pb.w) * SCALE) / Math.max(gb.h, gb.w), dy: ((p.baselineY ?? 400) - (pb.y2 + 1)) * SCALE - gb.y1 })
  }
  if (rows.length >= 3) {
    const mid = med(rows.map((r) => r.ratio)) // the whole font is scaled as one, so only differences between letters matter
    const mdy = med(rows.map((r) => r.dy))
    for (const { s, ratio, dy } of rows) {
      const rel = ratio / mid
      const from = cur.sizes[s.key] ?? 100
      const to = Math.round(Math.min(180, Math.max(50, from * rel)))
      if (!opts.evenAll && Math.abs(rel - 1) > 0.12 && to !== from)
        out.push({ kind: 'size', id: 'z' + s.key, key: s.key, label: s.label, form: s.form, note: `${rel > 1 ? 'bigger' : 'smaller'} in your writing`, from: from + '%', to: to + '%', value: to })
      const off = dy - mdy
      if (Math.abs(off) > 60) {
        const was = cur.baselines[s.key] ?? 400
        const now = Math.round(was + Math.max(-40, Math.min(40, off / SCALE)))
        out.push({ kind: 'line', id: 'l' + s.key, key: s.key, label: s.label, form: s.form, note: off > 0 ? 'sits higher in your writing' : 'sits lower in your writing', from: 'line ' + was, to: 'line ' + now, value: now })
      }
    }
  }

  // 3. spacing: a word written with the font is wider or narrower than your word; share the difference between its letters
  const diffs = new Map<string, number[]>()
  for (const w of words) {
    if (!w.pw || !w.fw) continue
    const keys = wordKeys(w.word)
    if (!keys.length) continue
    const d = ((w.pw - w.fw) * w.src.scale) / keys.length // pad pixels per letter
    for (const k of keys) diffs.set(k, [...(diffs.get(k) ?? []), d])
  }
  const all = [...diffs.values()].map(med)
  const overall = med(all)
  for (const [k, list] of diffs) {
    const s = bySlot.get(k)
    if (!s || list.length < 2) continue
    const d = med(list) - overall // against the other letters: a measuring error that hits every word equally is not a difference
    if (Math.abs(d) < 7) continue
    const was = cur.pads[k] ?? [0, 0]
    const half = Math.round(d / 2)
    const now: [number, number] = [Math.max(-20, Math.min(80, was[0] + half)), Math.max(-20, Math.min(80, was[1] + half))]
    if (now[0] === was[0] && now[1] === was[1]) continue
    out.push({ kind: 'space', id: 's' + k, key: k, label: s.label, form: s.form, note: d > 0 ? 'more space around it in your writing' : 'tighter around it in your writing', from: `${was[0]} / ${was[1]}`, to: `${now[0]} / ${now[1]}`, value: now })
  }

  // 4. a second way of writing a letter: another good example in the photo that does not look like the first
  const seen = new Map<string, Piece[]>()
  for (const p of good) seen.set(p.key, [...(seen.get(p.key) ?? []), p])
  for (const [k, list] of seen) {
    const s = bySlot.get(k)
    if (!s || list.length < 2 || cur.versions(k) >= 3) continue
    list.sort((a, b) => b.conf - a.conf)
    const first = list[0]
    const other = list.slice(1).find((p) => alike(first.canvas!, p.canvas!) < 0.55)
    if (!other) continue
    out.push({ kind: 'version', id: 'v' + k, key: k, label: s.label, form: s.form, note: 'written differently in another place', value: { canvas: other.canvas!, baseline: other.baselineY ?? 400 }, thumb: thumb(other.canvas!) })
  }
  return out
}

import { wordLetters } from '../langs/fa'
const wordKeys = (w: string) => wordLetters(w).map((x) => x.key)
