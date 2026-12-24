import { useEffect, useMemo, useRef, useState } from 'react'
import type { GlyphSlot } from './langs/fa'
import { BASELINE_Y, BOX_H, BOX_W, SCALE } from './lib/geometry'
import { canvasToPath, photoToCanvas } from './lib/vectorize'
import { autoAnchors, strokeThicknessPx, strokesFromPath, widthLookup, type Pt } from './lib/skeleton'
import { smoothStrokes } from './lib/beautify'
import { components } from './lib/capture/cc'
import { pickMain } from './lib/parts'
import { finishDrag, selectionPath, shapeSvg, mirrorShapes, rotateShapes, translateShapes, type Pt2, type Shape } from './lib/selection'

export type Anchors = { L?: Pt; R?: Pt }

/** Lets the editor window run undo/redo on the canvas (for Cmd/Ctrl+Z) in the right order with other changes. */
export interface PadApi {
  undo: () => void
  redo: () => void
  lastUndo: () => number // order number of the newest undoable canvas step (0 = none)
  lastRedo: () => number
  save: () => Promise<string> // trace the canvas into a saved glyph path
}
type Step = { img: ImageData; seq: number; shift: Pt }

interface Props {
  slot: GlyphSlot
  existing?: string
  anchors?: Anchors
  onAnchors: (a: Anchors | undefined) => void
  baseline?: number // the writing line for this letter (pad pixel y); default BASELINE_Y
  onBaseline: (y: number | undefined) => void
  pad?: [number, number] // extra space left / right of the letter (pad pixels)
  onPad?: (v: [number, number] | undefined) => void
  mainAt?: [number, number] // a point on the part chosen as the main one
  onMainAt?: (v: [number, number] | undefined) => void
  onDirty?: (dirty: boolean) => void
  simple?: boolean // plain drawing pad: no Start/End dots and no writing-line handle
  onChange?: () => void // canvas content changed (stroke finished, undo, clear, photo)
  api?: React.MutableRefObject<PadApi | null>
  seq?: React.MutableRefObject<number> // shared counter that orders all undoable steps
  /** call to save; `next` = also move on to the next letter form */
  actions: (api: { save: () => Promise<string>; dirty: boolean; busy: boolean }) => React.ReactNode
}

export function DrawPad({ slot, existing, anchors, onAnchors, baseline, onBaseline, pad, onPad, mainAt, onMainAt, onDirty, onChange, simple, api, seq, actions }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirtyState] = useState(false)
  const [tool, setTool] = useState<'pen' | 'eraser' | 'move' | 'area' | 'shape' | 'fill'>('pen')
  type Brush = 'round' | 'pencil' | 'marker' | 'brush' | 'calli' | 'water' | 'spray' | 'charcoal' | 'dry' | 'sketch' | 'dots'
  // the person's choices stay while they move from letter to letter (and after a reload)
  const saved = <T,>(key: string, def: T): T => { try { const v = localStorage.getItem('handfont:draw:' + key); return v === null ? def : (JSON.parse(v) as T) } catch { return def } }
  const [brush, setBrush] = useState<Brush>(() => saved<Brush>('brush', 'round'))
  const [nib, setNib] = useState(() => saved('nib', 40)) // calligraphy nib angle, degrees
  const [shapeKind, setShapeKind] = useState<'line' | 'rect' | 'oval' | 'curve'>(() => saved('shapeKind', 'line'))
  const [shapeFill, setShapeFill] = useState(() => saved('shapeFill', false))
  const [curveN, setCurveN] = useState(0)
  const strokeRef = useRef<null | { last: Pt2; t: number; w: number; acc: number }>(null)
  const shapeDrag = useRef<null | { start: Pt2; base: ImageData }>(null)
  const curve = useRef<null | { pts: Pt2[]; base: ImageData }>(null)
  // box chosen for Beautify (pad pixels); null = the whole letter
  const [sel, setSel] = useState<Shape[]>([]) // selected pieces (boxes and curves), all together
  const [selKind, setSelKind] = useState<'rect' | 'lasso'>('rect')
  const [selShift, setSelShift] = useState<Pt2>([0, 0]) // while the selected part is being dragged
  const [draftShape, setDraftShape] = useState<Shape | null>(null)
  const areaDrag = useRef<null | { start: Pt2; pts: Pt2[]; last: Pt2 }>(null)
  const hasSel = sel.length > 0
  useEffect(() => {
    if (curve.current) finishCurve()
    if (tool !== 'area' && tool !== 'move') {
      setSel([]) // the selection belongs to the Select and Move tools only
      setPanel(false)
    }
  }, [tool])
  // how far the ink was moved since opening: the automatic Start/End dots follow it (set ones are moved for real)
  const [autoShift, setAutoShift] = useState<Pt>([0, 0])
  const shiftRef = useRef<Pt>([0, 0])
  shiftRef.current = autoShift
  const undo = useRef<Step[]>([])
  const redo = useRef<Step[]>([])
  const localSeq = useRef(0)
  const counter = seq ?? localSeq
  const saveRef = useRef<() => Promise<string>>(async () => '')
  const [smooth, setSmooth] = useState(0.5)
  // what Beautify should change
  const [opt, setOpt] = useState({ curves: true, even: true, bold: false })
  const [boldAmt, setBoldAmt] = useState(4)
  const [, setPanel] = useState(false)
  const [penSize, setPenSize] = useState(() => saved('penSize', 14))
  const [eraserSize, setEraserSize] = useState(() => saved('eraserSize', 32))
  useEffect(() => { for (const [k, v] of Object.entries({ brush, nib, shapeKind, shapeFill, penSize, eraserSize })) localStorage.setItem('handfont:draw:' + k, JSON.stringify(v)) }, [brush, nib, shapeKind, shapeFill, penSize, eraserSize])
  const [ver, force] = useState(0)
  const svgRef = useRef<SVGSVGElement>(null)

  const setDirty = (d: boolean) => {
    setDirtyState(d)
    onDirty?.(d)
  }

  // Start / End dots stay available while editing.
  const auto = useMemo(() => (existing ? autoAnchors(existing) : null), [existing])
  const sh = (p: Pt | undefined): Pt | undefined => (p ? [p[0] + autoShift[0], p[1] + autoShift[1]] : undefined)
  const L: Pt | undefined = anchors?.L ?? sh(auto?.L)
  const R: Pt | undefined = anchors?.R ?? sh(auto?.R)
  const showMarkers = !simple && !!existing && !!L && !!R

  const dragMarker = (side: 'L' | 'R') => (e: React.PointerEvent<SVGCircleElement>) => {
    e.stopPropagation()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const r = svgRef.current!.getBoundingClientRect()
      const p: Pt = [
        Math.max(0, Math.min(BOX_W, ((ev.clientX - r.left) / r.width) * BOX_W)),
        Math.max(0, Math.min(BOX_H, ((ev.clientY - r.top) / r.height) * BOX_H)),
      ]
      onAnchors({ ...(anchors ?? {}), [side]: p })
    }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  const lineY = baseline ?? BASELINE_Y
  const dragLine = (e: React.PointerEvent<SVGElement>) => {
    e.stopPropagation()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const r = lineRef.current!.getBoundingClientRect()
      const y = Math.round(Math.max(60, Math.min(BOX_H - 20, ((ev.clientY - r.top) / r.height) * BOX_H)))
      onBaseline(y === BASELINE_Y ? undefined : y)
    }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const lineRef = useRef<SVGSVGElement>(null)

  const blank = () => {
    const ctx = ref.current!.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, BOX_W, BOX_H)
  }
  const reset = () => {
    blank()
    setDirty(false)
    undo.current = []
    redo.current = []
    force((n) => n + 1)
    onChange?.()
  }
  // Opening a letter that is already saved puts it on the canvas as ink, ready to edit.
  useEffect(() => {
    blank()
    undo.current = []
    redo.current = []
    setDirtyState(false)
    setAutoShift([0, 0])
    if (existing) {
      const ctx = ref.current!.getContext('2d')!
      ctx.fillStyle = '#000'
      ctx.fill(new Path2D(existing), 'nonzero')
    }
    force((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot.key])

  const ctx2d = () => ref.current!.getContext('2d', { willReadFrequently: true })!
  const snapshot = () => {
    undo.current.push({ img: ctx2d().getImageData(0, 0, BOX_W, BOX_H), seq: ++counter.current, shift: shiftRef.current })
    if (undo.current.length > 60) undo.current.shift()
    redo.current = []
  }
  const step = (from: Step[], to: Step[]) => {
    const prev = from.pop()
    if (!prev) return
    to.push({ img: ctx2d().getImageData(0, 0, BOX_W, BOX_H), seq: ++counter.current, shift: shiftRef.current })
    ctx2d().putImageData(prev.img, 0, 0)
    setAutoShift(prev.shift)
    setDirty(true)
    force((n) => n + 1)
    onChange?.()
  }
  if (api) {
    api.current = {
      undo: () => step(undo.current, redo.current),
      redo: () => step(redo.current, undo.current),
      lastUndo: () => undo.current[undo.current.length - 1]?.seq ?? 0,
      lastRedo: () => redo.current[redo.current.length - 1]?.seq ?? 0,
      save: () => saveRef.current(),
    }
  }

  // ---- Beautify: smooth the curves and redraw every line with the same width ----
  const beautify = async () => {
    if (!opt.curves && !opt.even && !opt.bold) return
    setBusy(true)
    try {
      // with an area: only the writing inside the box is looked at (the rest is hidden from the tracer)
      let src: HTMLCanvasElement = ref.current!
      if (hasSel) {
        src = document.createElement('canvas')
        src.width = BOX_W
        src.height = BOX_H
        const sc = src.getContext('2d')!
        sc.fillStyle = '#fff'
        sc.fillRect(0, 0, BOX_W, BOX_H)
        sc.save()
        sc.clip(selectionPath(sel))
        sc.drawImage(ref.current!, 0, 0)
        sc.restore()
      }
      const d = await canvasToPath(src)
      const strokes = strokesFromPath(d)
      if (!strokes.length || !strokes.some((st) => st.length)) {
        if (hasSel) alert('There is no writing inside the selection.')
        return
      }
      const even = Math.min(40, Math.max(3, strokeThicknessPx(d)))
      const local = widthLookup(d)
      const delta = opt.bold ? boldAmt : 0
      const shaped = opt.curves ? smoothStrokes(strokes, smooth) : strokes

      snapshot()
      const ctx = ref.current!.getContext('2d')!
      ctx.save()
      if (hasSel) ctx.clip(selectionPath(sel)) // everything below only touches the selected parts
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, BOX_W, BOX_H)
      ctx.strokeStyle = ctx.fillStyle = '#000'
      ctx.lineCap = ctx.lineJoin = 'round'
      for (const st of shaped) {
        // line width at every point: the same everywhere, or the letter's own width (smoothed along the stroke)
        let ws = st.map((q) => (opt.even ? even : local(q[0], q[1])))
        if (!opt.even && ws.length > 2) {
          ws = ws.map((_, i) => {
            let sum = 0, n = 0
            for (let k = Math.max(0, i - 3); k <= Math.min(ws.length - 1, i + 3); k++) { sum += ws[k]; n++ }
            return sum / n
          })
        }
        ws = ws.map((v) => Math.max(2, v + delta))
        if (st.length === 1 || (st.length === 2 && Math.hypot(st[0][0] - st[1][0], st[0][1] - st[1][1]) < 2)) {
          ctx.beginPath()
          ctx.arc(st[0][0], st[0][1], ws[0] / 2, 0, Math.PI * 2)
          ctx.fill()
          continue
        }
        for (let i = 1; i < st.length; i++) {
          ctx.lineWidth = (ws[i - 1] + ws[i]) / 2
          ctx.beginPath()
          ctx.moveTo(st[i - 1][0], st[i - 1][1])
          ctx.lineTo(st[i][0], st[i][1])
          ctx.stroke()
        }
      }
      ctx.restore()
      setDirty(true)
      setPanel(false)
      force((n) => n + 1)
      onChange?.()
    } finally {
      setBusy(false)
    }
  }

  // ---- moving the written letter ----
  const moving = useRef<null | { base: HTMLCanvasElement; x0: number; y0: number; L?: Pt; R?: Pt; shift0: Pt; part?: HTMLCanvasElement; shapes?: Shape[] }>(null)
  const inkCopy = () => {
    const off = document.createElement('canvas')
    off.width = BOX_W
    off.height = BOX_H
    off.getContext('2d')!.putImageData(ctx2d().getImageData(0, 0, BOX_W, BOX_H), 0, 0)
    return off
  }
  const paintShifted = (base: HTMLCanvasElement, dx: number, dy: number, part?: HTMLCanvasElement) => {
    const ctx = ref.current!.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, BOX_W, BOX_H)
    ctx.drawImage(base, part ? 0 : dx, part ? 0 : dy)
    if (part) ctx.drawImage(part, dx, dy)
  }
  // the connected piece of ink under (or just next to) a point: one stroke, one dot ...
  const splitByPartAt = (x: number, y: number) => {
    const full = ctx2d().getImageData(0, 0, BOX_W, BOX_H)
    const mask = new Uint8Array(BOX_W * BOX_H)
    for (let i = 0; i < mask.length; i++) mask[i] = full.data[i * 4] < 128 ? 1 : 0
    const cx = Math.round(x), cy = Math.round(y)
    let hit = -1, best = 1e9
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
      const xx = cx + dx, yy = cy + dy
      if (xx < 0 || yy < 0 || xx >= BOX_W || yy >= BOX_H || !mask[yy * BOX_W + xx]) continue
      const d = dx * dx + dy * dy
      if (d < best) { best = d; hit = yy * BOX_W + xx }
    }
    if (hit < 0) return null // nothing there: the caller moves the whole letter
    const comp = components(mask, BOX_W, BOX_H).find((c) => c.idx.includes(hit))
    if (!comp) return null
    const inPart = new Uint8Array(BOX_W * BOX_H)
    for (const i of comp.idx) inPart[i] = 1
    const part = new ImageData(BOX_W, BOX_H)
    const rest = new ImageData(BOX_W, BOX_H)
    for (let i = 0; i < mask.length; i++) {
      const v = mask[i] && !inPart[i] ? 0 : 255
      rest.data[i * 4] = rest.data[i * 4 + 1] = rest.data[i * 4 + 2] = v
      rest.data[i * 4 + 3] = 255
      if (inPart[i]) part.data[i * 4 + 3] = 255
    }
    const mk = (d: ImageData) => {
      const c = document.createElement('canvas')
      c.width = BOX_W
      c.height = BOX_H
      c.getContext('2d')!.putImageData(d, 0, 0)
      return c
    }
    return { part: mk(part), rest: mk(rest) }
  }

  // split the ink into the selected part (black on transparent) and the rest (black on white)
  const splitBySelection = () => {
    const full = ctx2d().getImageData(0, 0, BOX_W, BOX_H)
    const m = document.createElement('canvas')
    m.width = BOX_W
    m.height = BOX_H
    const mc = m.getContext('2d', { willReadFrequently: true })!
    mc.fillStyle = '#000'
    mc.fill(selectionPath(sel))
    const md = mc.getImageData(0, 0, BOX_W, BOX_H).data
    const part = new ImageData(BOX_W, BOX_H)
    const rest = new ImageData(BOX_W, BOX_H)
    for (let i = 0; i < full.data.length; i += 4) {
      const ink = full.data[i] < 128
      const inSel = md[i + 3] > 127
      const v = ink && !inSel ? 0 : 255
      rest.data[i] = rest.data[i + 1] = rest.data[i + 2] = v
      rest.data[i + 3] = 255
      if (ink && inSel) part.data[i + 3] = 255
    }
    const mk = (d: ImageData) => {
      const c = document.createElement('canvas')
      c.width = BOX_W
      c.height = BOX_H
      c.getContext('2d')!.putImageData(d, 0, 0)
      return c
    }
    return { part: mk(part), rest: mk(rest) }
  }
  // Set Start/End dots move with the ink; automatic ones just follow visually (and re-detect on save).
  const followAnchors = (m: { L?: Pt; R?: Pt; shift0: Pt }, dx: number, dy: number) => {
    setAutoShift([m.shift0[0] + dx, m.shift0[1] + dy])
    if (m.L || m.R) {
      onAnchors({
        ...(m.L ? { L: [m.L[0] + dx, m.L[1] + dy] as Pt } : {}),
        ...(m.R ? { R: [m.R[0] + dx, m.R[1] + dy] as Pt } : {}),
      })
    }
  }
  // ---- shapes, curve, fill bucket ----
  const inkStyle = (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = ctx.strokeStyle = '#000'
    ctx.lineWidth = penSize
    ctx.lineCap = ctx.lineJoin = 'round'
  }
  const paintShape = (a: Pt2, b: Pt2, shift: boolean) => {
    const ctx = ref.current!.getContext('2d')!
    inkStyle(ctx)
    let [x2, y2] = b
    const dx = x2 - a[0], dy = y2 - a[1]
    if (shift) {
      if (shapeKind === 'line') {
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy)
        x2 = a[0] + Math.cos(ang) * len
        y2 = a[1] + Math.sin(ang) * len
      } else {
        const m = Math.max(Math.abs(dx), Math.abs(dy))
        x2 = a[0] + Math.sign(dx || 1) * m
        y2 = a[1] + Math.sign(dy || 1) * m
      }
    }
    ctx.beginPath()
    if (shapeKind === 'line') { ctx.moveTo(a[0], a[1]); ctx.lineTo(x2, y2); ctx.stroke(); return }
    if (shapeKind === 'rect') ctx.rect(Math.min(a[0], x2), Math.min(a[1], y2), Math.abs(x2 - a[0]), Math.abs(y2 - a[1]))
    else ctx.ellipse((a[0] + x2) / 2, (a[1] + y2) / 2, Math.abs(x2 - a[0]) / 2 + 0.01, Math.abs(y2 - a[1]) / 2 + 0.01, 0, 0, Math.PI * 2)
    if (shapeFill) ctx.fill()
    else ctx.stroke()
  }
  // a smooth curve through the clicked points (+ the pointer while it is moving)
  const paintCurve = (extra?: Pt2) => {
    const c = curve.current
    if (!c) return
    const ctx = ref.current!.getContext('2d')!
    ctx.putImageData(c.base, 0, 0)
    const pts = extra ? [...c.pts, extra] : c.pts
    if (!pts.length) return
    inkStyle(ctx)
    ctx.beginPath()
    ctx.moveTo(pts[0][0], pts[0][1])
    if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.01, pts[0][1])
    for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2)
    if (pts.length > 1) ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1])
    ctx.stroke()
  }
  const finishCurve = () => {
    if (!curve.current) return
    paintCurve()
    curve.current = null
    setCurveN(0)
    force((n) => n + 1)
    onChange?.()
  }
  const cancelCurve = () => {
    if (!curve.current) return
    ctx2d().putImageData(curve.current.base, 0, 0)
    curve.current = null
    setCurveN(0)
  }
  const floodFill = (x: number, y: number) => {
    const ctx = ctx2d()
    const img = ctx.getImageData(0, 0, BOX_W, BOX_H), d = img.data
    const sx = Math.round(x), sy = Math.round(y)
    if (sx < 0 || sy < 0 || sx >= BOX_W || sy >= BOX_H) return false
    const ink = (i: number) => d[i * 4] < 128
    const target = ink(sy * BOX_W + sx), v = target ? 255 : 0 // ink turns white, empty turns black
    const seen = new Uint8Array(BOX_W * BOX_H)
    const stack = [sy * BOX_W + sx]
    while (stack.length) {
      const i = stack.pop()!
      if (seen[i] || ink(i) !== target) continue
      seen[i] = 1
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v
      const xx = i % BOX_W
      if (xx > 0) stack.push(i - 1)
      if (xx < BOX_W - 1) stack.push(i + 1)
      if (i >= BOX_W) stack.push(i - BOX_W)
      if (i < BOX_W * (BOX_H - 1)) stack.push(i + BOX_W)
    }
    ctx.putImageData(img, 0, 0)
    return true
  }
  useEffect(() => {
    if (tool !== 'shape') return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Enter') finishCurve()
      if (e.key === 'Escape' && curve.current) { e.stopPropagation(); cancelCurve() }
    }
    document.addEventListener('keydown', k, true)
    return () => document.removeEventListener('keydown', k, true)
  })

  // ---- rotating the letter (or only the selected part) ----
  const [rotDeg, setRotDeg] = useState(0)
  const rot = useRef<null | { base: HTMLCanvasElement; part?: HTMLCanvasElement; cx: number; cy: number; sel: Shape[]; L?: Pt; R?: Pt }>(null)
  const bboxOf = (cv: HTMLCanvasElement, alpha: boolean) => {
    const d = cv.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, BOX_W, BOX_H).data
    let x1 = BOX_W, y1 = BOX_H, x2 = -1, y2 = -1
    for (let y = 0; y < BOX_H; y++) for (let x = 0; x < BOX_W; x++) {
      const i = (y * BOX_W + x) * 4
      if (alpha ? d[i + 3] > 127 : d[i] < 128) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y }
    }
    return x2 < 0 ? null : { x1, y1, x2, y2 }
  }
  const startRot = () => {
    if (rot.current) return
    snapshot()
    const sp = hasSel ? splitBySelection() : null
    const base = sp ? sp.rest : inkCopy()
    const b = bboxOf(sp ? sp.part : base, !!sp)
    rot.current = {
      base, part: sp?.part, sel: sel,
      cx: b ? (b.x1 + b.x2) / 2 : BOX_W / 2, cy: b ? (b.y1 + b.y2) / 2 : BOX_H / 2,
      L: sp ? undefined : anchors?.L, R: sp ? undefined : anchors?.R,
    }
  }
  const applyRot = (deg: number) => {
    const r = rot.current
    if (!r) return
    const ctx = ref.current!.getContext('2d')!
    ctx.save()
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, BOX_W, BOX_H)
    if (r.part) ctx.drawImage(r.base, 0, 0)
    ctx.translate(r.cx, r.cy)
    ctx.rotate((deg * Math.PI) / 180)
    ctx.translate(-r.cx, -r.cy)
    ctx.drawImage(r.part ?? r.base, 0, 0)
    ctx.restore()
    setRotDeg(deg)
    if (r.sel.length) setSel(rotateShapes(r.sel, deg, r.cx, r.cy))
    setDirty(true)
  }
  const endRot = () => {
    const r = rot.current
    if (!r) return
    rot.current = null
    const a = (rotDegRef.current * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
    const turn = (p: Pt): Pt => [r.cx + (p[0] - r.cx) * c - (p[1] - r.cy) * s, r.cy + (p[0] - r.cx) * s + (p[1] - r.cy) * c]
    if ((r.L || r.R) && rotDegRef.current) onAnchors({ ...(r.L ? { L: turn(r.L) } : {}), ...(r.R ? { R: turn(r.R) } : {}) })
    setRotDeg(0)
    force((n) => n + 1)
    onChange?.()
  }
  const rotDegRef = useRef(0)
  rotDegRef.current = rotDeg
  const flip = (h: boolean) => {
    startRot()
    const r = rot.current!
    const ctx = ref.current!.getContext('2d')!
    ctx.save()
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, BOX_W, BOX_H)
    if (r.part) ctx.drawImage(r.base, 0, 0)
    ctx.translate(r.cx, r.cy)
    ctx.scale(h ? -1 : 1, h ? 1 : -1)
    ctx.translate(-r.cx, -r.cy)
    ctx.drawImage(r.part ?? r.base, 0, 0)
    ctx.restore()
    if (r.sel.length) setSel(mirrorShapes(r.sel, h, r.cx, r.cy))
    const m = (q: Pt): Pt => (h ? [2 * r.cx - q[0], q[1]] : [q[0], 2 * r.cy - q[1]])
    if (r.L || r.R) onAnchors({ ...(r.L ? { L: m(r.L) } : {}), ...(r.R ? { R: m(r.R) } : {}) })
    rot.current = null
    setDirty(true)
    force((n) => n + 1)
    onChange?.()
  }

  // ---- width box: extra space left and right of the letter ----
  const inkBox = useMemo(() => (ref.current && !simple ? bboxOf(ref.current, false) : null), [ver, simple])
  const SP = 40 / SCALE // the normal side space, in pad pixels
  const dragPad = (side: 0 | 1) => (e: React.PointerEvent<SVGElement>) => {
    e.stopPropagation()
    if (!inkBox || !onPad) return
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const r = svgRef2.current!.getBoundingClientRect()
      const x = ((ev.clientX - r.left) / r.width) * BOX_W
      const cur: [number, number] = [...(pad ?? [0, 0])] as [number, number]
      const sp = (side === 0 ? slot.joinsLeft : slot.joinsRight) ? 0 : SP // a joining side starts at the join point itself
      const mb = parts.find((q) => q.main) ?? inkBox
      cur[side] = Math.round(Math.max(-sp + 2, Math.min(150, side === 0 ? mb.x1 - sp - x : x - mb.x2 - sp)))
      onPad(cur[0] || cur[1] ? cur : undefined)
    }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const svgRef2 = useRef<SVGSVGElement>(null)
  // top / bottom edge of the box: stretches the letter up or down (the opposite edge stays where it is)
  const dragEdge = (side: 'top' | 'bottom') => (e: React.PointerEvent<SVGElement>) => {
    e.stopPropagation()
    if (!inkBox) return
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    snapshot()
    const base = inkCopy()
    const { y1, y2 } = inkBox
    const L0 = anchors?.L, R0 = anchors?.R
    let ny1 = y1, ny2 = y2
    const move = (ev: PointerEvent) => {
      const r = svgRef2.current!.getBoundingClientRect()
      const y = ((ev.clientY - r.top) / r.height) * BOX_H
      if (side === 'top') { ny1 = Math.min(y, y2 - 12); ny2 = y2 } else { ny2 = Math.max(y, y1 + 12); ny1 = y1 }
      const ctx = ref.current!.getContext('2d')!
      ctx.save()
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, BOX_W, BOX_H)
      const k = (ny2 - ny1) / Math.max(1, y2 - y1)
      ctx.translate(0, ny1)
      ctx.scale(1, k)
      ctx.translate(0, -y1)
      ctx.drawImage(base, 0, 0)
      ctx.restore()
      setDirty(true)
      setEdgeBox([ny1, ny2])
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      const k = (ny2 - ny1) / Math.max(1, y2 - y1)
      const mapY = (q: Pt): Pt => [q[0], ny1 + (q[1] - y1) * k]
      if ((L0 || R0) && k !== 1) onAnchors({ ...(L0 ? { L: mapY(L0) } : {}), ...(R0 ? { R: mapY(R0) } : {}) })
      setEdgeBox(null)
      force((n) => n + 1)
      onChange?.()
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const [edgeBox, setEdgeBox] = useState<[number, number] | null>(null)

  // ---- parts: a letter made of separate pieces (body on the line, a mark above, dots ...), each with its own box ----
  type Box = { x1: number; y1: number; x2: number; y2: number }
  const maskOf = () => {
    const d = ctx2d().getImageData(0, 0, BOX_W, BOX_H).data
    const m = new Uint8Array(BOX_W * BOX_H)
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4] < 128 ? 1 : 0
    return m
  }
  // the part that sits on the writing line (the biggest one touching it) is the main part: it follows the joining rules
  const mainOf = (cs: { n: number; x1: number; y1: number; x2: number; y2: number }[]) => pickMain(cs, lineY, mainAt)
  const parts = useMemo(() => {
    if (!ref.current || simple) return []
    const cs = components(maskOf(), BOX_W, BOX_H).filter((c) => c.n >= 40)
    const mi = mainOf(cs)
    return cs.map((c, i) => ({ seed: c.idx[0], x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, main: i === mi }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, simple, lineY, mainAt])
  const [scope, setScope] = useState<'border' | 'main' | 'others'>('border')
  const [ptab, setPtab] = useState<'draw' | 'select' | 'move' | 'parts' | 'size' | 'help'>('draw')
  const [partAt, setPartAt] = useState<[number, number] | null>(null) // roughly where the selected part is
  const [liveBox, setLiveBox] = useState<Box | null>(null)
  const mainIdx = parts.findIndex((q) => q.main)
  const selPart = useMemo(() => {
    if (parts.length < 2 || scope === 'border') return -1
    if (scope === 'main') return mainIdx
    const others = parts.map((q, i) => ({ q, i })).filter((x) => !x.q.main)
    if (partAt) {
      let b = -1, bd = 1e9
      others.forEach(({ q, i }) => { const d = Math.hypot((q.x1 + q.x2) / 2 - partAt[0], (q.y1 + q.y2) / 2 - partAt[1]); if (d < bd) { bd = d; b = i } })
      if (b >= 0 && bd < 80) return b
    }
    return others[0]?.i ?? -1
  }, [parts, partAt, scope, mainIdx])
  const dragPart = (kind: 'l' | 'r' | 't' | 'b' | 'move') => (e: React.PointerEvent<SVGElement>) => {
    e.stopPropagation()
    const target = parts[selPart]
    if (!target) return
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    snapshot()
    const all = components(maskOf(), BOX_W, BOX_H)
    const mi = mainOf(all.filter((c) => c.n >= 40).length ? all : all)
    const ti = all.findIndex((c) => c.idx[0] === target.seed)
    if (ti < 0) return
    const isMain = ti === mi
    const cvs = all.map((c) => {
      const cv = document.createElement('canvas')
      cv.width = BOX_W
      cv.height = BOX_H
      const id = new ImageData(BOX_W, BOX_H)
      for (const i of c.idx) id.data[i * 4 + 3] = 255
      cv.getContext('2d')!.putImageData(id, 0, 0)
      return cv
    })
    const b0: Box[] = all.map((c) => ({ x1: c.x1, y1: c.y1, x2: c.x2 + 1, y2: c.y2 + 1 }))
    let nb: Box[] = b0.map((b) => ({ ...b }))
    const bt = b0[ti]
    const rect = svgRef2.current!.getBoundingClientRect()
    const start = { x: ((e.clientX - rect.left) / rect.width) * BOX_W, y: ((e.clientY - rect.top) / rect.height) * BOX_H }
    let tbox: Box = { ...bt }
    const paint = () => {
      const ctx = ref.current!.getContext('2d')!
      ctx.save()
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, BOX_W, BOX_H)
      all.forEach((_, i) => {
        const s = b0[i], d = nb[i]
        ctx.drawImage(cvs[i], s.x1, s.y1, s.x2 - s.x1, s.y2 - s.y1, d.x1, d.y1, Math.max(1, d.x2 - d.x1), Math.max(1, d.y2 - d.y1))
      })
      ctx.restore()
    }
    const move = (ev: PointerEvent) => {
      const x = ((ev.clientX - rect.left) / rect.width) * BOX_W, y = ((ev.clientY - rect.top) / rect.height) * BOX_H
      const t = { ...bt }
      if (kind === 'move') { const dx = x - start.x, dy = y - start.y; t.x1 += dx; t.x2 += dx; t.y1 += dy; t.y2 += dy }
      if (kind === 'l') t.x1 = Math.min(x, t.x2 - 8)
      if (kind === 'r') t.x2 = Math.max(x, t.x1 + 8)
      if (kind === 't') t.y1 = Math.min(y, t.y2 - 8)
      if (kind === 'b') t.y2 = Math.max(y, t.y1 + 8)
      tbox = t
      nb = b0.map((b, i) => {
        if (i === ti) return t
        if (!isMain) return { ...b }
        // the other parts keep their place relative to the main one
        const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2
        const mx = t.x1 + ((cx - bt.x1) / (bt.x2 - bt.x1)) * (t.x2 - t.x1), my = t.y1 + ((cy - bt.y1) / (bt.y2 - bt.y1)) * (t.y2 - t.y1)
        return { x1: b.x1 + mx - cx, x2: b.x2 + mx - cx, y1: b.y1 + my - cy, y2: b.y2 + my - cy }
      })
      paint()
      setLiveBox(t)
      setDirty(true)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      if (isMain && (anchors?.L || anchors?.R)) {
        const sx = (tbox.x2 - tbox.x1) / (bt.x2 - bt.x1), sy = (tbox.y2 - tbox.y1) / (bt.y2 - bt.y1)
        const m = (q: Pt): Pt => [tbox.x1 + (q[0] - bt.x1) * sx, tbox.y1 + (q[1] - bt.y1) * sy]
        onAnchors({ ...(anchors.L ? { L: m(anchors.L) } : {}), ...(anchors.R ? { R: m(anchors.R) } : {}) })
      }
      setPartAt([(tbox.x1 + tbox.x2) / 2, (tbox.y1 + tbox.y2) / 2])
      if (isMain && mainAt) onMainAt?.([(tbox.x1 + tbox.x2) / 2, (tbox.y1 + tbox.y2) / 2])
      setLiveBox(null)
      force((n) => n + 1)
      onChange?.()
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  const nudge = (dx: number, dy: number) => {
    snapshot()
    if (hasSel) {
      const { part, rest } = splitBySelection()
      paintShifted(rest, dx, dy, part)
      setSel(translateShapes(sel, dx, dy))
      setDirty(true)
      force((n) => n + 1)
      onChange?.()
      return
    }
    const m = { L: anchors?.L, R: anchors?.R, shift0: shiftRef.current }
    paintShifted(inkCopy(), dx, dy)
    followAnchors(m, dx, dy)
    setDirty(true)
    force((n) => n + 1)
    onChange?.()
  }
  // put the letter in the middle (left/right) of the pad
  const centre = () => {
    const d = ctx2d().getImageData(0, 0, BOX_W, BOX_H).data
    let x1 = BOX_W, x2 = -1
    for (let y = 0; y < BOX_H; y++) for (let x = 0; x < BOX_W; x++) if (d[(y * BOX_W + x) * 4] < 128) { if (x < x1) x1 = x; if (x > x2) x2 = x }
    if (x2 < 0) return
    nudge(Math.round(BOX_W / 2 - (x1 + x2) / 2), 0)
  }
  useEffect(() => {
    if (tool !== 'move') return
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
      const step = e.shiftKey ? 10 : 2
      const m: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
      if (m[e.key]) {
        e.preventDefault()
        nudge(...m[e.key])
      }
    }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  })

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * BOX_W, y: ((e.clientY - r.top) / r.height) * BOX_H }
  }
  // calligraphy: a flat nib held at a fixed angle, swept from a to b
  const nibSeg = (ctx: CanvasRenderingContext2D, a: Pt2, b: Pt2) => {
    const th = (-nib * Math.PI) / 180, h = penSize * 0.75
    const nx = Math.cos(th) * h, ny = Math.sin(th) * h
    ctx.fillStyle = ctx.strokeStyle = '#000'
    ctx.lineWidth = 2
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(a[0] - nx, a[1] - ny)
    ctx.lineTo(a[0] + nx, a[1] + ny)
    ctx.lineTo(b[0] + nx, b[1] + ny)
    ctx.lineTo(b[0] - nx, b[1] - ny)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  // Artistic brushes. The drawing becomes the outline of a font, so every mark is solid black or white; the texture comes from
  // the shapes themselves. Each stroke is painted on its own layer (so a brush can cut holes in its own stroke only) and laid
  // over what was there before.
  const TEXTURED: Brush[] = ['water', 'spray', 'charcoal', 'dry', 'sketch', 'dots']
  const tex = useRef<null | { base: ImageData; layer: HTMLCanvasElement; lc: CanvasRenderingContext2D; bristles: { off: number; w: number; on: boolean }[]; lines: number[]; acc: number; kind: Brush; pts: Pt2[]; seed: number; last?: Pt2 }>(null)
  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5 // -1..1, most values near 0
  const texStart = (ctx: CanvasRenderingContext2D, kind: Brush) => {
    const layer = document.createElement('canvas')
    layer.width = BOX_W
    layer.height = BOX_H
    const size = penSize
    const n = Math.max(5, Math.round(size / 2.4))
    tex.current = {
      base: ctx.getImageData(0, 0, BOX_W, BOX_H), layer, lc: layer.getContext('2d')!, kind, acc: 0,
      bristles: Array.from({ length: n }, (_, i) => ({ off: ((i + 0.5) / n - 0.5) * size * 1.15 + rnd(-0.7, 0.7), w: rnd(1.4, 3.1), on: Math.random() < 0.85 })),
      lines: [rnd(-0.32, 0.32) * size, rnd(-0.32, 0.32) * size, rnd(-0.32, 0.32) * size],
      pts: [], seed: Math.floor(Math.random() * 1e9),
    }
  }
  const seeded = (a0: number) => () => { let a = (a0 += 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  // watercolour and charcoal are painted again from the whole stroke every time, so that cutting into the stroke never leaves gaps
  // from the next blob; the same seed gives the same texture each time.
  const renderWhole = (T: NonNullable<typeof tex.current>) => {
    const { lc, kind, pts } = T
    const size = penSize, R = seeded(T.seed)
    const r = (a: number, b: number) => a + R() * (b - a)
    const g = () => (R() + R() + R() - 1.5) / 1.5
    lc.globalCompositeOperation = 'source-over'
    lc.clearRect(0, 0, BOX_W, BOX_H)
    lc.fillStyle = '#000'
    const dot = (x: number, y: number, rad: number) => { lc.beginPath(); lc.arc(x, y, Math.max(0.7, rad), 0, Math.PI * 2); lc.fill() }
    const cut = (x: number, y: number, rad: number) => { lc.globalCompositeOperation = 'destination-out'; dot(x, y, rad); lc.globalCompositeOperation = 'source-over' }
    if (kind === 'water') {
      for (const [x, y] of pts) {
        dot(x + r(-1, 1) * size * 0.1, y + r(-1, 1) * size * 0.1, size * r(0.5, 0.62))
        if (R() < 0.25) { const ang = r(0, Math.PI * 2); dot(x + Math.cos(ang) * size * 0.78, y + Math.sin(ang) * size * 0.78, size * r(0.07, 0.17)) }
      }
      // the wash dries paler in the middle, leaving a dark rim; here and there the pigment pools and stays dark
      let pool = false
      const pooled: boolean[] = []
      for (const [x, y] of pts) {
        if (R() < 0.07) pool = !pool
        pooled.push(pool)
        if (!pool) cut(x, y, size * 0.36 * r(0.9, 1.08))
      }
      pts.forEach(([x, y], i) => {
        if (pooled[i] || R() < 0.45) return
        const ang = r(0, Math.PI * 2), d = Math.abs(g()) * size * 0.26 // granulation inside the pale part
        dot(x + Math.cos(ang) * d, y + Math.sin(ang) * d, r(0.8, 2.1))
      })
    } else if (kind === 'charcoal') {
      for (const [x, y] of pts) {
        dot(x + r(-1, 1) * size * 0.08, y + r(-1, 1) * size * 0.08, size * r(0.34, 0.46))
        for (let k = 0; k < 3; k++) dot(x + r(-1, 1) * size * 0.52, y + r(-1, 1) * size * 0.52, size * r(0.05, 0.14))
      }
      // paper grain: tiny gaps all over the stroke
      for (const [x, y] of pts) for (let k = 0; k < Math.ceil(size * 0.45); k++) cut(x + r(-1, 1) * size * 0.5, y + r(-1, 1) * size * 0.5, r(0.7, 1.7))
    }
  }
  const texSeg = (ctx: CanvasRenderingContext2D, a: Pt2, b: Pt2) => {
    const Tt = tex.current
    if (Tt && (Tt.kind === 'water' || Tt.kind === 'charcoal')) {
      const step = Math.max(2, penSize * 0.2)
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const n = Math.max(1, Math.ceil(len / step))
      for (let i = Tt.pts.length ? 1 : 0; i <= n; i++) Tt.pts.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])
      renderWhole(Tt)
      ctx.putImageData(Tt.base, 0, 0)
      ctx.drawImage(Tt.layer, 0, 0)
      return
    }
    const T = tex.current
    if (!T) return
    const { lc, kind } = T
    const size = penSize
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const nx = len ? -(b[1] - a[1]) / len : 0, ny = len ? (b[0] - a[0]) / len : 1 // across the stroke
    const stepLen = Math.max(1.5, size * (kind === 'spray' ? 0.4 : 0.2))
    const n = Math.max(1, Math.ceil(len / stepLen))
    const dot = (x: number, y: number, r: number) => { lc.beginPath(); lc.arc(x, y, Math.max(0.7, r), 0, Math.PI * 2); lc.fill() }
    lc.globalCompositeOperation = 'source-over'
    lc.fillStyle = lc.strokeStyle = '#000'
    if (kind === 'dry') {
      // bristles: long thin streaks that run along the stroke, each one lifting off and touching down again
      lc.lineCap = 'round'
      for (const br of T.bristles) {
        if (Math.random() < (br.on ? 0.035 : 0.1)) br.on = !br.on
        if (!br.on) continue
        lc.lineWidth = br.w
        lc.beginPath()
        lc.moveTo(a[0] + nx * br.off, a[1] + ny * br.off)
        lc.lineTo(b[0] + nx * br.off, b[1] + ny * br.off)
        lc.stroke()
      }
    } else if (kind === 'sketch') {
      // a pencil sketch: three loose lines that wander a little, drawn over each other
      lc.lineCap = 'round'
      lc.lineWidth = Math.max(1.6, size * 0.09)
      T.lines.forEach((off, i) => {
        lc.beginPath()
        lc.moveTo(a[0] + nx * off + rnd(-0.9, 0.9), a[1] + ny * off + rnd(-0.9, 0.9))
        lc.lineTo(b[0] + nx * off + rnd(-0.9, 0.9) * (1 + i * 0.3), b[1] + ny * off + rnd(-0.9, 0.9) * (1 + i * 0.3))
        lc.stroke()
      })
    } else if (kind === 'dots') {
      T.acc += len
      if (T.acc >= size * 1.7 || len === 0) { dot(b[0], b[1], size * 0.45); T.acc = 0 }
    } else {
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t
        if (kind === 'spray') {
          // a mist: dense in the middle, thinning out towards the edge
          for (let k = 0; k < Math.ceil(size * 0.55); k++) {
            const ang = rnd(0, Math.PI * 2), rr = Math.abs(gauss()) * size * 1.15
            dot(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr, rnd(0.9, 1.9))
          }
        }
      }
      lc.globalCompositeOperation = 'source-over'
    }
    ctx.putImageData(T.base, 0, 0)
    ctx.drawImage(T.layer, 0, 0)
  }
  const down = (e: React.PointerEvent) => {
    if (tool === 'area') {
      const p0 = pos(e)
      ref.current!.setPointerCapture(e.pointerId)
      areaDrag.current = { start: [p0.x, p0.y], pts: [[p0.x, p0.y]], last: [p0.x, p0.y] }
      setDraftShape(null)
      return
    }
    if (tool === 'fill') {
      const p0 = pos(e)
      snapshot()
      if (floodFill(p0.x, p0.y)) { setDirty(true); force((n) => n + 1); onChange?.() } else undo.current.pop()
      return
    }
    if (tool === 'shape') {
      const p0 = pos(e)
      if (shapeKind === 'curve') {
        if (!curve.current) {
          snapshot()
          curve.current = { pts: [], base: ctx2d().getImageData(0, 0, BOX_W, BOX_H) }
        }
        curve.current.pts.push([p0.x, p0.y])
        setCurveN(curve.current.pts.length)
        paintCurve()
        setDirty(true)
        return
      }
      snapshot()
      ref.current!.setPointerCapture(e.pointerId)
      shapeDrag.current = { start: [p0.x, p0.y], base: ctx2d().getImageData(0, 0, BOX_W, BOX_H) }
      setDirty(true)
      return
    }
    snapshot()
    if (tool === 'move') {
      ref.current!.setPointerCapture(e.pointerId)
      const p0 = pos(e)
      if (hasSel) {
        // only the selected part moves; the rest stays where it is
        const { part, rest } = splitBySelection()
        moving.current = { base: rest, part, shapes: sel, x0: p0.x, y0: p0.y, shift0: shiftRef.current }
      } else {
        // grab a part directly (a stroke, a dot): only that piece moves. Grab empty space: the whole letter moves.
        const one = splitByPartAt(p0.x, p0.y)
        moving.current = one
          ? { base: one.rest, part: one.part, x0: p0.x, y0: p0.y, shift0: shiftRef.current }
          : { base: inkCopy(), x0: p0.x, y0: p0.y, L: anchors?.L, R: anchors?.R, shift0: shiftRef.current }
      }
      setDirty(true)
      return
    }
    drawing.current = true
    ref.current!.setPointerCapture(e.pointerId)
    const ctx = ref.current!.getContext('2d')!
    const p = pos(e)
    const eraser = tool === 'eraser'
    ctx.fillStyle = eraser ? '#fff' : '#000'
    strokeRef.current = { last: [p.x, p.y], t: performance.now(), w: penSize, acc: 0 }
    if (!eraser && brush === 'calli') nibSeg(ctx, [p.x, p.y], [p.x, p.y])
    else if (!eraser && TEXTURED.includes(brush)) { texStart(ctx, brush); texSeg(ctx, [p.x, p.y], [p.x, p.y]) }
    else {
      const w0 = eraser ? eraserSize : brush === 'pencil' ? Math.max(3, penSize * 0.45) : brush === 'brush' ? penSize * 0.9 : penSize
      ctx.beginPath()
      if (!eraser && brush === 'marker') ctx.rect(p.x - w0 / 2, p.y - w0 / 2, w0, w0)
      else ctx.arc(p.x, p.y, w0 / 2, 0, Math.PI * 2)
      ctx.fill()
    }
    setDirty(true)
  }
  const move = (e: React.PointerEvent) => {
    if (areaDrag.current) {
      const p = pos(e), a = areaDrag.current
      a.last = [p.x, p.y]
      if (selKind === 'rect') setDraftShape({ t: 'r', x1: Math.min(a.start[0], p.x), y1: Math.min(a.start[1], p.y), x2: Math.max(a.start[0], p.x), y2: Math.max(a.start[1], p.y) })
      else {
        const last = a.pts[a.pts.length - 1]
        if (Math.hypot(p.x - last[0], p.y - last[1]) > 3) a.pts.push([p.x, p.y])
        setDraftShape({ t: 'l', pts: [...a.pts] })
      }
      return
    }
    const mv = moving.current
    if (mv) {
      const p = pos(e)
      const dx = Math.round(p.x - mv.x0), dy = Math.round(p.y - mv.y0)
      paintShifted(mv.base, dx, dy, mv.part)
      if (mv.part) {
        if (mv.shapes) setSelShift([dx, dy])
      } else followAnchors(mv, dx, dy)
      return
    }
    if (shapeDrag.current) {
      const p = pos(e)
      ctx2d().putImageData(shapeDrag.current.base, 0, 0)
      paintShape(shapeDrag.current.start, [p.x, p.y], e.shiftKey)
      return
    }
    if (curve.current) {
      const p = pos(e)
      paintCurve([p.x, p.y])
      return
    }
    if (!drawing.current) return
    const ctx = ref.current!.getContext('2d')!
    const p = pos(e)
    const st = strokeRef.current
    if (!st) return
    const a = st.last, b: Pt2 = [p.x, p.y]
    const now = performance.now()
    const eraser = tool === 'eraser'
    if (!eraser && brush === 'calli') {
      nibSeg(ctx, a, b)
    } else if (!eraser && TEXTURED.includes(brush)) {
      texSeg(ctx, a, b)
    } else {
      const press = e.pressure && e.pointerType === 'pen' ? e.pressure * 1.6 : 1
      let w = eraser ? eraserSize : brush === 'pencil' ? Math.max(3, penSize * 0.45) : penSize * press
      if (!eraser && brush === 'brush') {
        const v = Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(1, now - st.t) // px per ms: fast = thin
        w = st.w * 0.75 + penSize * press * Math.min(1.5, Math.max(0.4, 1.6 - v * 0.9)) * 0.25
      }
      st.w = w
      ctx.strokeStyle = eraser ? '#fff' : '#000'
      ctx.lineWidth = w
      ctx.lineCap = !eraser && brush === 'marker' ? 'square' : 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(a[0], a[1])
      ctx.lineTo(b[0], b[1])
      ctx.stroke()
    }
    st.last = b
    st.t = now
  }
  const up = () => {
    if (areaDrag.current) {
      const a = areaDrag.current
      areaDrag.current = null
      const shape = finishDrag(selKind, a.start, a.pts, a.last)
      setDraftShape(null)
      if (shape) setSel((cur) => [...cur, shape]) // another piece is added to the selection
      else setSel([]) // a plain click clears the selection
      return
    }
    if (moving.current) {
      const mv = moving.current
      if (mv.part && mv.shapes) setSel(translateShapes(mv.shapes, selShift[0], selShift[1]))
      if (mv.part) setSelShift([0, 0])
      moving.current = null
      force((n) => n + 1)
      onChange?.()
      return
    }
    if (shapeDrag.current) {
      shapeDrag.current = null
      force((n) => n + 1)
      onChange?.()
      return
    }
    if (!drawing.current) return
    drawing.current = false
    tex.current = null
    strokeRef.current = null
    force((n) => n + 1)
    onChange?.()
  }

  const save = async () => {
    setBusy(true)
    try {
      return await canvasToPath(ref.current!)
    } finally {
      setBusy(false)
    }
  }
  saveRef.current = save
  const photo = async (f?: File) => {
    if (!f) return
    setBusy(true)
    try {
      snapshot()
      const c = await photoToCanvas(f)
      if (!c) {
        undo.current.pop() // nothing changed
        alert('I could not find any writing in that photo. Try a closer, brighter photo with dark ink on plain paper.')
        return
      }
      ref.current!.getContext('2d')!.drawImage(c, 0, 0)
      setDirty(true)
      setTool('move') // so the letter can be nudged into place right away
      onChange?.()
    } finally {
      setBusy(false)
    }
  }

  // a round dial: drag round the circle to turn the letter, the angle is shown in the middle
  const dial = useRef<null | { a0: number; cx: number; cy: number }>(null)
  const dialAngle = (e: React.PointerEvent) => {
    const d = dial.current!
    let a = (Math.atan2(e.clientX - d.cx, -(e.clientY - d.cy)) * 180) / Math.PI - d.a0
    a = ((a + 540) % 360) - 180
    return Math.round(e.shiftKey ? Math.round(a / 15) * 15 : a)
  }
  const dialDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    dial.current = { a0: (Math.atan2(e.clientX - cx, -(e.clientY - cy)) * 180) / Math.PI, cx, cy }
    e.currentTarget.setPointerCapture(e.pointerId)
    startRot()
  }
  const dialMove = (e: React.PointerEvent) => { if (dial.current) applyRot(dialAngle(e)) }
  const dialUp = () => { if (dial.current) { dial.current = null; endRot() } }
  const rad = (rotDeg * Math.PI) / 180
  const rotUI = (
  <span className="rotbox" title="Turn the letter (or only the selected part): drag round the dial. Hold Shift to turn in steps of 15°.">
    <svg className="dial" viewBox="0 0 80 80" width="76" height="76" onPointerDown={dialDown} onPointerMove={dialMove} onPointerUp={dialUp} onPointerCancel={dialUp}>
      <circle cx="40" cy="40" r="34" className="dial-ring" />
      {Array.from({ length: 24 }, (_, i) => {
        const a = (i * 15 * Math.PI) / 180, major = i % 6 === 0
        return <line key={i} x1={40 + Math.sin(a) * (major ? 27 : 30)} y1={40 - Math.cos(a) * (major ? 27 : 30)} x2={40 + Math.sin(a) * 34} y2={40 - Math.cos(a) * 34} className={major ? 'dial-tick major' : 'dial-tick'} />
      })}
      <line x1="40" y1="40" x2={40 + Math.sin(rad) * 28} y2={40 - Math.cos(rad) * 28} className="dial-hand" />
      <circle cx={40 + Math.sin(rad) * 28} cy={40 - Math.cos(rad) * 28} r="6" className="dial-knob" />
      <text x="40" y="45" textAnchor="middle" className="dial-text">{rotDeg > 0 ? '+' : ''}{rotDeg}°</text>
    </svg>
    <span className="rotbtns">
      <button onClick={() => flip(true)} title="Flip left ↔ right">⇋ Flip</button>
      <button onClick={() => flip(false)} title="Flip up ↕ down">⇅ Flip</button>
    </span>
  </span>
  )
  const gl = slot.joinsLeft ? '#18a058' : '#d0d5dd'
  const gr = slot.joinsRight ? '#18a058' : '#d0d5dd'
  return (
    <div className={'pad' + (simple ? ' simple' : '')} data-tab={ptab}>
      <div className="padactions">
        <div className="seg">
          <button title="Undo (Cmd/Ctrl+Z)" disabled={!undo.current.length} onClick={() => step(undo.current, redo.current)}>↶</button>
          <button title="Redo (Shift+Cmd/Ctrl+Z)" disabled={!redo.current.length} onClick={() => step(redo.current, undo.current)}>↷</button>
        </div>
        <button onClick={reset}>Clear</button>
        <label className="btn">
          📷 Photo
          <input type="file" accept="image/*" hidden onChange={(e) => photo(e.target.files?.[0])} />
        </label>
      </div>
      {!simple && (
        <div className="ptabs" role="tablist">
          {([['draw', '✎', 'Draw'], ['select', '⬚', 'Select'], ['move', '✥', 'Move'], ['parts', '▭', 'Parts'], ['size', '⇕', 'Size'], ['help', '?', 'Help']] as const).map(([id, ico, label]) => (
            <button key={id} role="tab" aria-selected={ptab === id} className={ptab === id ? 'on' : ''} onClick={() => { setPtab(id); if (id === 'select') setTool('area'); else if (id === 'move') setTool('move'); else if (id === 'draw' && (tool === 'area' || tool === 'move')) setTool('pen') }}><span>{ico}</span>{label}</button>
          ))}
        </div>
      )}
      <div className="toolbar">
        {(simple || (tool !== 'area' && tool !== 'move')) && <div className="seg">
          <button className={tool === 'pen' ? 'on' : ''} onClick={() => setTool('pen')}>✎ Brush</button>
          <button className={tool === 'eraser' ? 'on' : ''} onClick={() => setTool('eraser')}>⌫ Eraser</button>
          <button className={tool === 'shape' ? 'on' : ''} onClick={() => setTool('shape')} title="Draw a line, box, oval or a smooth curve">▱ Shape</button>
          <button className={tool === 'fill' ? 'on' : ''} onClick={() => setTool('fill')} title="Click inside a closed outline to fill it (click on ink to turn it into empty space)">🪣 Fill</button>
          {simple && <button className={tool === 'area' ? 'on' : ''} onClick={() => setTool('area')} title="Select one or more parts">⬚ Select</button>}
          {simple && <button className={tool === 'move' ? 'on' : ''} onClick={() => setTool('move')} title="Drag to move the letter">✥ Move</button>}
        </div>}
        {tool === 'area' ? (
          <span className="sz movehelp">
            <span className="seg">
              <button className={selKind === 'rect' ? 'on' : ''} onClick={() => setSelKind('rect')} title="Drag a box">▭ Box</button>
              <button className={selKind === 'lasso' ? 'on' : ''} onClick={() => setSelKind('lasso')} title="Draw round the part you want">〰 Curve</button>
            </span>
            <small>{hasSel ? `${sel.length} piece${sel.length === 1 ? '' : 's'} · drag to add more` : 'drag to select a part'}</small>
            {hasSel && <button className="link" onClick={() => setSel([])}>clear</button>}
            {hasSel && rotUI}
          </span>
        ) : tool === 'move' ? (
          <span className="sz movehelp">
            <button onClick={centre} title="Centre the letter left/right" disabled={hasSel}>↔ Centre</button>
            {rotUI}
            <small>{hasSel ? 'moving only the selected part' : 'drag a part to move just it · drag empty space to move all'}</small>
          </span>
        ) : tool === 'fill' ? (
          <span className="sz movehelp"><small>click inside a closed shape to fill it · click on ink to empty it</small></span>
        ) : (
        <>
        {tool === 'pen' && (
          <span className="sz movehelp">
            <select value={brush} onChange={(e) => setBrush(e.target.value as Brush)} title="Pen type">
              <option value="round">Pen (round, even)</option>
              <option value="pencil">Pencil (thin)</option>
              <option value="marker">Marker (square)</option>
              <option value="brush">Ink brush (speed &amp; pressure)</option>
              <option value="calli">Calligraphy (flat nib)</option>
              <option value="water">Watercolour (pale wash, dark rim)</option>
              <option value="spray">Spray (soft mist of dots)</option>
              <option value="charcoal">Charcoal (grainy, ragged)</option>
              <option value="dry">Dry brush (streaks)</option>
              <option value="sketch">Sketch (loose pencil lines)</option>
              <option value="dots">Dotted line</option>
            </select>
            {brush === 'calli' && (
              <label className="sz" title="Angle of the flat nib">angle <input type="range" min={0} max={90} value={nib} onChange={(e) => setNib(+e.target.value)} /> <small>{nib}°</small></label>
            )}
          </span>
        )}
        {tool === 'shape' && (
          <span className="sz movehelp">
            <span className="seg">
              {(['line', 'rect', 'oval', 'curve'] as const).map((k) => (
                <button key={k} className={shapeKind === k ? 'on' : ''} onClick={() => { if (curve.current) finishCurve(); setShapeKind(k) }}>{{ line: '／ Line', rect: '▭ Box', oval: '◯ Oval', curve: '〜 Curve' }[k]}</button>
              ))}
            </span>
            {shapeKind !== 'line' && shapeKind !== 'curve' && <label className="check"><input type="checkbox" checked={shapeFill} onChange={(e) => setShapeFill(e.target.checked)} /> Filled</label>}
            {shapeKind === 'curve' && (curveN ? <><button className="primary" onClick={finishCurve}>✓ Finish curve</button><button onClick={cancelCurve}>Cancel</button></> : <small>click points, the line bends through them · Enter finishes</small>)}
            {shapeKind !== 'curve' && <small>hold Shift for straight / square / round</small>}
          </span>
        )}
        <label className="sz" title={tool !== 'eraser' ? 'Brush size' : 'Eraser size'}>
          <i className="dotpreview" style={{ width: Math.max(4, (tool !== 'eraser' ? penSize : eraserSize) * 0.7), height: Math.max(4, (tool !== 'eraser' ? penSize : eraserSize) * 0.7), background: tool !== 'eraser' ? '#111827' : '#fff', borderColor: tool !== 'eraser' ? '#111827' : '#98a2b3' }} />
          <input
            type="range"
            min={tool !== 'eraser' ? 4 : 10}
            max={tool !== 'eraser' ? 32 : 80}
            value={tool !== 'eraser' ? penSize : eraserSize}
            onChange={(e) => (tool !== 'eraser' ? setPenSize(+e.target.value) : setEraserSize(+e.target.value))}
          />
        </label>
        </>
        )}
        {tool === 'area' && <div className="beautify open">
          {(
            <div className="bpanel">
              <b>✨ Beautify{hasSel ? ' the selection' : ' the whole letter'}</b>
              <label><input type="checkbox" checked={opt.curves} onChange={(e) => setOpt({ ...opt, curves: e.target.checked })} /> Curves <small>(remove wobble)</small></label>
              {opt.curves && (
                <label className="sub"><span>Smoothness</span><input type="range" min={0} max={1} step={0.05} value={smooth} onChange={(e) => setSmooth(+e.target.value)} /></label>
              )}
              <label><input type="checkbox" checked={opt.even} onChange={(e) => setOpt({ ...opt, even: e.target.checked })} /> Same width everywhere <small>(thick/thin parts match)</small></label>
              <label><input type="checkbox" checked={opt.bold} onChange={(e) => setOpt({ ...opt, bold: e.target.checked })} /> Boldness <small>(thicker or thinner)</small></label>
              {opt.bold && (
                <label className="sub"><span>{boldAmt > 0 ? '+' : ''}{boldAmt}</span><input type="range" min={-6} max={16} value={boldAmt} onChange={(e) => setBoldAmt(+e.target.value)} /></label>
              )}
              <small className="where">{hasSel ? 'Only inside the selection.' : 'Whole letter. Use ⬚ Select to pick parts.'}</small>
              <div className="brow">
                <button className="primary" disabled={busy || (!opt.curves && !opt.even && !opt.bold)} onClick={beautify}>Apply</button>
              </div>
            </div>
          )}
        </div>}
      </div>
      {!simple && (
        <div className="parttabs">
          <div className="seg">
            <button className={scope === 'border' ? 'on' : ''} onClick={() => setScope('border')}>▭ Border</button>
            <button className={scope === 'main' ? 'on' : ''} disabled={parts.length < 2} onClick={() => setScope('main')} title={parts.length < 2 ? 'This letter has only one part' : 'Choose which part is the main one'}>★ Main part</button>
            <button className={scope === 'others' ? 'on' : ''} disabled={parts.length < 2} onClick={() => setScope('others')} title={parts.length < 2 ? 'This letter has only one part' : 'Place the other parts'}>◌ Other parts</button>
          </div>
          <small>
            {scope === 'border' && 'Drag the purple handles. The letter’s width follows this border (left/right); top/bottom stretch the whole letter.'}
            {scope === 'main' && 'Click the part that sits on the line. It decides how the letter joins its neighbours and how wide it is.'}
            {scope === 'others' && 'Click a part, then drag its handles to resize it or ✥ to move it. It keeps this place relative to the main part.'}
            {parts.length < 2 && ' (Draw a second part, like a mark or dot, to use the other tabs.)'}
          </small>
          {scope === 'main' && mainAt && onMainAt && <button className="link" onClick={() => onMainAt(undefined)}>Back to automatic</button>}
        </div>
      )}
      <div className="padwrap" style={{ aspectRatio: `${BOX_W}/${BOX_H}` }}>
        <svg viewBox={`0 0 ${BOX_W} ${BOX_H}`} className="guide">
          <line x1="1" x2="1" y1="0" y2={BOX_H} stroke={gl} strokeWidth="3" />
          <line x1={BOX_W - 1} x2={BOX_W - 1} y1="0" y2={BOX_H} stroke={gr} strokeWidth="3" />
          {slot.onLine && (
            <>
              <line x1="0" x2={BOX_W} y1={lineY - 125} y2={lineY - 125} stroke="#98a2b3" strokeWidth="1.5" strokeDasharray="2 6" />
              <text x="6" y={lineY - 129} fontSize="11" fill="#98a2b3">x-height</text>
              <line x1="0" x2={BOX_W} y1={lineY - 270} y2={lineY - 270} stroke="#98a2b3" strokeWidth="1.5" strokeDasharray="2 6" />
              <text x="6" y={lineY - 274} fontSize="11" fill="#98a2b3">capitals / tall letters</text>
              <line x1="0" x2={BOX_W} y1={lineY + 90} y2={lineY + 90} stroke="#98a2b3" strokeWidth="1.5" strokeDasharray="2 6" />
              <text x="6" y={lineY + 86} fontSize="11" fill="#98a2b3">descenders</text>
            </>
          )}
          <text x={BOX_W / 2} y={lineY} textAnchor="middle" fontSize="170" fill="#00000014">{slot.label}</text>
        </svg>
        {(hasSel || draftShape) && (
          <svg viewBox={`0 0 ${BOX_W} ${BOX_H}`} className="guide" style={{ zIndex: 2 }}>
            <g transform={`translate(${selShift[0]} ${selShift[1]})`}>
              {sel.map((sh, i) => {
                const v = shapeSvg(sh, i)
                const st = { fill: '#3b5bdb22', stroke: '#3b5bdb', strokeWidth: 2, strokeDasharray: '7 5' }
                return v.tag === 'rect' ? <rect key={i} {...v.props} {...st} /> : <polygon key={i} {...v.props} {...st} />
              })}
            </g>
            {draftShape && (() => {
              const v = shapeSvg(draftShape, -1)
              const st = { fill: '#3b5bdb18', stroke: '#3b5bdb', strokeWidth: 2, strokeDasharray: '4 4' }
              return v.tag === 'rect' ? <rect {...v.props} {...st} /> : <polygon {...v.props} {...st} />
            })()}
          </svg>
        )}
        {simple ? (
          <svg viewBox={`0 0 ${BOX_W} ${BOX_H}`} className="guide">
            <line x1="0" x2={BOX_W} y1={BASELINE_Y} y2={BASELINE_Y} stroke="#f2706d" strokeWidth="2" strokeDasharray="6 6" />
          </svg>
        ) : ptab !== 'draw' ? null : (
        <svg ref={lineRef} viewBox={`0 0 ${BOX_W} ${BOX_H}`} className="markers">
          <line x1="0" x2={BOX_W} y1={lineY} y2={lineY} stroke="#f2706d" strokeWidth="2" strokeDasharray="6 6" />
          <g className="grip" onPointerDown={dragLine}>
            <rect x={BOX_W - 74} y={lineY - 11} width="68" height="22" rx="11" fill="#f2706d" />
            <text x={BOX_W - 40} y={lineY + 5} textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">⇕ line</text>
          </g>
        </svg>
        )}
        <canvas ref={ref} width={BOX_W} height={BOX_H} style={{ cursor: tool === 'move' ? 'move' : 'crosshair', pointerEvents: !simple && ptab !== 'draw' && ptab !== 'select' && ptab !== 'move' ? 'none' : undefined }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        {!simple && ptab === 'parts' && inkBox && onPad && (
          <svg ref={svgRef2} viewBox={`0 0 ${BOX_W} ${BOX_H}`} className="markers" style={{ zIndex: 4 }}>
            {(() => {
              // the border: its left/right are the main part's (that is what sets the letter's width), its height is the whole drawing's
              const mb = parts.find((q) => q.main) ?? inkBox
              const x1 = mb.x1 - (slot.joinsLeft ? 0 : SP) - (pad?.[0] ?? 0)
              const x2 = mb.x2 + (slot.joinsRight ? 0 : SP) + (pad?.[1] ?? 0)
              const top = edgeBox ? edgeBox[0] : inkBox.y1, bot = edgeBox ? edgeBox[1] : inkBox.y2
              const mx = (x1 + x2) / 2
              const hy = (top + bot) / 2
              const showBorder = scope === 'border' || parts.length < 2
              const side = (x: number, dir: 0 | 1) => (
                <g className="grip" style={{ cursor: 'ew-resize' }} onPointerDown={dragPad(dir)}>
                  <rect x={x - 7} y={hy - 18} width="14" height="36" rx="6" fill="#7c3aed" />
                  <text x={x} y={hy + 4} textAnchor="middle" fontSize="12" fill="#fff" pointerEvents="none">↔</text>
                </g>
              )
              const edge = (y: number, which: 'top' | 'bottom') => (
                <g className="grip" style={{ cursor: 'ns-resize' }} onPointerDown={dragEdge(which)}>
                  <rect x={mx - 18} y={y - 7} width="36" height="14" rx="6" fill="#7c3aed" />
                  <text x={mx} y={y + 4} textAnchor="middle" fontSize="12" fill="#fff" pointerEvents="none">↕</text>
                </g>
              )
              const order = parts.map((q, i) => ({ q, i })).sort((a, b) => (b.q.x2 - b.q.x1) * (b.q.y2 - b.q.y1) - (a.q.x2 - a.q.x1) * (a.q.y2 - a.q.y1))
              return (
                <>
                  <rect x={x1} y={top} width={Math.max(0, x2 - x1)} height={Math.max(0, bot - top)} fill={showBorder ? '#7c3aed0a' : 'none'} stroke="#7c3aed" strokeWidth={showBorder ? 1.5 : 1} strokeDasharray="3 5" opacity={showBorder ? 1 : 0.35} pointerEvents="none" />
                  {showBorder && side(x1, 0)}
                  {showBorder && side(x2, 1)}
                  {showBorder && edge(top, 'top')}
                  {showBorder && edge(bot, 'bottom')}
                  {parts.length >= 2 && order.map(({ q, i }) => {
                    const sel = i === selPart
                    const b = sel && liveBox ? liveBox : q
                    const col = q.main ? '#0d9488' : '#d97706'
                    const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2
                    const clickable = (scope === 'main') || (scope === 'others' && !q.main)
                    const grip = (x: number, y: number, w: number, h: number, kind: 'l' | 'r' | 't' | 'b', txt: string, cur: string) => (
                      <g className="grip" style={{ cursor: cur }} onPointerDown={dragPart(kind)}>
                        <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx="5" fill={col} />
                        <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fill="#fff" pointerEvents="none">{txt}</text>
                      </g>
                    )
                    return (
                      <g key={q.seed}>
                        <rect
                          x={b.x1 - 3} y={b.y1 - 3} width={b.x2 - b.x1 + 7} height={b.y2 - b.y1 + 7}
                          fill={col + (sel || (scope === 'main' && q.main) ? '22' : clickable ? '10' : '00')}
                          stroke={col} strokeWidth={sel ? 2 : 1} strokeDasharray={sel ? '0' : '4 4'}
                          opacity={scope === 'border' && !q.main ? 0.0 : scope === 'border' ? 0.55 : 1}
                          pointerEvents={clickable && !sel ? 'all' : 'none'}
                          style={clickable ? { cursor: 'pointer' } : undefined}
                          onPointerDown={clickable ? (e) => {
                            e.stopPropagation()
                            if (scope === 'main') { if (!q.main) onMainAt?.([q.seed % BOX_W, Math.floor(q.seed / BOX_W)]) }
                            else setPartAt([cx, cy])
                          } : undefined}
                        />
                        {scope !== 'border' && (
                          <text x={b.x1 - 3} y={b.y1 - 8} fontSize="11" fontWeight="700" fill={col} pointerEvents="none">{q.main ? '★ main' : 'part'}</text>
                        )}
                        {sel && (
                          <>
                            {grip(b.x1 - 3, cy, 14, 30, 'l', '↔', 'ew-resize')}
                            {grip(b.x2 + 4, cy, 14, 30, 'r', '↔', 'ew-resize')}
                            {grip(cx, b.y1 - 3, 30, 14, 't', '↕', 'ns-resize')}
                            {grip(cx, b.y2 + 4, 30, 14, 'b', '↕', 'ns-resize')}
                            <g className="grip" style={{ cursor: 'move' }} onPointerDown={dragPart('move')}>
                              <circle cx={cx} cy={cy} r="11" fill={col} stroke="#fff" strokeWidth="2" />
                              <text x={cx} y={cy + 4} textAnchor="middle" fontSize="12" fill="#fff" pointerEvents="none">✥</text>
                            </g>
                          </>
                        )}
                      </g>
                    )
                  })}
                </>
              )
            })()}
          </svg>
        )}
        {showMarkers && ptab === 'draw' && (
          <svg ref={svgRef} viewBox={`0 0 ${BOX_W} ${BOX_H}`} className="markers">
            <circle cx={R![0]} cy={R![1]} r="13" fill="#18a058" fillOpacity="0.9" stroke="#fff" strokeWidth="2.5" onPointerDown={dragMarker('R')} />
            <text x={R![0]} y={R![1] - 19} textAnchor="middle" fontSize="15" fontWeight="600" fill="#0e7a42">Start</text>
            <circle cx={L![0]} cy={L![1]} r="13" fill="#e5484d" fillOpacity="0.9" stroke="#fff" strokeWidth="2.5" onPointerDown={dragMarker('L')} />
            <text x={L![0]} y={L![1] - 19} textAnchor="middle" fontSize="15" fontWeight="600" fill="#c4262b">End</text>
          </svg>
        )}
      </div>
      {!simple && <p className="sizehint">Save the letter first, then you can set its size and boldness here.</p>}
      {simple ? (
        <p className="hint">Fix the letter here: erase parts you don't want, redraw, or move it. Then press “Use this”.</p>
      ) : (
      <p className="hint">
        <b className="ln">Writing line</b>: drag the red <b className="ln">⇕ line</b> handle up or down to where this letter should sit.{' '}
        {baseline !== undefined && <button className="link" onClick={() => onBaseline(undefined)}>Reset line</button>}
        <br />
        <b className="wd">Tabs above the pad</b>: <b>Border</b> = the letter’s width and height, <b>Main part</b> = which part sits on the line and joins the neighbours, <b>Other parts</b> = where the marks and dots sit relative to it.{' '}
        {pad && <button className="link" onClick={() => onPad?.(undefined)}>Reset width</button>}
        <br />
        {showMarkers ? (
          <>
            Drag <b className="g">Start</b> (right) and <b className="r">End</b> (left) to where this letter really begins and ends.{' '}
            {anchors && <button className="link" onClick={() => onAnchors(undefined)}>Back to automatic</button>}
          </>
        ) : (
          <>Write on the red baseline.{slot.joinsLeft || slot.joinsRight ? ' Let the stroke touch the green edge(s) where this form connects.' : ''} Start/End dots appear once the letter is saved.</>
        )}
      </p>
      )}
      {actions({ save, dirty, busy })}
    </div>
  )
}
