import { useEffect, useMemo, useRef, useState } from 'react'
import { formInfo, wordLetters, type GlyphSlot } from './langs/fa'
import { analyzeBoxes, analyzePhoto, type Analysis, type Piece } from './lib/capture/analyze'
import { pickWords } from './lib/capture/vocab'
import { buildTemplates, drawFontLetter, lookLike } from './lib/capture/templates'
import { DrawPad, type PadApi } from './DrawPad'
import { WordPicker } from './WordPicker'
import { PhotoPicker } from './PhotoPicker'
import type { Anchors } from './AnchorMarkers'
import type { Letter, Place } from './lib/capture/analyze'
import { autoAnchors } from './lib/skeleton'
import { canvasToPath } from './lib/vectorize'
import { savePhoto, type StoredPhoto } from './lib/photoStore'
import { currentLangId } from './langs'
import { PhotoForm } from './AddPhoto'

interface Props {
  slots: GlyphSlot[]
  store: Record<string, string>
  onApply: (glyphs: { key: string; d: string; baseline?: number; anchors?: Anchors }[]) => void
  /** save this letter and open it in the editor */
  onEdit: (key: string, d: string) => void
  onClose: () => void
  /** opened right after choosing a font: the person's letters replace the font's, and the rest follow their style */
  match?: boolean
  /** photos kept from earlier: read them again with the person's own letters, one after the other */
  again?: StoredPhoto[]
  /** letters that came from the person's own hand (not from a font) */
  mine?: Set<string>
}

const GOOD = 0.5 // below this a letter is shown in red and asked for again

// Digits are asked for as separate single-character words (the zero is just a dot, so that one is drawn by hand).
const DIGIT_KEYS = ['۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹']

function thumbUrl(cv: HTMLCanvasElement): string {
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data
  let x1 = cv.width, y1 = cv.height, x2 = -1, y2 = -1
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 128) {
      const k = i / 4, x = k % cv.width, y = (k - x) / cv.width
      if (x < x1) x1 = x
      if (x > x2) x2 = x
      if (y < y1) y1 = y
      if (y > y2) y2 = y
    }
  }
  if (x2 < 0) return ''
  const m = 14
  x1 = Math.max(0, x1 - m); y1 = Math.max(0, y1 - m); x2 = Math.min(cv.width - 1, x2 + m); y2 = Math.min(cv.height - 1, y2 + m)
  const o = document.createElement('canvas')
  o.width = x2 - x1 + 1
  o.height = y2 - y1 + 1
  o.getContext('2d')!.drawImage(cv, x1, y1, o.width, o.height, 0, 0, o.width, o.height)
  return o.toDataURL('image/png')
}

/** A word where some letters are shown in red (the ones we need to see again). */
function Word({ text, red }: { text: string; red: Set<string> }) {
  const letters = wordLetters(text)
  return (
    <span className="cword" dir="rtl">
      {[...text].map((ch, i) => (
        <span key={i} className={letters[i] && red.has(letters[i].key) ? 'redletter' : ''}>{ch}</span>
      ))}
    </span>
  )
}

async function loadImage(f: File): Promise<HTMLImageElement> {
  const im = new Image()
  im.src = URL.createObjectURL(f)
  await im.decode()
  return im
}

function groupLines(words: string[]): string[][] {
  const lines: string[][] = []
  let cur: string[] = [], len = 0
  for (const w of words) {
    if (cur.length && (cur.length >= 4 || len + w.length > 26)) {
      lines.push(cur)
      cur = []
      len = 0
    }
    cur.push(w)
    len += w.length
  }
  if (cur.length) lines.push(cur)
  return lines
}

type Box = [number, number, number, number]

export function Capture({ slots, store, onApply, onEdit, onClose, match, again, mine }: Props) {
  const storeRef = useRef(store)
  storeRef.current = store
  const [againIdx, setAgainIdx] = useState(0)
  const slotBy = useMemo(() => new Map(slots.map((s) => [s.key, s])), [slots])
  const [replace, setReplace] = useState(!!match)
  const [allAtOnce, setAllAtOnce] = useState(true) // one page with every word, instead of a few at a time
  const [saved, setSaved] = useState<Set<string>>(new Set()) // letters taken from photos in this session
  const [flagged, setFlagged] = useState<Set<string>>(new Set()) // letters we saw but were not sure about
  const [round, setRound] = useState(1)
  const [step, setStep] = useState<'prompt' | 'own' | 'place' | 'working' | 'review'>('prompt')
  const [custom, setCustom] = useState<string[][] | null>(null) // words typed by the person, for a photo they already have
  const [file, setFile] = useState<File | null>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [boxes, setBoxes] = useState<(Box | null)[]>([])
  const [cur, setCur] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [draft, setDraft] = useState<Box | null>(null)
  const drag = useRef<[number, number] | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [edited, setEdited] = useState<Set<string>>(new Set()) // letters sent to the editor from here
  // letters changed by hand right here in the review (key -> new pad canvas)
  const [fixed, setFixed] = useState<Map<string, HTMLCanvasElement>>(new Map())
  const [inline, setInline] = useState<{ key: string; path: string; src?: Piece['src']; ver: number; fromSel: boolean; baseline?: number; from: 'word' | 'photo' | 'new'; place?: Place; anchors?: Anchors } | null>(null)
  const [newImg, setNewImg] = useState<HTMLImageElement | null>(null) // a new photo chosen just to pick one letter from it
  const [fixedBase, setFixedBase] = useState<Map<string, number>>(new Map())
  const [fixedAnch, setFixedAnch] = useState<Map<string, Anchors>>(new Map())
  const [inlineDirty, setInlineDirty] = useState(false)
  const padApi = useRef<PadApi | null>(null)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set()) // letters ticked to save from the current photo
  const overlay = useRef<HTMLCanvasElement>(null)

  // Letters still to collect.
  const missing = useMemo(() => {
    const want = new Set<string>()
    for (const s of slots) {
      if (s.form === 'single' || s.base === 0x621) continue
      want.add(s.key)
    }
    for (const d of DIGIT_KEYS) want.add(`x:${d.codePointAt(0)!.toString(16)}`)
    const out = new Set<string>()
    for (const k of want) if (!saved.has(k) && (replace || !store[k])) out.add(k)
    return out
  }, [slots, store, saved, replace])

  // The words to write in this round (kept until a photo is analysed).
  const prompt = useMemo(() => {
    const letterMissing = new Set([...missing].filter((k) => !k.startsWith('x:')))
    const words = pickWords(letterMissing, match ? 36 : allAtOnce ? 90 : 24)
    const digits = DIGIT_KEYS.filter((d) => missing.has(`x:${d.codePointAt(0)!.toString(16)}`))
    const lines = groupLines(words)
    if (digits.length) lines.push(digits)
    return lines
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, replace, allAtOnce])

  const shown = custom ?? prompt
  const flat = useMemo(() => shown.flat(), [shown])
  const total = flat.length

  const best = useMemo(() => {
    const m = new Map<string, Piece>()
    for (const p of analysis?.pieces ?? []) {
      if (!p.canvas) continue
      const cur = m.get(p.key)
      if (!cur || p.conf > cur.conf) m.set(p.key, p)
    }
    // letters that were not found at all stay in the list (so they can be picked by hand from the word)
    for (const p of analysis?.pieces ?? []) if (!p.canvas && p.src && !m.has(p.key)) m.set(p.key, p)
    for (const [k, cv] of fixed) {
      const old = m.get(k)
      m.set(k, { key: k, conf: 1, box: old?.box ?? [0, 0, 0, 0], canvas: cv, look: old?.look, src: old?.src, baselineY: fixedBase.get(k) ?? old?.baselineY })
    }
    return m
  }, [analysis, fixed, fixedBase])

  // photo with the cut letters outlined: green = sure, red = not sure
  useEffect(() => {
    const cv = overlay.current
    if (!cv || !analysis) return
    cv.width = analysis.w
    cv.height = analysis.h
    const ctx = cv.getContext('2d')!
    const im = ctx.createImageData(analysis.w, analysis.h)
    for (let i = 0; i < analysis.gray.length; i++) {
      const v = 255 - (255 - analysis.gray[i]) * 0.8
      im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v
      im.data[i * 4 + 3] = 255
    }
    ctx.putImageData(im, 0, 0)
    ctx.lineWidth = Math.max(2, analysis.w / 500)
    for (const p of analysis.pieces) {
      if (!p.canvas) continue
      ctx.strokeStyle = p.conf >= GOOD ? '#18a058' : '#e5484d'
      ctx.strokeRect(p.box[0] - 2, p.box[1] - 2, p.box[2] - p.box[0] + 4, p.box[3] - p.box[1] + 4)
    }
  }, [analysis, step])

  // choose the photo, then mark where each word is
  const choosePhoto = async (f?: File, words?: string[]) => {
    if (!f) return
    setError('')
    const url = URL.createObjectURL(f)
    const im = new Image()
    im.src = url
    try {
      await im.decode()
    } catch {
      setError('I could not open that picture.')
      return
    }
    setFile(f)
    setImg(im)
    setBoxes((words ?? flat).map(() => null))
    setCur(0)
    setZoom(1)
    setStep('place')
  }

  const runBoxes = async () => {
    if (!img) return
    const marked = flat.map((word, i) => (boxes[i] ? { word, box: boxes[i]! } : null)).filter(Boolean) as { word: string; box: Box }[]
    if (!marked.length) return setError('Mark at least one word first.')
    setError('')
    setStep('working')
    try {
      if (file && !again) savePhoto({ blob: file, name: file.name, lang: currentLangId(), words: marked, lines: null })
      finish(await analyzeBoxes(img, marked))
    } catch (e) {
      setError('Something went wrong reading that photo: ' + e)
      setStep('place')
    }
  }

  const runAuto = async () => {
    if (!file) return
    setError('')
    setStep('working')
    try {
      if (!again) savePhoto({ blob: file, name: file.name, lang: currentLangId(), words: null, lines: shown })
      finish(await analyzePhoto(file, shown))
    } catch (e) {
      setError('Something went wrong reading that photo: ' + e)
      setStep('place')
    }
  }

  const finish = (a: Analysis | null) => {
    if (!a) {
      setError('I could not find any writing there. Use dark ink on plain paper, in good light.')
      setStep('place')
      return
    }
    // compare every cut letter with reference letters from the fonts on this computer (and the ones already drawn)
    const tpl = buildTemplates(slots, storeRef.current)
    for (const p of a.pieces) {
      if (!p.canvas) continue
      p.shapeConf = p.conf
      const look = lookLike(p.canvas, p.key, tpl)
      if (look) {
        p.look = look
        p.conf = 0.15 * p.conf + 0.85 * look.score
      }
    }
    setFixed(new Map())
    setFixedBase(new Map())
    setFixedAnch(new Map())
    setNewImg(null)
    setInline(null)
    setAnalysis(a)
    const bestNow = new Map<string, Piece>()
    for (const p of a.pieces) if (p.canvas && (!bestNow.has(p.key) || p.conf > bestNow.get(p.key)!.conf)) bestNow.set(p.key, p)
    setPicked(new Set([...bestNow].filter(([k, p]) => p.conf >= GOOD && !(again && mine?.has(k))).map(([k]) => k)))
    setStep('review')
  }

  // drawing a box on the photo
  const frac = (e: React.PointerEvent): [number, number] => {
    const r = stage.current!.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const nextFree = (from: number, b: (Box | null)[]) => {
    for (let i = from + 1; i < b.length; i++) if (!b[i]) return i
    for (let i = 0; i < b.length; i++) if (!b[i]) return i
    return from
  }
  const down = (e: React.PointerEvent) => {
    stage.current!.setPointerCapture(e.pointerId)
    drag.current = frac(e)
    setDraft([...drag.current, ...drag.current] as Box)
  }
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return
    const a = drag.current, p = frac(e)
    setDraft([Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[0], p[0]), Math.max(a[1], p[1])])
  }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    const d = draft
    setDraft(null)
    if (!d || d[2] - d[0] < 0.01 || d[3] - d[1] < 0.008) return // a click, not a box
    const nb = boxes.slice()
    nb[cur] = d
    setBoxes(nb)
    setCur(nextFree(cur, nb))
  }
  const placed = boxes.filter(Boolean).length

  const readAgain = async (i: number) => {
    const ph = again?.[i]
    if (!ph) return onClose()
    setError('')
    setStep('working')
    try {
      const im = new Image()
      im.src = URL.createObjectURL(ph.blob)
      await im.decode()
      setImg(im)
      const a = ph.words ? await analyzeBoxes(im, ph.words) : await analyzePhoto(ph.blob, ph.lines ?? [])
      if (!a) { if (i + 1 < (again?.length ?? 0)) { setAgainIdx(i + 1); return readAgain(i + 1) } return onClose() }
      finish(a)
    } catch (e) {
      setError('I could not read that photo again: ' + e)
      setStep('review')
    }
  }
  useEffect(() => { if (again?.length) readAgain(0) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const applyPicked = async () => {
    const glyphs: { key: string; d: string; baseline?: number; anchors?: Anchors }[] = []
    for (const k of picked) {
      if (edited.has(k)) continue // already sent to the editor, keep what was done there
      const p = best.get(k)
      if (p?.canvas) glyphs.push({ key: k, d: await canvasToPath(p.canvas), baseline: p.baselineY && p.baselineY !== 400 ? p.baselineY : undefined, anchors: fixedAnch.get(k) })
    }
    onApply(glyphs)
    const newSaved = new Set([...saved, ...picked, ...edited])
    // what we looked for but did not get: ask for it again, in red
    const unsure = new Set<string>()
    for (const p of analysis?.pieces ?? []) if (!newSaved.has(p.key) && missing.has(p.key)) unsure.add(p.key)
    setSaved(newSaved)
    setFlagged(unsure)
    setAnalysis(null)
    setFile(null)
    setImg(null)
    setBoxes([])
    setEdited(new Set())
    setFixed(new Map())
    setFixedBase(new Map())
    setFixedAnch(new Map())
    setNewImg(null)
    setInline(null)
    if (again) {
      if (againIdx + 1 < again.length) { setAgainIdx(againIdx + 1); readAgain(againIdx + 1) } else onClose()
      return
    }
    setCustom(null)
    setRound((r) => r + 1)
    setStep('prompt')
  }

  const label = (k: string) => {
    const s = slotBy.get(k)
    return s ? { ch: s.label, form: s.form === 'single' ? '' : formInfo[s.form].name } : { ch: k, form: '' }
  }

  const left = missing.size
  const doneAll = left === 0

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && step !== 'working' && onClose()}>
      <div className="modal wide" role="dialog" aria-label="Write a page">
        <header className="mhead">
          <span className="mbig">📝</span>
          <div>
            <h2>{again ? 'Improve from my photos' : match ? 'Write a few lines, make the font yours' : 'Write a page, fill the keyboard'}</h2>
            <p>
              {again
                ? `Photo ${againIdx + 1} of ${again.length} · read again with your own letters`
                : step === 'review'
                ? 'Check what I found'
                : step === 'place'
                  ? 'Show me where each word is'
                  : doneAll
                    ? 'All letters collected'
                  : `Round ${round} · ${left} letter shapes still needed`}
            </p>
          </div>
          <div className="hbtns">
            <button onClick={onClose} disabled={step === 'working'}>{saved.size ? 'Finish' : 'Close'}</button>
          </div>
        </header>

        {step === 'prompt' && (
          <div className="cap-body">
            {doneAll ? (
              <div className="alldone">
                <b>Done!</b> Every letter shape I can collect from a page is now on your keyboard
                ({saved.size} added). Letters I can't read from a page — <b>ء</b>, <b>لا</b>, <b>۰</b> and punctuation — you can draw one at a time.
                <p><button className="primary" onClick={onClose}>Finish</button></p>
              </div>
            ) : (
              <>
                {match && (
                  <p className="hint">
                    Your handwriting replaces the font's letters it finds. All the other letters are re-styled to match your size, slant and pen thickness. You can stop at any time: press Finish.
                  </p>
                )}
                <ol className="steps">
                  <li>Write the words below on <b>plain paper</b> with a <b>dark pen</b>, in your normal handwriting.</li>
                  <li>Leave a <b>gap between words</b> and a <b>clear gap between lines</b>. Write each line on its own line.</li>
                  <li>Take a clear photo from straight above, in good light, with a little margin around the writing.</li>
                </ol>
                {flagged.size > 0 && (
                  <p className="redhint">
                    The <span className="redletter">red letters</span> are ones I wasn't sure about last time. Please write them extra clearly.
                  </p>
                )}
                {saved.size > 0 && (
                  <p className="hint">✓ {saved.size} letter shape{saved.size === 1 ? '' : 's'} already on your keyboard from this session. Letters you chose or fixed yourself are kept and won't be asked for again.</p>
                )}
                <div className="paper" dir="rtl">
                  {prompt.map((line, i) => (
                    <div className="cline" key={i}>
                      {line.map((w, j) => (
                        <Word key={j} text={w} red={flagged} />
                      ))}
                    </div>
                  ))}
                </div>
                <div className="row">
                  <label className="btn primary bigbtn">
                    📷 Choose the photo
                    <input type="file" accept="image/*" hidden onChange={(e) => { choosePhoto(e.target.files?.[0]); e.target.value = '' }} />
                  </label>
                  <button className="bigbtn" onClick={() => setStep('own')} title="Already wrote something? Upload that photo and type what it says.">📎 I already have a photo of my writing</button>
                  <span className="hint">{total} words · about {Math.max(1, Math.round(total * 0.25))} minutes of writing</span>
                </div>
                {error && <p className="err">{error}</p>}
                <label className="check">
                  <input type="checkbox" checked={allAtOnce} onChange={(e) => setAllAtOnce(e.target.checked)} /> Everything on one page ({allAtOnce ? 'all' : 'a few at a time'}) — one photo with every letter in every position
                </label>
                <label className="check">
                  <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Also replace letters I already drew
                </label>
              </>
            )}
          </div>
        )}

        {step === 'own' && (
          <div className="cap-body">
            <p className="hint">Use a photo you already have. Tell me what is written on it, and then I will find the letters, the same way as for the words above.</p>
            <PhotoForm label="Next: find the words" onRead={(f, lines) => { setCustom(lines); choosePhoto(f, lines.flat()) }} />
            <div className="row"><button onClick={() => { setCustom(null); setStep('prompt') }}>← Back to the words to write</button></div>
          </div>
        )}

        {step === 'place' && img && (
          <div className="cap-body">
            <p className="hint">
              Draw a box around each word on your photo, in the order shown. The highlighted word is the one to mark now. Click a word to redo it or to mark a different one.
            </p>
            <div className="chips" dir="rtl">
              {flat.map((w, i) => (
                <button key={i} className={`chip ${boxes[i] ? 'placed' : ''} ${i === cur ? 'cur' : ''}`} onClick={() => setCur(i)} title={boxes[i] ? 'marked' : 'not marked yet'}>
                  <Word text={w} red={flagged} />
                  {boxes[i] && <i>✓</i>}
                </button>
              ))}
            </div>
            <div className="toolbar">
              <span className="curword" dir="rtl">Mark: <b><Word text={flat[cur] ?? ''} red={flagged} /></b></span>
              <button onClick={() => { const nb = boxes.slice(); nb[cur] = null; setBoxes(nb) }} disabled={!boxes[cur]}>Remove this box</button>
              <button onClick={() => setCur(nextFree(cur, boxes))}>Skip word</button>
              <span className="grow" />
              <button onClick={() => setZoom(Math.max(1, +(zoom - 0.5).toFixed(1)))} disabled={zoom <= 1}>−</button>
              <span className="hint">zoom {Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(Math.min(4, +(zoom + 0.5).toFixed(1)))} disabled={zoom >= 4}>+</button>
            </div>
            <div className="viewer">
              <div
                className="stage"
                ref={stage}
                style={{ width: `${zoom * 100}%` }}
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
              >
                <img src={img.src} alt="your photo" draggable={false} />
                {boxes.map((b, i) =>
                  b ? (
                    <div key={i} className={`wbox ${i === cur ? 'cur' : ''}`} style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` }}>
                      <span dir="rtl">{flat[i]}</span>
                    </div>
                  ) : null,
                )}
                {draft && (
                  <div className="wbox draft" style={{ left: `${draft[0] * 100}%`, top: `${draft[1] * 100}%`, width: `${(draft[2] - draft[0]) * 100}%`, height: `${(draft[3] - draft[1]) * 100}%` }} />
                )}
              </div>
            </div>
            {error && <p className="err">{error}</p>}
            <div className="row">
              <button className="primary" disabled={!placed} onClick={runBoxes}>Analyse {placed} word{placed === 1 ? '' : 's'}</button>
              <button onClick={runAuto} title="Let me look for the words myself (works best on neat rows of writing)">Find the words automatically</button>
              <span className="grow" />
              <button onClick={() => { setStep('prompt'); setImg(null); setFile(null); setCustom(null) }}>Choose another photo</button>
            </div>
          </div>
        )}

        {step === 'working' && (
          <div className="cap-body working">
            <div className="spin" />
            <p>Reading your handwriting…</p>
          </div>
        )}

        {step === 'review' && analysis && (
          <div className="cap-body">
            <div className="revgrid">
              <div className="photo">
                <canvas ref={overlay} />
                <p className="hint">Green boxes: letters I'm sure about. Red: not sure.</p>
              </div>
              <div>
                {analysis.problems.length > 0 && (
                  <ul className="probs">{analysis.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
                )}
                <p className="hint">
                  Tick the letters to add to your keyboard. Red ones are risky: I'll ask you to write them again, or you can add one anyway and fix it in the editor. {again && 'Letters that already come from your own hand are left unticked, so nothing you drew is replaced unless you tick it.'}
                </p>
                {inline && (
                  <div className="inline-edit">
                    <div className="ihead">
                      <span className="mbig sm">{label(inline.key).ch}</span>
                      <b>Edit {label(inline.key).ch} {label(inline.key).form && `· ${label(inline.key).form}`}</b>
                    </div>
                    <div className="seg srcseg">
                      {inline.src && <button className={inline.from === 'word' ? 'on' : ''} onClick={() => setInline({ ...inline, from: 'word' })}>This word</button>}
                      {img && <button className={inline.from === 'photo' ? 'on' : ''} onClick={() => setInline({ ...inline, from: 'photo' })}>Whole photo (zoom)</button>}
                      <button className={inline.from === 'new' ? 'on' : ''} onClick={() => setInline({ ...inline, from: 'new' })}>New photo…</button>
                    </div>
                    {(() => {
                      const pick = async (r: Letter) => {
                        setInlineDirty(false)
                        const path = await canvasToPath(r.canvas)
                        const auto = autoAnchors(path) // a first guess of Start and End, to be placed properly on the photo
                        setInline({ ...inline, path, ver: inline.ver + 1, fromSel: true, baseline: r.baselineY, place: r.place, anchors: auto ? { L: auto.L, R: auto.R } : undefined })
                      }
                      const marks = inline.place && inline.anchors ? { place: inline.place, anchors: inline.anchors, onChange: (a: Anchors) => setInline({ ...inline, anchors: a }) } : undefined
                      const ch = label(inline.key).ch
                      if (inline.from === 'word' && inline.src) return <WordPicker src={inline.src} letter={ch} onPick={pick} marks={marks} />
                      if (inline.from === 'photo' && img) return <PhotoPicker key="photo" img={img} photoScale={analysis?.photoScale ?? null} letter={ch} onPick={pick} marks={marks} />
                      if (inline.from === 'new')
                        return newImg ? (
                          <>
                            <PhotoPicker key={newImg.src} img={newImg} photoScale={null} letter={ch} onPick={pick} marks={marks} />
                            <label className="btn">Choose another photo<input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setNewImg(await loadImage(f)); e.target.value = '' }} /></label>
                          </>
                        ) : (
                          <label className="btn primary bigbtn">
                            📷 Choose a photo to pick the letter from
                            <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setNewImg(await loadImage(f)); e.target.value = '' }} />
                          </label>
                        )
                      return null
                    })()}
                    <DrawPad
                      key={inline.key + ':' + inline.ver}
                      slot={slotBy.get(inline.key)!}
                      existing={inline.path || undefined}
                      simple
                      onAnchors={() => {}}
                      onBaseline={() => {}}
                      onDirty={setInlineDirty}
                      api={padApi}
                      actions={() => (
                        <div className="row end">
                          <button disabled={!inline.path} onClick={() => onEdit(inline.key, inline.path)} title="Open it in the full editor (size, boldness, Start/End)">Full editor…</button>
                          <button onClick={() => setInline(null)}>Cancel</button>
                          <button
                            className="primary"
                            disabled={!inlineDirty && !inline.fromSel}
                            onClick={async () => {
                              const d = await padApi.current!.save()
                              const cv = document.createElement('canvas')
                              cv.width = 400
                              cv.height = 500
                              const ctx = cv.getContext('2d')!
                              ctx.fillStyle = '#fff'
                              ctx.fillRect(0, 0, 400, 500)
                              ctx.fillStyle = '#000'
                              ctx.fill(new Path2D(d), 'nonzero')
                              setFixed(new Map(fixed).set(inline.key, cv))
                              if (inline.baseline) setFixedBase(new Map(fixedBase).set(inline.key, inline.baseline))
                              if (inline.anchors) setFixedAnch(new Map(fixedAnch).set(inline.key, inline.anchors))
                              setPicked(new Set(picked).add(inline.key))
                              setInline(null)
                            }}
                          >
                            Use this
                          </button>
                        </div>
                      )}
                    />
                  </div>
                )}
                <div className="tiles" style={inline ? { display: 'none' } : undefined}>
                  {[...best.entries()].sort((a, b) => a[1].conf - b[1].conf).map(([k, p]) => {
                    const l = label(k)
                    const good = p.conf >= GOOD
                    return (
                      <label key={k} className={`tile ${good ? 'good' : 'bad'} ${picked.has(k) ? 'on' : ''}`}>
                        <input
                          type="checkbox"
                          disabled={!p.canvas}
                          checked={picked.has(k)}
                          onChange={(e) => {
                            const n = new Set(picked)
                            if (e.target.checked) n.add(k)
                            else n.delete(k)
                            setPicked(n)
                          }}
                        />
                        {p.canvas ? <img src={thumbUrl(p.canvas)} alt={l.ch} /> : <span className="nofound">not found</span>}
                        <span className="tl">{l.ch}</span>
                        <small>{edited.has(k) ? '✓ in keyboard' : fixed.has(k) ? '✓ edited' : l.form}</small>
                        {p.look && p.look.nearest !== k && p.look.rank > 3 && !fixed.has(k) && (
                          <small className="looks" title="This cut looks more like another letter">≈ {label(p.look.nearest).ch}?</small>
                        )}
                        <span className="tbtns">
                          <button
                            className="tedit"
                            title="Fix this letter right here"
                            onClick={async (e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              setInlineDirty(false)
                              setInline({ key: k, path: p.canvas ? await canvasToPath(p.canvas) : '', src: p.src, ver: 0, fromSel: false, baseline: p.baselineY, from: p.src ? 'word' : img ? 'photo' : 'new' })
                            }}
                          >
                            {p.canvas ? '✏️ Edit' : p.src ? '👆 Pick from word' : '✏️ Draw'}
                          </button>
                          {!good && p.look?.font && !fixed.has(k) && (
                            <button
                              className="tedit"
                              title={`Use the letter from ${p.look.font} instead of your handwriting`}
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                const ch = slotBy.get(k)
                                if (!ch) return
                                const cv = drawFontLetter(String.fromCodePoint(ch.code), p.look!.font!, 240)
                                setFixed(new Map(fixed).set(k, cv))
                                setPicked(new Set(picked).add(k))
                              }}
                            >
                              Aa Font
                            </button>
                          )}
                        </span>
                      </label>
                    )
                  })}
                </div>
                {best.size === 0 && <p className="err">I couldn't cut any letters out of that photo.</p>}
              </div>
            </div>
            <div className="row end">
              <button onClick={() => setStep(img ? 'place' : 'prompt')}>{img ? 'Back to marking words' : 'Take another photo'}</button>
              {img && <button onClick={() => { setAnalysis(null); setImg(null); setFile(null); setStep('prompt') }}>Another photo</button>}
              <button className="primary" onClick={applyPicked}>
                Add {picked.size} letter{picked.size === 1 ? '' : 's'} to the keyboard
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
