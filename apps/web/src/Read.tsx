import { useEffect, useMemo, useRef, useState } from 'react'
import { photoToInk } from './lib/vectorize'
import { segmentLines, unionOf, type WordCut } from './lib/read/segment'
import { buildCandidates, statusOf, WordReader, type Status, type WordResult } from './lib/read/match'
import { listLocalFonts } from './lib/systemFont'

interface Props {
  langId: string
  rtl: boolean
  /** the person's own font is ready to draw with (changes when a letter changes) */
  fontKey?: string
  family: string
  /** letters drawn so far */
  drawn: number
}

interface Item { cut: WordCut; line: number; res: WordResult | null; text: string; status: Status; edited: boolean }
interface Loaded { url: string; w: number; h: number; ink: Uint8Array }

const DEFAULT_OUT: Record<string, string> = { fa: 'Geeza Pro, Tahoma, Arial' }
const FALLBACK_FONTS = ['Geeza Pro', 'Tahoma', 'Arial', 'Times New Roman', 'Helvetica', 'Baghdad', 'Damascus', 'Al Bayan']
const WORD_LIST: Record<string, string> = { fa: 'words/fa.txt' }
const EXAMPLE: Record<string, string[]> = { fa: ['من امروز به خانه رفتم', 'کتاب را خواندم و بعد', 'سلام دنیا، این دست‌خط من است.'] }
const learnedKey = (lang: string) => `handfont:read:words:${lang}`
const loadLearned = (lang: string): string[] => { try { return JSON.parse(localStorage.getItem(learnedKey(lang)) ?? '[]') } catch { return [] } }

function cropUrl(ink: Uint8Array, w: number, cut: WordCut): string {
  const bw = cut.x2 - cut.x1 + 1, bh = cut.y2 - cut.y1 + 1, m = 6
  const cv = document.createElement('canvas')
  cv.width = bw + 2 * m
  cv.height = bh + 2 * m
  const c = cv.getContext('2d')!
  const im = c.createImageData(cv.width, cv.height)
  im.data.fill(255)
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (ink[(cut.y1 + y) * w + cut.x1 + x]) { const o = ((y + m) * cv.width + x + m) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = 20 }
  }
  c.putImageData(im, 0, 0)
  return cv.toDataURL('image/png')
}

/** Read text from a picture that was set in the person's own font, and write it with an ordinary font. */
export function Read({ langId, rtl, fontKey, family, drawn }: Props) {
  const supported = !!WORD_LIST[langId]
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [sel, setSel] = useState<number | null>(null)
  const [outFont, setOutFont] = useState(DEFAULT_OUT[langId] ?? 'system-ui')
  const [fonts, setFonts] = useState<string[]>(FALLBACK_FONTS)
  const words = useRef<string[] | null>(null)
  const reader = useRef<{ key: string; r: WordReader } | null>(null)
  const run = useRef(0)
  const known = useRef<Set<string>>(new Set()) // the words of the list, to tell a new word from a known one
  const [learned, setLearned] = useState<string[]>(() => loadLearned(langId))
  const [note, setNote] = useState('')
  const [draft, setDraft] = useState('')

  const choose = async (file?: Blob | null) => {
    if (!file) return
    setError('')
    if (!drawn) return setError('Draw some letters first (or fill the keyboard from a font): I read the picture with your own font.')
    setBusy('Looking at the picture…')
    try {
      const ph = await photoToInk(file, { sensitivity: 0.8, maxSide: 2000, minAbs: 8, minRel: 0, dropEdge: false })
      if (!ph) throw new Error('I could not find any text in that picture. Use dark text on a light background.')
      setLoaded({ url: URL.createObjectURL(file), w: ph.w, h: ph.h, ink: ph.ink })
      await recognise(ph.ink, ph.w, ph.h)
    } catch (e) {
      setError(String((e as Error).message ?? e))
      setBusy('')
    }
  }

  const recognise = async (ink: Uint8Array, w: number, h: number) => {
    const id = ++run.current
    setSel(null)
    setItems([])
    if (!drawn) { setBusy(''); return setError('Draw some letters first (or fill the keyboard from a font): I read the picture with your own font.') }
    setBusy('Loading the word list…')
    if (!words.current) {
      const r = await fetch(import.meta.env.BASE_URL + WORD_LIST[langId])
      if (!r.ok) throw new Error('I could not load the word list.')
      words.current = (await r.text()).split('\n').filter(Boolean)
      known.current = new Set(words.current)
    }
    await document.fonts.load(`64px "${family}"`)
    if (!reader.current || reader.current.key !== fontKey) {
      const rd = new WordReader(family, buildCandidates(words.current))
      reader.current = { key: fontKey ?? '', r: rd }
      await rd.prepare((d, t) => setBusy(`Getting ready to compare with your font… ${Math.round((d / t) * 100)}%`), () => run.current !== id)
      if (run.current !== id) return
      for (const w of loadLearned(langId)) rd.learn(w) // the words this person taught me before
    }
    const rd = reader.current.r
    const seg = segmentLines(ink, w, h, rtl)
    const list: Item[] = []
    const spaceSeen: number[] = [] // the font size seen so far, from words that were read with confidence
    // the size of gap that separates words in this picture (gaps inside a word are smaller)
    for (let li = 0; li < seg.lines.length; li++) {
      const { pieces, gaps } = seg.lines[li]
      setBusy(`Reading line ${li + 1} of ${seg.lines.length}…`)
      await new Promise((r) => setTimeout(r, 0))
      // Which pieces make a word? Try the groups of neighbouring pieces and keep the split that reads best overall.
      const MAXP = 8
      const memo = new Map<string, WordResult>()
      const read = (i: number, j: number) => {
        const k = i + ',' + j
        let r = memo.get(k)
        if (!r) { r = rd.read(ink, w, unionOf(pieces.slice(i, j + 1)), j - i + 1); memo.set(k, r) }
        return r
      }
      const n = pieces.length
      // Cut the line into words. `space` is how wide an empty space looks in this picture (unknown on the first try).
      const cut = (space: number | null): [number, number][] => {
        // best[i,j]: the best value of splitting pieces 0..j so that the last word is pieces i..j
        const best = new Map<string, { v: number; prev: string | null }>()
        const key = (i: number, j: number) => i + ',' + j
        for (let j = 0; j < n; j++) {
          for (let i = Math.max(0, j - MAXP + 1); i <= j; i++) {
            const r = read(i, j)
            let own = (j - i + 1) * (r.score - 0.45)
            // a word does not contain a gap as wide as a space
            if (space) for (let q = i; q < j; q++) if (gaps[q] > space * 1.25) own -= 0.4
            if (i === 0) { best.set(key(i, j), { v: own, prev: null }); continue }
            let bv = -Infinity, bp: string | null = null
            for (let k = Math.max(0, i - MAXP); k < i; k++) {
              const pb = best.get(key(k, i - 1))
              if (!pb) continue
              // the gap between two words should look like a space in this font; a tiny gap means one word broken in two
              const g = gaps[i - 1]
              const need = space ? 0.75 * space : 0
              const hint = space ? (g >= need ? 0.15 : -1.1 * (1 - g / need)) : 0.03 * Math.min(3, g / Math.max(1, seg.unit))
              if (pb.v + hint > bv) { bv = pb.v + hint; bp = key(k, i - 1) }
            }
            if (bp) best.set(key(i, j), { v: bv + own, prev: bp })
          }
        }
        let endKey = ''
        let endV = -Infinity
        for (let i = Math.max(0, n - MAXP); i < n; i++) { const e = best.get(key(i, n - 1)); if (e && e.v > endV) { endV = e.v; endKey = key(i, n - 1) } }
        const out: [number, number][] = []
        for (let k: string | null = endKey; k; k = best.get(k)!.prev) { const [a, b] = k.split(',').map(Number); out.unshift([a, b]) }
        return out
      }
      if (run.current !== id) return
      let spans = cut(null)
      // the words that were read with confidence tell how big the font is in this picture, so how wide a space is; then cut again
      const scales = spans.map(([i, j]) => read(i, j)).filter((r) => r.score >= 0.85).map((r) => r.scale).sort((x, y) => x - y)
      if (scales.length >= 2) {
        spaceSeen.push(...scales)
        spans = cut(rd.spaceGap * (spaceSeen.sort((x, y) => x - y)[Math.floor(spaceSeen.length / 2)]))
      }
      for (const [i, j] of spans) {
        const res = read(i, j)
        list.push({ cut: unionOf(pieces.slice(i, j + 1)), line: li, res, text: res.text, status: statusOf(res), edited: false })
      }
      setItems([...list])
    }
    setItems([...list])
    setBusy('')
  }

  // a few lines in the person's own font, to try the tab with
  const example = async () => {
    if (!drawn) return setError('Draw some letters first (or fill the keyboard from a font): the example is written with your font.')
    await document.fonts.load(`64px "${family}"`)
    const lines = EXAMPLE[langId] ?? []
    const cv = document.createElement('canvas')
    cv.width = 1300
    cv.height = 150 * lines.length + 60
    const c = cv.getContext('2d')!
    c.fillStyle = '#fff'
    c.fillRect(0, 0, cv.width, cv.height)
    c.fillStyle = '#111'
    c.font = `64px "${family}"`
    c.direction = rtl ? 'rtl' : 'ltr'
    c.textAlign = rtl ? 'right' : 'left'
    lines.forEach((l, i) => c.fillText(l, rtl ? 1240 : 60, 110 + i * 150))
    const blob = await new Promise<Blob | null>((r) => cv.toBlob(r))
    await choose(blob)
  }

  // the person's font changed (a letter was edited): the reading is out of date
  const stale = reader.current && reader.current.key !== (fontKey ?? '') && items.length > 0

  // A correction teaches the reader: the word is remembered (in this browser), and every other word in the picture that looks the
  // same is corrected at once.
  const setText = (i: number, text: string) => {
    const t = text.trim()
    const fixed = items[i]
    let also = 0
    setItems((a) => a.map((it, k) => {
      if (k === i) return { ...it, text, edited: true, status: 'sure' }
      if (t && fixed && loaded && !it.edited && it.status !== 'sure' && WordReader.alike(loaded.ink, loaded.w, fixed.cut, it.cut) >= 0.88) { also++; return { ...it, text, edited: true, status: 'sure' } }
      return it
    }))
    if (t && !known.current.has(t) && !learned.includes(t) && /[\u0600-\u06ff]/.test(t)) {
      const next = [...learned, t]
      setLearned(next)
      localStorage.setItem(learnedKey(langId), JSON.stringify(next))
      reader.current?.r.learn(t)
    }
    setNote(also ? `Also corrected ${also} other word${also === 1 ? '' : 's'} that look the same.` : '')
  }
  const forget = () => { localStorage.removeItem(learnedKey(langId)); setLearned([]); reader.current = null; setNote('Forgot the words I learned. Press “Read again”.') }
  const full = useMemo(() => {
    const lines: string[][] = []
    items.forEach((it) => { (lines[it.line] ??= []).push(it.text) })
    return lines.map((l) => l.join(' ')).join('\n')
  }, [items])
  const counts = { sure: items.filter((i) => i.status === 'sure').length, maybe: items.filter((i) => i.status === 'maybe').length, unknown: items.filter((i) => i.status === 'unknown').length }
  if (import.meta.env.DEV) (window as any).__hfRead = { reader, items, loaded }
  const cur = sel !== null ? items[sel] : null
  const curCrop = useMemo(() => (loaded && cur ? cropUrl(loaded.ink, loaded.w, cur.cut) : ''), [loaded, cur])

  useEffect(() => { if (sel !== null && sel >= items.length) setSel(null) }, [items, sel])
  useEffect(() => { setDraft(cur ? cur.text : '') }, [sel, cur?.text]) // eslint-disable-line react-hooks/exhaustive-deps

  const copy = () => navigator.clipboard?.writeText(full)
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([full], { type: 'text/plain;charset=utf-8' }))
    a.download = 'text.txt'
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const showFonts = async () => {
    try { setFonts([...new Set((await listLocalFonts()).map((f) => f.family))].sort()) } catch (e) { setError((e as Error).message) }
  }

  if (!supported) {
    return (
      <div className="card"><h2>Reading is ready for Farsi first</h2><p className="sub">Switch to Farsi in the language list to use it. English comes next.</p></div>
    )
  }

  return (
    <div className="readtab">
      <div className="card">
        <h2><span className="ico">📷</span> A picture of text in your font</h2>
        <p className="sub">Set some text in your finished font (a screenshot or a photo of a printout), upload it, and I write it down again with an ordinary font. Words I am unsure about are yellow; words I could not read are red, so you can type them.</p>
        <div className="readbar">
          <label className="btn primary bigbtn">
            📷 {loaded ? 'Choose another picture' : 'Choose a picture'}
            <input type="file" accept="image/*" hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          <label className="slider">Write it with
            <input list="outfonts" value={outFont} onChange={(e) => setOutFont(e.target.value)} />
            <datalist id="outfonts">{fonts.map((f) => <option key={f} value={f} />)}</datalist>
          </label>
          <button onClick={showFonts} title="List the fonts on this computer (the browser asks first)">My fonts…</button>
          <button onClick={example} disabled={!!busy} title="Write a few lines with your font and read them: a quick way to see how it works">Try an example</button>
          {loaded && <button onClick={() => recognise(loaded.ink, loaded.w, loaded.h).catch((e) => { setError(String(e)); setBusy('') })} disabled={!!busy}>Read again</button>}
        </div>
        {busy && <p className="hint"><span className="spin sm" /> {busy}</p>}
        {error && <p className="err">{error}</p>}
        {!busy && items.length > 0 && (items.length === 1 || counts.unknown > items.length * 0.6) && (
          <p className="redhint">I could hardly read anything. This tab reads <b>text set in your font</b> (typed, or a screenshot of a printout). It cannot read pen on paper, handwriting that changes from letter to letter, or a photo with ruled lines. Press <b>Try an example</b> to see how it should look.</p>
        )}
        {stale && !busy && <p className="redhint">Your font changed since the last reading. Press “Read again”.</p>}
        {!drawn && <p className="redhint">You have not drawn any letters yet, so I have nothing to compare the picture with.</p>}
      </div>

      {loaded && (
        <div className="readgrid">
          <div className="card">
            <h2>The picture</h2>
            <div className="readpic">
              <img src={loaded.url} alt="your picture" />
              {items.map((it, i) => (
                <button key={i} className={`rbox ${it.status} ${i === sel ? 'cur' : ''}`} title={it.text}
                  style={{ left: `${(it.cut.x1 / loaded.w) * 100}%`, top: `${(it.cut.y1 / loaded.h) * 100}%`, width: `${((it.cut.x2 - it.cut.x1 + 1) / loaded.w) * 100}%`, height: `${((it.cut.y2 - it.cut.y1 + 1) / loaded.h) * 100}%` }}
                  onClick={() => setSel(i)} />
              ))}
            </div>
          </div>
          <div className="card">
            <h2>The text</h2>
            <p className="hint"><span className="lg g" /> sure {counts.sure} &nbsp; <span className="lg y" /> not sure {counts.maybe} &nbsp; <span className="lg rd" /> could not read {counts.unknown}. Click a word to correct it.</p>
            <div className="readtext" dir={rtl ? 'rtl' : 'ltr'} style={{ fontFamily: outFont }}>
              {items.map((it, i) => (
                <span key={i}>
                  <button className={`rw ${it.status} ${i === sel ? 'cur' : ''}`} onClick={() => setSel(i)}>{it.text || '□'}</button>
                  {items[i + 1] && items[i + 1].line !== it.line ? <br /> : ' '}
                </span>
              ))}
            </div>
            {note && <p className="hint">{note}</p>}
            {cur && (
              <div className="rfix">
                <img src={curCrop} alt="the word in your picture" />
                <div className="rfix-body">
                  <div className="chips" dir={rtl ? 'rtl' : 'ltr'}>
                    {cur.res?.alts.map((a) => (
                      <button key={a.text} className={`chip ${a.text === cur.text ? 'cur' : ''}`} style={{ fontFamily: outFont }} onClick={() => setText(sel!, a.text)}>{a.text} <small>{Math.round(Math.max(0, a.score) * 100)}%</small></button>
                    ))}
                  </div>
                  <input className="fsearch" dir={rtl ? 'rtl' : 'ltr'} style={{ fontFamily: outFont }} value={draft} placeholder="Type the right word, then press Enter" onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') setText(sel!, draft) }} onBlur={() => { if (draft !== cur.text) setText(sel!, draft) }} />
                </div>
              </div>
            )}
            <p className="hint">{learned.length ? `I have learned ${learned.length} word${learned.length === 1 ? '' : 's'} from your corrections (kept in this browser). ` : 'When you correct a word I remember it, and fix the same word everywhere in the picture. '}{learned.length > 0 && <button className="link" onClick={forget}>Forget them</button>}</p>
            <div className="row">
              <button className="primary" onClick={copy} disabled={!items.length}>Copy the text</button>
              <button onClick={download} disabled={!items.length}>Download as .txt</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
