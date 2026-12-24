import { useEffect, useMemo, useRef, useState } from 'react'
import { Editor, sampleFor, type Draft } from './Editor'
import { Keyboard } from './Keyboard'
import { Capture } from './Capture'
import { GridCapture } from './GridCapture'
import { learnStyle, pointMap, restyle } from './lib/restyle'
import { listPhotos, packPhotos, savePhoto, unpackPhotos, type PackedPhoto, type StoredPhoto } from './lib/photoStore'
import { AddPhoto } from './AddPhoto'
import { Compare } from './Compare'
import { Guide } from './Guide'
import { Read } from './Read'
import type { GlyphSlot } from './langs/fa'
import { LANGS, currentLangId, getLang, langNames } from './langs'
import { CustomSetup } from './CustomSetup'
import { buildFont, downloadFont, type BuildOptions, type GlyphStore } from './lib/fontBuilder'
import { importFont } from './lib/importFont'
import { SystemFonts } from './SystemFonts'
import { analyzePhoto } from './lib/capture/analyze'
import { pickWords } from './lib/capture/vocab'
import { photoToInk } from './lib/vectorize'
import { buildTemplates, lookLike } from './lib/capture/templates'
import type { Pt } from './lib/skeleton'
import { partsOf } from './lib/parts'

// The language is chosen at start-up (changing it reloads the page), so everything below can use these.
const LANG = getLang(currentLangId())
const KEY = LANG.id === 'fa' ? 'handfont:fa:v2' : `handfont:${LANG.id}:v1`
type Mode = 'natural' | 'uniform' | 'exact'
const RANGE: Record<Mode, { min: number; max: number; def: number; label: string }> = {
  natural: { min: -12, max: 40, def: 0, label: 'Boldness' },
  uniform: { min: 16, max: 110, def: 40, label: 'Pen thickness' },
  exact: { min: 0, max: 0, def: 0, label: '' },
}

type Tab = 'letters' | 'style' | 'preview' | 'read' | 'guide'
const TABS: [Tab, string, string][] = [['letters', '🔠', 'Letters'], ['style', '🎛️', 'Style'], ['preview', '👁', 'Preview'], ['read', '📷', 'Read'], ['guide', '📖', 'Guide']]
const TAB_SUB: Record<Tab, string> = {
  letters: 'Pick a key and draw it. Green keys are done.',
  style: 'How your drawings become a font.',
  preview: 'Type something and see it in your handwriting.',
  read: 'Turn a picture of text in your font back into text.',
  guide: 'Everything the app can do, step by step.',
}
const FORM_ORDER = ['isol', 'init', 'medi', 'fina', 'single']
function siblingsOf(slot: GlyphSlot, slots: GlyphSlot[]) {
  if (slot.key === 'x:fefb' || slot.key === 'x:fefc') return slots.filter((s) => s.key === 'x:fefb' || s.key === 'x:fefc')
  if (slot.form === 'single') return [slot]
  return slots.filter((s) => s.base === slot.base && s.form !== 'single').sort((a, b) => FORM_ORDER.indexOf(a.form) - FORM_ORDER.indexOf(b.form))
}

if (import.meta.env.DEV) Object.assign(window, { __hf: { analyzePhoto, pickWords, photoToInk, buildTemplates, lookLike, slots: LANG.slots, buildFont, partsOf } }) // test hook

export default function App() {
  const slots = LANG.slots
  const [customOpen, setCustomOpen] = useState(false)
  const [name, setName] = useState(() => localStorage.getItem(KEY + ':name') ?? '')
  const [store, setStore] = useState<GlyphStore>(() => JSON.parse(localStorage.getItem(KEY) ?? '{}'))
  const [editKey, setEditKey] = useState<string | null>(null)
  const [capture, setCapture] = useState(false)
  const [match, setMatch] = useState(false)
  const [menu, setMenu] = useState<'create' | 'improve' | 'project' | null>(null)
  // letters that came from the person's own hand (drawn, or taken from a photo); the rest still come from a font
  const [mine, setMine] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(KEY + ':mine') ?? '[]')))
  useEffect(() => localStorage.setItem(KEY + ':mine', JSON.stringify([...mine])), [mine])
  const markMine = (keys: string[], yes = true) => setMine((m) => { const n = new Set(m); for (const k of keys) yes ? n.add(k) : n.delete(k); return n })
  const [again, setAgain] = useState<StoredPhoto[] | null>(null)
  const [photoCount, setPhotoCount] = useState(0)
  const [addPhoto, setAddPhoto] = useState(false)
  const [compare, setCompare] = useState(false)
  // A name that came from an imported font or an opened project belongs to that font. Starting work another way
  // (from a font, from photos, by hand) clears it, so the new work is not exported or saved over the old font by mistake.
  const [loadedName, setLoadedName] = useState('')
  const startOther = () => { if (loadedName && name === loadedName) setName(''); setLoadedName('') }
  // the letters that changed last (drawn, from a photo or from a font), shown in the live preview so the change can be seen
  const [changed, setChanged] = useState<string[]>([])
  const prevStore = useRef<Record<string, string> | null>(null)
  useEffect(() => {
    const prev = prevStore.current
    prevStore.current = store
    if (!prev) return
    const keys = Object.keys(store).filter((k) => store[k] !== prev[k])
    if (keys.length) setChanged(keys)
  }, [store])
  useEffect(() => { if (LANG.capture) listPhotos(LANG.id).then((l) => setPhotoCount(l.length)) }, [capture, addPhoto])
  const matchRef = useRef<{ orig: Record<string, string>; origAnch: Record<string, { L?: [number, number]; R?: [number, number] }>; mine: Record<string, string> } | null>(null)
  const [sysFonts, setSysFonts] = useState(false)
  const [tab, setTab] = useState<Tab>(() => { const t = localStorage.getItem('handfont:tab'); return t === 'style' || t === 'preview' || t === 'read' || t === 'guide' ? t : 'letters' })
  useEffect(() => localStorage.setItem('handfont:tab', tab), [tab])
  const [fontUrl, setFontUrl] = useState<string>()
  const [err, setErr] = useState('')
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem(KEY + ':mode') as Mode) || 'natural')
  const [weights, setWeights] = useState<Record<Mode, number>>(() => ({
    ...{ natural: RANGE.natural.def, uniform: RANGE.uniform.def, exact: 0 },
    ...JSON.parse(localStorage.getItem(KEY + ':weights') ?? '{}'),
  }))
  const [sameWeight, setSameWeight] = useState(() => localStorage.getItem(KEY + ':same') !== '0')
  const [evenAll, setEvenAll] = useState(() => localStorage.getItem(KEY + ':evenall') === '1')
  const [smoothJoins, setSmoothJoins] = useState(() => localStorage.getItem(KEY + ':smooth') === '1')
  const [sizes, setSizes] = useState<Record<string, number>>(() => JSON.parse(localStorage.getItem(KEY + ':sizes') ?? '{}'))
  const [dsizes, setDSizes] = useState(sizes)
  useEffect(() => {
    localStorage.setItem(KEY + ':same', sameWeight ? '1' : '0')
    localStorage.setItem(KEY + ':evenall', evenAll ? '1' : '0')
    localStorage.setItem(KEY + ':smooth', smoothJoins ? '1' : '0')
    localStorage.setItem(KEY + ':sizes', JSON.stringify(sizes))
    const t = setTimeout(() => setDSizes(sizes), 250)
    return () => clearTimeout(t)
  }, [sameWeight, sizes, evenAll, smoothJoins])
  type Anchors = Record<string, { L?: Pt; R?: Pt }>
  const [anchors, setAnchors] = useState<Anchors>(() => JSON.parse(localStorage.getItem(KEY + ':anchors') ?? '{}'))
  const [danchors, setDAnchors] = useState(anchors)
  useEffect(() => {
    localStorage.setItem(KEY + ':anchors', JSON.stringify(anchors))
    const t = setTimeout(() => setDAnchors(anchors), 250)
    return () => clearTimeout(t)
  }, [anchors])
  const [baselines, setBaselines] = useState<Record<string, number>>(() => JSON.parse(localStorage.getItem(KEY + ':baselines') ?? '{}'))
  const [dbaselines, setDBaselines] = useState(baselines)
  useEffect(() => {
    localStorage.setItem(KEY + ':baselines', JSON.stringify(baselines))
    const t = setTimeout(() => setDBaselines(baselines), 250)
    return () => clearTimeout(t)
  }, [baselines])
  const [bolds, setBolds] = useState<Record<string, number>>(() => JSON.parse(localStorage.getItem(KEY + ':bolds') ?? '{}'))
  const [dbolds, setDBolds] = useState(bolds)
  useEffect(() => {
    localStorage.setItem(KEY + ':bolds', JSON.stringify(bolds))
    const t = setTimeout(() => setDBolds(bolds), 250)
    return () => clearTimeout(t)
  }, [bolds])
  const [pads, setPads] = useState<Record<string, [number, number]>>(() => JSON.parse(localStorage.getItem(KEY + ':pads') ?? '{}'))
  const [dpads, setDPads] = useState(pads)
  useEffect(() => {
    localStorage.setItem(KEY + ':pads', JSON.stringify(pads))
    const t = setTimeout(() => setDPads(pads), 250)
    return () => clearTimeout(t)
  }, [pads])
  const [mains, setMains] = useState<Record<string, [number, number]>>(() => JSON.parse(localStorage.getItem(KEY + ':mains') ?? '{}'))
  const [dmains, setDMains] = useState(mains)
  useEffect(() => {
    localStorage.setItem(KEY + ':mains', JSON.stringify(mains))
    const t = setTimeout(() => setDMains(mains), 250)
    return () => clearTimeout(t)
  }, [mains])
  const weight = weights[mode]
  const [dw, setDW] = useState(weight)
  const editor = useRef<HTMLDivElement>(null)
  const [html, setHtml] = useState(() => localStorage.getItem(KEY + ':rich') ?? LANG.sample)
  const fileIn = useRef<HTMLInputElement>(null)
  const projIn = useRef<HTMLInputElement>(null)

  // other versions of a letter live in the store as "<key>~1" .. "~3"; they become extra glyphs picked by GSUB
  const variantSlots = useMemo(
    () => Object.keys(store).flatMap((k) => {
      const [b, n] = k.split('~')
      const base = n ? slots.find((s) => s.key === b) : undefined
      return base ? [{ ...base, key: k, variantOf: b, variant: +n } as GlyphSlot] : []
    }),
    [store, slots],
  )
  const allSlots = useMemo(() => [...slots, ...variantSlots], [slots, variantSlots])
  const editSlot = editKey ? allSlots.find((s) => s.key === editKey) ?? null : null
  const done = slots.filter((s) => store[s.key]).length

  useEffect(() => {
    const t = setTimeout(() => setDW(weight), 250)
    localStorage.setItem(KEY + ':weights', JSON.stringify(weights))
    localStorage.setItem(KEY + ':mode', mode)
    return () => clearTimeout(t)
  }, [weight, weights, mode])

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(store))
    localStorage.setItem(KEY + ':name', name)
  }, [store, name])

  // Editor starts with saved rich text (or the sample).
  useEffect(() => {
    const el = editor.current
    if (el && !el.innerHTML) el.innerHTML = html
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Rebuild the live-preview font whenever glyphs or style change.
  useEffect(() => {
    if (!done) return setFontUrl(undefined)
    try {
      const { data, failed } = buildFont('HandPreview', allSlots, store, { mode, weight: dw, italic: false, sameWeight, evenAll, smoothJoins, sizes: dsizes, anchors: danchors, baselines: dbaselines, bolds: dbolds, pads: dpads, mains: dmains })
      const url = URL.createObjectURL(new Blob([data], { type: 'font/otf' }))
      new FontFace('HandPreview', `url(${url})`)
        .load()
        .then((ff) => {
          document.fonts.forEach((x) => x.family === 'HandPreview' && document.fonts.delete(x))
          document.fonts.add(ff)
          setFontUrl(url)
          setErr(failed.length ? `Skipped ${failed.length} glyph(s) that could not be built: ${failed.slice(0, 3).join('; ')}` : '')
        })
        .catch((e) => setErr('Preview font failed: ' + e))
    } catch (e) {
      setErr(String(e))
    }
  }, [store, allSlots, done, dw, mode, sameWeight, evenAll, smoothJoins, dsizes, danchors, dbaselines, dbolds, dpads, dmains])

  const exportFont = async (italic: boolean) => {
    const n = name.trim()
    if (!n) return alert('Please give your font a name first.')
    const fam = italic ? n + ' Italic' : n
    const photos: PackedPhoto[] = LANG.capture ? await packPhotos(LANG.id) : [] // the photos travel inside the font, so they are still there when it is imported again
    const opts: BuildOptions = { mode, weight, italic, sameWeight, evenAll, smoothJoins, sizes, anchors, baselines, bolds, pads, mains, project: { v: 1, name, store, sizes, anchors, baselines, bolds, pads, mains, weights, mode, sameWeight, evenAll, smoothJoins, mine: [...mine], photos } }
    const { data } = buildFont(fam, allSlots, store, opts)
    downloadFont(fam, data)
  }

  const onImport = async (f?: File) => {
    if (!f) return
    try {
      const res = importFont(await f.arrayBuffer(), slots)
      if (res.project?.store) {
        // this font was made by HandFont: bring back everything exactly (drawings, sizes, start/end points, settings)
        const n = Object.keys(res.project.store).length
        if (confirm(`This font contains your HandFont project (${n} glyphs, sizes and start/end points). Load it and replace the current one?`)) {
          applyProject(res.project)
          alert('Loaded. Click any letter to edit it, then export again.')
        }
        return
      }
      if (!res.count) return alert('No Farsi letters were found in that font.')
      const overlap = Object.keys(res.store).filter((k) => store[k]).length
      if (overlap && !confirm(`The font has ${res.count} glyphs; ${overlap} will replace ones you already drew. Continue?`)) return
      setStore({ ...store, ...res.store })
      if (!name.trim() && res.family) { setName(res.family); setLoadedName(res.family) }
      alert(`Imported ${res.count} glyphs. Click any letter to redraw or fix it.`)
    } catch (e) {
      alert('Could not read that font: ' + e)
    } finally {
      if (fileIn.current) fileIn.current.value = ''
    }
  }

  const applyProject = (j: any) => {
    setStore(j.store); setSizes(j.sizes ?? {}); setAnchors(j.anchors ?? {}); setBaselines(j.baselines ?? {}); setBolds(j.bolds ?? {}); setPads(j.pads ?? {}); setMains(j.mains ?? {}); setName(j.name ?? ''); setLoadedName(j.name ?? '')
    if (j.weights) setWeights(j.weights)
    if (j.mode) setMode(j.mode)
    if (j.sameWeight !== undefined) setSameWeight(j.sameWeight)
    setEvenAll(!!j.evenAll)
    setSmoothJoins(!!j.smoothJoins)
    if (j.mine) setMine(new Set(j.mine))
    if (LANG.capture && Array.isArray(j.photos) && j.photos.length) unpackPhotos(LANG.id, j.photos).then(() => listPhotos(LANG.id).then((l) => setPhotoCount(l.length)))
  }
  const saveProject = async () => {
    const photos = LANG.capture ? await packPhotos(LANG.id) : []
    const blob = new Blob([JSON.stringify({ name, store, sizes, anchors, baselines, bolds, pads, mains, weights, mode, sameWeight, evenAll, smoothJoins, mine: [...mine], photos })], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = (name.trim() || 'handfont') + '.handfont.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const openProject = async (f?: File) => {
    if (!f) return
    try {
      const j = JSON.parse(await f.text())
      if (!j.store) throw new Error('not a HandFont project')
      if (!confirm('Replace everything with this project?')) return
      applyProject(j)
    } catch (e) {
      alert('Could not open project: ' + e)
    }
  }

  // Dev backup: keep a copy of the project on disk (see vite.config.ts), so drawings are never lost.
  useEffect(() => {
    if (!import.meta.env.DEV || !done || navigator.webdriver) return // never let automated test browsers overwrite the backup
    const t = setTimeout(() => {
      fetch('/__autosave?lang=' + LANG.id, {
        method: 'POST',
        body: JSON.stringify({ name, store, sizes, anchors, baselines, bolds, pads, mains, weights, mode, sameWeight, evenAll, smoothJoins }),
      }).catch(() => {})
    }, 1500)
    return () => clearTimeout(t)
  }, [name, store, sizes, anchors, baselines, bolds, pads, mains, weights, mode, sameWeight, evenAll, smoothJoins, done])

  // Click a letter in the handwriting preview to edit that letter.
  const clickPreview = (e: React.MouseEvent<HTMLDivElement>) => {
    const root = e.currentTarget
    const doc = document as any
    let node: Node | null = null
    let off = 0
    if (doc.caretPositionFromPoint) {
      const cp = doc.caretPositionFromPoint(e.clientX, e.clientY)
      if (cp) { node = cp.offsetNode; off = cp.offset }
    } else if (doc.caretRangeFromPoint) {
      const r = doc.caretRangeFromPoint(e.clientX, e.clientY)
      if (r) { node = r.startContainer; off = r.startOffset }
    }
    if (!node || node.nodeType !== 3 || !root.contains(node)) return
    // find the character under the pointer (the caret can land on either side of it)
    let best = -1, bd = Infinity
    const data = (node as Text).data
    for (const k of [off - 1, off, off + 1]) {
      if (k < 0 || k >= data.length) continue
      const range = document.createRange()
      range.setStart(node, k)
      range.setEnd(node, k + 1)
      for (const rc of Array.from(range.getClientRects())) {
        const dx = Math.max(rc.left - e.clientX, 0, e.clientX - rc.right)
        const dy = Math.max(rc.top - e.clientY, 0, e.clientY - rc.bottom)
        const dd = Math.hypot(dx, dy)
        if (dd < bd) { bd = dd; best = k }
      }
    }
    if (best < 0 || bd > 12) return
    // global index inside the whole text, so joining with neighbours in other styled pieces is right
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let before = 0
    for (let n = walker.nextNode(); n && n !== node; n = walker.nextNode()) before += (n as Text).length
    const key = LANG.keyAt(root.textContent ?? '', before + best)
    if (!key || !slots.some((s) => s.key === key)) return
    setEditKey(key)
  }

  // Font with one letter's unsaved changes applied (for the preview inside the editor window).
  const previewFont = (key: string, d: string | undefined, draft: Draft) => {
    const an = { ...anchors }
    if (draft.anchors && Object.keys(draft.anchors).length) an[key] = draft.anchors
    else delete an[key]
    const bl = { ...baselines }
    if (draft.baseline === undefined) delete bl[key]
    else bl[key] = draft.baseline
    return buildFont('EditPreview', allSlots, d ? { ...store, [key]: d } : store, {
      mode, weight, italic: false, sameWeight, evenAll, smoothJoins, sizes: { ...sizes, [key]: draft.size }, anchors: an, baselines: bl, bolds: { ...bolds, [key]: draft.bold }, pads: { ...pads, [key]: draft.pad ?? [0, 0] }, mains: draft.mainAt ? { ...mains, [key]: draft.mainAt } : mains,
    }).data
  }

  const versionsOf = (base: string) => [base, ...[1, 2, 3].map((n) => `${base}~${n}`).filter((k) => store[k])].map((key, i) => ({ key, label: i ? String(i + 1) : 'Main' }))
  const addVersion = (base: string) => {
    const n = [1, 2, 3].find((i) => !store[`${base}~${i}`])
    if (!n) return alert('A letter can have up to 4 versions (the main one and 3 more).')
    const k = `${base}~${n}`
    const src = editKey && store[editKey] ? editKey : base
    setStore((st) => ({ ...st, [k]: st[src] }))
    if (anchors[src]) setAnchors((a) => ({ ...a, [k]: anchors[src] }))
    if (baselines[src] !== undefined) setBaselines((b) => ({ ...b, [k]: baselines[src] }))
    setEditKey(k)
  }

  const insertText = (t: string) => {
    editor.current?.focus()
    document.execCommand('insertText', false, t)
  }

  const saveGlyph = (key: string, change: Draft & { d?: string }, goNext: boolean) => {
    if (change.d) markMine([key])
    if (change.d) setStore((st) => ({ ...st, [key]: change.d! }))
    setAnchors((a) => {
      const n = { ...a }
      if (change.anchors && Object.keys(change.anchors).length) n[key] = change.anchors
      else delete n[key]
      return n
    })
    setSizes((z) => ({ ...z, [key]: change.size }))
    setBaselines((b) => {
      const n = { ...b }
      if (change.baseline === undefined) delete n[key]
      else n[key] = change.baseline
      return n
    })
    setBolds((b) => {
      const n = { ...b }
      if (!change.bold) delete n[key]
      else n[key] = change.bold
      return n
    })
    setPads((b) => {
      const n = { ...b }
      if (!change.pad || (!change.pad[0] && !change.pad[1])) delete n[key]
      else n[key] = change.pad
      return n
    })
    setMains((b) => {
      const n = { ...b }
      if (!change.mainAt) delete n[key]
      else n[key] = change.mainAt
      return n
    })
    if (goNext) {
      const i = slots.findIndex((s) => s.key === key.split('~')[0])
      setEditKey(i < slots.length - 1 ? slots[i + 1].key : null)
    } else setEditKey(null)
  }

  // Format only the selected text. mousedown is cancelled so the selection isn't lost.
  const fmt = (cmd: 'italic' | 'underline' | 'removeFormat') => document.execCommand(cmd)
  const keep = (e: React.MouseEvent) => e.preventDefault()

  const pct = Math.round((done / slots.length) * 100)
  const changedCells = (() => {
    const by = new Map(allSlots.map((x) => [x.key, x]))
    const list = changed.map((k) => by.get(k)).filter(Boolean) as GlyphSlot[]
    if (!list.length) return [] as string[]
    // a few letters: each one inside short words; many (a whole font or photo): the alphabet, letter by letter
    if (list.length > 8) {
      const alone = slots.filter((x) => (x.form === 'isol' || x.form === 'single') && !x.variantOf && !x.key.startsWith('x:fef') && store[x.key]).map((x) => (x.form === 'single' ? x.label.replace(/\s*\(.*/, '').trim() : String.fromCodePoint(x.base)))
      const rows: string[] = []
      for (let i = 0; i < alone.length; i += 6) rows.push(alone.slice(i, i + 6).join(' '))
      return rows
    }
    return list.flatMap((x) => sampleFor(x, store).split(' ').slice(0, 2))
  })()
  const changedBox = changedCells.length > 0 && (
    <div className="changedbox">
      <div className="cb-head"><b>Changed letters</b><small>{changed.length > 8 ? `${changed.length} letters changed` : 'what you just changed, inside words'}</small></div>
      <div className="wcells" dir={LANG.rtl ? 'rtl' : 'ltr'}>
        {changedCells.map((w, i) => (
          <div className="wcell" key={i}>
            <div className="wc-hand" style={{ fontFamily: fontUrl ? 'HandPreview, sans-serif' : 'inherit' }}>{w}</div>
            <div className="wc-ref">{w}</div>
          </div>
        ))}
      </div>
    </div>
  )
  return (
    <div className="app dash">
      <aside className="side">
        <div className="brand">
          <span className="logo">✍️</span>
          <div>
            <h1>HandFont</h1>
            <select className="langsel" value={LANG.id} onChange={(e) => { localStorage.setItem('handfont:lang', e.target.value); location.reload() }} title="Language / keyboard">
              {LANGS.map((id) => <option key={id} value={id}>{id === 'custom' ? langNames.custom : langNames[id]}</option>)}
            </select>
          </div>
        </div>
        <nav className="nav">
          {TABS.map(([id, ico, label]) => (
            <button key={id} className={'navbtn' + (tab === id ? ' on' : '')} onClick={() => setTab(id)}><span className="ni">{ico}</span>{label}</button>
          ))}
        </nav>
        <span className="grow" />
        <div className="sidecard" title={`${done} of ${slots.length} glyphs drawn`}>
          <div className="sc-top"><b>{pct}%</b><span>{done}/{slots.length} letters</span></div>
          <div className="bar"><i style={{ width: pct + '%' }} /></div>
        </div>
        <button className="primary wide" disabled={!done} onClick={() => exportFont(false)}>⬇ Export font</button>
        <button className="wide" disabled={!done} onClick={() => exportFont(true)}>Export italic</button>
      </aside>

      <div className="content">
        <div className="pagehead">
          <div>
            <h1>{TABS.find((t) => t[0] === tab)![2]}</h1>
            <p>{TAB_SUB[tab]}</p>
          </div>
          <div className="headtools">
            <input className="name" placeholder="Name your font (e.g. My Hand)" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="menu">
              <button className={menu === 'create' ? 'on' : ''} onClick={() => setMenu(menu === 'create' ? null : 'create')}>✨ Create ▾</button>
              {menu === 'create' && (
                <div className="menulist" onClick={() => setMenu(null)}>
                  <button onClick={() => { startOther(); const first = slots.find((x) => !store[x.key]) ?? slots[0]; setEditKey(first.key) }}><span>✍️</span><div><b>Draw every letter by hand</b><small>Start at the first empty letter; Save &amp; next moves to the next one</small></div></button>
                  <button onClick={() => { startOther(); setSysFonts(true) }}><span>🔤</span><div><b>From a font</b><small>Fill the keyboard from a font on this computer</small></div></button>
                  {LANG.capture && <button onClick={() => { startOther(); setCapture(true) }}><span>📝</span><div><b>Write a page</b><small>Photo of your writing, letters cut out for you</small></div></button>}
                  {LANG.id === 'custom' && <button onClick={() => setCustomOpen(true)}><span>⌨</span><div><b>Set up keys</b><small>Choose which character each key makes</small></div></button>}
                  <button onClick={() => fileIn.current?.click()}><span>⬆</span><div><b>Import a font</b><small>Open a font made with HandFont</small></div></button>
                </div>
              )}
            </div>
            {LANG.capture && !LANG.grid && (
              <div className="menu">
                <button className={menu === 'improve' ? 'on' : ''} onClick={() => setMenu(menu === 'improve' ? null : 'improve')}>🔁 Improve ▾</button>
                {menu === 'improve' && (
                  <div className="menulist" onClick={() => setMenu(null)}>
                  {LANG.capture && <button onClick={async () => { if (!photoCount) return setAddPhoto(true); setAgain(await listPhotos(LANG.id)); setCapture(true) }}><span>🔁</span><div><b>Improve from my photos{photoCount ? ` (${photoCount})` : ''}</b><small>{photoCount ? 'Read the photos you uploaded again, using your own letters' : 'No photos kept yet: add one to improve this font'}</small></div></button>}
                  <button disabled={!done} onClick={() => setCompare(true)}><span>🔍</span><div><b>Compare with my photos</b><small>Write the photo's words with your font, lay them on the photo, and update</small></div></button>
                  {LANG.capture && <button onClick={() => setAddPhoto(true)}><span>📷</span><div><b>Add a photo of my writing…</b><small>For a font you imported, or a photo that is not kept yet</small></div></button>}
                  </div>
                )}
              </div>
            )}
            <div className="menu">
              <button className={menu === 'project' ? 'on' : ''} onClick={() => setMenu(menu === 'project' ? null : 'project')}>📁 Project ▾</button>
              {menu === 'project' && (
                <div className="menulist" onClick={() => setMenu(null)}>
                  <button onClick={saveProject}><span>💾</span><div><b>Save project</b><small>Download all letters and settings</small></div></button>
                  <button onClick={() => projIn.current?.click()}><span>📂</span><div><b>Open project</b><small>Load a saved project file</small></div></button>
                  <button disabled={!done} onClick={() => exportFont(false)}><span>⬇</span><div><b>Export font</b><small>Make the .otf file</small></div></button>
                  <button className="danger" onClick={() => confirm('Delete ALL saved glyphs and start over?') && (setStore({}), setName(''), setLoadedName(''))}><span>🗑</span><div><b>Reset</b><small>Delete all letters and start over</small></div></button>
                </div>
              )}
            </div>
            {menu && <div className="menushade" onClick={() => setMenu(null)} />}
          </div>
        </div>

        <input ref={fileIn} type="file" accept=".otf,.ttf,.woff" hidden onChange={(e) => onImport(e.target.files?.[0])} />
        <input ref={projIn} type="file" accept=".json" hidden onChange={(e) => { openProject(e.target.files?.[0]); e.target.value = '' }} />

        <section className="panel" hidden={tab !== 'letters'}>
          <div className="stats">
            <div className="stat"><small>Letters drawn</small><b>{done}<i>/{slots.length}</i></b></div>
            <div className="stat"><small>Style</small><b>{mode === 'natural' ? 'Natural' : mode === 'uniform' ? 'Uniform pen' : 'Exact outline'}</b></div>
            <div className="stat"><small>Language</small><b>{LANG.id === 'custom' ? langNames.custom : langNames[LANG.id]}</b></div>
          </div>
          <div className="card">
            <p className="sub">{LANG.joins ? 'Click a key, choose how the letter connects (alone, start, middle, end), then draw it.' : 'Click a key, then draw that character.'}</p>
          <Keyboard hand={!!fontUrl} layers={LANG.layers} rtl={LANG.rtl} slots={slots} store={store} onPick={setEditKey} onInsert={insertText} />
          </div>
          <div className="card miniprev">
            <h2>Live preview</h2>
            <div dir={LANG.rtl ? 'rtl' : 'ltr'} className="preview mini" style={{ fontFamily: fontUrl ? 'HandPreview, sans-serif' : 'inherit' }} onClick={clickPreview} dangerouslySetInnerHTML={{ __html: html }} />
            {changedBox}
          </div>
        </section>

        <section className="panel" hidden={tab !== 'style'}>
          <div className="card">
            <h2>How the letters are built</h2>
            <div className="controls">
              <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                <option value="natural">Natural (your own strokes)</option>
                <option value="uniform">Uniform pen (experimental)</option>
                <option value="exact">Exact outline (best for fonts)</option>
              </select>
              {mode !== 'exact' && <label className="slider">
                {RANGE[mode].label}
                <input type="range" min={RANGE[mode].min} max={RANGE[mode].max} value={weight} onChange={(e) => setWeights({ ...weights, [mode]: +e.target.value })} />
                <span>{weight}</span>
              </label>}
              {mode === 'natural' && (
                <label className="check">
                  <input type="checkbox" checked={sameWeight} onChange={(e) => setSameWeight(e.target.checked)} /> Same boldness for all letters
                </label>
              )}
              <label className="check" title="Make every letter the same size (the main part's larger side). Use each letter's Size slider for fine tuning.">
                <input type="checkbox" checked={evenAll} onChange={(e) => setEvenAll(e.target.checked)} /> Same size for all letters
              </label>
              <label className="check" title="Round the outline where a letter joins its neighbours, so the joins flow">
                <input type="checkbox" checked={smoothJoins} onChange={(e) => setSmoothJoins(e.target.checked)} /> Smooth the joins
              </label>
            </div>
          </div>
          <div className="card miniprev">
            <h2>Live preview</h2>
            <div dir={LANG.rtl ? 'rtl' : 'ltr'} className="preview mini" style={{ fontFamily: fontUrl ? 'HandPreview, sans-serif' : 'inherit' }} onClick={clickPreview} dangerouslySetInnerHTML={{ __html: html }} />
            {changedBox}
          </div>
        </section>

        <section className="panel" hidden={tab !== 'read'}>
          <Read langId={LANG.id} rtl={LANG.rtl} fontKey={fontUrl} family="HandPreview" drawn={done} />
        </section>

        <section className="panel" hidden={tab !== 'guide'}>
          <Guide />
        </section>

        <section className="panel" hidden={tab !== 'preview'}>
          <div className="card grow1">
            <div className="toolbar">
              <button onMouseDown={keep} onClick={() => fmt('italic')}><i>I</i> Italic</button>
              <button onMouseDown={keep} onClick={() => fmt('underline')}><u>U</u> Underline</button>
              <button onMouseDown={keep} onClick={() => fmt('removeFormat')}>Clear format</button>
              <span className="hint">Select text first, then click.</span>
            </div>
            <label className="cap">Type here (normal font)</label>
            <div
              ref={editor}
              dir={LANG.rtl ? 'rtl' : 'ltr'}
              contentEditable
              suppressContentEditableWarning
              className="source"
              onInput={(e) => {
                setHtml(e.currentTarget.innerHTML)
                localStorage.setItem(KEY + ':rich', e.currentTarget.innerHTML)
              }}
              onPaste={(e) => {
                e.preventDefault()
                document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
              }}
            />
            <label className="cap">Your handwriting <em>click any letter to edit it</em></label>
            <div
              dir={LANG.rtl ? 'rtl' : 'ltr'}
              className="preview"
              style={{ fontFamily: fontUrl ? 'HandPreview, sans-serif' : 'inherit' }}
              title="Click a letter to edit it"
              onClick={clickPreview}
              dangerouslySetInnerHTML={{ __html: html }}
            />
            {err && <p className="err">{err}</p>}
            {err && <p className="err">{err}</p>}
            <p className="hint">Letters you haven't drawn yet use a system font.</p>
          </div>
        </section>

      </div>

      {compare && (
        <Compare
          slots={allSlots}
          sizes={sizes}
          baselines={baselines}
          pads={pads}
          store={store}
          evenAll={evenAll}
          buildData={() => buildFont('ComparePreview', allSlots, store, { mode, weight, italic: false, sameWeight, evenAll, smoothJoins, sizes, anchors, baselines, bolds, pads, mains }).data}
          onApply={(ch) => {
            setSizes((z) => ({ ...z, ...ch.sizes }))
            setBaselines((z) => ({ ...z, ...ch.baselines }))
            setPads((z) => ({ ...z, ...ch.pads }))
            if (ch.versions.length) {
              const add: Record<string, string> = {}
              const bl: Record<string, number> = {}
              const used = new Map<string, number>()
              for (const v of ch.versions) {
                const have = [1, 2, 3].filter((i) => store[`${v.key}~${i}`]).length + (used.get(v.key) ?? 0)
                const n = [1, 2, 3].find((i) => !store[`${v.key}~${i}`] && !add[`${v.key}~${i}`])
                if (!n || have >= 3) continue
                add[`${v.key}~${n}`] = v.d
                if (v.baseline !== 400) bl[`${v.key}~${n}`] = v.baseline
                used.set(v.key, (used.get(v.key) ?? 0) + 1)
              }
              setStore((st) => ({ ...st, ...add }))
              setBaselines((z) => ({ ...z, ...bl }))
              markMine(Object.keys(add))
            }
          }}
          onClose={() => setCompare(false)}
        />
      )}
      {addPhoto && (
        <AddPhoto
          onClose={() => setAddPhoto(false)}
          onRead={async (file, lines) => {
            const kept = await savePhoto({ blob: file, name: file.name, lang: LANG.id, words: null, lines })
            setAddPhoto(false)
            setAgain([kept])
            setCapture(true)
          }}
        />
      )}
      {customOpen && <CustomSetup onClose={() => setCustomOpen(false)} />}
      {sysFonts && (
        <SystemFonts
          slots={slots}
          store={store}
          sample={LANG.sample}
          onApply={(letters) => {
            markMine(Object.keys(letters), false)
            setStore((st) => ({ ...st, ...Object.fromEntries(Object.entries(letters).map(([k, v]) => [k, v.d])) }))
            // fresh shapes with the font's own join points; older start/end points and lines no longer fit
            setAnchors((a) => { const n = { ...a }; for (const [k, v] of Object.entries(letters)) { if (v.anchors) n[k] = v.anchors; else delete n[k] } return n })
            setBaselines((b) => { const n = { ...b }; for (const [k, v] of Object.entries(letters)) { if (v.anchors) n[k] = 400; else delete n[k] } return n })
            setMode('exact') // a font's outlines go in as they are; the other styles would re-draw them
          }}
          onClose={() => setSysFonts(false)}
          onSetup={() => { setSysFonts(false); setCustomOpen(true) }}
        />
      )}
      {capture && LANG.grid && (
        <GridCapture
          langId={LANG.id}
          rtl={LANG.rtl}
          slots={slots}
          layers={LANG.layers}
          store={store}
          onClose={() => setCapture(false)}
          onEdit={(key, d) => { markMine([key]); setStore((st) => ({ ...st, [key]: d })); setEditKey(key) }}
          onApply={(glyphs) => {
            markMine(glyphs.map((g) => g.key))
            setStore((st) => ({ ...st, ...Object.fromEntries(glyphs.map((g) => [g.key, g.d])) }))
            setAnchors((a) => { const n = { ...a }; for (const g of glyphs) delete n[g.key]; return n })
            // a character that sat higher or lower on the pad keeps its own writing line
            setBaselines((b) => { const n = { ...b }; for (const g of glyphs) { if (g.baseline) n[g.key] = g.baseline; else delete n[g.key] } return n })
          }}
        />
      )}
      {capture && !LANG.grid && (
        <Capture
          slots={slots}
          store={store}
          match={match}
          again={again ?? undefined}
          mine={mine}
          onClose={() => { setCapture(false); setMatch(false); setAgain(null); matchRef.current = null }}
          onEdit={(key, d) => {
            markMine([key])
            setStore((st) => ({ ...st, [key]: d }))
            setEditKey(key)
          }}
          onApply={async (glyphs) => {
            const m = matchRef.current
            markMine(glyphs.map((g) => g.key))
            let restyled: Record<string, string> = {}
            let ra: Record<string, { L?: [number, number]; R?: [number, number] }> = {}
            if (m && glyphs.length) {
              // learn from every letter written so far, and re-style the font letters that were not written
              for (const g of glyphs) m.mine[g.key] = g.d
              const pairs = Object.entries(m.mine).filter(([k]) => m.orig[k]).map(([k, d]) => ({ font: m.orig[k], mine: d, tall: /^(627|644):/.test(k) }))
              const st = learnStyle(pairs)
              const pm = pointMap(st)
              for (const [k, d] of Object.entries(m.orig)) {
                if (m.mine[k]) continue
                try { restyled[k] = await restyle(d, st) } catch { /* keep the font's own letter */ }
                const an = m.origAnch[k]
                if (an) ra[k] = { L: an.L && pm(...an.L), R: an.R && pm(...an.R) }
              }
            }
            setStore((st) => ({ ...st, ...restyled, ...Object.fromEntries(glyphs.map((g) => [g.key, g.d])) }))
            if (Object.keys(ra).length) setAnchors((a) => ({ ...a, ...ra }))
            // Start/End points the person placed on the photo
            setAnchors((a) => {
              const n = { ...a }
              for (const g of glyphs) {
                if (g.anchors) n[g.key] = g.anchors
                else delete n[g.key]
              }
              return n
            })
            // a letter that sat higher or lower on the pad (long tail, tall stroke) keeps its own writing line
            setBaselines((b) => {
              const n = { ...b }
              for (const g of glyphs) {
                if (g.baseline) n[g.key] = g.baseline
                else delete n[g.key]
              }
              return n
            })
          }}
        />
      )}

      {editSlot && (
        <Editor
          key={editSlot.key}
          slot={editSlot}
          siblings={siblingsOf(editSlot.variantOf ? slots.find((s) => s.key === editSlot.variantOf)! : editSlot, slots)}
          versions={versionsOf(editSlot.variantOf ?? editSlot.key)}
          onAddVersion={() => addVersion(editSlot.variantOf ?? editSlot.key)}
          store={store}
          anchors={anchors[editSlot.key]}
          size={sizes[editSlot.key] ?? 100}
          baseline={baselines[editSlot.key]}
          bold={bolds[editSlot.key] ?? 0}
          pad={pads[editSlot.key]}
          mainAt={mains[editSlot.key]}
          previewFont={previewFont}
          onSave={saveGlyph}
          onDelete={(k) => {
            const n = { ...store }
            delete n[k]
            setStore(n)
            setEditKey(null)
          }}
          onSwitch={setEditKey}
          onClose={() => setEditKey(null)}
        />
      )}
    </div>
  )
}
