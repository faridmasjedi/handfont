import opentype from 'opentype.js'
import type { GlyphSlot } from '../langs/fa'
import { BASELINE_Y, BOX_H, BOX_W, SCALE } from './geometry'
import { bytesText, readTable } from './sfnt'

export interface ImportResult {
  store: Record<string, string>
  family: string
  count: number
  project?: any // full HandFont project if this font was exported by the app
}

const f2 = (n: number) => +n.toFixed(2)

/** Read glyphs for each slot out of an existing font (made by this app or any other Farsi font). */
export function importFont(buf: ArrayBuffer, slots: GlyphSlot[]): ImportResult {
  const font = opentype.parse(buf)
  const k = 1000 / font.unitsPerEm
  const store: Record<string, string> = {}

  // single-substitution maps for init/medi/fina, for fonts that use GSUB instead of presentation forms
  const subs: Record<string, Map<number, number>> = {}
  for (const tag of ['init', 'medi', 'fina']) {
    const m = new Map<number, number>()
    try {
      for (const s of font.substitution?.getSingle(tag, 'arab') ?? []) m.set(s.sub, s.by)
    } catch { /* font has no such feature */ }
    subs[tag] = m
  }

  for (const slot of slots) {
    let idx = font.charToGlyphIndex(String.fromCodePoint(slot.code))
    if (!idx && (slot.form === 'isol' || slot.form === 'single')) idx = font.charToGlyphIndex(String.fromCodePoint(slot.base))
    if (!idx && slot.form !== 'isol' && slot.form !== 'single') {
      const base = font.charToGlyphIndex(String.fromCodePoint(slot.base))
      idx = subs[slot.form]?.get(base) ?? 0
    }
    if (!idx) continue
    const cmds: any[] = font.glyphs.get(idx).path.commands
    if (!cmds.length) continue

    const px = (x: number) => (x * k) / SCALE
    const py = (y: number) => BASELINE_Y - (y * k) / SCALE
    // bounds, to fit the glyph inside the drawing box if it is larger
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const c of cmds) for (const [x, y] of [[c.x, c.y], [c.x1, c.y1], [c.x2, c.y2]]) {
      if (x === undefined) continue
      x1 = Math.min(x1, px(x)); x2 = Math.max(x2, px(x)); y1 = Math.min(y1, py(y)); y2 = Math.max(y2, py(y))
    }
    const margin = 8
    let s = 1
    if (x2 - x1 > BOX_W - 2 * margin) s = Math.min(s, (BOX_W - 2 * margin) / (x2 - x1))
    if (y2 - y1 > BOX_H - 2 * margin) s = Math.min(s, (BOX_H - 2 * margin) / (y2 - y1))
    let ox = 0, oy = 0
    if (x1 * s < margin || x2 * s > BOX_W - margin) ox = (BOX_W - (x2 - x1) * s) / 2 - x1 * s
    if (y1 * s < margin || y2 * s > BOX_H - margin) oy = (BOX_H - (y2 - y1) * s) / 2 - y1 * s
    const X = (x: number) => f2(px(x) * s + ox)
    const Y = (y: number) => f2(py(y) * s + oy)

    let d = ''
    for (const c of cmds) {
      if (c.type === 'M') d += `M${X(c.x)} ${Y(c.y)}`
      else if (c.type === 'L') d += `L${X(c.x)} ${Y(c.y)}`
      else if (c.type === 'Q') d += `Q${X(c.x1)} ${Y(c.y1)} ${X(c.x)} ${Y(c.y)}`
      else if (c.type === 'C') d += `C${X(c.x1)} ${Y(c.y1)} ${X(c.x2)} ${Y(c.y2)} ${X(c.x)} ${Y(c.y)}`
      else if (c.type === 'Z') d += 'Z'
    }
    store[slot.key] = d
  }
  const nm = font.names?.windows?.fontFamily ?? font.names?.unicode?.fontFamily ?? font.names?.macintosh?.fontFamily ?? font.names?.fontFamily
  const family = nm?.en ?? (nm ? Object.values(nm)[0] : '') ?? ''
  let project: any
  try {
    const raw = readTable(buf, 'HFpj')
    if (raw) project = JSON.parse(bytesText(raw))
  } catch { /* not a HandFont font */ }
  return { store, family: String(family), count: Object.keys(store).length, project }
}
