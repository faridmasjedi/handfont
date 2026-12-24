import { useEffect, useMemo, useRef, useState } from 'react'
import { formInfo, type GlyphSlot } from './langs/fa'
import type { Layer } from './langs'

interface Props {
  layers: Layer[]
  rtl: boolean
  slots: GlyphSlot[]
  store: Record<string, string>
  onPick: (key: string) => void
  onInsert: (text: string) => void
  /** show the keys in the person's own handwriting */
  hand?: boolean
}

interface Group {
  id: string
  label: string
  slots: GlyphSlot[]
}

const ORDER = ['isol', 'init', 'medi', 'fina', 'single']

function formLabel(s: GlyphSlot) {
  if (s.key === 'x:fefb') return { name: 'Alone', hint: 'not joined' }
  if (s.key === 'x:fefc') return { name: 'End', hint: 'joins the previous letter' }
  return formInfo[s.form]
}

function Thumb({ d, fallback }: { d?: string; fallback: string }) {
  return d ? (
    <svg viewBox="0 0 400 500" className="thumb">
      <path d={d} fill="#111827" />
    </svg>
  ) : (
    <span className="ghost">{fallback}</span>
  )
}

export function Keyboard({ layers, rtl, slots, store, onPick, onInsert, hand }: Props) {
  const [layer, setLayer] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<{ group: Group; left: number; top: number } | null>(null)

  const rows = useMemo(
    () =>
      (layers[Math.min(layer, layers.length - 1)]?.rows ?? []).map((row) =>
        row.map((c): Group => {
          if (c === 'lam-alef') return { id: 'lam-alef', label: 'لا', slots: slots.filter((s) => s.key === 'x:fefb' || s.key === 'x:fefc') }
          const mine = slots.filter((s) => s.base === c).sort((a, b) => ORDER.indexOf(a.form) - ORDER.indexOf(b.form))
          return { id: String(c), label: String.fromCodePoint(c), slots: mine }
        }),
      ),
    [slots, layers, layer],
  )

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) return e.key === 'Escape' && setOpen(null)
      if (!(e.target as HTMLElement).closest('.popover, .key')) setOpen(null)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const click = (g: Group, e: React.MouseEvent<HTMLButtonElement>) => {
    if (g.slots.length === 1) return onPick(g.slots[0].key) // nothing to choose between
    const w = wrap.current!.getBoundingClientRect()
    const k = e.currentTarget.getBoundingClientRect()
    setOpen({ group: g, left: Math.min(Math.max(k.left - w.left + k.width / 2, 130), w.width - 130), top: k.bottom - w.top + 8 })
  }

  return (
    <div className="kb" ref={wrap}>
      {layers.length > 1 && (
        <div className="layers">
          {layers.map((l, i) => <button key={l.name} className={i === layer ? 'on' : ''} onClick={() => setLayer(i)}>{l.name}</button>)}
        </div>
      )}
      {!rows.length && <p className="sub">No keys yet. Press “⌨ Set up keys” in the top bar.</p>}
      {rows.map((row, i) => (
        <div className="krow" key={i} dir={rtl && !layers[Math.min(layer, layers.length - 1)]?.ltr ? 'rtl' : 'ltr'}>
          {row.map((g) => {
            const done = g.slots.filter((s) => store[s.key]).length
            const state = done === 0 ? 'none' : done === g.slots.length ? 'full' : 'part'
            return (
              <button key={g.id} className={`key ${state} ${open?.group.id === g.id ? 'active' : ''}`} onClick={(e) => click(g, e)} title={`${done}/${g.slots.length} forms drawn`}>
                <span className="kl" style={hand && done ? { fontFamily: "HandPreview, sans-serif" } : undefined}>{g.label}</span>
                <span className="dots">
                  {g.slots.map((s) => (
                    <i key={s.key} className={store[s.key] ? 'f' : ''} />
                  ))}
                </span>
              </button>
            )
          })}
        </div>
      ))}
      <div className="legend">
        <span><i className="sw none" /> not drawn</span>
        <span><i className="sw part" /> some forms</span>
        <span><i className="sw full" /> all forms</span>
      </div>
      {open && (
        <div className="popover" style={{ left: open.left, top: open.top }}>
          <div className="phead">
            <span className="pbig">{open.group.label}</span>
            <span>Pick the form to draw. Each one connects differently.</span>
          </div>
          <div className="forms">
            {open.group.slots.map((s) => {
              const info = formLabel(s)
              return (
                <button key={s.key} className={`form ${store[s.key] ? 'done' : ''}`} onClick={() => { setOpen(null); onPick(s.key) }}>
                  <span className="thumbbox">
                    <Thumb d={store[s.key]} fallback={s.label} />
                  </span>
                  <b>{info.name}</b>
                  <small>{info.hint}</small>
                  <span className={`tick ${store[s.key] ? 'on' : ''}`}>{store[s.key] ? '✓ drawn' : 'draw'}</span>
                </button>
              )
            })}
          </div>
          <button className="link" onClick={() => { onInsert(open.group.label === 'لا' ? 'لا' : open.group.label); setOpen(null) }}>
            Type “{open.group.label}” in the text box
          </button>
        </div>
      )}
    </div>
  )
}
