import type { RefObject } from 'react'
import type { Place } from './lib/capture/analyze'
import type { Pt } from './lib/skeleton'

export type Anchors = { L?: Pt; R?: Pt }

/** Start (green) and End (red) of a letter, drawn on the picture the letter was taken from. Drag them to where the letter really begins and ends. */
export function AnchorMarkers({ stage, viewW, viewH, place, anchors, onChange }: {
  stage: RefObject<HTMLDivElement | null>
  viewW: number
  viewH: number
  place: Place
  anchors: Anchors
  onChange: (a: Anchors) => void
}) {
  const r = Math.max(4, viewW / 55)
  const toView = (p: Pt): Pt => [(p[0] - place.A) / place.B, (p[1] - place.C) / place.B]
  const drag = (side: 'L' | 'R') => (e: React.PointerEvent<SVGCircleElement>) => {
    e.stopPropagation()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const rc = stage.current!.getBoundingClientRect()
      const u = ((ev.clientX - rc.left) / rc.width) * viewW, v = ((ev.clientY - rc.top) / rc.height) * viewH
      onChange({ ...anchors, [side]: [Math.max(0, Math.min(400, place.A + place.B * u)), Math.max(0, Math.min(500, place.C + place.B * v))] as Pt })
    }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const dot = (side: 'L' | 'R', colour: string, name: string) => {
    const a = anchors[side]
    if (!a) return null
    const [x, y] = toView(a)
    return (
      <g key={side}>
        <circle className="anchordot" cx={x} cy={y} r={r} fill={colour} fillOpacity="0.9" stroke="#fff" strokeWidth={r / 4} style={{ pointerEvents: 'auto', cursor: 'grab', touchAction: 'none' }} onPointerDown={drag(side)} />
        <text x={x} y={y - r * 1.4} textAnchor="middle" fontSize={r * 1.7} fontWeight="700" fill={colour} stroke="#fff" strokeWidth={r / 5} paintOrder="stroke">{name}</text>
      </g>
    )
  }
  return (
    <g>
      {dot('R', '#18a058', 'Start')}
      {dot('L', '#e5484d', 'End')}
    </g>
  )
}
