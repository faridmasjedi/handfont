// Letters taken from a font installed on the computer, turned into editable drawings (pad coordinates).
import opentype from 'opentype.js'
type Font = InstanceType<typeof opentype.Font>
type Glyph = InstanceType<typeof opentype.Glyph>
import type { GlyphSlot } from '../langs/fa'
import { BASELINE_Y, BOX_H, BOX_W } from './geometry'

const ZWJ = '\u200d'

export interface LocalFont { family: string; style: string; full: string; blob: () => Promise<Blob> }

/** Fonts installed on the computer (Chrome/Edge ask the person for permission). */
export async function listLocalFonts(): Promise<LocalFont[]> {
  const q = (window as any).queryLocalFonts
  if (!q) throw new Error('This browser cannot list the fonts on your computer. Use “Choose a font file…” instead.')
  const all: LocalFont[] = await q.call(window)
  return all.map((f: any) => ({ family: f.family, style: f.style, full: f.fullName, blob: () => f.blob() }))
}

/**
 * Some old Mac fonts (Zapf Dingbats) carry, next to their normal character table, a Mac-only table that the font reader cannot
 * handle and stops on. This hides such a table (it is renamed to a platform nobody reads), so the normal one is used.
 * Returns a patched copy.
 */
export function patchMacCmap(buf: ArrayBuffer): ArrayBuffer {
  const out = buf.slice(0)
  const v = new DataView(out)
  const n = v.getUint16(4)
  for (let i = 0; i < n; i++) {
    const rec = 12 + 16 * i
    const tag = String.fromCharCode(v.getUint8(rec), v.getUint8(rec + 1), v.getUint8(rec + 2), v.getUint8(rec + 3))
    if (tag !== 'cmap') continue
    const at = v.getUint32(rec + 8)
    const subs = v.getUint16(at + 2)
    if (subs < 2) continue // it is the only table: nothing better to fall back on
    for (let k = 0; k < subs; k++) {
      const head = at + 4 + k * 8
      const sub = at + v.getUint32(head + 4)
      if (v.getUint16(head) === 1 && v.getUint16(sub) === 0) v.setUint16(head, 7) // Mac, format 0 -> platform 7 (ignored)
    }
  }
  return out
}

export const parseFont = async (blob: Blob) => {
  const buf = await blob.arrayBuffer()
  try {
    return opentype.parse(buf)
  } catch (e) {
    try {
      return opentype.parse(patchMacCmap(buf))
    } catch {
      throw e
    }
  }
}

const present = (g: Glyph | undefined) => !!g && g.index > 0

/** The glyph a font uses for one slot: its own presentation-form letter, or the shaped form (joined with ZWJ). */
function glyphFor(font: Font, s: GlyphSlot): Glyph | undefined {
  const direct = font.charToGlyph(String.fromCodePoint(s.code))
  if (present(direct)) return direct
  if (s.code === 0xfefb || s.code === 0xfefc) {
    // lam-alef ligature: ask the font to shape the two letters; it counts only if they became one glyph
    try {
      const gs = font.stringToGlyphs((s.code === 0xfefc ? ZWJ : '') + 'لا').filter((g: Glyph) => g.path.commands.length)
      return gs.length === 1 ? gs[0] : undefined
    } catch { return undefined }
  }
  // Symbol fonts (Webdings, Wingdings): the picture for the key "a" is stored at U+F061, not at U+0061. Browsers know this, so
  // typing "a" in them shows the picture; here the same rule is applied.
  if (s.form === 'single' && s.code >= 0x20 && s.code <= 0xff) {
    const sym = font.charToGlyph(String.fromCodePoint(0xf000 + s.code))
    if (present(sym)) return sym
  }
  if (s.form === 'single') {
    if (s.code >= 0x06f0 && s.code <= 0x06f9) {
      const arabic = font.charToGlyph(String.fromCodePoint(s.code - 0x06f0 + 0x0660))
      if (present(arabic)) return arabic
      const latin = font.charToGlyph(String.fromCodePoint(s.code - 0x06f0 + 0x30))
      if (present(latin)) return latin
    }
    return undefined
  }
  const c = String.fromCodePoint(s.base)
  const text = s.form === 'isol' ? c : s.form === 'init' ? c + ZWJ : s.form === 'medi' ? ZWJ + c + ZWJ : ZWJ + c
  let glyphs: Glyph[] = []
  try { glyphs = font.stringToGlyphs(text) } catch { return undefined }
  const ok = glyphs.filter((g) => present(g) && g.path.commands.length)
  if (!ok.length) return undefined
  // the letter is the glyph with the most ink (a ZWJ has none)
  return ok.reduce((a, b) => (b.path.commands.length > a.path.commands.length ? b : a))
}

/** A drawing (SVG path in pad pixels, y down) for the slot, or null if the font has no such letter. */
export function glyphPath(font: Font, s: GlyphSlot): { d: string; anchors?: { L?: [number, number]; R?: [number, number] } } | null {
  const g = glyphFor(font, s)
  if (!g || !g.path.commands.length) return null
  const em = BOX_H * (1000 / BOX_H) / 2 // 500 px per em (the pad scale)
  let size = em
  const bb = g.getPath(0, 0, size).getBoundingBox()
  const w = bb.x2 - bb.x1, h = bb.y2 - bb.y1
  const fit = Math.min(1, (BOX_W - 24) / Math.max(1, w), (BOX_H - 60) / Math.max(1, h))
  size *= fit
  const adv = ((g.advanceWidth ?? 0) / font.unitsPerEm) * size
  const b2 = g.getPath(0, 0, size).getBoundingBox()
  // a connecting letter sits between the two edges of the pad by its advance box, so joins meet the edges
  const joins = s.joinsLeft || s.joinsRight
  const ox = joins && adv > 0 && adv < BOX_W - 8 ? BOX_W / 2 - adv / 2 : BOX_W / 2 - (b2.x1 + b2.x2) / 2
  const path = g.getPath(ox, BASELINE_Y, size)
  const bb2 = path.getBoundingBox()
  // join points: the font's own advance edges on the writing line (right = Start, left = End)
  let anchors: { L?: [number, number]; R?: [number, number] } | undefined
  if (joins && adv > 0) {
    const left = ox, right = ox + adv
    anchors = {
      L: [s.joinsLeft ? left : bb2.x1, BASELINE_Y],
      R: [s.joinsRight ? right : bb2.x2, BASELINE_Y],
    }
  }
  return { d: path.toPathData(2), anchors }
}

/** Drawings for every slot the font has; `missing` lists the slots it does not have. */
export function fontLetters(font: Font, slots: GlyphSlot[]) {
  const out: Record<string, { d: string; anchors?: { L?: [number, number]; R?: [number, number] } }> = {}
  const missing: string[] = []
  for (const s of slots) {
    let d: ReturnType<typeof glyphPath> = null
    try { d = glyphPath(font, s) } catch { d = null }
    if (d) out[s.key] = d
    else missing.push(s.key)
  }
  return { out, missing }
}
