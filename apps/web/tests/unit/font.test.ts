import opentype from 'opentype.js'
import { describe, expect, it } from 'vitest'
import { buildFont, type BuildOptions } from '../../src/lib/fontBuilder'
import { importFont } from '../../src/lib/importFont'
import { readTable } from '../../src/lib/sfnt'
import { getLang } from '../../src/langs'

const fa = getLang('fa')
// A simple filled stroke in pad pixels (400 x 500, writing line at y = 400).
const bar = (x1: number, y1: number, x2: number, y2: number) => `M ${x1} ${y1} L ${x2} ${y1} L ${x2} ${y2} L ${x1} ${y2} Z`
const store: Record<string, string> = {
  '627:isol': bar(190, 150, 214, 400), // alef
  '627:fina': bar(190, 150, 214, 400),
  '628:isol': bar(60, 380, 340, 404) + ' ' + bar(190, 430, 210, 450), // beh with a dot
  '628:init': bar(0, 380, 300, 404) + ' ' + bar(150, 430, 170, 450),
  '628:medi': bar(0, 380, 400, 404) + ' ' + bar(190, 430, 210, 450),
  '628:fina': bar(0, 380, 300, 404) + ' ' + bar(150, 430, 170, 450),
  '6cc:isol': bar(60, 380, 340, 404),
}
const base: BuildOptions = { mode: 'natural', weight: 0, italic: false }
const glyphNames = (data: ArrayBuffer) => {
  const font = opentype.parse(data)
  return Array.from({ length: font.glyphs.length }, (_, i) => font.glyphs.get(i).name)
}

describe('buildFont', () => {
  it('builds a readable OpenType font with the letters that were drawn', () => {
    const r = buildFont('Test Hand', fa.slots, store, base)
    expect(r.failed).toEqual([])
    expect(r.drawn).toBe(Object.keys(store).length)
    const font = opentype.parse(r.data)
    expect((font.names as any).windows.fontFamily.en).toBe('Test Hand')
    expect(font.charToGlyph('\u0627').index).toBeGreaterThan(0) // alef
    expect(font.charToGlyph('\u0628').index).toBeGreaterThan(0) // beh
  })

  it('includes the joining rules for Arabic script', () => {
    const { data } = buildFont('Test Hand', fa.slots, store, base)
    const gsub = readTable(data, 'GSUB')
    expect(gsub && gsub.length).toBeTruthy()
    expect(glyphNames(data)).toEqual(expect.arrayContaining(['u628', 'ufe91', 'ufe92', 'ufe90']))
  })

  it('still has a plain glyph for a letter drawn only in its middle form', () => {
    const { data } = buildFont('Test Hand', fa.slots, { '628:medi': store['628:medi'] }, base)
    const font = opentype.parse(data)
    expect(font.charToGlyph('\u0628').index).toBeGreaterThan(0)
  })

  it.each([
    ['uniform', { mode: 'uniform' as const, weight: 40 }],
    ['exact outline', { mode: 'exact' as const }],
    ['same size and smooth joins', { evenAll: true, smoothJoins: true }],
    ['same boldness and italic', { sameWeight: true, italic: true }],
    ['per-letter settings', { sizes: { '628:init': 120 }, pads: { '627:isol': [10, 10] as [number, number] }, baselines: { '628:isol': 380 }, bolds: { '627:isol': 6 } }],
  ])('builds with %s', (_name, extra) => {
    const r = buildFont('Test Hand', fa.slots, store, { ...base, ...extra })
    expect(r.failed).toEqual([])
    expect(opentype.parse(r.data).glyphs.length).toBeGreaterThan(5)
  })

  it('builds with a letter at the smallest (10%) and the largest (200%) size', () => {
    for (const pct of [10, 200]) {
      const r = buildFont('Sizes', fa.slots, store, { ...base, sizes: { '628:init': pct, '627:isol': pct } })
      expect(r.failed).toEqual([])
      expect(opentype.parse(r.data).charToGlyph('\u0627').index).toBeGreaterThan(0)
    }
    const h = (pct: number) => {
      const g = opentype.parse(buildFont('Sizes', fa.slots, store, { ...base, sizes: { '627:isol': pct } }).data).charToGlyph('\u0627').getBoundingBox()
      return g.y2 - g.y1
    }
    expect(h(200) / h(100)).toBeCloseTo(2, 0)
    expect(h(10) / h(100)).toBeCloseTo(0.1, 1)
  })

  it('keeps the exact outline in exact mode', () => {
    const { data } = buildFont('Exact', fa.slots, { '627:isol': bar(100, 100, 120, 400) }, { ...base, mode: 'exact' })
    const g = opentype.parse(data).charToGlyph('\u0627')
    const b = g.getBoundingBox()
    expect(b.y2 - b.y1).toBeCloseTo(600, 0) // 300 pad pixels = 600 font units
    expect(b.x2 - b.x1).toBeCloseTo(40, 0)
  })

  it('applies a letter\'s own size, writing line, space and boldness in exact mode too', () => {
    const one = { '627:isol': bar(100, 100, 120, 400) }
    const box = (extra: Partial<BuildOptions>) => {
      const f = opentype.parse(buildFont('Exact', fa.slots, one, { ...base, mode: 'exact', ...extra }).data)
      const g = f.charToGlyph('\u0627')
      return { b: g.getBoundingBox(), adv: g.advanceWidth ?? 0 }
    }
    const plain = box({})
    const big = box({ sizes: { '627:isol': 200 } })
    expect(big.b.y2 - big.b.y1).toBeCloseTo((plain.b.y2 - plain.b.y1) * 2, 0)
    expect(big.adv).toBeGreaterThan(plain.adv * 1.9)
    const small = box({ sizes: { '627:isol': 10 } })
    expect(small.b.y2 - small.b.y1).toBeCloseTo((plain.b.y2 - plain.b.y1) * 0.1, 0)
    expect(box({ baselines: { '627:isol': 380 } }).b.y2).toBeLessThan(plain.b.y2) // the writing line moved up towards the ink, so the letter sits lower
    expect(box({ pads: { '627:isol': [20, 20] } }).adv).toBeGreaterThan(plain.adv + 70)
    expect(box({ bolds: { '627:isol': 8 } }).b.x2 - box({ bolds: { '627:isol': 8 } }).b.x1).toBeGreaterThan(plain.b.x2 - plain.b.x1)
  })

  it('applies a letter\'s own size in uniform mode too', () => {
    const h = (pct: number) => {
      const f = opentype.parse(buildFont('U', fa.slots, { '627:isol': bar(190, 150, 214, 400) }, { ...base, mode: 'uniform', weight: 20, sizes: { '627:isol': pct } }).data)
      const b = f.charToGlyph('\u0627').getBoundingBox()
      return b.y2 - b.y1
    }
    expect(h(200)).toBeGreaterThan(h(100) * 1.6)
    expect(h(10)).toBeLessThan(h(100) * 0.5)
  })

  it('adds versions of a letter as extra glyphs', () => {
    const r = buildFont('Test Hand', [...fa.slots, ...fa.slots.filter((s) => s.key === '628:medi').map((s) => ({ ...s, key: '628:medi~1', variantOf: '628:medi', variant: 1 }))], { ...store, '628:medi~1': bar(0, 370, 400, 410) }, base)
    expect(r.failed).toEqual([])
    expect(glyphNames(r.data).some((n) => n.includes('.alt'))).toBe(true)
  })

  it('embeds the project and importFont brings it back', () => {
    const project = { v: 1, name: 'Round trip', store, sizes: { '628:init': 110 } }
    const { data } = buildFont('Round Trip', fa.slots, store, { ...base, project })
    const res = importFont(data, fa.slots)
    expect(res.project?.name).toBe('Round trip')
    expect(Object.keys(res.project.store)).toHaveLength(Object.keys(store).length)
    expect(res.project.sizes['628:init']).toBe(110)
  })
})
