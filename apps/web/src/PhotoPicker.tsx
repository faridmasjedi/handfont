import { useMemo, useRef, useState } from 'react'
import { letterFromPhoto, type Letter, type Place } from './lib/capture/analyze'
import { AnchorMarkers, type Anchors } from './AnchorMarkers'
import { finishDrag, shapeSvg, type Pt2, type Shape } from './lib/selection'

interface Props {
  img: HTMLImageElement
  photoScale: number | null // pad pixels per photo pixel, from the photo the other letters came from (null = new photo)
  letter: string
  onPick: (letter: Letter) => void
  marks?: { place: Place; anchors: Anchors; onChange: (a: Anchors) => void }
}

/** A whole photo you can zoom into. Select the letter on it (boxes or curves, one or more pieces). */
export function PhotoPicker({ img, photoScale, letter, onPick, marks }: Props) {
  const stage = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [sel, setSel] = useState<Shape[]>([])
  const [kind, setKind] = useState<'rect' | 'lasso'>('lasso')
  const [draft, setDraft] = useState<Shape | null>(null)
  const drag = useRef<null | { start: Pt2; pts: Pt2[]; last: Pt2 }>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const W = img.naturalWidth, H = img.naturalHeight

  const at = (e: React.PointerEvent): Pt2 => {
    const r = stage.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]
  }
  const down = (e: React.PointerEvent) => {
    stage.current!.setPointerCapture(e.pointerId)
    const p = at(e)
    drag.current = { start: p, pts: [p], last: p }
    setDraft(null)
    setMsg('')
  }
  const move = (e: React.PointerEvent) => {
    const a = drag.current
    if (!a) return
    const p = at(e)
    a.last = p
    if (kind === 'rect') setDraft({ t: 'r', x1: Math.min(a.start[0], p[0]), y1: Math.min(a.start[1], p[1]), x2: Math.max(a.start[0], p[0]), y2: Math.max(a.start[1], p[1]) })
    else {
      const l = a.pts[a.pts.length - 1]
      if (Math.hypot(p[0] - l[0], p[1] - l[1]) > W / 400) a.pts.push(p)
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
    else setSel([])
  }

  const sw = Math.max(2, W / 350)
  const st = useMemo(() => ({ fill: '#e5484d22', stroke: '#e5484d', strokeWidth: sw, strokeDasharray: `${sw * 3} ${sw * 2}` }), [sw])

  const use = async () => {
    setBusy(true)
    setMsg('')
    try {
      const r = await letterFromPhoto(img, sel, photoScale)
      if (!r) setMsg('There is no writing inside your selection.')
      else onPick(r)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wordpicker">
      <div className="wphead">
        <b>{photoScale != null ? 'Your photo' : 'New photo'}</b>
        <span className="hint">
          Zoom in on the word, then select the part that is the letter <b className="wpl">{letter}</b>. Add more pieces if it has several parts.
          {photoScale == null && ' (A new photo has nothing to compare with, so the letter is fitted to a normal height.)'}
        </span>
      </div>
      <div className="toolbar">
        <span className="seg">
          <button className={kind === 'lasso' ? 'on' : ''} onClick={() => setKind('lasso')}>〰 Curve</button>
          <button className={kind === 'rect' ? 'on' : ''} onClick={() => setKind('rect')}>▭ Box</button>
        </span>
        <button onClick={() => setZoom(Math.max(1, +(zoom - 1).toFixed(1)))} disabled={zoom <= 1}>−</button>
        <small className="hint">zoom {Math.round(zoom * 100)}%</small>
        <button onClick={() => setZoom(Math.min(10, +(zoom + 1).toFixed(1)))} disabled={zoom >= 10}>+</button>
        <small className="hint">{sel.length ? `${sel.length} piece${sel.length === 1 ? '' : 's'}` : ''}</small>
        {sel.length > 0 && <button className="link" onClick={() => setSel([])}>clear</button>}
        <span className="grow" />
        <button className="primary" disabled={!sel.length || busy} onClick={use}>{busy ? 'Reading…' : 'Use selection as the letter'}</button>
      </div>
      <div className="viewer small">
        <div className="stage" ref={stage} style={{ width: `${zoom * 100}%` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <img src={img.src} alt="photo" draggable={false} />
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="ssvg">
            {sel.map((s, i) => {
              const v = shapeSvg(s, i)
              return v.tag === 'rect' ? <rect key={i} {...v.props} {...st} /> : <polygon key={i} {...v.props} {...st} />
            })}
            {draft && (() => {
              const v = shapeSvg(draft, -1)
              return v.tag === 'rect' ? <rect {...v.props} {...st} /> : <polygon {...v.props} {...st} />
            })()}
            {marks && <AnchorMarkers stage={stage} viewW={W} viewH={H} place={marks.place} anchors={marks.anchors} onChange={marks.onChange} />}
          </svg>
        </div>
      </div>
      {marks && <p className="hint">Now drag <b style={{ color: '#18a058' }}>Start</b> (where the letter begins, on the right) and <b style={{ color: '#e5484d' }}>End</b> (where it ends, on the left) to the right places on the word.</p>}
      {msg && <p className="err">{msg}</p>}
    </div>
  )
}
