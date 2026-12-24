import { useEffect, useMemo, useRef, useState } from 'react'
import { DrawPad, type Anchors, type PadApi } from './DrawPad'
import { formInfo, type GlyphSlot } from './langs/fa'
import { currentLangId, getLang } from './langs'

interface Props {
  slot: GlyphSlot
  siblings: GlyphSlot[] // other forms of the same letter
  versions: { key: string; label: string }[] // the main drawing and its other versions
  onAddVersion: () => void
  store: Record<string, string>
  anchors?: Anchors
  size: number
  baseline?: number
  bold: number
  pad?: [number, number]
  mainAt?: [number, number]
  /** builds a font with this letter's unsaved changes applied, for the live preview */
  previewFont: (key: string, d: string | undefined, draft: Draft) => ArrayBuffer
  onSave: (key: string, change: Draft & { d?: string }, goNext: boolean) => void
  onDelete: (key: string) => void
  onSwitch: (key: string) => void
  onClose: () => void
}

/** Everything about a letter that can be changed besides its drawing; it stays a draft until Save. */
export interface Draft {
  anchors?: Anchors
  size: number // percent
  baseline?: number // pad pixel y of the writing line
  bold: number // extra boldness, font units
  pad?: [number, number] // extra space left / right (pad pixels)
  mainAt?: [number, number] // a point on the part chosen as the main one
}

const label = (s: GlyphSlot) => (s.key === 'x:fefb' ? 'Alone' : s.key === 'x:fefc' ? 'End' : formInfo[s.form].name)

// Letters that connect on both sides, used as neighbours in the preview word.
const NEIGHBOURS = [0x0628, 0x0646, 0x062a, 0x0633, 0x06cc, 0x0645]

/** Four or five short words with the letter in the form being edited, so the person sees it in use. */
export function sampleFor(slot: GlyphSlot, store: Record<string, string>): string {
  const c = slot.form === 'single' ? slot.label.replace(/\(.*/, '') : String.fromCodePoint(slot.base)
  if (slot.mark) {
    // a mark is shown on letters that are drawn already (the letters themselves come from the font)
    const have = NEIGHBOURS.filter((n) => store[`${n.toString(16)}:isol`] || store[`${n.toString(16)}:init`])
    const bases = (have.length ? have : NEIGHBOURS).map((n) => String.fromCodePoint(n) + String.fromCodePoint(slot.base))
    return [...bases, ...bases].slice(0, 5).join(' ')
  }
  if (slot.onLine) return [c + c, c + c + c, c, c + c + c + c, c + c].join(' ')
  if (slot.form === 'single' || slot.form === 'isol') return [c, c + c, c, c + c + c].join(' ')
  const ch = (form: string, i: number) => {
    const have = NEIGHBOURS.filter((n) => store[`${n.toString(16)}:${form}`])
    const list = have.length ? have : NEIGHBOURS
    return String.fromCodePoint(list[i % list.length])
  }
  // neighbours before the letter are written in their start / middle forms, after it in their middle / end forms
  const B = (i: number) => ch('init', i), M = (i: number) => ch('medi', i), A = (i: number) => ch('fina', i)
  if (slot.form === 'init') return [c + A(0), c + A(1), c + M(0) + A(2), c + A(3), c + M(1) + M(2) + A(4)].join(' ')
  if (slot.form === 'fina') return [B(0) + c, B(1) + c, B(2) + M(0) + c, B(3) + c, B(4) + M(1) + c].join(' ')
  return [B(0) + c + A(0), B(1) + c + A(1), B(2) + c + M(0) + A(2), B(3) + M(1) + c + A(3), B(4) + c + A(4)].join(' ')
}

/** Shows the letter in a small word using the current (unsaved) drawing and Start/End dots. */
function LivePreview(props: {
  save: () => Promise<string>
  dirty: boolean
  tick: number
  slot: GlyphSlot
  store: Record<string, string>
  draft: Draft
  previewFont: Props['previewFont']
}) {
  const { save, dirty, tick, slot, store, draft, previewFont } = props
  const [ready, setReady] = useState(0)
  const [failed, setFailed] = useState('')
  const dKey = JSON.stringify(draft)
  const sample = useMemo(() => sampleFor(slot, store), [slot, store])
  useEffect(() => {
    let dead = false
    const t = setTimeout(async () => {
      try {
        const d = dirty ? await save() : undefined
        if (dead) return
        const data = previewFont(slot.key, d, draft)
        const url = URL.createObjectURL(new Blob([data], { type: 'font/otf' }))
        const ff = await new FontFace('EditPreview', `url(${url})`).load()
        if (dead) return
        document.fonts.forEach((x) => x.family === 'EditPreview' && document.fonts.delete(x))
        document.fonts.add(ff)
        setReady((n) => n + 1)
        setFailed('')
      } catch (e) {
        setFailed(String(e))
      }
    }, 300)
    return () => {
      dead = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, dKey, dirty, slot.key])
  return (
    <div className="livepreview">
      <div className="wcells" dir={getLang(currentLangId()).rtl ? 'rtl' : 'ltr'}>
        {sample.split(' ').map((w, i) => (
          <div className="wcell" key={i}>
            <div className="wc-hand" style={{ fontFamily: ready ? 'EditPreview, sans-serif' : 'inherit' }}>{w}</div>
            <div className="wc-ref">{w}</div>
          </div>
        ))}
      </div>
      {failed && <p className="err">{failed}</p>}
    </div>
  )
}

export function Editor({ slot, siblings, versions, onAddVersion, store, anchors, size, baseline, bold, pad, mainAt, previewFont, onSave, onDelete, onSwitch, onClose }: Props) {
  const [dirty, setDirty] = useState(false)
  const [tick, setTick] = useState(0)
  const orig: Draft = { anchors, size, baseline, bold, pad, mainAt }
  const [draft, setDraftState] = useState<Draft>(orig)
  const draftRef = useRef(draft)
  draftRef.current = draft

  // Every kind of change (drawing, dots, size, line, boldness) is undoable in the order it happened.
  const seq = useRef(0)
  const padApi = useRef<PadApi | null>(null)
  type DStep = { seq: number; prev: Draft; field: string; t: number }
  const dUndo = useRef<DStep[]>([])
  const dRedo = useRef<DStep[]>([])
  const setField = <K extends keyof Draft>(field: K, value: Draft[K]) => {
    const now = Date.now()
    const last = dUndo.current[dUndo.current.length - 1]
    if (last && last.field === field && now - last.t < 700) last.t = now // dragging a slider = one step
    else dUndo.current.push({ seq: ++seq.current, prev: draftRef.current, field, t: now })
    dRedo.current = []
    setDraftState({ ...draftRef.current, [field]: value })
  }
  const undoAny = () => {
    const c = padApi.current?.lastUndo() ?? 0
    const d = dUndo.current[dUndo.current.length - 1]?.seq ?? 0
    if (!c && !d) return
    if (c > d) return padApi.current!.undo()
    const step = dUndo.current.pop()!
    dRedo.current.push({ ...step, seq: ++seq.current, prev: draftRef.current })
    setDraftState(step.prev)
  }
  const redoAny = () => {
    const c = padApi.current?.lastRedo() ?? 0
    const d = dRedo.current[dRedo.current.length - 1]?.seq ?? 0
    if (!c && !d) return
    if (c > d) return padApi.current!.redo()
    const step = dRedo.current.pop()!
    dUndo.current.push({ ...step, seq: ++seq.current, prev: draftRef.current, t: 0 })
    setDraftState(step.prev)
  }

  const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b)
  const draftChanged = !same(draft, orig)
  const changed = dirty || draftChanged
  const changedRef = useRef(changed)
  changedRef.current = changed

  const [busy, setBusy] = useState(false)
  const commit = async (goNext: boolean) => {
    setBusy(true)
    try {
      onSave(slot.key, { d: dirty ? await padApi.current!.save() : undefined, ...draftRef.current }, goNext)
    } finally {
      setBusy(false)
    }
  }

  const guard = (fn: () => void) => () => {
    if (!changedRef.current || confirm('Discard your changes to this letter?')) fn()
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return guard(onClose)()
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        e.shiftKey ? redoAny() : undoAny()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redoAny()
      }
    }
    document.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', k)
      document.body.style.overflow = ''
    }
  })

  const info = slot.form === 'single' ? { name: label(slot), hint: '' } : formInfo[slot.form]
  const saved = !!store[slot.key]

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && guard(onClose)()}>
      <div className="modal" role="dialog" aria-label="Edit letter">
        <header className="mhead">
          <span className="mbig">{slot.label}</span>
          <div>
            <h2>{saved ? 'Edit letter' : 'Draw letter'}</h2>
            <p>
              {info.name}
              {info.hint && ` · ${info.hint}`}
              {changed && <em className="unsaved"> · unsaved changes</em>}
            </p>
          </div>
          <div className="hbtns">
            {saved && <button className="danger" onClick={() => confirm('Delete this saved letter?') && onDelete(slot.key)}>Delete</button>}
            <button onClick={guard(onClose)}>{changed ? 'Cancel' : 'Close'}</button>
            <button disabled={!changed || busy} onClick={() => commit(true)}>Save &amp; next</button>
            <button className="primary" disabled={!changed || busy} onClick={() => commit(false)}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </header>
        {siblings.length > 1 && (
          <div className="tabs">
            {siblings.map((s) => (
              <button key={s.key} className={`tab ${s.key === (slot.variantOf ?? slot.key) ? 'on' : ''}`} onClick={s.key === (slot.variantOf ?? slot.key) ? undefined : guard(() => onSwitch(s.key))}>
                {label(s)}
                <i className={store[s.key] ? 'f' : ''} />
              </button>
            ))}
          </div>
        )}
        {saved && (
          <div className="tabs versions" title="Several drawings of one letter. The font picks the version that fits the neighbouring letters, and a repeated letter uses the next version, so writing looks less copy-pasted.">
            <span className="vlabel">Versions</span>
            {versions.map((v) => (
              <button key={v.key} className={`tab ${v.key === slot.key ? 'on' : ''}`} onClick={v.key === slot.key ? undefined : guard(() => onSwitch(v.key))}>{v.label}</button>
            ))}
            {versions.length < 4 && <button className="tab add" onClick={guard(onAddVersion)}>＋ Add a version (copy of this)</button>}
          </div>
        )}
        <DrawPad
          slot={slot}
          existing={store[slot.key]}
          anchors={draft.anchors}
          onAnchors={(a) => setField('anchors', a)}
          baseline={draft.baseline}
          onBaseline={(y) => setField('baseline', y)}
          pad={draft.pad}
          onPad={(v) => setField('pad', v)}
          mainAt={draft.mainAt}
          onMainAt={(v) => setField('mainAt', v)}
          api={padApi}
          seq={seq}
          onDirty={setDirty}
          onChange={() => setTick((n) => n + 1)}
          actions={({ save, dirty: isDirty }) => {
            return (
              <>
                {saved && (
                  <div className="sizerow">
                    <label>
                      Size
                      <input type="range" min={50} max={180} value={draft.size} onChange={(e) => setField('size', +e.target.value)} />
                      <span>{draft.size}%</span>
                    </label>
                    <label>
                      Boldness
                      <input type="range" min={-12} max={40} value={draft.bold} onChange={(e) => setField('bold', +e.target.value)} />
                      <span>{draft.bold}</span>
                    </label>
                    <button className="link" onClick={() => { setField('size', 100); setField('bold', 0) }}>Reset both</button>
                  </div>
                )}
                {(
                  <LivePreview save={save} dirty={isDirty} tick={tick} slot={slot} store={store} draft={draft} previewFont={previewFont} />
                )}
              </>
            )
          }}
        />
      </div>
    </div>
  )
}
