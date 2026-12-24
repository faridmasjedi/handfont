import { useEffect, useMemo, useRef, useState } from 'react'
import { wordLetters, type GlyphSlot } from './langs/fa'
import { analyzeBoxes, analyzePhoto, type WordBox } from './lib/capture/analyze'
import { listPhotos, putPhoto, savePhoto, type StoredPhoto } from './lib/photoStore'
import { overlayWord, suggestAll, type Suggestion, type WordStat } from './lib/compare'
import { canvasToPath } from './lib/vectorize'
import { PhotoForm } from './AddPhoto'
import { currentLangId } from './langs'

interface Props {
  slots: GlyphSlot[]
  sizes: Record<string, number>
  baselines: Record<string, number>
  pads: Record<string, [number, number]>
  store: Record<string, string>
  evenAll: boolean
  /** the font as it is now (with every setting), as font file data */
  buildData: () => ArrayBuffer
  onApply: (changes: { sizes: Record<string, number>; baselines: Record<string, number>; pads: Record<string, [number, number]>; versions: { key: string; d: string; baseline: number }[] }) => void
  onClose: () => void
}

const FAMILY = 'ComparePreview'

/** Write the words of a photo with the finished font, lay them over the photo and suggest updates. */
export function Compare({ slots, sizes, baselines, pads, store, evenAll, buildData, onApply, onClose }: Props) {
  const [kept, setKept] = useState<StoredPhoto[] | null>(null)
  const [step, setStep] = useState<'pick' | 'mark' | 'working' | 'result'>('pick')
  // marking which word is which on the photo
  const [cur, setCur] = useState<StoredPhoto | null>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [names, setNames] = useState<string[]>([])
  const [boxes, setBoxes] = useState<(Box | null)[]>([])
  const [at, setAt] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [draft, setDraft] = useState<Box | null>(null)
  const drag = useRef<[number, number] | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [shots, setShots] = useState<{ word: string; url: string }[]>([])
  const [sugg, setSugg] = useState<Suggestion[]>([])
  const [tick, setTick] = useState<Set<string>>(new Set())
  const [photoName, setPhotoName] = useState('')
  const lang = currentLangId()

  useEffect(() => { listPhotos(lang).then(setKept) }, [lang])
  const thumbs = useMemo(() => (kept ?? []).map((p) => URL.createObjectURL(p.blob)), [kept])

  // open a photo: the words it contains are known (marked before, or typed), find where each is, and let the person fix it
  const prepare = async (ph: StoredPhoto) => {
    setError('')
    setStep('working')
    setPhotoName(ph.name)
    try {
      const im = new Image()
      im.src = URL.createObjectURL(ph.blob)
      await im.decode()
      const words = ph.words ? ph.words.map((x) => x.word) : (ph.lines ?? []).flat()
      let start: (Box | null)[] = words.map(() => null)
      if (ph.words) start = ph.words.map((x) => x.box)
      else {
        // a first guess by reading the lines; wrong ones can be redrawn below
        const a0 = await analyzePhoto(ph.blob, ph.lines ?? []).catch(() => null)
        const total = words.reduce((n, w) => n + wordLetters(w).length, 0)
        if (a0 && a0.pieces.length === total) {
          let k = 0
          start = words.map((w) => {
            const n = wordLetters(w).length
            const ps = a0.pieces.slice(k, k + n).filter((p) => p.canvas)
            k += n
            return ps.length ? ([Math.min(...ps.map((p) => p.box[0])) / a0.w, Math.min(...ps.map((p) => p.box[1])) / a0.h, Math.max(...ps.map((p) => p.box[2])) / a0.w, Math.max(...ps.map((p) => p.box[3])) / a0.h] as Box) : null
          })
        }
      }
      setCur(ph)
      setImg(im)
      setNames(words)
      setBoxes(start)
      setAt(Math.max(0, start.findIndex((x) => !x)))
      setZoom(1)
      setStep('mark')
    } catch (e) {
      setError(String((e as Error).message ?? e))
      setStep('pick')
    }
  }

  const frac = (e: React.PointerEvent): [number, number] => {
    const r = stage.current!.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const down = (e: React.PointerEvent) => { stage.current!.setPointerCapture(e.pointerId); drag.current = frac(e); setDraft([...drag.current, ...drag.current] as Box) }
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
    if (!d || d[2] - d[0] < 0.01 || d[3] - d[1] < 0.008) return
    const nb = boxes.slice()
    nb[at] = d
    setBoxes(nb)
    const next = nb.findIndex((x, i) => !x && i > at)
    setAt(next >= 0 ? next : nb.findIndex((x) => !x) >= 0 ? nb.findIndex((x) => !x) : at)
  }

  const run = async () => {
    const ph = cur
    if (!ph || !img) return
    const marked: WordBox[] = names.map((word, i) => (boxes[i] ? { word, box: boxes[i]! } : null)).filter(Boolean) as WordBox[]
    if (!marked.length) return setError('Mark at least one word first.')
    setError('')
    setStep('working')
    try {
      const im = img
      await putPhoto({ ...ph, words: marked, lines: null }) // remember where the words are
      const a = await analyzeBoxes(im, marked)
      if (!a) throw new Error('I could not read any writing on that photo.')
      const data = buildData()
      const ff = await new FontFace(FAMILY, data).load()
      document.fonts.forEach((x) => x.family === FAMILY && document.fonts.delete(x))
      document.fonts.add(ff)
      const seen = new Set<WordSrcLike>()
      const out: { word: string; url: string }[] = []
      const stats: WordStat[] = []
      for (const p of a.pieces) {
        if (p.src && !seen.has(p.src)) {
          seen.add(p.src)
          const o = overlayWord(p.src, FAMILY)
          out.push({ word: p.src.word, url: o.url })
          stats.push({ word: p.src.word, src: p.src, pw: o.pw, fw: o.fw })
        }
      }
      setShots(out)
      const s = suggestAll(data, slots, a.pieces, stats, { sizes, baselines, pads, versions: (k) => [1, 2, 3].filter((i) => store[`${k}~${i}`]).length }, { evenAll })
      setSugg(s)
      setTick(new Set(s.filter((x) => x.kind !== 'version').map((x) => x.id)))
      setStep('result')
    } catch (e) {
      setError(String((e as Error).message ?? e))
      setStep('mark')
    }
  }

  const apply = async () => {
    const ch = { sizes: {} as Record<string, number>, baselines: {} as Record<string, number>, pads: {} as Record<string, [number, number]>, versions: [] as { key: string; d: string; baseline: number }[] }
    for (const x of sugg) {
      if (!tick.has(x.id)) continue
      if (x.kind === 'size') ch.sizes[x.key] = x.value as number
      else if (x.kind === 'line') ch.baselines[x.key] = x.value as number
      else if (x.kind === 'space') ch.pads[x.key] = x.value as [number, number]
      else { const v = x.value as { canvas: HTMLCanvasElement; baseline: number }; ch.versions.push({ key: x.key, d: await canvasToPath(v.canvas), baseline: v.baseline }) }
    }
    onApply(ch)
    onClose()
  }

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && step !== 'working' && onClose()}>
      <div className="modal wide" role="dialog" aria-label="Compare with my photos">
        <header className="mhead">
          <span className="mbig">🔍</span>
          <div>
            <h2>Compare with my photos</h2>
            <p>{step === 'result' ? `${photoName} · your writing against your font` : 'Write the same words with your font and put them on your photo'}</p>
          </div>
          <div className="hbtns"><button onClick={onClose} disabled={step === 'working'}>Close</button></div>
        </header>

        {step === 'pick' && (
          <div className="cap-body">
            {error && <p className="err">{error}</p>}
            {kept && kept.length > 0 ? (
              <>
                <p className="hint">These are the photos of your writing I still have, with the words that were written on them. Pick one to compare.</p>
                <div className="photolist">
                  {kept.map((p, i) => (
                    <button key={p.id} className="photoitem" onClick={() => prepare(p)}>
                      <img src={thumbs[i]} alt="" />
                      <b>{p.name || 'photo'}</b>
                      <small>{(p.words?.length ?? p.lines?.flat().length ?? 0)} words</small>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="hint">I don't have your photo of the words you wrote the first time. Upload it, and type the words that are written on it.</p>
            )}
            <label className="cap">{kept && kept.length ? 'Or compare another photo' : 'Your photo'} <em>choose it and type what is written on it</em></label>
            <PhotoForm
              label="Compare this photo"
              onRead={async (file, lines) => { prepare(await savePhoto({ blob: file, name: file.name, lang, words: null, lines })) }}
            />
          </div>
        )}

        {step === 'mark' && img && (
          <div className="cap-body">
            <p className="hint">Show me where each word is on your photo. The word to mark now is highlighted: draw a box around it. Click a word to mark it again or to pick a different one. I made a first guess; fix the boxes that are wrong.</p>
            {error && <p className="err">{error}</p>}
            <div className="chips" dir="rtl">
              {names.map((w, i) => (
                <button key={i} className={`chip ${boxes[i] ? 'placed' : ''} ${i === at ? 'cur' : ''}`} onClick={() => setAt(i)}>{w}{boxes[i] && <i>✓</i>}</button>
              ))}
            </div>
            <div className="toolbar">
              <span className="curword" dir="rtl">Mark: <b>{names[at]}</b></span>
              <button onClick={() => { const nb = boxes.slice(); nb[at] = null; setBoxes(nb) }} disabled={!boxes[at]}>Remove this box</button>
              <button onClick={() => setBoxes(names.map(() => null))}>Clear all boxes</button>
              <span className="grow" />
              <button onClick={() => setZoom(Math.max(1, +(zoom - 0.5).toFixed(1)))} disabled={zoom <= 1}>−</button>
              <span className="hint">zoom {Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(Math.min(4, +(zoom + 0.5).toFixed(1)))} disabled={zoom >= 4}>+</button>
            </div>
            <div className="viewer">
              <div className="stage" ref={stage} style={{ width: `${zoom * 100}%` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
                <img src={img.src} alt="your photo" draggable={false} />
                {boxes.map((b, i) => b ? (
                  <div key={i} className={`wbox ${i === at ? 'cur' : ''}`} style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` }}><span dir="rtl">{names[i]}</span></div>
                ) : null)}
                {draft && <div className="wbox draft" style={{ left: `${draft[0] * 100}%`, top: `${draft[1] * 100}%`, width: `${(draft[2] - draft[0]) * 100}%`, height: `${(draft[3] - draft[1]) * 100}%` }} />}
              </div>
            </div>
            <div className="row">
              <button className="primary" disabled={!boxes.some(Boolean)} onClick={run}>Compare {boxes.filter(Boolean).length} word{boxes.filter(Boolean).length === 1 ? '' : 's'}</button>
              <span className="grow" />
              <button onClick={() => setStep('pick')}>← Choose another photo</button>
            </div>
          </div>
        )}

        {step === 'working' && (
          <div className="cap-body working">
            <div className="spin" />
            <p>Writing your words with your font…</p>
          </div>
        )}

        {step === 'result' && (
          <div className="cap-body">
            <p className="hint">
              <span className="lg r" /> your photo &nbsp; <span className="lg b" /> the same words in your font &nbsp; <span className="lg d" /> where they meet.
              The font is drawn at the same scale as your photo, so where blue sticks out or falls short of red, the letter differs.
            </p>
            <div className="cmpgrid">
              {shots.map((s, i) => (
                <figure key={i} className="cmpcell">
                  <img src={s.url} alt={s.word} />
                  <figcaption dir="rtl">{s.word}</figcaption>
                </figure>
              ))}
            </div>
            <h3 className="cmph">Suggested updates</h3>
            {evenAll && <p className="hint">“Same size for all letters” is on, so letter sizes are fixed. Turn it off on the Style tab to get size suggestions.</p>}
            {sugg.length === 0 && <p className="hint">Your font is close to your writing everywhere I can measure. Nothing to change.</p>}
            {(['size', 'line', 'space', 'version'] as const).map((kind) => {
              const rows = sugg.filter((x) => x.kind === kind)
              if (!rows.length) return null
              const title = { size: 'Size', line: 'Writing line (up or down)', space: 'Space around the letter', version: 'A second way you write it (added as another version)' }[kind]
              return (
                <div key={kind} className="suggroup">
                  <div className="sg-head"><b>{title}</b><small>{rows.length}</small>
                    <button className="link" onClick={() => { const n = new Set(tick); const all = rows.every((r) => n.has(r.id)); rows.forEach((r) => (all ? n.delete(r.id) : n.add(r.id))); setTick(n) }}>{rows.every((r) => tick.has(r.id)) ? 'untick all' : 'tick all'}</button>
                  </div>
                  <div className="suggs">
                    {rows.map((x) => (
                      <label key={x.id} className={`sugg ${tick.has(x.id) ? 'on' : ''}`}>
                        <input type="checkbox" checked={tick.has(x.id)} onChange={(e) => { const n = new Set(tick); e.target.checked ? n.add(x.id) : n.delete(x.id); setTick(n) }} />
                        {x.thumb ? <img className="sthumb" src={x.thumb} alt="" /> : <span className="sl">{x.label}</span>}
                        <small>{x.form === 'single' ? '' : x.form}</small>
                        <span className="sd">{x.note}</span>
                        {x.from !== undefined && <b>{x.from} → {x.to}</b>}
                      </label>
                    ))}
                  </div>
                </div>
              )
            })}
            <div className="row">
              <button className="primary" disabled={!tick.size} onClick={apply}>Apply {tick.size} change{tick.size === 1 ? '' : 's'}</button>
              <button onClick={() => setStep('pick')}>Compare another photo</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

type Box = [number, number, number, number]
type WordSrcLike = NonNullable<import('./lib/capture/analyze').Piece['src']>
