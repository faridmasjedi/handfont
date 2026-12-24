import { existsSync, readFileSync } from 'node:fs'
import opentype from 'opentype.js'
import { describe, expect, it } from 'vitest'
import { fontLetters, patchMacCmap } from '../../src/lib/systemFont'
import { getLang } from '../../src/langs'

const zapf = '/System/Library/Fonts/ZapfDingbats.ttf'
describe('old Mac symbol fonts', () => {
  it.skipIf(!existsSync(zapf))('Zapf Dingbats can be read once its character table is patched, and fills the keyboard', () => {
    const b = readFileSync(zapf)
    const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
    expect(() => opentype.parse(buf)).toThrow() // the plain reader gives up
    const font = opentype.parse(patchMacCmap(buf))
    const r = fontLetters(font, getLang('en').slots)
    expect(Object.keys(r.out).length).toBeGreaterThan(0) // it has its own character table; letters it lacks are borrowed from other fonts
  })
  it.skipIf(!existsSync('/System/Library/Fonts/Supplemental/Webdings.ttf'))('symbol fonts such as Webdings give their pictures to the keys', () => {
    const b = readFileSync('/System/Library/Fonts/Supplemental/Webdings.ttf')
    const font = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)
    const r = fontLetters(font, getLang('en').slots)
    expect(Object.keys(r.out).length).toBeGreaterThan(100) // before: none, the pictures sit at U+F020 and up
    expect(r.out['x:61']).toBeTruthy()
  })
  it('leaves an ordinary font untouched', () => {
    const f = new opentype.Font({ familyName: 'T', styleName: 'R', unitsPerEm: 1000, ascender: 800, descender: -200, glyphs: [new opentype.Glyph({ name: '.notdef', advanceWidth: 500, path: new opentype.Path() }), new opentype.Glyph({ name: 'A', unicode: 65, advanceWidth: 600, path: new opentype.Path() })] })
    const ab = f.toArrayBuffer()
    expect(new Uint8Array(patchMacCmap(ab))).toEqual(new Uint8Array(ab))
  })
})
