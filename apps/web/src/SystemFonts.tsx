import { useMemo, useRef, useState } from 'react'
import type { GlyphSlot } from './langs/fa'
import { fontLetters, listLocalFonts, parseFont, type LocalFont } from './lib/systemFont'

interface Props {
  slots: GlyphSlot[]
  store: Record<string, string>
  sample: string
  onApply: (letters: Record<string, { d: string; anchors?: { L?: [number, number]; R?: [number, number] } }>) => void
  onClose: () => void
  /** for My own keyboard without keys yet: open the keys setup */
  onSetup?: () => void
}

/** Pick a font installed on the computer; its letters fill the keyboard as drawings you can edit with every tool. */
export function SystemFonts({ slots, store, sample, onApply, onClose, onSetup }: Props) {
  const [fonts, setFonts] = useState<LocalFont[] | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [chosen, setChosen] = useState<{ name: string; letters: Record<string, { d: string; anchors?: { L?: [number, number]; R?: [number, number] } }>; missing: string[]; borrowed: Record<string, string> } | null>(null)
    const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const load = async () => {
    setErr('')
    try { setFonts(await listLocalFonts()) } catch (e) { setErr((e as Error).message) }
  }
  const families = useMemo(() => {
    const m = new Map<string, LocalFont[]>()
    for (const f of fonts ?? []) m.set(f.family, [...(m.get(f.family) ?? []), f])
    return [...m.entries()].filter(([n]) => n.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a[0].localeCompare(b[0]))
  }, [fonts, q])

  const open = async (name: string, get: () => Promise<Blob>) => {
    setBusy(true)
    setErr('')
    try {
      const font = await parseFont(await get())
      const r = fontLetters(font, slots)
      // letters this font does not have are borrowed from other installed fonts, so the whole keyboard gets filled
      const borrowed: Record<string, string> = {}
      let missing = r.missing
      let pool = fonts
      if (missing.length && !pool) pool = await listLocalFonts().catch(() => null) // asks once; fine if refused
      if (missing.length && pool) {
        const want = ['Geeza Pro', 'Noto Naskh Arabic', 'Noto Sans Arabic', 'SF Arabic', 'Baghdad', 'Al Bayan', 'Damascus', 'Tahoma', 'Arial', 'Helvetica', 'Times New Roman', 'Arial Unicode MS']
        for (const fam of want) {
          if (!missing.length) break
          const f = pool.find((x) => x.family === fam && /regular|book|roman|normal/i.test(x.style)) ?? pool.find((x) => x.family === fam)
          if (!f) continue
          try {
            const fb = fontLetters(await parseFont(await f.blob()), slots.filter((sl) => missing.includes(sl.key)))
            for (const [k, v] of Object.entries(fb.out)) { r.out[k] = v; borrowed[k] = fam }
            missing = missing.filter((k) => !fb.out[k])
          } catch { /* try the next one */ }
        }
      }
      setChosen({ name, letters: r.out, missing, borrowed })
    } catch (e) {
      setErr('I could not read that font: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const pick = (list: LocalFont[]) => {
    const f = list.find((x) => /regular|book|roman|normal/i.test(x.style)) ?? list[0]
    open(f.family + (f.style ? ' ' + f.style : ''), () => f.blob())
  }

  const have = (k: string) => !!store[k]
  const allKeys = chosen ? Object.keys(chosen.letters) : []
  const emptyKeys = allKeys.filter((k) => !have(k))
  const apply = (keys: string[]) => {
    if (!chosen) return
    const out: Props['onApply'] extends (l: infer T) => void ? T : never = {}
    for (const k of keys) out[k] = chosen.letters[k]
    onApply(out)
    onClose()
  }

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-label="Letters from a font">
        <header className="mhead">
          <div>
            <h2>🔤 Letters from a font on this computer</h2>
            <p>Pick a font and its letters fill the keyboard as drawings. Then change them with every tool: pen, move, rotate, width…</p>
          </div>
          <div className="hbtns"><button onClick={onClose}>Close</button></div>
        </header>
        {!chosen && (
          <div className="cap-body">
            <div className="brow">
              {!fonts && <button className="primary" onClick={load}>Show the fonts on this computer</button>}
              <button onClick={() => file.current?.click()}>Choose a font file…</button>
              <input ref={file} type="file" accept=".ttf,.otf,.woff,.woff2" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) open(f.name, async () => f) }} />
              {fonts && <input className="fsearch" placeholder="Search fonts…" value={q} onChange={(e) => setQ(e.target.value)} />}
            </div>
            {fonts && <small>{families.length} fonts. Click one to see its letters. (The sample line shows how the font writes your language; a font with no such letters shows boxes.)</small>}
            {err && <p className="err">{err}</p>}
            {busy && <p>Reading the font…</p>}
            <div className="fontlist">
              {families.slice(0, 300).map(([name, list]) => (
                <button key={name} className="fontrow" onClick={() => pick(list)}>
                  <span className="fn">{name}</span>
                  <span className="fs" dir="rtl" style={{ fontFamily: `"${name}", sans-serif` }}>{sample}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {chosen && slots.length === 0 && (
          <div className="cap-body">
            <p><b>{chosen.name}</b> is ready, but this language has no keys yet, so there is nothing to fill.</p>
            <p className="hint">You are on <b>My own keyboard</b>, which starts empty. Either set up its keys first (you can pick the characters from this font), or choose a language that already has a keyboard (English, Russian, Farsi, Arabic) in the language list at the top left of the side menu.</p>
            <div className="brow">
              {onSetup && <button className="primary" onClick={onSetup}>⌨ Set up the keys</button>}
              <button onClick={() => setChosen(null)}>← Other font</button>
            </div>
          </div>
        )}
        {chosen && slots.length > 0 && (
          <div className="cap-body">
            <p><b>{chosen.name}</b>: {Object.keys(chosen.letters).length} of {slots.length} letters found{Object.keys(chosen.borrowed).length ? `, ${Object.keys(chosen.borrowed).length} of them borrowed from ${[...new Set(Object.values(chosen.borrowed))].join(', ')} because this font does not have them` : ''}{chosen.missing.length ? ` · ${chosen.missing.length} could not be found in any font and stay as they are` : ''}.</p>
            <div className="fontgrid" dir="rtl">
              {slots.filter((s) => chosen.letters[s.key]).slice(0, 200).map((s) => (
                <svg key={s.key} viewBox="0 0 400 500" className={chosen.borrowed[s.key] ? 'skip' : ''}><path d={chosen.letters[s.key].d} fill="#111827" /></svg>
              ))}
            </div>
            <div className="brow">
              <button className="primary" disabled={!allKeys.length} onClick={() => apply(allKeys)}>Fill the whole keyboard ({allKeys.length} letters{allKeys.length > emptyKeys.length ? ', replaces the ones you drew' : ''})</button>
              {emptyKeys.length > 0 && emptyKeys.length < allKeys.length && <button onClick={() => apply(emptyKeys)}>Only the {emptyKeys.length} empty ones</button>}
              <button onClick={() => setChosen(null)}>← Other font</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
