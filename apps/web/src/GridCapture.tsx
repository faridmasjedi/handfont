import { useMemo, useRef, useState } from 'react'
import type { GlyphSlot } from './langs/fa'
import type { Layer } from './langs'
import { analyzeGrid, type GridRow } from './lib/capture/grid'
import type { Analysis, Piece } from './lib/capture/analyze'
import { canvasToPath } from './lib/vectorize'

interface Props {
  langId: string
  rtl: boolean
  slots: GlyphSlot[]
  layers: Layer[]
  store: Record<string, string>
  onApply: (glyphs: { key: string; d: string; baseline?: number }[]) => void
  onEdit: (key: string, d: string) => void
  onClose: () => void
}

type Box = [number, number, number, number]
const PER_ROW = 8
// Three small letters written first on every sheet. Their height sets the size of everything else in the photo.
const REFERENCE: Record<string, string> = { en: 'x o a', ru: 'х о а' }

function thumb(cv: HTMLCanvasElement): string {
  const d = cv.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, cv.width, cv.height).data
  let x1 = cv.width, y1 = cv.height, x2 = -1, y2 = -1
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 128) { const k = i / 4, x = k % cv.width, y = (k - x) / cv.width; x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y) }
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

/** "Write a page" for scripts whose letters do not join: write the characters of a sheet, row by row, and take a photo. */
export function GridCapture({ langId, rtl, slots, layers, store, onApply, onEdit, onClose }: Props) {
  const slotBy = useMemo(() => new Map(slots.map((s) => [s.key, s])), [slots])
  const keyOf = (code: number) => `x:${code.toString(16)}`
  const pages = useMemo(() => layers.map((l, i) => ({ i, name: l.name, codes: l.rows.flat().filter((c): c is number => typeof c === 'number' && slotBy.has(keyOf(c))) })).filter((p) => p.codes.length), [layers, slotBy])
  const [sel, setSel] = useState<Set<number>>(() => new Set(pages.slice(0, 3).map((p) => p.i)))
  const [replace, setReplace] = useState(false)
  const [step, setStep] = useState<'prompt' | 'place' | 'working' | 'review'>('prompt')
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [boxes, setBoxes] = useState<(Box | null)[]>([])
  const [cur, setCur] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [draft, setDraft] = useState<Box | null>(null)
  const drag = useRef<[number, number] | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  // the sheet: the reference row, then the characters of the chosen pages, 8 to a row (only those still empty, unless replacing)
  const rows: GridRow[] = useMemo(() => {
    const out: GridRow[] = []
    const ref = (REFERENCE[langId] ?? '').split(' ').filter(Boolean)
    if (ref.length) out.push({ chars: ref, keys: ref.map((c) => keyOf(c.codePointAt(0)!)) })
    const codes: number[] = []
    for (const p of pages) if (sel.has(p.i)) for (const c of p.codes) if (!codes.includes(c) && (replace || !store[keyOf(c)])) codes.push(c)
    for (let i = 0; i < codes.length; i += PER_ROW) {
      const part = codes.slice(i, i + PER_ROW)
      out.push({ chars: part.map((c) => String.fromCodePoint(c)), keys: part.map(keyOf) })
    }
    return out
  }, [pages, sel, replace, store, langId])
  const total = rows.reduce((n, r) => n + r.chars.length, 0)

  const choosePhoto = async (f?: File) => {
    if (!f) return
    setError('')
    const im = new Image()
    im.src = URL.createObjectURL(f)
    try { await im.decode() } catch { return setError('I could not open that picture.') }
    setImg(im)
    setBoxes(rows.map(() => null))
    setCur(0)
    setZoom(1)
    setStep('place')
  }

  const run = async (useBoxes: boolean) => {
    if (!img) return
    setError('')
    setStep('working')
    try {
      const withBoxes = rows.map((r, i) => ({ ...r, box: useBoxes ? boxes[i] : null }))
      if (useBoxes && !withBoxes.some((r) => r.box)) { setStep('place'); return setError('Mark at least one row first.') }
      const a = await analyzeGrid(img, withBoxes, { rtl, reference: (REFERENCE[langId] ?? '').split(' ').filter(Boolean) })
      if (!a) { setStep('place'); return setError('I could not find any writing there. Use dark ink on plain paper, in good light.') }
      setAnalysis(a)
      const best = new Map<string, Piece>()
      for (const p of a.pieces) if (p.canvas && (!best.has(p.key) || p.conf > best.get(p.key)!.conf)) best.set(p.key, p)
      setPicked(new Set([...best].filter(([, p]) => p.conf >= 0.6).map(([k]) => k)))
      setStep('review')
    } catch (e) {
      setError('Something went wrong reading that photo: ' + e)
      setStep('place')
    }
  }

  const best = useMemo(() => {
    const m = new Map<string, Piece>()
    for (const p of analysis?.pieces ?? []) if (p.canvas && (!m.has(p.key) || p.conf > m.get(p.key)!.conf)) m.set(p.key, p)
    return m
  }, [analysis])

  const apply = async () => {
    const glyphs: { key: string; d: string; baseline?: number }[] = []
    for (const k of picked) {
      const p = best.get(k)
      if (p?.canvas) glyphs.push({ key: k, d: await canvasToPath(p.canvas), baseline: p.baselineY && p.baselineY !== 400 ? p.baselineY : undefined })
    }
    onApply(glyphs)
    onClose()
  }

  // drawing a box round a row of the paper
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
    if (!d || d[2] - d[0] < 0.05 || d[3] - d[1] < 0.008) return
    const nb = boxes.slice()
    nb[cur] = d
    setBoxes(nb)
    const next = nb.findIndex((x, i) => !x && i > cur)
    setCur(next >= 0 ? next : nb.findIndex((x) => !x) >= 0 ? nb.findIndex((x) => !x) : cur)
  }
  const rowText = (r: GridRow) => r.chars.join(' ')
  const label = (k: string) => slotBy.get(k)?.label ?? k

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && step !== 'working' && onClose()}>
      <div className="modal wide" role="dialog" aria-label="Write a page">
        <header className="mhead">
          <span className="mbig">📝</span>
          <div>
            <h2>Write a page, fill the keyboard</h2>
            <p>{step === 'review' ? 'Check what I found' : step === 'place' ? 'Show me where each row is' : `${total} characters on this sheet`}</p>
          </div>
          <div className="hbtns"><button onClick={onClose} disabled={step === 'working'}>Close</button></div>
        </header>

        {step === 'prompt' && (
          <div className="cap-body">
            <ol className="steps">
              <li>Choose the keyboard pages you want to write now.</li>
              <li>On <b>plain paper</b>, with a <b>dark pen</b>, write the characters below: <b>one row of the sheet on one row of the paper</b>, in the same order, with a <b>clear gap between characters</b> (about a finger’s width) and a gap between rows.</li>
              <li>Take a clear photo from straight above, in good light.</li>
            </ol>
            <div className="chips">
              {pages.map((p) => (
                <label key={p.i} className="check">
                  <input type="checkbox" checked={sel.has(p.i)} onChange={(e) => { const n = new Set(sel); e.target.checked ? n.add(p.i) : n.delete(p.i); setSel(n) }} /> {p.name} <small>({p.codes.length})</small>
                </label>
              ))}
            </div>
            <label className="check"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Also replace characters I already drew</label>
            <p className="hint">The first row (<b>{REFERENCE[langId] ?? ''}</b>) sets the size of your writing. Write everything in the same size.</p>
            <div className="paper" dir={rtl ? 'rtl' : 'ltr'}>
              {rows.map((r, i) => <div className="cline gridrow" key={i}>{rowText(r)}</div>)}
              {!rows.length && <p className="hint">Nothing left to write on the chosen pages.</p>}
            </div>
            {error && <p className="err">{error}</p>}
            <div className="row">
              <label className={`btn primary bigbtn ${rows.length ? '' : 'off'}`}>
                📷 Choose the photo
                <input type="file" accept="image/*" hidden disabled={!rows.length} onChange={(e) => { choosePhoto(e.target.files?.[0]); e.target.value = '' }} />
              </label>
              <span className="hint">{rows.length} rows · {total} characters</span>
            </div>
          </div>
        )}

        {step === 'place' && img && (
          <div className="cap-body">
            <p className="hint">Draw a box round each row of your writing, in the order shown, or let me find the rows myself. The highlighted row is the one to mark now.</p>
            <div className="chips" dir={rtl ? 'rtl' : 'ltr'}>
              {rows.map((r, i) => (
                <button key={i} className={`chip ${boxes[i] ? 'placed' : ''} ${i === cur ? 'cur' : ''}`} onClick={() => setCur(i)}>{rowText(r)}{boxes[i] && <i>✓</i>}</button>
              ))}
            </div>
            <div className="toolbar">
              <button onClick={() => { const nb = boxes.slice(); nb[cur] = null; setBoxes(nb) }} disabled={!boxes[cur]}>Remove this box</button>
              <span className="grow" />
              <button onClick={() => setZoom(Math.max(1, +(zoom - 0.5).toFixed(1)))} disabled={zoom <= 1}>−</button>
              <span className="hint">zoom {Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(Math.min(4, +(zoom + 0.5).toFixed(1)))} disabled={zoom >= 4}>+</button>
            </div>
            <div className="viewer">
              <div className="stage" ref={stage} style={{ width: `${zoom * 100}%` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
                <img src={img.src} alt="your photo" draggable={false} />
                {boxes.map((b, i) => b ? (
                  <div key={i} className={`wbox ${i === cur ? 'cur' : ''}`} style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` }}><span>{rowText(rows[i])}</span></div>
                ) : null)}
                {draft && <div className="wbox draft" style={{ left: `${draft[0] * 100}%`, top: `${draft[1] * 100}%`, width: `${(draft[2] - draft[0]) * 100}%`, height: `${(draft[3] - draft[1]) * 100}%` }} />}
              </div>
            </div>
            {error && <p className="err">{error}</p>}
            <div className="row">
              <button className="primary" disabled={!boxes.some(Boolean)} onClick={() => run(true)}>Read {boxes.filter(Boolean).length} marked row{boxes.filter(Boolean).length === 1 ? '' : 's'}</button>
              <button onClick={() => run(false)} title="Find the rows by looking for lines of writing">Find the rows automatically</button>
              <span className="grow" />
              <button onClick={() => { setStep('prompt'); setImg(null) }}>Choose another photo</button>
            </div>
          </div>
        )}

        {step === 'working' && (
          <div className="cap-body working"><div className="spin" /><p>Reading your handwriting…</p></div>
        )}

        {step === 'review' && analysis && (
          <div className="cap-body">
            <div className="revgrid">
              <div className="photo">
                <GridOverlay analysis={analysis} />
                <p className="hint">Green boxes: characters I am sure about. Red: not sure.</p>
              </div>
              <div>
                {analysis.problems.length > 0 && <ul className="probs">{analysis.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
                <p className="hint">Tick the characters to add to your keyboard. Characters that did not split cleanly are not ticked; add one anyway and fix it in the editor, or write that row again with more space.</p>
                <div className="tiles">
                  {[...best].map(([k, p]) => {
                    const good = p.conf >= 0.6
                    return (
                      <label key={k} className={`tile ${good ? 'good' : 'bad'} ${picked.has(k) ? 'on' : ''}`}>
                        <input type="checkbox" checked={picked.has(k)} onChange={(e) => { const n = new Set(picked); e.target.checked ? n.add(k) : n.delete(k); setPicked(n) }} />
                        <img src={thumb(p.canvas!)} alt="" />
                        <span className="tl">{label(k)}</span>
                        <button className="tedit" onClick={async (e) => { e.preventDefault(); onEdit(k, await canvasToPath(p.canvas!)); onClose() }}>Edit</button>
                      </label>
                    )
                  })}
                </div>
                {slots.some((s) => rows.some((r) => r.keys.includes(s.key)) && !best.has(s.key)) && (
                  <p className="redhint">Not found: {rows.flatMap((r) => r.keys).filter((k) => k && !best.has(k)).map((k) => label(k!)).join(' ')}</p>
                )}
              </div>
            </div>
            <div className="row">
              <button className="primary" disabled={!picked.size} onClick={apply}>Add {picked.size} character{picked.size === 1 ? '' : 's'} to the keyboard</button>
              <button onClick={() => { setAnalysis(null); setStep('place') }}>← Back to the rows</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function GridOverlay({ analysis }: { analysis: Analysis }) {
  const ref = (cv: HTMLCanvasElement | null) => {
    if (!cv) return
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
      ctx.strokeStyle = p.conf >= 0.6 ? '#18a058' : '#e5484d'
      ctx.strokeRect(p.box[0] - 2, p.box[1] - 2, p.box[2] - p.box[0] + 4, p.box[3] - p.box[1] + 4)
    }
  }
  return <canvas ref={ref} />
}
