import { useRef, useState } from 'react'
import { PHYSICAL, loadCustom, type CustomCfg } from './langs'
import { listLocalFonts, parseFont, type LocalFont } from './lib/systemFont'

const first = (s: string) => [...s][0] ?? ''

/** Choose which character each key of a standard keyboard makes (normal and with Shift), for any language. */
export function CustomSetup({ onClose }: { onClose: () => void }) {
  const [cfg, setCfg] = useState<CustomCfg>(loadCustom)
  const [focus, setFocus] = useState<{ ch: string; k: 'n' | 's' } | null>(null)
  const [chars, setChars] = useState<string[]>([])
  const [fontName, setFontName] = useState('')
  const [fonts, setFonts] = useState<LocalFont[] | null>(null)
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const [paste, setPaste] = useState('')
  const file = useRef<HTMLInputElement>(null)

  const set = (ch: string, k: 'n' | 's', v: string) =>
    setCfg((c) => ({ ...c, keys: { ...c.keys, [ch]: { ...c.keys[ch], [k]: first(v) || undefined } } }))
  const order = (): { ch: string; k: 'n' | 's' }[] => (['n', 's'] as const).flatMap((k) => PHYSICAL.flatMap((r) => [...r].map((ch) => ({ ch, k }))))
  const nextOf = (f: { ch: string; k: 'n' | 's' }) => {
    const o = order()
    const i = o.findIndex((x) => x.ch === f.ch && x.k === f.k)
    return o[i + 1] ?? f
  }
  const pick = (c: string) => {
    if (!focus) return setErr('Click a key box first, then click the character.')
    setErr('')
    set(focus.ch, focus.k, c)
    setFocus(nextOf(focus))
  }
  const fillFromText = () => {
    const list = [...paste.replace(/\s+/g, '')]
    const o = order()
    setCfg((c) => {
      const keys = { ...c.keys }
      list.slice(0, o.length).forEach((ch, i) => { keys[o[i].ch] = { ...keys[o[i].ch], [o[i].k]: ch } })
      return { ...c, keys }
    })
  }
  const loadFont = async (get: () => Promise<Blob>, name: string) => {
    setErr('')
    try {
      const font = await parseFont(await get())
      const seen = new Set<number>()
      for (let i = 0; i < font.glyphs.length; i++) {
        const g: any = font.glyphs.get(i)
        for (const u of g.unicodes?.length ? g.unicodes : g.unicode !== undefined ? [g.unicode] : []) if (u > 32 && !(u >= 0x7f && u <= 0x9f) && !(u >= 0xfe00 && u <= 0xfe0f)) seen.add(u)
        if (seen.size > 3000) break
      }
      setChars([...seen].sort((a, b) => a - b).map((u) => String.fromCodePoint(u)))
      setFontName(name)
    } catch (e) {
      setErr('I could not read that font: ' + (e as Error).message)
    }
  }
  const showFonts = async () => {
    try { setFonts(await listLocalFonts()) } catch (e) { setErr((e as Error).message) }
  }
  const save = () => {
    localStorage.setItem('handfont:custom', JSON.stringify(cfg))
    localStorage.setItem('handfont:lang', 'custom')
    location.reload()
  }
  const count = Object.values(cfg.keys).reduce((n, k) => n + (k.n ? 1 : 0) + (k.s ? 1 : 0), 0)

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-label="Set up your keyboard">
        <header className="mhead">
          <div>
            <h2>⌨ Your own keyboard</h2>
            <p>For a language that is not in the list. Each key has two characters: normal and with Shift. Type one into a box, or pick it from a font.</p>
          </div>
          <div className="hbtns">
            <button onClick={onClose}>Cancel</button>
            <button className="primary" disabled={!count} onClick={save}>Save keyboard ({count} characters)</button>
          </div>
        </header>
        <div className="cap-body">
          <div className="brow">
            <input className="fsearch" placeholder="Name of the language / font" value={cfg.name} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} />
            <label className="check"><input type="checkbox" checked={cfg.rtl} onChange={(e) => setCfg({ ...cfg, rtl: e.target.checked })} /> Writes right to left</label>
          </div>
          <div className="ckb">
            {PHYSICAL.map((row, ri) => (
              <div className="ckrow" key={ri} style={{ paddingLeft: ri * 14 }}>
                {[...row].map((ch) => (
                  <div className="ckey" key={ch}>
                    <small>{ch}</small>
                    {(['n', 's'] as const).map((k) => (
                      <input
                        key={k}
                        className={focus?.ch === ch && focus.k === k ? 'on' : ''}
                        value={cfg.keys[ch]?.[k] ?? ''}
                        placeholder={k === 'n' ? 'a' : 'A'}
                        dir={cfg.rtl ? 'rtl' : 'ltr'}
                        onFocus={() => setFocus({ ch, k })}
                        onChange={(e) => set(ch, k, e.target.value)}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <details>
            <summary>Fill many keys at once: paste your alphabet</summary>
            <div className="brow">
              <input className="fsearch" dir={cfg.rtl ? 'rtl' : 'ltr'} placeholder="Paste the characters in order, e.g. the whole alphabet" value={paste} onChange={(e) => setPaste(e.target.value)} />
              <button onClick={fillFromText} disabled={!paste.trim()}>Fill keys in order</button>
            </div>
            <small>They fill the normal boxes first (1234… qwerty… asdf… zxcv…), then the Shift boxes.</small>
          </details>
          <div className="brow">
            <b>Characters from a font:</b>
            {!fonts && <button onClick={showFonts}>Show fonts on this computer</button>}
            <button onClick={() => file.current?.click()}>Choose a font file…</button>
            <input ref={file} type="file" accept=".ttf,.otf,.woff,.woff2" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) loadFont(async () => f, f.name) }} />
            {fonts && (
              <select value="" onChange={(e) => { const f = fonts.find((x) => x.full === e.target.value); if (f) loadFont(() => f.blob(), f.full) }}>
                <option value="">{fonts.length} fonts… choose one</option>
                {fonts.filter((f) => f.full.toLowerCase().includes(q.toLowerCase())).map((f) => <option key={f.full} value={f.full}>{f.full}</option>)}
              </select>
            )}
            {fonts && <input className="fsearch" placeholder="search" value={q} onChange={(e) => setQ(e.target.value)} />}
          </div>
          {err && <p className="err">{err}</p>}
          {chars.length > 0 && (
            <>
              <small>{fontName}: {chars.length} characters. Click a key box above, then click a character (it moves on to the next box).</small>
              <div className="chargrid" style={{ fontFamily: `"${fontName.replace(/\.[a-z0-9]+$/i, '')}", sans-serif` }}>
                {chars.slice(0, 1500).map((c) => <button key={c} onClick={() => pick(c)}>{c}</button>)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
