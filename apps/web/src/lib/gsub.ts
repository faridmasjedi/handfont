// A small OpenType GSUB writer: single substitutions (init/medi/fina, alternates) and contextual
// substitutions (calt) that pick a letter version from its neighbours. opentype.js cannot write the latter.

export interface GsubSpec {
  singles: { tag: string; pairs: [number, number][] }[] // each tag gets its own lookup
  alts: { level: number; pairs: [number, number][] }[] // alternates: lookup for version `level`, also feature ss0<level>
  ligs?: { glyphs: number[]; to: number }[] // ligatures: these glyphs in a row become one (lam + alef)
  chain: { back: number[]; input: number; ahead: number[]; level: number }[] // in this order; empty back/ahead = anything
}

class W {
  b: number[] = []
  u16(n: number) { this.b.push((n >> 8) & 255, n & 255) }
  u32(n: number) { this.b.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255) }
  tag(t: string) { for (let i = 0; i < 4; i++) this.b.push(t.charCodeAt(i)) }
  bytes(a: number[]) { this.b.push(...a) }
}
const w16 = (n: number[]) => { const w = new W(); n.forEach((x) => w.u16(x)); return w.b }

const coverage = (glyphs: number[]) => {
  const g = [...new Set(glyphs)].sort((a, b) => a - b)
  return w16([1, g.length, ...g])
}

function singleSubtable(pairs: [number, number][]) {
  const p = [...pairs].sort((a, b) => a[0] - b[0])
  const cov = coverage(p.map((x) => x[0]))
  const head = w16([2, 6 + 2 * p.length, p.length, ...p.map((x) => x[1])])
  return [...head, ...cov]
}

/** Chaining context, format 3: one backtrack set, one input glyph, one lookahead set (each optional). */
function chainSubtable(back: number[], input: number, ahead: number[], lookupIndex: number) {
  const nb = back.length ? 1 : 0, na = ahead.length ? 1 : 0
  const headLen = 2 + 2 + 2 * nb + 2 + 2 + 2 + 2 * na + 2 + 4
  const covs: number[][] = []
  if (nb) covs.push(coverage(back))
  covs.push(coverage([input]))
  if (na) covs.push(coverage(ahead))
  const offs: number[] = []
  let pos = headLen
  for (const c of covs) { offs.push(pos); pos += c.length }
  let i = 0
  const w = new W()
  w.u16(3)
  w.u16(nb)
  if (nb) w.u16(offs[i++])
  w.u16(1)
  w.u16(offs[i++])
  w.u16(na)
  if (na) w.u16(offs[i++])
  w.u16(1) // one substitution
  w.u16(0) // at the input glyph
  w.u16(lookupIndex)
  for (const c of covs) w.bytes(c)
  return w.b
}

function ligatureSubtable(ligs: { glyphs: number[]; to: number }[]) {
  const firsts = [...new Set(ligs.map((l) => l.glyphs[0]))].sort((a, b) => a - b)
  const sets = firsts.map((f) => ligs.filter((l) => l.glyphs[0] === f))
  const cov = coverage(firsts)
  const head = 6 + 2 * firsts.length
  const setBytes = sets.map((set) => {
    const ligBodies = set.map((l) => w16([l.to, l.glyphs.length, ...l.glyphs.slice(1)]))
    const w = new W()
    w.u16(set.length)
    let pos = 2 + 2 * set.length
    ligBodies.forEach((b) => { w.u16(pos); pos += b.length })
    ligBodies.forEach((b) => w.bytes(b))
    return w.b
  })
  const w = new W()
  w.u16(1)
  w.u16(head + setBytes.reduce((a, b) => a + b.length, 0)) // coverage after the ligature sets
  w.u16(firsts.length)
  let pos = head
  setBytes.forEach((b) => { w.u16(pos); pos += b.length })
  setBytes.forEach((b) => w.bytes(b))
  w.bytes(cov)
  return w.b
}

function lookup(type: number, subtables: number[][]) {
  const w = new W()
  w.u16(type)
  w.u16(0)
  w.u16(subtables.length)
  let pos = 6 + 2 * subtables.length
  for (const s of subtables) { w.u16(pos); pos += s.length }
  for (const s of subtables) w.bytes(s)
  return w.b
}

export function buildGsub(spec: GsubSpec): Uint8Array | null {
  const lookups: number[][] = []
  const features: { tag: string; lookups: number[] }[] = []
  for (const s of spec.singles) {
    if (!s.pairs.length) continue
    features.push({ tag: s.tag, lookups: [lookups.length] })
    lookups.push(lookup(1, [singleSubtable(s.pairs)]))
  }
  const altIndex = new Map<number, number>()
  for (const a of spec.alts) {
    if (!a.pairs.length) continue
    altIndex.set(a.level, lookups.length)
    features.push({ tag: 'ss0' + a.level, lookups: [lookups.length] })
    lookups.push(lookup(1, [singleSubtable(a.pairs)]))
  }
  if (spec.ligs?.length) {
    features.push({ tag: 'rlig', lookups: [lookups.length] })
    lookups.push(lookup(4, [ligatureSubtable(spec.ligs)]))
  }
  const rules = spec.chain.filter((r) => altIndex.has(r.level))
  if (rules.length) {
    features.push({ tag: 'calt', lookups: [lookups.length] })
    lookups.push(lookup(6, rules.map((r) => chainSubtable(r.back, r.input, r.ahead, altIndex.get(r.level)!))))
  }
  if (!lookups.length) return null

  features.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))
  // feature list
  const fl = new W()
  fl.u16(features.length)
  let fpos = 2 + 6 * features.length
  const fbodies = features.map((f) => w16([0, f.lookups.length, ...f.lookups]))
  features.forEach((f, i) => { fl.tag(f.tag); fl.u16(fpos); fpos += fbodies[i].length })
  fbodies.forEach((b) => fl.bytes(b))
  // script list: one language system with every feature
  const langSys = w16([0, 0xffff, features.length, ...features.map((_, i) => i)])
  const scriptBody = [...w16([4, 0]), ...langSys] // defaultLangSys at offset 4, no other language systems
  const tags = ['DFLT', 'arab', 'cyrl', 'latn']
  const sl = new W()
  sl.u16(tags.length)
  let spos = 2 + 6 * tags.length
  tags.forEach((t) => { sl.tag(t); sl.u16(spos); spos += scriptBody.length })
  tags.forEach(() => sl.bytes(scriptBody))
  // lookup list
  const ll = new W()
  ll.u16(lookups.length)
  let lpos = 2 + 2 * lookups.length
  lookups.forEach((l) => { ll.u16(lpos); lpos += l.length })
  lookups.forEach((l) => ll.bytes(l))

  const out = new W()
  out.u16(1)
  out.u16(0)
  const scriptOff = 10, featOff = scriptOff + sl.b.length, lookOff = featOff + fl.b.length
  out.u16(scriptOff)
  out.u16(featOff)
  out.u16(lookOff)
  out.bytes(sl.b)
  out.bytes(fl.b)
  out.bytes(ll.b)
  return Uint8Array.from(out.b)
}
