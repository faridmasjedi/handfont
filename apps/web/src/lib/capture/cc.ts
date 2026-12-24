export interface Comp {
  id: number
  n: number
  idx: number[]
  x1: number
  y1: number
  x2: number
  y2: number
}

/** 8-connected pieces of a 0/1 mask. */
export function components(mask: Uint8Array, w: number, h: number): Comp[] {
  const label = new Int32Array(w * h)
  const comps: Comp[] = []
  const stack: number[] = []
  for (let s0 = 0; s0 < mask.length; s0++) {
    if (!mask[s0] || label[s0]) continue
    const c: Comp = { id: comps.length + 1, n: 0, idx: [], x1: w, y1: h, x2: 0, y2: 0 }
    stack.push(s0)
    label[s0] = c.id
    while (stack.length) {
      const i = stack.pop()!
      c.idx.push(i)
      const x = i % w, y = (i - x) / w
      if (x < c.x1) c.x1 = x
      if (x > c.x2) c.x2 = x
      if (y < c.y1) c.y1 = y
      if (y > c.y2) c.y2 = y
      for (const j of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) {
        if (j >= 0 && j < mask.length && mask[j] && !label[j] && Math.abs((j % w) - x) <= 1) {
          label[j] = c.id
          stack.push(j)
        }
      }
    }
    c.n = c.idx.length
    comps.push(c)
  }
  return comps
}
