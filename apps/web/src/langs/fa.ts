// Farsi language pack. Each letter lists its Unicode presentation-form code points
// in the order: isolated, final, initial, medial. Letters that do not join to the
// following letter (ا د ذ ر ز ژ و ء آ) only have isolated + final.

export type FormName = 'isol' | 'fina' | 'init' | 'medi'

export interface LetterDef {
  base: number // base Unicode code point (what the user types)
  forms: number[] // presentation forms [isol, fina, (init, medi)]
}

export interface LangPack {
  id: string
  name: string
  rtl: boolean
  letters: LetterDef[]
  sample: string
  extras?: { code: number; label: string; onLine?: boolean; mark?: 'above' | 'below' }[] // single-shape glyphs (digits, punctuation ...)
  tall?: Set<number>
  hanging?: Set<number>
  rightOnly?: Set<number> // letters that never join the next letter
  alias?: Record<number, number> // typed code point -> letter used
  digits?: [number, number] // code point range of digits (size class)
}

const L = (base: number, ...forms: number[]): LetterDef => ({ base, forms })

export const fa: LangPack = {
  id: 'fa',
  name: 'فارسی (Farsi)',
  rtl: true,
  sample: 'سلام دنیا، این دست‌خط من است. گچ‌پژ ۱۲۳',
  letters: [
    L(0x0621, 0xfe80),
    L(0x0622, 0xfe81, 0xfe82),
    L(0x0627, 0xfe8d, 0xfe8e),
    L(0x0628, 0xfe8f, 0xfe90, 0xfe91, 0xfe92),
    L(0x067e, 0xfb56, 0xfb57, 0xfb58, 0xfb59),
    L(0x062a, 0xfe95, 0xfe96, 0xfe97, 0xfe98),
    L(0x062b, 0xfe99, 0xfe9a, 0xfe9b, 0xfe9c),
    L(0x062c, 0xfe9d, 0xfe9e, 0xfe9f, 0xfea0),
    L(0x0686, 0xfb7a, 0xfb7b, 0xfb7c, 0xfb7d),
    L(0x062d, 0xfea1, 0xfea2, 0xfea3, 0xfea4),
    L(0x062e, 0xfea5, 0xfea6, 0xfea7, 0xfea8),
    L(0x062f, 0xfea9, 0xfeaa),
    L(0x0630, 0xfeab, 0xfeac),
    L(0x0631, 0xfead, 0xfeae),
    L(0x0632, 0xfeaf, 0xfeb0),
    L(0x0698, 0xfb8a, 0xfb8b),
    L(0x0633, 0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4),
    L(0x0634, 0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8),
    L(0x0635, 0xfeb9, 0xfeba, 0xfebb, 0xfebc),
    L(0x0636, 0xfebd, 0xfebe, 0xfebf, 0xfec0),
    L(0x0637, 0xfec1, 0xfec2, 0xfec3, 0xfec4),
    L(0x0638, 0xfec5, 0xfec6, 0xfec7, 0xfec8),
    L(0x0639, 0xfec9, 0xfeca, 0xfecb, 0xfecc),
    L(0x063a, 0xfecd, 0xfece, 0xfecf, 0xfed0),
    L(0x0641, 0xfed1, 0xfed2, 0xfed3, 0xfed4),
    L(0x0642, 0xfed5, 0xfed6, 0xfed7, 0xfed8),
    L(0x06a9, 0xfb8e, 0xfb8f, 0xfb90, 0xfb91),
    L(0x06af, 0xfb92, 0xfb93, 0xfb94, 0xfb95),
    L(0x0644, 0xfedd, 0xfede, 0xfedf, 0xfee0),
    L(0x0645, 0xfee1, 0xfee2, 0xfee3, 0xfee4),
    L(0x0646, 0xfee5, 0xfee6, 0xfee7, 0xfee8),
    L(0x0648, 0xfeed, 0xfeee),
    L(0x0647, 0xfee9, 0xfeea, 0xfeeb, 0xfeec),
    L(0x06cc, 0xfbfc, 0xfbfd, 0xfbfe, 0xfbff),
  ],
}

// Standalone glyphs with a single shape (digits, punctuation, lam-alef ligature).
// Every punctuation mark and symbol people type. They keep the place where they were drawn against the writing line (onLine),
// so quotes float high, commas hang low and so on.
const ASCII_SYMBOLS = '!"#$%&\'()*+,-/:;<=>?@[\\]^_`{|}~'
const TYPOGRAPHIC = '«»‹›“”‘’„–—…•·†‡§¶©®™°±×÷€£¥¢№¿¡‰²³½¼¾µ'
const RTL_MARKS = '؛٪٫٬'
export const symbolExtras: { code: number; label: string; onLine: boolean }[] = [...ASCII_SYMBOLS, ...TYPOGRAPHIC, ...RTL_MARKS].map((c) => ({ code: c.codePointAt(0)!, label: c, onLine: true }))
// Vowel marks and other signs that sit on a letter: drawn once, the font puts them above or below any letter.
const ABOVE = [0x064b, 0x064c, 0x064e, 0x064f, 0x0651, 0x0652, 0x0653, 0x0654, 0x0670]
const BELOW = [0x064d, 0x0650, 0x0655]
export const markExtras: { code: number; label: string; onLine: boolean; mark: 'above' | 'below' }[] = [
  ...ABOVE.map((code) => ({ code, label: '\u25cc' + String.fromCodePoint(code), onLine: true, mark: 'above' as const })),
  ...BELOW.map((code) => ({ code, label: '\u25cc' + String.fromCodePoint(code), onLine: true, mark: 'below' as const })),
]
export const faExtras: { code: number; label: string; onLine?: boolean; mark?: 'above' | 'below' }[] = [
  ...Array.from({ length: 10 }, (_, i) => ({ code: 0x06f0 + i, label: String(i) })),
  { code: 0x060c, label: '،' },
  { code: 0x061f, label: '؟' },
  { code: 0x002e, label: '.' },
  { code: 0xfefb, label: 'لا (isolated)' },
  { code: 0xfefc, label: 'لا (final)' },
  ...symbolExtras,
  ...markExtras,
]

export const formNames: FormName[] = ['isol', 'fina', 'init', 'medi']

export interface GlyphSlot {
  key: string // unique id, e.g. "0628:init"
  code: number // presentation-form code point that will hold the glyph
  base: number
  form: FormName | 'single'
  label: string // text to show as a guide
  joinsRight: boolean // connects to the previous (right-hand) letter
  joinsLeft: boolean // connects to the next (left-hand) letter
  // How a non-joining glyph is put on the common line: 'bottom' = bottom of the letter body sits
  // on the baseline; 'top' = letter hangs from the x-height (bowls/descenders: ج ر و ن ...).
  anchor: 'bottom' | 'top'
  // Size class used to make letters look evenly scaled: tall (ا ل ک ...), hanging, digit or normal.
  cls: 'tall' | 'hang' | 'digit' | 'normal'
  // The letter is placed exactly where it was drawn against the writing line (no joining, descenders and
  // capitals keep their place): Latin, Cyrillic and custom keyboards.
  onLine?: boolean
  // a sign that sits on top of (or under) the letter before it: the font places it, it has no width of its own
  mark?: 'above' | 'below'
  // another version of the same letter form (picked by neighbours or by the alternates feature)
  variantOf?: string
  variant?: number
}

// Letters that rise well above the x-height.
const tall = new Set([0x0627, 0x0622, 0x0644, 0x06a9, 0x06af, 0x0637, 0x0638])

// Letters whose isolated form hangs below the baseline.
const hanging = new Set([
  0x062c, 0x0686, 0x062d, 0x062e, 0x0639, 0x063a, 0x0631, 0x0632, 0x0698, 0x0648, 0x0642,
  0x0646, 0x06cc, 0x0633, 0x0634, 0x0635, 0x0636, 0x0645, 0x0641, 0x060c,
])

export function slotsFor(pack: LangPack): GlyphSlot[] {
  const slots: GlyphSlot[] = []
  const T = pack.tall ?? tall, H = pack.hanging ?? hanging
  const [d0, d1] = pack.digits ?? [0x06f0, 0x06f9]
  for (const l of pack.letters) {
    l.forms.forEach((code, i) => {
      const form = formNames[i]
      slots.push({
        key: `${l.base.toString(16)}:${form}`,
        code,
        base: l.base,
        form,
        label: String.fromCodePoint(code),
        joinsRight: form === 'fina' || form === 'medi',
        joinsLeft: form === 'init' || form === 'medi',
        anchor: H.has(l.base) ? 'top' : 'bottom',
        cls: T.has(l.base) ? 'tall' : H.has(l.base) ? 'hang' : 'normal',
      })
    })
  }
  for (const e of pack.extras ?? faExtras) {
    slots.push({
      key: `x:${e.code.toString(16)}`,
      code: e.code,
      base: e.code,
      form: 'single',
      label: e.label,
      joinsRight: e.code === 0xfefc,
      joinsLeft: false,
      anchor: H.has(e.code) ? 'top' : 'bottom',
      cls: (e.code >= d0 && e.code <= d1) || (e.code >= 0x30 && e.code <= 0x39) ? 'digit' : 'normal',
      ...(e.onLine ? { onLine: true } : {}),
      ...(e.mark ? { mark: e.mark } : {}),
    })
  }
  return slots
}

// ---- Which glyph slot a typed character uses, from its neighbours (used to click a letter in the preview to edit it).
const rightOnly = new Set([0x0627, 0x0622, 0x062f, 0x0630, 0x0631, 0x0632, 0x0698, 0x0648])
const letterBases = new Set(fa.letters.map((l) => l.base))
const isDual = (c: number) => letterBases.has(c) && !rightOnly.has(c) && c !== 0x0621 // joins both sides
const joinsPrev = (c: number) => letterBases.has(c) && c !== 0x0621 // can connect to the letter before it

/** Slot key for the character at `i` of `text`, or null if it has no drawn glyph. */
export function slotKeyAt(text: string, i: number): string | null {
  const c = text.codePointAt(i)
  if (c === undefined) return null
  const alias: Record<number, number> = { 0x064a: 0x06cc, 0x0649: 0x06cc, 0x0643: 0x06a9 } // Arabic ي ى ك -> ی ک
  const base = alias[c] ?? c
  if (!letterBases.has(base)) {
    const digit = base >= 0x0660 && base <= 0x0669 ? base + 0x90 : base // ٠-٩ -> ۰-۹
    return faExtras.some((e) => e.code === digit) ? `x:${digit.toString(16)}` : null
  }
  const at = (k: number) => (k >= 0 && k < text.length ? (alias[text.codePointAt(k)!] ?? text.codePointAt(k)!) : 0)
  const prev = isDual(at(i - 1))
  const next = isDual(base) && joinsPrev(at(i + 1))
  const l = fa.letters.find((x) => x.base === base)!
  const form = l.forms.length === 2 ? (prev ? 'fina' : 'isol') : prev && next ? 'medi' : prev ? 'fina' : next ? 'init' : 'isol'
  return `${base.toString(16)}:${form}`
}

// ---- Keyboard layout (Persian standard) used to pick which letter to draw.
export const keyboardRows: (number | 'lam-alef')[][] = [
  [0x0636, 0x0635, 0x062b, 0x0642, 0x0641, 0x063a, 0x0639, 0x0647, 0x062e, 0x062d, 0x062c, 0x0686],
  [0x0634, 0x0633, 0x06cc, 0x0628, 0x0644, 0x0627, 0x062a, 0x0646, 0x0645, 0x06a9, 0x06af],
  [0x0638, 0x0637, 0x0632, 0x0631, 0x0630, 0x062f, 0x067e, 0x0648, 0x0698],
  [0x0622, 0x0621, 'lam-alef'],
]

export const formInfo: Record<string, { name: string; hint: string }> = {
  isol: { name: 'Alone', hint: 'not joined' },
  init: { name: 'Start', hint: 'joins the next letter' },
  medi: { name: 'Middle', hint: 'joins both sides' },
  fina: { name: 'End', hint: 'joins the previous letter' },
  single: { name: 'Single', hint: '' },
}

/** The letters of one word, in reading order: which glyph slot each uses and which connected piece (sub-word) it is in. */
export function wordLetters(word: string): { key: string; sub: number }[] {
  const out: { key: string; sub: number }[] = []
  let sub = 0
  for (let i = 0; i < word.length; i++) {
    const key = slotKeyAt(word, i)
    if (!key) continue
    out.push({ key, sub })
    const c = word.codePointAt(i)!
    if (!isDual(c)) sub++ // this letter does not connect to the next one: a new piece starts
  }
  return out
}
