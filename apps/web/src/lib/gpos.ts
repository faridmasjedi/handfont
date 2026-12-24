// Writes the two OpenType tables that let vowel marks (fatha, kasra, shadda ...) sit on any letter:
//   GPOS  mark-to-base positioning: each mark has an anchor, each letter has an "above" and a "below" anchor, and the font
//         puts the mark's anchor on the letter's anchor;
//   GDEF  tells the text engine which glyphs are letters and which are marks.
// opentype.js cannot write either.

const u16 = (n: number) => [(n >> 8) & 255, n & 255]
const i16 = (n: number) => u16(n < 0 ? n + 65536 : n)
const tag = (t: string) => [...t].map((c) => c.charCodeAt(0))
const cat = (...parts: number[][]) => parts.flat()

export interface MarkSpec { glyph: number; cls: 0 | 1; anchor: [number, number] } // cls 0 = sits above a letter, 1 = below
export interface BaseSpec { glyph: number; above?: [number, number]; below?: [number, number] }

const anchor = ([x, y]: [number, number]) => cat(u16(1), i16(Math.round(x)), i16(Math.round(y)))
const coverage = (gs: number[]) => cat(u16(1), u16(gs.length), ...gs.map(u16))

function markBase(marks: MarkSpec[], bases: BaseSpec[]): number[] {
  const m = [...marks].sort((a, b) => a.glyph - b.glyph)
  const b = [...bases].sort((x, y) => x.glyph - y.glyph)
  const markCov = coverage(m.map((x) => x.glyph))
  const baseCov = coverage(b.map((x) => x.glyph))
  // MarkArray: records (class, offset to anchor) then the anchors
  const mHead = 2 + 4 * m.length
  const markArray = cat(u16(m.length), ...m.map((x, i) => cat(u16(x.cls), u16(mHead + 6 * i))), ...m.map((x) => anchor(x.anchor)))
  // BaseArray: per letter one offset for each mark class (0 = none), then the anchors
  const bHead = 2 + 4 * b.length
  const anchors: number[][] = []
  const recs = b.map((x) =>
    cat(...([x.above, x.below] as const).map((a) => {
      if (!a) return u16(0)
      anchors.push(anchor(a))
      return u16(bHead + 6 * (anchors.length - 1))
    })),
  )
  const baseArray = cat(u16(b.length), ...recs, ...anchors)
  const head = 12
  const offMarkCov = head
  const offBaseCov = offMarkCov + markCov.length
  const offMarkArray = offBaseCov + baseCov.length
  const offBaseArray = offMarkArray + markArray.length
  return cat(u16(1), u16(offMarkCov), u16(offBaseCov), u16(2), u16(offMarkArray), u16(offBaseArray), markCov, baseCov, markArray, baseArray)
}

/**
 * `marks` sit on `bases`. Optionally `stack` marks (a vowel) sit on top of `stackOn` marks (a shadda), so the two do not collide.
 */
export function buildGpos(marks: MarkSpec[], bases: BaseSpec[], stack: MarkSpec[] = [], stackOn: BaseSpec[] = []): Uint8Array | null {
  if (!marks.length || !bases.length) return null
  const two = stack.length > 0 && stackOn.length > 0
  const nFeat = two ? 2 : 1
  const langSys = cat(u16(0), u16(0xffff), u16(nFeat), ...Array.from({ length: nFeat }, (_, i) => u16(i)))
  const script = cat(u16(4), u16(0), langSys) // default language system only
  const scriptOff = 2 + 12
  const scriptList = cat(u16(2), tag('DFLT'), u16(scriptOff), tag('arab'), u16(scriptOff + script.length), script, script)
  const featHead = 2 + 6 * nFeat
  const featureList = cat(u16(nFeat), tag('mark'), u16(featHead), ...(two ? [tag('mkmk'), u16(featHead + 6)] : []), u16(0), u16(1), u16(0), ...(two ? [u16(0), u16(1), u16(1)] : []))
  const subs = [markBase(marks, bases), ...(two ? [markBase(stack, stackOn)] : [])]
  const lookupHead = 2 + 2 * subs.length
  let at = lookupHead
  const offs = subs.map((s) => { const o = at; at += 8 + s.length; return o })
  const lookupList = cat(u16(subs.length), ...offs.map(u16), ...subs.map((s, i) => cat(u16(i === 0 ? 4 : 6), u16(0), u16(1), u16(8), s)))
  const head = 10
  const offScripts = head
  const offFeatures = offScripts + scriptList.length
  const offLookups = offFeatures + featureList.length
  return Uint8Array.from(cat(u16(1), u16(0), u16(offScripts), u16(offFeatures), u16(offLookups), scriptList, featureList, lookupList))
}

/** Glyph classes: 1 = letter, 3 = mark. */
export function buildGdef(letters: number[], marks: number[]): Uint8Array {
  const cls = new Map<number, number>()
  for (const g of letters) cls.set(g, 1)
  for (const g of marks) cls.set(g, 3)
  const gs = [...cls.keys()].sort((a, b) => a - b)
  const ranges: [number, number, number][] = []
  for (const g of gs) {
    const last = ranges[ranges.length - 1]
    if (last && last[1] + 1 === g && last[2] === cls.get(g)) last[1] = g
    else ranges.push([g, g, cls.get(g)!])
  }
  const classDef = cat(u16(2), u16(ranges.length), ...ranges.map((r) => cat(u16(r[0]), u16(r[1]), u16(r[2]))))
  return Uint8Array.from(cat(u16(1), u16(0), u16(12), u16(0), u16(0), u16(0), classDef))
}
