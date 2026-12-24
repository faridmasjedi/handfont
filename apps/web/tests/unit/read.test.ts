import { describe, expect, it } from 'vitest'
import { gapThreshold, segmentLines } from '../../src/lib/read/segment'
import { buildCandidates, statusOf } from '../../src/lib/read/match'

function picture(boxes: [number, number, number, number][], w = 400, h = 200) {
  const ink = new Uint8Array(w * h)
  for (const [x, y, bw, bh] of boxes) for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) ink[j * w + i] = 1
  return { ink, w, h }
}

describe('segmentLines', () => {
  it('finds lines and orders the pieces right to left', () => {
    const { ink, w, h } = picture([[300, 20, 30, 30], [220, 20, 30, 30], [100, 20, 30, 30], [300, 120, 30, 30], [200, 120, 30, 30]])
    const s = segmentLines(ink, w, h, true)
    expect(s.lines).toHaveLength(2)
    expect(s.lines[0].pieces.map((p) => p.x1)).toEqual([300, 220, 100])
    expect(s.lines[0].gaps).toEqual([51, 91])
  })
  it('keeps the dot of a letter with its line, even when it floats high above it', () => {
    // two lines of three pieces; one letter of the first has a dot 40 pixels above its body
    const { ink, w, h } = picture([[100, 80, 40, 30], [200, 80, 40, 30], [300, 80, 40, 30], [115, 36, 6, 6], [100, 160, 40, 30], [200, 160, 40, 30], [300, 160, 40, 30]], 400, 220)
    const s = segmentLines(ink, w, h, true)
    expect(s.lines).toHaveLength(2)
    expect(s.lines[0].pieces).toHaveLength(3)
    expect(s.lines[0].pieces[2].y1).toBe(36) // the dot is part of the piece
  })
})

describe('gapThreshold', () => {
  it('sits between small gaps and big ones', () => {
    const t = gapThreshold([3, 4, 5, 4, 6, 30, 34, 31, 29], 10)
    expect(t).toBeGreaterThan(6)
    expect(t).toBeLessThan(29)
  })
  it('uses the fallback when all gaps are alike', () => {
    expect(gapThreshold([10, 11, 12, 10, 11], 7)).toBe(7)
  })
})

describe('candidates', () => {
  it('has the words, marks, numbers and half-space forms', () => {
    const c = buildCandidates(['من', 'می‌کنم'.replace('\u200c', ''), 'کتاب', 'این', 'را', 'نمیدانم', 'خانه'])
    expect(c).toEqual(expect.arrayContaining(['من', 'کتاب', '،', '۱۲۳', '۱۳۹۹', 'من.', 'می\u200cکنم', 'نمی\u200cدانم', 'کتاب\u200cها']))
    expect(new Set(c).size).toBe(c.length)
  })
})

describe('statusOf', () => {
  const r = (score: number, margin: number) => ({ text: 'x', score, margin, alts: [] })
  it('green only when the match is close and clearly the best', () => {
    expect(statusOf(r(0.9, 0.2))).toBe('sure')
    expect(statusOf(r(0.9, 0.005))).toBe('maybe') // another word looks almost the same
    expect(statusOf(r(0.65, 0.3))).toBe('maybe')
    expect(statusOf(r(0.3, 0.1))).toBe('unknown')
  })
})
