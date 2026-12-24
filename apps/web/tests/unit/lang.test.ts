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
