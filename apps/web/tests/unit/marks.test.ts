import { writeFileSync } from 'node:fs'
import opentype from 'opentype.js'
import { describe, expect, it } from 'vitest'
import { buildFont } from '../../src/lib/fontBuilder'
import { readTable } from '../../src/lib/sfnt'
import { getLang } from '../../src/langs'

const fa = getLang('fa')
const bar = (x1: number, y1: number, x2: number, y2: number) => `M ${x1} ${y1} L ${x2} ${y1} L ${x2} ${y2} L ${x1} ${y2} Z`
const store: Record<string, string> = {
  '628:isol': bar(60, 380, 340, 404) + ' ' + bar(190, 430, 210, 450),
  '628:init': bar(0, 380, 300, 404),
  '627:isol': bar(190, 150, 214, 400),
  'x:64e': bar(160, 180, 260, 200), // fatha, drawn above the line
  'x:650': bar(160, 440, 260, 460), // kasra, drawn below
}

describe('vowel marks', () => {
  it('are written as zero-width glyphs with mark-to-base positioning', () => {
    const r = buildFont('Marks', fa.slots, store, { mode: 'natural', weight: 0, italic: false })
    expect(r.failed).toEqual([])
    expect(readTable(r.data, 'GPOS')?.length).toBeGreaterThan(20)
    expect(readTable(r.data, 'GDEF')?.length).toBeGreaterThan(10)
    const font = opentype.parse(r.data)
    const fatha = font.charToGlyph('\u064e')
    expect(fatha.advanceWidth).toBe(0)
    const b = fatha.getBoundingBox()
    expect(b.y1).toBeCloseTo(0, 0) // the attachment point is at the origin
    writeFileSync(process.env.MARKS_OUT ?? '/dev/null', Buffer.from(r.data))
  })
  it('puts a vowel on top of a shadda when both are drawn', () => {
    const r = buildFont('Stack', fa.slots, { ...store, 'x:651': bar(150, 170, 270, 200) }, { mode: 'natural', weight: 0, italic: false })
    const gpos = readTable(r.data, 'GPOS')!
    expect(gpos.length).toBeGreaterThan(60)
    expect(new TextDecoder('latin1').decode(gpos)).toContain('mkmk')
  })
  it('no marks drawn, no positioning tables', () => {
    const r = buildFont('NoMarks', fa.slots, { '628:isol': store['628:isol'] }, { mode: 'natural', weight: 0, italic: false })
    expect(readTable(r.data, 'GPOS')).toBeNull()
  })
})
