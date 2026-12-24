import { describe, expect, it } from 'vitest'
import { groupRow } from '../../src/lib/capture/grid'

// A tiny "photo" of a row: each character is a list of filled rectangles [x, y, w, h]
function row(chars: number[][][], w = 400, h = 60) {
  const ink = new Uint8Array(w * h)
  for (const parts of chars) for (const [x, y, rw, rh] of parts) for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) ink[j * w + i] = 1
  return { ink, w, h }
}

describe('groupRow', () => {
  it('finds one group for each separate character', () => {
    const { ink, w, h } = row([[[10, 20, 8, 30]], [[60, 20, 20, 30]], [[120, 10, 6, 40]], [[180, 20, 25, 30]]])
    const r = groupRow(ink, w, h, 4)
    expect(r.exact).toBe(true)
    expect(r.groups.map((g) => g.x1)).toEqual([10, 60, 120, 180])
  })
  it('keeps the dot of an i, the bars of = and the parts of a colon with their character', () => {
    const i = [[20, 25, 8, 25], [21, 8, 6, 6]] // stem and dot above it
    const eq = [[80, 20, 30, 5], [80, 35, 30, 5]] // two bars
    const colon = [[150, 15, 8, 8], [150, 40, 8, 8]]
    const r = groupRow(...(Object.values(row([i, eq, colon])) as [Uint8Array, number, number]), 3)
    expect(r.exact).toBe(true)
    expect(r.groups).toHaveLength(3)
  })
  it('joins the closest neighbours when a character is written in two pieces', () => {
    const quote = [[60, 10, 5, 15], [75, 10, 5, 15]] // two ticks side by side
    const { ink, w, h } = row([[[10, 20, 20, 30]], quote, [[200, 20, 20, 30]]])
    const r = groupRow(ink, w, h, 3)
    expect(r.groups).toHaveLength(3)
    expect(r.exact).toBe(false) // it had to guess
  })
  it('splits two characters that touch', () => {
    const { ink, w, h } = row([[[10, 20, 20, 30], [30, 38, 4, 4], [34, 20, 20, 30]]]) // two blobs joined by a thin bridge
    const r = groupRow(ink, w, h, 2)
    expect(r.groups).toHaveLength(2)
  })
})
