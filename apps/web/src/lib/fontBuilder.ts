import opentype from 'opentype.js'
import type { GlyphSlot } from '../langs/fa'
import { BASELINE_Y, SCALE } from './geometry'
import { strokesFromPath, type Pt } from './skeleton'
import { dilateCommands, strokesToCommands } from './stroker'
import { finishNatural, naturalFailed, PEN } from './naturalBuilder'
import { endProfile, smoothJoinZones } from './smooth'
import { buildGdef, buildGpos, type BaseSpec, type MarkSpec } from './gpos'
import { buildGsub, type GsubSpec } from './gsub'
import { endSlopes, type Slope } from './variants'
import { addTable, textBytes } from './sfnt'

export type GlyphStore = Record<string, string> // slot key -> SVG path (px, y down)

export interface BuildOptions {
  mode: 'natural' | 'uniform' | 'exact'
  weight: number // uniform: pen thickness; natural: extra thickness added to your own strokes
  italic: boolean
  sameWeight?: boolean // natural: give every glyph the same stroke thickness
  sizes?: Record<string, number> // natural: manual per-glyph size (percent)
  anchors?: Record<string, { L?: Pt; R?: Pt }> // start/end points chosen by the user
  baselines?: Record<string, number> // writing line chosen by the user per letter (pad pixel y)
  bolds?: Record<string, number> // extra boldness chosen per letter (font units)
  pads?: Record<string, [number, number]> // extra space left/right of a letter (pad pixels)
  evenAll?: boolean // every letter the same size (instead of only evening out letters of the same kind)
  smoothJoins?: boolean // round the outline where a letter joins its neighbours
  mains?: Record<string, [number, number]> // a point on the part chosen as the main part, per letter
  project?: unknown // saved inside the font so it can be imported and edited again
}
export const DEFAULT_WEIGHT = { natural: 0, uniform: 40, exact: 0 }

const UPM = 1000
const PAD = 40
const TARGET_H = 330 // typical letter-body height (centre line, font units)
const HANG_TOP = 230 // where the top of a hanging letter (ج ر و ن ...) sits
const DOT = 70 // strokes shorter than this (both ways) are dots, not letter body
const BAR_LEN = 40 // length of the flat connector at a joining end
const SLANT = 0.21 // italic slant (~12 degrees)

type Strokes = Pt[][]

const mapS = (s: Strokes, f: (p: Pt) => Pt): Strokes => s.map((st) => st.map(f))
const extent = (s: Pt[]) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity
  for (const [x, y] of s) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y) }
  return Math.max(c - a, d - b)
}
function box(strokes: Strokes) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
  for (const s of strokes) for (const [x, y] of s) {
    x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y)
  }
  return { x1, y1, x2, y2 }
}
/** The letter body: everything except dots. */
function body(strokes: Strokes): Strokes {
  const big = strokes.filter((s) => extent(s) >= DOT)
  return big.length ? big : strokes
}
function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}
function groupKey(slot: GlyphSlot) {
  return slot.cls === 'digit' ? 'digit' : `${slot.form}:${slot.cls}`
}

interface Prepared {
  slot: GlyphSlot
  st: Strokes // font units, y up
}
interface Finished {
  cmds: any[]
  advance: number
  k?: number
  g?: number
  thick?: number
}

const outlineCache = new Map<string, any[]>()
export const failed: string[] = [] // glyphs that could not be built in the last run

function finishGlyphs(items: Prepared[], opts: BuildOptions): Map<string, Finished> {
  const r = opts.weight / 2

  // 1. one global scale so the user's typical letter ends up a sensible size
  const hs = items
    .filter((i) => i.slot.form !== 'single')
    .map((i) => { const b = box(body(i.st)); return b.y2 - b.y1 })
    .filter((h) => h > 20)
  const g = hs.length ? Math.min(3, Math.max(0.5, TARGET_H / median(hs))) : 1
  for (const it of items) {
    const k = (opts.sizes?.[it.slot.key] ?? 100) / 100 // the letter's own size
    it.st = mapS(it.st, ([x, y]) => [x * g * k, y * g * k])
  }

  // 2. same-kind glyphs (form + size class) are scaled to the group's median height
  const groups = new Map<string, number[]>()
  const hOf = new Map<Prepared, number>()
  for (const it of items) {
    const b = box(body(it.st))
    hOf.set(it, b.y2 - b.y1)
    const k = groupKey(it.slot)
    groups.set(k, [...(groups.get(k) ?? []), b.y2 - b.y1])
  }
  const allExt = items.filter((i) => i.slot.cls !== 'digit' && i.slot.form !== 'single').map((i) => extent(body(i.st).flat())).filter((e) => e > 20)
  for (const it of items) {
    if (opts.evenAll) {
      const e = extent(body(it.st).flat())
      if (allExt.length && e > 20 && it.slot.cls !== 'digit' && it.slot.form !== 'single') {
        const s = Math.min(2.2, Math.max(0.5, median(allExt) / e))
        it.st = mapS(it.st, ([x, y]) => [x * s, y * s])
      }
      continue
    }
    if (it.slot.onLine) continue
    const list = groups.get(groupKey(it.slot))!
    const h = hOf.get(it)!
    if (list.length < 2 || h < 20) continue
    const s = Math.min(2.2, Math.max(0.5, median(list) / h))
    it.st = mapS(it.st, ([x, y]) => [x * s, y * s])
  }

  const out = new Map<string, Finished>()
  for (const { slot, st: st0 } of items) {
   try {
    let st = st0
    if (!st.some((s) => s.length)) continue // nothing drawn
    const bd = body(st)
    const ends: Pt[] = bd.flatMap((s) => (s.length ? [s[0], s[s.length - 1]] : []))
    const L = ends.reduce((a, b) => (b[0] < a[0] ? b : a), ends[0])
    const Rr = ends.reduce((a, b) => (b[0] > a[0] ? b : a), ends[0])

    // 3. put the connection point(s) exactly on the baseline so joined letters meet
    if (slot.joinsLeft && slot.joinsRight && Rr[0] - L[0] > 120) {
      st = mapS(st, ([x, y]) => [x, y - (L[1] + ((Rr[1] - L[1]) * (x - L[0])) / (Rr[0] - L[0]))])
    } else if (slot.joinsLeft || slot.joinsRight) {
      const dy = slot.joinsLeft && slot.joinsRight ? (L[1] + Rr[1]) / 2 : slot.joinsLeft ? L[1] : Rr[1]
      st = mapS(st, ([x, y]) => [x, y - dy])
    } else {
      // 3b. letters that don't connect sit on the common line
      const b = box(body(st))
      const dy = slot.onLine ? 0 : slot.anchor === 'top' ? HANG_TOP - b.y2 : -b.y1 + r
      st = mapS(st, ([x, y]) => [x, y + dy])
    }
    // flat connector at each joining end
    const xl = L[0], xr = Rr[0]
    const pd = opts.pads?.[slot.key] ?? [0, 0]
    const eL = Math.max(0, pd[0] * SCALE), eR = Math.max(0, pd[1] * SCALE) // longer connector for extra space on a joining side
    if (slot.joinsLeft) st = [...st, [[xl - eL, 0], [xl + BAR_LEN, 0]]]
    if (slot.joinsRight) st = [...st, [[xr - BAR_LEN, 0], [xr + eR, 0]]]

    if (opts.italic) st = mapS(st, ([x, y]) => [x + y * SLANT, y])

    // 4. side bearings: joining ends sit exactly on the connection point
    const bb = box(st)
    const left = (slot.joinsLeft ? xl : bb.x1 - r - PAD) - pd[0] * SCALE
    const right = (slot.joinsRight ? xr : bb.x2 + r + PAD) + pd[1] * SCALE
    st = mapS(st, ([x, y]) => [x - left, y])

    // 5. draw with a pen of fixed thickness (cached)
    const key = opts.weight + (opts.bolds?.[slot.key] ?? 0) + '|' + st.map((s) => s.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')).join(';')
    let cmds = outlineCache.get(key)
    if (!cmds) {
      cmds = strokesToCommands(st, Math.max(8, opts.weight + (opts.bolds?.[slot.key] ?? 0)))
      if (outlineCache.size > 3000) outlineCache.clear()
      outlineCache.set(key, cmds)
    }
    out.set(slot.key, { cmds, advance: Math.max(80, Math.round(right - left)), k: 1, g })
   } catch (e) {
    failed.push(slot.key + ': ' + (e as Error).message)
   }
  }
  return out
}

const dilateCache = new Map<string, any[]>()
function finishNaturalStyled(items: { slot: GlyphSlot; d: string; anchors?: { L?: Pt; R?: Pt }; baseline?: number; pad?: [number, number]; mainAt?: [number, number] }[], opts: BuildOptions): Map<string, Finished> {
  const res = finishNatural(items, opts.sizes, !!opts.evenAll)
  const thicks = [...res.values()].map((f) => f.thick ?? 0).filter((t) => t > 4).sort((a, b) => a - b)
  const midThick = thicks.length ? thicks[Math.floor(thicks.length / 2)] : 0
  for (const [k, f] of res) {
    let cmds = f.cmds
    // same boldness: thickness grows/shrinks with the glyph's scale, so bring each one back to the same pen
    const own = f.thick ?? PEN * (f.k ?? 1)
    // same boldness / same size: bring every pen towards the middle thickness, but never shave more than a third (thin parts would vanish)
    const toMid = (opts.evenAll || opts.sameWeight) && midThick ? Math.max(-own * 0.33, Math.min(own * 0.8, midThick - own)) : 0
    const delta = Math.round((toMid + opts.weight + (opts.bolds?.[k] ?? 0)) * 2) / 2
    if (Math.abs(delta) >= 0.5) {
      const key = delta + '|' + JSON.stringify(cmds, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))
      let c = dilateCache.get(key)
      if (!c) {
        c = dilateCommands(cmds, delta)
        if (dilateCache.size > 3000) dilateCache.clear()
        dilateCache.set(key, c)
      }
      cmds = c
    }
    if (opts.italic) {
      cmds = cmds.map((c) => {
        const o = { ...c }
        if ('x' in o) o.x += o.y * SLANT
        if ('x1' in o) o.x1 += o.y1 * SLANT
        if ('x2' in o) o.x2 += o.y2 * SLANT
        return o
      })
    }
    res.set(k, { ...f, cmds })
  }
  return res
}

function makeGlyph(name: string, unicode: number | undefined, f: Finished) {
  const path = new opentype.Path()
  path.commands = f.cmds.map((c) => ({ ...c }))
  return new opentype.Glyph({ name, unicode, advanceWidth: f.advance, path })
}

/** Path data (M L C Q Z, absolute or relative) to font commands, y flipped. */
function parseOutline(d: string, dx: number, base = BASELINE_Y): any[] {
  const toks = d.match(/[MLHVCSQTZmlhvcsqtz]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? []
  const out: any[] = []
  const X = (x: number) => (x - dx) * SCALE, Y = (y: number) => (base - y) * SCALE
  let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0
  const n = () => +toks[i++]
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++]
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase()
    const ox = rel ? cx : 0, oy = rel ? cy : 0
    if (C === 'Z') { out.push({ type: 'Z' }); cx = sx; cy = sy; continue }
    if (C === 'M') { cx = ox + n(); cy = oy + n(); sx = cx; sy = cy; out.push({ type: 'M', x: X(cx), y: Y(cy) }); cmd = rel ? 'l' : 'L' }
    else if (C === 'L') { cx = ox + n(); cy = oy + n(); out.push({ type: 'L', x: X(cx), y: Y(cy) }) }
    else if (C === 'H') { cx = ox + n(); out.push({ type: 'L', x: X(cx), y: Y(cy) }) }
    else if (C === 'V') { cy = oy + n(); out.push({ type: 'L', x: X(cx), y: Y(cy) }) }
    else if (C === 'C') { const x1 = ox + n(), y1 = oy + n(), x2 = ox + n(), y2 = oy + n(); cx = ox + n(); cy = oy + n(); out.push({ type: 'C', x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), x: X(cx), y: Y(cy) }) }
    else if (C === 'Q') { const x1 = ox + n(), y1 = oy + n(); cx = ox + n(); cy = oy + n(); out.push({ type: 'Q', x1: X(x1), y1: Y(y1), x: X(cx), y: Y(cy) }) }
    else throw new Error('unsupported path command ' + cmd)
  }
  return out
}

/** Exact mode: the drawn outline goes into the font untouched, one scale for every letter. */
function finishExact(items: { slot: GlyphSlot; d: string; anchors?: { L?: Pt; R?: Pt } }[], opts: BuildOptions): Map<string, Finished> {
  const res = new Map<string, Finished>()
  for (const { slot, d, anchors } of items) {
    try {
      const joins = slot.joinsLeft || slot.joinsRight
      const probe = parseOutline(d, 0)
      const xs = probe.flatMap((c) => ('x' in c ? [c.x / SCALE] : []))
      if (!xs.length) throw new Error('empty')
      const lo = Math.min(...xs), hi = Math.max(...xs)
      const L = anchors?.L?.[0], R = anchors?.R?.[0]
      const left = joins && L !== undefined ? (slot.joinsLeft ? L : lo) : lo - 15
      const right = joins && R !== undefined ? (slot.joinsRight ? R : hi) : hi + 15
      // the letter's own settings still apply: its writing line, its size, extra space on the sides that do not join, boldness
      const k = Math.max(0.05, (opts.sizes?.[slot.key] ?? 100) / 100)
      const pad = opts.pads?.[slot.key] ?? [0, 0]
      const padL = slot.joinsLeft ? 0 : pad[0] * SCALE * k, padR = slot.joinsRight ? 0 : pad[1] * SCALE * k
      let cmds = parseOutline(d, left, opts.baselines?.[slot.key] ?? BASELINE_Y).map((c: any) => {
        const n = { ...c }
        for (const [kx, ky] of [['x', 'y'], ['x1', 'y1'], ['x2', 'y2']] as const) if (n[kx] !== undefined) { n[kx] = n[kx] * k + padL; n[ky] = n[ky] * k }
        return n
      })
      const bold = Math.round((opts.bolds?.[slot.key] ?? 0) * 2) / 2
      if (Math.abs(bold) >= 0.5) cmds = dilateCommands(cmds, bold)
      res.set(slot.key, { cmds, advance: Math.max(100, Math.round(((right - left) * SCALE) * k + padL + padR)) })
    } catch (e) {
      failed.push(slot.key + ': ' + (e as Error).message)
    }
  }
  return res
}

function toUnits(d: string): Strokes {
  return strokesFromPath(d).map((s) => s.map(([x, y]): Pt => [x * SCALE, (BASELINE_Y - y) * SCALE]))
}

export interface BuildResult {
  failed: string[]
  data: ArrayBuffer
  drawn: number
  total: number
}

export function buildFont(
  familyName: string,
  slots: GlyphSlot[],
  store: GlyphStore,
  opts: BuildOptions = { mode: 'natural', weight: 0, italic: false },
): BuildResult {
  const glyphs: any[] = [
    new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: 500, path: new opentype.Path() }),
    new opentype.Glyph({ name: 'space', unicode: 32, advanceWidth: 300, path: new opentype.Path() }),
    new opentype.Glyph({ name: 'zwnj', unicode: 0x200c, advanceWidth: 0, path: new opentype.Path() }),
  ]
  failed.length = 0
  const drawnSlots = slots.filter((s) => store[s.key])
  const finished =
    opts.mode === 'exact'
      ? finishExact(drawnSlots.map((slot) => ({ slot, d: store[slot.key], anchors: opts.anchors?.[slot.key] })), opts)
      : opts.mode === 'uniform'
      ? finishGlyphs(
          drawnSlots.flatMap((slot) => {
            try {
              return [{ st: toUnits(store[slot.key]), slot }]
            } catch (e) {
              failed.push(slot.key + ': ' + (e as Error).message)
              return []
            }
          }),
          opts,
        )
      : finishNaturalStyled(drawnSlots.map((slot) => ({ slot, d: store[slot.key], anchors: opts.anchors?.[slot.key], baseline: opts.baselines?.[slot.key], pad: opts.pads?.[slot.key], mainAt: opts.mains?.[slot.key] })), opts)

  if (opts.smoothJoins) {
    // one connector thickness for every join end, so neighbours meet without a step
    const ths: number[] = []
    for (const s of drawnSlots) {
      const f = finished.get(s.key)
      if (!f) continue
      if (s.joinsLeft) { const e = endProfile(f.cmds, f.advance, 'left'); if (e) ths.push(e.th) }
      if (s.joinsRight) { const e = endProfile(f.cmds, f.advance, 'right'); if (e) ths.push(e.th) }
    }
    const T = ths.length ? median(ths) : undefined
    for (const s of drawnSlots) {
      const f = finished.get(s.key)
      if (f && (s.joinsLeft || s.joinsRight)) f.cmds = smoothJoinZones(f.cmds, f.advance, s.joinsLeft, s.joinsRight, T)
    }
  }

  // Marks (vowel signs) have no width: each is moved so that its attachment point (bottom centre for a mark above a letter, top centre
  // for one below) is at 0,0, and the font puts that point on the letter's own anchor.
  const cmdBox = (cmds: any[]) => {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const c of cmds) for (const [px, py] of [[c.x, c.y], [c.x1, c.y1], [c.x2, c.y2]] as const) {
      if (px === undefined || py === undefined) continue
      x1 = Math.min(x1, px); x2 = Math.max(x2, px); y1 = Math.min(y1, py); y2 = Math.max(y2, py)
    }
    return { x1, y1, x2, y2 }
  }
  const markSlots = new Map<string, 0 | 1>() // slot key -> class
  for (const s of drawnSlots) {
    const f = finished.get(s.key)
    if (!s.mark || !f || !f.cmds.length) continue
    const b = cmdBox(f.cmds)
    const dx = -(b.x1 + b.x2) / 2, dy = s.mark === 'above' ? -b.y1 : -b.y2
    f.cmds = f.cmds.map((c: any) => {
      const n = { ...c }
      for (const [kx, ky] of [['x', 'y'], ['x1', 'y1'], ['x2', 'y2']] as const) if (n[kx] !== undefined) { n[kx] += dx; n[ky] += dy }
      return n
    })
    f.advance = 0
    markSlots.set(s.key, s.mark === 'above' ? 0 : 1)
  }

  // Base glyphs (what the user types) come first so we can point GSUB at them.
  const baseIndex = new Map<number, number>() // base code -> glyph index
  const glyphOf = new Map<string, number>() // slot key -> glyph index (also for versions)
  for (const s of drawnSlots) {
    if (s.variantOf) continue
    if (s.form === 'isol' || s.form === 'single') {
      const f = finished.get(s.key)
      if (!f) continue
      baseIndex.set(s.base, glyphs.length)
      glyphOf.set(s.key, glyphs.length)
      glyphs.push(makeGlyph(`u${s.base.toString(16)}`, s.base, f))
    }
  }
  // A letter drawn only in some forms (say just the middle one) still needs its plain glyph, because the text is typed
  // with the plain letter and the other forms are swapped in from it. Until the alone form is drawn, borrow the closest one.
  for (const s of drawnSlots) {
    if (s.variantOf || s.form === 'isol' || s.form === 'single' || baseIndex.has(s.base)) continue
    const own = ['fina', 'init', 'medi'].map((form) => drawnSlots.find((q) => q.base === s.base && q.form === form && !q.variantOf)).find((q) => q && finished.get(q.key))
    const f = own && finished.get(own.key)
    if (!f) continue
    baseIndex.set(s.base, glyphs.length)
    glyphs.push(makeGlyph(`u${s.base.toString(16)}`, s.base, f))
  }
  const subs: Record<'fina' | 'init' | 'medi', [number, number][]> = { fina: [], init: [], medi: [] }
  for (const s of drawnSlots) {
    if (s.variantOf) continue
    if (s.form === 'single') continue
    // Presentation-form glyph (also lets apps without Arabic shaping show it).
    const f = finished.get(s.key)
    if (!f) continue
    const idx = glyphs.length
    if (!glyphOf.has(s.key)) glyphOf.set(s.key, idx) // an isolated letter is reached through its plain code point glyph
    glyphs.push(makeGlyph(`u${s.code.toString(16)}`, s.code, f))
    if (s.form !== 'isol') {
      const b = baseIndex.get(s.base)
      if (b !== undefined) subs[s.form].push([b, idx])
    }
  }

  // Other versions of a letter: glyphs with no code point of their own, reached through GSUB.
  const versions = new Map<string, { slot: GlyphSlot; idx: number }[]>() // base slot key -> its versions
  for (const s of drawnSlots) {
    if (!s.variantOf || !glyphOf.has(s.variantOf)) continue
    const f = finished.get(s.key)
    if (!f) continue
    const baseGlyphName = glyphs[glyphOf.get(s.variantOf)!].name
    glyphOf.set(s.key, glyphs.length)
    glyphs.push(new opentype.Glyph({ name: `${baseGlyphName}.alt${s.variant}`, advanceWidth: f.advance, path: makeGlyph('x', undefined, f).path }))
    versions.set(s.variantOf, [...(versions.get(s.variantOf) ?? []), { slot: s, idx: glyphs.length - 1 }])
  }

  const font = new opentype.Font({
    familyName,
    styleName: opts.italic ? 'Italic' : 'Regular',
    unitsPerEm: UPM,
    ascender: 800,
    descender: -200,
    glyphs,
  })

  // ---- GSUB: init/medi/fina, plus picking a version of a letter from its neighbours (calt) and ss01.. ----
  const spec: GsubSpec = { singles: (['fina', 'init', 'medi'] as const).map((t) => ({ tag: t, pairs: subs[t] })), alts: [], chain: [] }
  // lam + alef become the ligature you drew (isolated/start lam -> لا, joined lam -> the final lam-alef)
  const gi = (k: string) => glyphOf.get(k)
  const lamAlef: { glyphs: number[]; to: number }[] = []
  for (const [lam, alef, lig] of [['644:init', '627:fina', 'x:fefb'], ['644:medi', '627:fina', 'x:fefc']] as const) {
    if (gi(lam) !== undefined && gi(alef) !== undefined && gi(lig) !== undefined) lamAlef.push({ glyphs: [gi(lam)!, gi(alef)!], to: gi(lig)! })
  }
  spec.ligs = lamAlef
  if (versions.size) {
    const slopeOf = new Map<number, { inS: Slope; outS: Slope }>() // glyph index -> how its ends leave/arrive
    for (const s of drawnSlots) {
      const g = glyphOf.get(s.key)
      if (g !== undefined) slopeOf.set(g, endSlopes(store[s.key], opts.anchors?.[s.key]))
    }
    const levels = new Map<number, [number, number][]>()
    for (const [bk, list] of versions) for (const v of list) levels.set(v.slot.variant!, [...(levels.get(v.slot.variant!) ?? []), [glyphOf.get(bk)!, v.idx]])
    spec.alts = [...levels].sort((a, b) => a[0] - b[0]).map(([level, pairs]) => ({ level, pairs }))
    const SL: Slope[] = ['u', 'f', 'd']
    // glyphs by how they leave on the left (what comes before a letter) and how they arrive on the right (what follows)
    const exitSet = (c: Slope) => drawnSlots.filter((s) => s.joinsLeft && glyphOf.has(s.key) && slopeOf.get(glyphOf.get(s.key)!)?.outS === c).map((s) => glyphOf.get(s.key)!)
    const entrySet = (c: Slope) => drawnSlots.filter((s) => s.joinsRight && !s.variantOf && glyphOf.has(s.key) && slopeOf.get(glyphOf.get(s.key)!)?.inS === c).map((s) => glyphOf.get(s.key)!)
    for (const [bk, list] of versions) {
      const base = drawnSlots.find((s) => s.key === bk)!
      const d = glyphOf.get(bk)!
      const cand = [{ idx: d, level: 0 }, ...list.map((v) => ({ idx: v.idx, level: v.slot.variant! }))]
      if (base.joinsLeft || base.joinsRight) {
        // joined letter: pick the version whose entry/exit lines match the previous/next letter's
        for (const cp of base.joinsRight ? SL : [null]) for (const cn of base.joinsLeft ? SL : [null]) {
          const back = cp ? exitSet(cp) : [], ahead = cn ? entrySet(cn) : []
          if ((cp && !back.length) || (cn && !ahead.length)) continue
          let best = cand[0], bs = -1
          for (const c of cand) {
            const sl = slopeOf.get(c.idx)!
            const sc = (cp && sl.inS === cp ? 1 : 0) + (cn && sl.outS === cn ? 1 : 0)
            if (sc > bs) { bs = sc; best = c }
          }
          if (best.level) spec.chain.push({ back, input: d, ahead, level: best.level })
        }
      } else {
        // letters that do not join: a repeated letter takes the next version, so writing never looks copy-pasted
        const seq = [d, ...[...list].sort((a, b) => a.slot.variant! - b.slot.variant!).map((v) => v.idx)]
        for (let i = 0; i < seq.length - 1; i++) spec.chain.push({ back: [seq[i]], input: d, ahead: [], level: i + 1 })
      }
    }
    // the most specific rules (both neighbours) first
    spec.chain.sort((a, b) => (b.back.length ? 1 : 0) + (b.ahead.length ? 1 : 0) - ((a.back.length ? 1 : 0) + (a.ahead.length ? 1 : 0)))
  }

  let data: ArrayBuffer = font.toArrayBuffer()
  const gsub = buildGsub(spec)
  if (gsub) data = addTable(data, 'GSUB', gsub)
  // vowel marks: mark-to-base positioning on every letter glyph
  if (markSlots.size) {
    const markGlyphs: MarkSpec[] = []
    for (const [k, cls] of markSlots) { const g = glyphOf.get(k); if (g !== undefined) markGlyphs.push({ glyph: g, cls, anchor: [0, 0] }) }
    const isMark = new Set(markGlyphs.map((m) => m.glyph))
    const bases: BaseSpec[] = []
    glyphs.forEach((g: any, i: number) => {
      if (i < 3 || isMark.has(i) || !g.path.commands.length) return
      const b = cmdBox(g.path.commands)
      const cx = (b.x1 + b.x2) / 2
      bases.push({ glyph: i, above: [cx, b.y2 + 30], below: [cx, b.y1 - 30] })
    })
    // a vowel above a letter that also has a shadda sits on top of the shadda
    const shadda = glyphOf.get('x:651')
    const shaddaMark = shadda !== undefined && markSlots.has('x:651') ? glyphs[shadda] : null
    const stack = shaddaMark ? markGlyphs.filter((m) => m.cls === 0 && m.glyph !== shadda) : []
    const stackOn: BaseSpec[] = shaddaMark ? [{ glyph: shadda!, above: [0, cmdBox(shaddaMark.path.commands).y2 + 30] }] : []
    const gpos = buildGpos(markGlyphs, bases, stack, stackOn)
    if (gpos) {
      data = addTable(data, 'GPOS', gpos)
      data = addTable(data, 'GDEF', buildGdef(bases.map((b) => b.glyph), markGlyphs.map((m) => m.glyph)))
    }
  }
  // keep the project inside the font (private table) so importing it brings everything back for editing
  if (opts.project) data = addTable(data, 'HFpj', textBytes(JSON.stringify(opts.project)))
  return { data, drawn: drawnSlots.length, total: slots.length, failed: [...failed, ...naturalFailed] }
}

export function downloadFont(name: string, data: ArrayBuffer) {
  const blob = new Blob([data], { type: 'font/otf' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${name.replace(/[^\w؀-ۿ-]+/g, '_')}.otf`
  a.click()
  URL.revokeObjectURL(a.href)
}
