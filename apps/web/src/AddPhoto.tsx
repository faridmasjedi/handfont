import { useState } from 'react'

interface Props {
  onRead: (file: File, lines: string[][]) => void
  onClose: () => void
}

/** Choose a photo and say what is written on it. */
export function PhotoForm({ onRead, label = 'Read this photo' }: { onRead: Props['onRead']; label?: string }) {
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const lines = text.split('\n').map((l) => l.trim().split(/\s+/).filter(Boolean)).filter((l) => l.length)
  const words = lines.flat().length
  return (
        <div className="cap-body">
          <label className="btn primary bigbtn" style={{ alignSelf: 'flex-start' }}>
            {file ? '📷 ' + file.name : '📷 Choose the photo'}
            <input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <label className="cap">What is written on it? <em>one line of the photo per line here, a space between words</em></label>
          <textarea className="source" dir="rtl" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="سلام دنیا&#10;این دست خط من است" />
          <p className="hint">Type or paste the words in the same order as on the paper. Words with typos will not be found.</p>
          <div className="row">
            <button className="primary" disabled={!file || !words} onClick={() => file && onRead(file, lines)}>{label} ({words} word{words === 1 ? '' : 's'})</button>
          </div>
        </div>
  )
}

/** A photo of handwriting that is not kept yet (for example when a font was imported): the photo plus the words that were written. */
export function AddPhoto({ onRead, onClose }: Props) {
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Add a photo">
        <header className="mhead">
          <span className="mbig">📷</span>
          <div>
            <h2>Add a photo of my writing</h2>
            <p>The app needs to know what you wrote, so it can find each letter.</p>
          </div>
          <div className="hbtns"><button onClick={onClose}>Close</button></div>
        </header>
        <PhotoForm onRead={onRead} />
      </div>
    </div>
  )
}
