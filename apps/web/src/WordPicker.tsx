import { useEffect, useMemo, useRef, useState } from 'react'
import { letterFromSelection, type Letter, type Place, type WordSrc } from './lib/capture/analyze'
import { AnchorMarkers, type Anchors } from './AnchorMarkers'
import { finishDrag, selectionPath, shapeSvg, type Pt2, type Shape } from './lib/selection'

interface Props {
  src: WordSrc
  letter: string // the letter being looked for, to show in the hint
  onPick: (letter: Letter) => void
  // once a letter has been chosen: where it sits on this picture, and its Start/End to adjust here
  marks?: { place: Place; anchors: Anchors; onChange: (a: Anchors) => void }
}

/** The photo of one word. Choose, as boxes or curves, the part of the writing that is this letter. */
export function WordPicker({ src, letter, onPick, marks }: Props) {
  const view = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [sel, setSel] = useState<Shape[]>([])
  const [kind, setKind] = useState<'rect' | 'lasso'>('lasso')
  const [draft, setDraft] = useState<Shape | null>(null)
  const drag = useRef<null | { start: Pt2; pts: Pt2[]; last: Pt2 }>(null)
  const [msg, setMsg] = useState('')

  // the photo, with the writing found in it tinted so it is easy to see what can be picked
  useEffect(() => {
    const c = view.current
    if (!c) return
    c.width = src.w
    c.height = src.h
    const ctx = c.getContext('2d')!
    ctx.drawImage(src.cv, 0, 0)
    const im = ctx.getImageData(0, 0, src.w, src.h)
    for (let i = 0; i < src.ink.length; i++) {
      if (src.ink[i]) {
        im.data[i * 4] = 20
        im.data[i * 4 + 1] = 40
        im.data[i * 4 + 2] = 160
      }
    }
    ctx.putImageData(im, 0, 0)
  }, [src])

  const frac = (e: React.PointerEvent): Pt2 => {
    const r = stage.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * src.w, ((e.clientY - r.top) / r.height) * src.h]
  }
  const down = (e: React.PointerEvent) => {
    stage.current!.setPointerCapture(e.pointerId)
    const p = frac(e)
    drag.current = { start: p, pts: [p], last: p }
    setDraft(null)
    setMsg('')
  }
  const move = (e: React.PointerEvent) => {
    const a = drag.current
    if (!a) return
    const p = frac(e)
    a.last = p
    if (kind === 'rect') setDraft({ t: 'r', x1: Math.min(a.start[0], p[0]), y1: Math.min(a.start[1], p[1]), x2: Math.max(a.start[0], p[0]), y2: Math.max(a.start[1], p[1]) })
    else {
      const l = a.pts[a.pts.length - 1]
      if (Math.hypot(p[0] - l[0], p[1] - l[1]) > Math.max(2, src.w / 200)) a.pts.push(p)
      setDraft({ t: 'l', pts: [...a.pts] })
    }
  }
  const up = () => {
    const a = drag.current
    drag.current = null
    if (!a) return
    const shape = finishDrag(kind, a.start, a.pts, a.last)
    setDraft(null)
    if (shape) setSel((cur) => [...cur, shape])
    else setSel([]) // a plain click clears the selection
  }

  const strokeW = Math.max(1.5, src.w / 250)
  const st = useMemo(() => ({ fill: '#e5484d22', stroke: '#e5484d', strokeWidth: strokeW, strokeDasharray: `${strokeW * 3} ${strokeW * 2}` }), [strokeW])

  const use = () => {
    const m = document.createElement('canvas')
    m.width = src.w
    m.height = src.h
    const mc = m.getContext('2d', { willReadFrequently: true })!
    mc.fillStyle = '#000'
    mc.fill(selectionPath(sel))
    const md = mc.getImageData(0, 0, src.w, src.h).data
    const mask = new Uint8Array(src.w * src.h)
    for (let i = 0; i < mask.length; i++) mask[i] = md[i * 4 + 3] > 127 ? 1 : 0
    const r = letterFromSelection(src, mask)
    if (!r) return setMsg('There is no writing inside your selection.')
    onPick(r)
  }

  return (
    <div className="wordpicker">
      <div className="wphead">
        <b>The word you wrote</b>
        <span className="hint">Select the part that is the letter <b className="wpl">{letter}</b>. Add more pieces if it is in several parts (dots, strokes).</span>
      </div>
      <div className="toolbar">
        <span className="seg">
          <button className={kind === 'lasso' ? 'on' : ''} onClick={() => setKind('lasso')}>〰 Curve</button>
          <button className={kind === 'rect' ? 'on' : ''} onClick={() => setKind('rect')}>▭ Box</button>
        </span>
        <small className="hint">{sel.length ? `${sel.length} piece${sel.length === 1 ? '' : 's'}` : 'drag round the letter'}</small>
        {sel.length > 0 && <button className="link" onClick={() => setSel([])}>clear</button>}
        <span className="grow" />
        <button className="primary" disabled={!sel.length} onClick={use}>Use selection as the letter</button>
      </div>
      <div className="wpstage" ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={view} />
        <svg viewBox={`0 0 ${src.w} ${src.h}`} preserveAspectRatio="none">
          {sel.map((s, i) => {
            const v = shapeSvg(s, i)
            return v.tag === 'rect' ? <rect key={i} {...v.props} {...st} /> : <polygon key={i} {...v.props} {...st} />
          })}
          {draft && (() => {
            const v = shapeSvg(draft, -1)
            return v.tag === 'rect' ? <rect {...v.props} {...st} /> : <polygon {...v.props} {...st} />
          })()}
          {marks && <AnchorMarkers stage={stage} viewW={src.w} viewH={src.h} place={marks.place} anchors={marks.anchors} onChange={marks.onChange} />}
        </svg>
      </div>
      {marks && <p className="hint">Now drag <b style={{ color: '#18a058' }}>Start</b> (where the letter begins, on the right) and <b style={{ color: '#e5484d' }}>End</b> (where it ends, on the left) to the right places on the word.</p>}
      {msg && <p className="err">{msg}</p>}
    </div>
  )
}
