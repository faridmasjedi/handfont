// Languages: each one is data (its letters, forms, keyboard, sample). Joined scripts (Persian, Arabic) have
// letter forms; the others (English, Russian, your own keyboard) have one shape per character.
import { fa, faExtras, symbolExtras, markExtras, keyboardRows, slotsFor, slotKeyAt as faKeyAt, formNames, type GlyphSlot, type LangPack, type LetterDef } from './fa'

export type KeyRows = (number | 'lam-alef')[][]
export interface Layer { name: string; rows: KeyRows; ltr?: boolean } // ltr: symbols pages read left to right even in a right-to-left language
export interface Lang {
  id: string
  name: string
  rtl: boolean
  sample: string
  joins: boolean // letters change shape and connect (Persian, Arabic)
  capture: boolean // the "Write a page" photo feature exists for it
  grid?: boolean // ... and it works on a sheet of single characters (scripts whose letters do not join)
  slots: GlyphSlot[]
  layers: Layer[]
  keyAt: (text: string, i: number) => string | null
}

const L = (base: number, ...forms: number[]): LetterDef => ({ base, forms })
const cps = (s: string) => [...s].map((c) => c.codePointAt(0)!)

// ---------- joined scripts ----------
function joinKeyAt(pack: LangPack, extras: { code: number }[], alias: Record<number, number> = {}) {
  const byBase = new Map(pack.letters.map((l) => [l.base, l]))
  const dual = (c: number) => (byBase.get(c)?.forms.length ?? 0) === 4
  const joinsPrev = (c: number) => (byBase.get(c)?.forms.length ?? 0) >= 2
  return (text: string, i: number): string | null => {
    const c = text.codePointAt(i)
    if (c === undefined) return null
    const base = alias[c] ?? c
    const l = byBase.get(base)
    if (!l) return extras.some((e) => e.code === base) ? `x:${base.toString(16)}` : null
    const at = (k: number) => (k >= 0 && k < text.length ? (alias[text.codePointAt(k)!] ?? text.codePointAt(k)!) : 0)
    const prev = dual(at(i - 1))
    const next = dual(base) && joinsPrev(at(i + 1))
    const form = l.forms.length === 1 ? 'isol' : l.forms.length === 2 ? (prev ? 'fina' : 'isol') : prev && next ? 'medi' : prev ? 'fina' : next ? 'init' : 'isol'
    return `${base.toString(16)}:${form}`
  }
}

// Keyboard pages with every symbol, shared by the joined scripts (and used as the base of the others)
const chars = (s: string) => [...s.replace(/ /g, '')].map((c) => c.codePointAt(0)!)
const SYMBOL_PAGES: { name: string; rows: string[] }[] = [
  { name: '! ? @', rows: ['. ، ؛ ؟ !', '" # $ % & \' ( )', '* + , - / : ; < = >', '? @ [ \\ ] ^ _ ` { |', '} ~ « » ‹ › “ ” ‘ ’'] },
  { name: '© € ¶', rows: ['„ – — … • · † ‡ § ¶', '© ® ™ ° ± × ÷ € £ ¥', '¢ № ¿ ¡ ‰ ² ³ ½ ¼ ¾ µ', '٪ ٫ ٬'] },
]
// Numbers live on one page of their own (not on the letters page and not among the symbols)
const numbersLayer = (...rows: string[]): Layer => ({ name: '123', rows: rows.map(chars), ltr: true })
const marksLayer: Layer = { name: 'Marks', rows: [[0x064e, 0x064f, 0x0650, 0x064b, 0x064c, 0x064d], [0x0651, 0x0652, 0x0653, 0x0654, 0x0655, 0x0670]], ltr: true }
const symbolLayers: Layer[] = SYMBOL_PAGES.map((p) => ({ name: p.name, rows: p.rows.map(chars), ltr: true }))

const persian: Lang = {
  id: 'fa', name: 'فارسی (Farsi)', rtl: true, sample: fa.sample, joins: true, capture: true,
  slots: slotsFor(fa), layers: [{ name: 'فارسی', rows: keyboardRows }, numbersLayer('۱۲۳۴۵۶۷۸۹۰'), marksLayer, ...symbolLayers], keyAt: faKeyAt,
}

const arPack: LangPack = {
  id: 'ar', name: 'العربية (Arabic)', rtl: true, sample: 'السلام عليكم، هذا خط يدي. ١٢٣',
  letters: [
    L(0x0621, 0xfe80), L(0x0622, 0xfe81, 0xfe82), L(0x0623, 0xfe83, 0xfe84), L(0x0624, 0xfe85, 0xfe86), L(0x0625, 0xfe87, 0xfe88),
    L(0x0626, 0xfe89, 0xfe8a, 0xfe8b, 0xfe8c), L(0x0627, 0xfe8d, 0xfe8e), L(0x0628, 0xfe8f, 0xfe90, 0xfe91, 0xfe92), L(0x0629, 0xfe93, 0xfe94),
    L(0x062a, 0xfe95, 0xfe96, 0xfe97, 0xfe98), L(0x062b, 0xfe99, 0xfe9a, 0xfe9b, 0xfe9c), L(0x062c, 0xfe9d, 0xfe9e, 0xfe9f, 0xfea0),
    L(0x062d, 0xfea1, 0xfea2, 0xfea3, 0xfea4), L(0x062e, 0xfea5, 0xfea6, 0xfea7, 0xfea8), L(0x062f, 0xfea9, 0xfeaa), L(0x0630, 0xfeab, 0xfeac),
    L(0x0631, 0xfead, 0xfeae), L(0x0632, 0xfeaf, 0xfeb0), L(0x0633, 0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4), L(0x0634, 0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8),
    L(0x0635, 0xfeb9, 0xfeba, 0xfebb, 0xfebc), L(0x0636, 0xfebd, 0xfebe, 0xfebf, 0xfec0), L(0x0637, 0xfec1, 0xfec2, 0xfec3, 0xfec4),
    L(0x0638, 0xfec5, 0xfec6, 0xfec7, 0xfec8), L(0x0639, 0xfec9, 0xfeca, 0xfecb, 0xfecc), L(0x063a, 0xfecd, 0xfece, 0xfecf, 0xfed0),
    L(0x0641, 0xfed1, 0xfed2, 0xfed3, 0xfed4), L(0x0642, 0xfed5, 0xfed6, 0xfed7, 0xfed8), L(0x0643, 0xfed9, 0xfeda, 0xfedb, 0xfedc),
    L(0x0644, 0xfedd, 0xfede, 0xfedf, 0xfee0), L(0x0645, 0xfee1, 0xfee2, 0xfee3, 0xfee4), L(0x0646, 0xfee5, 0xfee6, 0xfee7, 0xfee8),
    L(0x0647, 0xfee9, 0xfeea, 0xfeeb, 0xfeec), L(0x0648, 0xfeed, 0xfeee), L(0x0649, 0xfeef, 0xfef0), L(0x064a, 0xfef1, 0xfef2, 0xfef3, 0xfef4),
  ],
  extras: [
    ...Array.from({ length: 10 }, (_, i) => ({ code: 0x0660 + i, label: String(i) })),
    { code: 0x060c, label: '،' }, { code: 0x061f, label: '؟' }, { code: 0x002e, label: '.' },
    { code: 0xfefb, label: 'لا (isolated)' }, { code: 0xfefc, label: 'لا (final)' },
    ...symbolExtras,
    ...markExtras,
  ],
  tall: new Set([0x0627, 0x0622, 0x0623, 0x0625, 0x0644, 0x0643, 0x0637, 0x0638]),
  hanging: new Set([0x062c, 0x062d, 0x062e, 0x0639, 0x063a, 0x0631, 0x0632, 0x0648, 0x0624, 0x0642, 0x0646, 0x064a, 0x0649, 0x0633, 0x0634, 0x0635, 0x0636, 0x0645, 0x0641, 0x060c]),
  digits: [0x0660, 0x0669],
}
const arRows: KeyRows = [
  [0x0636, 0x0635, 0x062b, 0x0642, 0x0641, 0x063a, 0x0639, 0x0647, 0x062e, 0x062d, 0x062c, 0x062f],
  [0x0634, 0x0633, 0x064a, 0x0628, 0x0644, 0x0627, 0x062a, 0x0646, 0x0645, 0x0643, 0x0637, 0x0630],
  [0x0626, 0x0621, 0x0624, 0x0631, 0x0649, 0x0629, 0x0648, 0x0632, 0x0638, 0x0623, 0x0625, 0x0622],
  ['lam-alef'],
]
const arabic: Lang = {
  id: 'ar', name: arPack.name, rtl: true, sample: arPack.sample, joins: true, capture: false,
  slots: slotsFor(arPack), layers: [{ name: 'العربية', rows: arRows }, numbersLayer('١٢٣٤٥٦٧٨٩٠'), marksLayer, ...symbolLayers], keyAt: joinKeyAt(arPack, arPack.extras!),
}

// ---------- one shape per character ----------
const ASC = new Set(cps('bdfhklt'))
const DESC = new Set(cps('gjpqy'))
const DIGIT = (c: number) => c >= 0x30 && c <= 0x39
export function simpleSlots(chars: number[]): GlyphSlot[] {
  const seen = new Set<number>()
  const out: GlyphSlot[] = []
  for (const c of chars) {
    if (seen.has(c)) continue
    seen.add(c)
    const ch = String.fromCodePoint(c)
    const upper = ch !== ch.toLowerCase() && ch === ch.toUpperCase()
    out.push({
      key: `x:${c.toString(16)}`, code: c, base: c, form: 'single', label: ch,
      joinsLeft: false, joinsRight: false, anchor: 'bottom', onLine: true,
      cls: DIGIT(c) ? 'digit' : upper || ASC.has(c) ? 'tall' : DESC.has(c) ? 'hang' : 'normal',
    })
  }
  return out
}
function simpleKeyAt(slots: GlyphSlot[]) {
  const set = new Set(slots.map((s) => s.code))
  return (text: string, i: number) => {
    const c = text.codePointAt(i)
    return c !== undefined && set.has(c) ? `x:${c.toString(16)}` : null
  }
}
function simpleLang(id: string, name: string, rtl: boolean, sample: string, layers: { name: string; rows: string[] }[]): Lang {
  const ls: Layer[] = layers.map((l) => ({ name: l.name, rows: l.rows.map((r) => cps(r.replace(/ /g, ''))) }))
  const slots = simpleSlots(ls.flatMap((l) => l.rows.flat() as number[]))
  return { id, name, rtl, sample, joins: false, capture: true, grid: true, slots, layers: ls, keyAt: simpleKeyAt(slots) }
}

const english = simpleLang('en', 'English', false, 'Hello world, this is my handwriting. 0123 Quick brown fox!', [
  { name: 'abc', rows: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'] },
  { name: '123', rows: ['1234567890'] },
  { name: 'ABC', rows: ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'] },
  { name: '. , ! ?', rows: ['. , ! ? \' " - : ;', '( ) [ ] { } / \\ |', '@ # & % $ * + = _ ~ < >', '^ ` « » ‹ › “ ” ‘ ’ „'] },
  { name: '© € ¶', rows: ['– — … • · † ‡ § ¶ °', '© ® ™ ± × ÷ € £ ¥ ¢', '¿ ¡ ‰ № ² ³ ½ ¼ ¾ µ'] },
  { name: 'é ü ñ', rows: ['à á â ã ä å æ ç è é', 'ê ë ì í î ï ñ ò ó ô', 'õ ö ø œ ù ú û ü ý ÿ ß'] },
  { name: 'É Ü Ñ', rows: ['À Á Â Ã Ä Å Æ Ç È É', 'Ê Ë Ì Í Î Ï Ñ Ò Ó Ô', 'Õ Ö Ø Œ Ù Ú Û Ü Ý Ÿ'] },
])
const russian = simpleLang('ru', 'Русский (Russian)', false, 'Привет, мир! Это мой почерк. 0123', [
  { name: 'абв', rows: ['йцукенгшщзхъ', 'фывапролджэё', 'ячсмитьбю'] },
  { name: '123', rows: ['1234567890'] },
  { name: 'АБВ', rows: ['ЙЦУКЕНГШЩЗХЪ', 'ФЫВАПРОЛДЖЭЁ', 'ЯЧСМИТЬБЮ'] },
  { name: '. , ! ?', rows: ['. , ! ? \' " - : ;', '( ) [ ] { } / \\ |', '@ # & % $ * + = _ ~ < >', '^ ` « » „ “ ” ‘ ’ №'] },
  { name: '© € ¶', rows: ['– — … • · † ‡ § ¶ °', '© ® ™ ± × ÷ € £ ¥ ¢', '¿ ¡ ‰ ² ³ ½ ¼ ¾ µ'] },
])

// ---------- your own keyboard ----------
export interface CustomCfg { name: string; rtl: boolean; font?: string; keys: Record<string, { n?: string; s?: string }> }
export const PHYSICAL = ['1234567890-=', 'qwertyuiop[]', "asdfghjkl;'", 'zxcvbnm,./']
export const emptyCustom = (): CustomCfg => ({ name: 'My language', rtl: false, keys: {} })
export function customLang(cfg: CustomCfg): Lang {
  const layer = (k: 'n' | 's') => PHYSICAL.map((row) => [...row].map((ch) => cfg.keys[ch]?.[k]).filter(Boolean).map((c) => c!.codePointAt(0)!)).filter((r) => r.length)
  const rows: Layer[] = [{ name: 'normal', rows: layer('n') }, { name: 'shift', rows: layer('s') }].filter((l) => l.rows.length)
  const slots = simpleSlots(rows.flatMap((l) => l.rows.flat() as number[]))
  return { id: 'custom', name: cfg.name || 'My language', rtl: cfg.rtl, sample: slots.slice(0, 24).map((s) => s.label).join(''), joins: false, capture: slots.length > 0, grid: true, slots, layers: rows.length ? rows : [{ name: 'normal', rows: [] }], keyAt: simpleKeyAt(slots) }
}
export const loadCustom = (): CustomCfg => {
  try { return { ...emptyCustom(), ...JSON.parse(localStorage.getItem('handfont:custom') ?? '{}') } } catch { return emptyCustom() }
}

export const LANGS = ['fa', 'ar', 'en', 'ru', 'custom'] as const
export const langNames: Record<string, string> = { fa: 'فارسی Farsi', ar: 'العربية Arabic', en: 'English', ru: 'Русский Russian', custom: '⌨ My own keyboard' }
export function getLang(id: string): Lang {
  return id === 'ar' ? arabic : id === 'en' ? english : id === 'ru' ? russian : id === 'custom' ? customLang(loadCustom()) : persian
}
export const currentLangId = () => localStorage.getItem('handfont:lang') ?? 'fa'
void faExtras; void formNames
