import { describe, expect, it } from 'vitest'
import { LANGS, getLang } from '../../src/langs'
import { pickWords } from '../../src/lib/capture/vocab'
import { wordLetters } from '../../src/langs/fa'
import { buildGsub } from '../../src/lib/gsub'
import { smoothJoinZones } from '../../src/lib/smooth'

describe('languages', () => {
  it.each(LANGS.filter((l) => l !== 'custom'))('%s has unique keys and a sample', (id) => {
    const l = getLang(id)
    const keys = l.slots.map((s) => s.key)
    expect(keys.length).toBeGreaterThan(20)
    expect(new Set(keys).size).toBe(keys.length)
    expect(l.sample.length).toBeGreaterThan(3)
  })
  it('Farsi letters have joining forms', () => {
    const fa = getLang('fa')
    expect(fa.slots.some((s) => s.form === 'init' && s.joinsLeft)).toBe(true)
    expect(fa.slots.some((s) => s.form === 'fina' && s.joinsRight)).toBe(true)
  })
})

describe('page words', () => {
  it('splits a word into the letter forms to read', () => {
    expect(wordLetters('بب').map((x) => x.key)).toEqual(['628:init', '628:fina'])
    expect(wordLetters('ا').map((x) => x.key)).toEqual(['627:isol'])
  })
  it('picks words that contain the letters still missing', () => {
    const words = pickWords(new Set(['628:init', '628:medi']), 8)
    expect(words.length).toBeGreaterThan(0)
    const keys = new Set(words.flatMap((w) => wordLetters(w).map((x) => x.key)))
    expect(keys.has('628:init')).toBe(true)
  })
})

describe('outline helpers', () => {
  it('writes no table when there is nothing to substitute', () => {
    expect(buildGsub({ singles: [], alts: [], chain: [] })).toBeNull()
  })
  it('smoothing keeps a closed outline', () => {
    const sq = [
      { type: 'M', x: 0, y: -20 }, { type: 'L', x: 100, y: -20 }, { type: 'L', x: 100, y: 60 }, { type: 'L', x: 200, y: 60 }, { type: 'L', x: 200, y: -20 }, { type: 'L', x: 300, y: -20 }, { type: 'L', x: 300, y: 20 }, { type: 'L', x: 0, y: 20 }, { type: 'Z' },
    ] as any
    const out = smoothJoinZones(sq, 300, true, true)
    expect(out[0].type).toBe('M')
    expect(out[out.length - 1].type).toBe('Z')
    expect(out.length).toBeGreaterThan(sq.length) // corners near the joins were rounded into more points
  })
})

describe('symbols', () => {
  const ascii = [...'!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~0123456789']
  const marks = [...'«»“”‘’–—…•©®™°±×÷€£¥§¶']
  it.each(['fa', 'ar', 'en', 'ru'] as const)('%s has every ASCII punctuation mark and digit, and the common typographic ones', (id) => {
    const codes = new Set(getLang(id).slots.map((s) => s.code))
    const missing = [...ascii, ...marks].filter((c) => !codes.has(c.codePointAt(0)!))
    expect(missing).toEqual([])
  })
  it('every symbol is reachable on a keyboard page', () => {
    for (const id of ['fa', 'ar', 'en', 'ru'] as const) {
      const l = getLang(id)
      const onKeys = new Set(l.layers.flatMap((p) => p.rows.flat()).filter((c) => typeof c === 'number'))
      const slotCodes = l.slots.filter((s) => s.form === 'single').map((s) => s.code).filter((c) => c !== 0xfefb && c !== 0xfefc)
      expect(slotCodes.filter((c) => !onKeys.has(c))).toEqual([])
    }
  })
  it('English has the accented letters of the main European languages', () => {
    const codes = new Set(getLang('en').slots.map((s) => s.code))
    for (const c of 'éèêëáàâäãåçñóòôöõøúùûüíìîïýÿßæœÉÀÇÑÖÜ') expect(codes.has(c.codePointAt(0)!)).toBe(true)
  })
  it('a symbol typed in a joined script is found in the keyboard', () => {
    const fa = getLang('fa')
    expect(fa.keyAt('سلام!', 4)).toBe('x:21')
    expect(fa.keyAt('(a)', 0)).toBe('x:28')
  })
})

describe('numbers', () => {
  it.each(['fa', 'ar', 'en', 'ru'] as const)('%s shows each digit on one keyboard page only', (id) => {
    const l = getLang(id)
    const count = (code: number) => l.layers.filter((p) => p.rows.flat().includes(code)).length
    for (const d of '0123456789') expect(count(d.codePointAt(0)!)).toBe(1)
    expect(l.layers.some((p) => p.name === '123')).toBe(true)
  })
  it('Farsi and Arabic also have their own digits on that page', () => {
    for (const [id, first] of [['fa', 0x06f1], ['ar', 0x0661]] as const) {
      const l = getLang(id)
      expect(l.layers.filter((p) => p.rows.flat().includes(first))).toHaveLength(1)
    }
  })
})
