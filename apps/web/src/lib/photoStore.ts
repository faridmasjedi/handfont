// Keeps the photos of handwriting (and where the words are on them) so they can be read again later.
// They live in IndexedDB, which is big enough for photos; localStorage is not.
export interface StoredPhoto {
  id: string
  lang: string
  name: string
  blob: Blob
  words: { word: string; box: [number, number, number, number] }[] | null // words marked by hand (fractions of the photo)
  lines: string[][] | null // or the lines of text, when the words were found automatically
  at: number
}

const open = () =>
  new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open('handfont', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' })
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })

const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open()
  return new Promise<T>((res, rej) => {
    const r = f(db.transaction('photos', mode).objectStore('photos'))
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

/** A smaller JPEG of the photo (long side 1600): enough to read the letters, small enough to keep and to carry in a project. */
async function shrink(blob: Blob): Promise<Blob> {
  try {
    const im = new Image()
    im.src = URL.createObjectURL(blob)
    await im.decode()
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight))
    if (k === 1 && blob.size < 400_000) return blob
    const cv = document.createElement('canvas')
    cv.width = Math.round(im.naturalWidth * k)
    cv.height = Math.round(im.naturalHeight * k)
    cv.getContext('2d')!.drawImage(im, 0, 0, cv.width, cv.height)
    return await new Promise<Blob>((res) => cv.toBlob((b) => res(b ?? blob), 'image/jpeg', 0.78))
  } catch {
    return blob
  }
}

export const savePhoto = async (p: Omit<StoredPhoto, 'id' | 'at'>): Promise<StoredPhoto> => {
  const full: StoredPhoto = { ...p, blob: await shrink(p.blob), id: crypto.randomUUID(), at: Date.now() }
  await run('readwrite', (s) => s.put(full)).catch(() => undefined)
  return full
}

export const listPhotos = async (lang: string): Promise<StoredPhoto[]> =>
  ((await run('readonly', (s) => s.getAll()).catch(() => [])) as StoredPhoto[]).filter((p) => p.lang === lang).sort((a, b) => a.at - b.at)

export const deletePhoto = (id: string) => run('readwrite', (s) => s.delete(id)).catch(() => undefined)

const toDataUrl = (b: Blob) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(b) })
export interface PackedPhoto { name: string; words: StoredPhoto['words']; lines: StoredPhoto['lines']; at: number; data: string }

/** The photos of one language as plain data (for a project file or the font), newest first, at most `maxBytes` in all. */
export async function packPhotos(lang: string, maxBytes = 3_000_000): Promise<PackedPhoto[]> {
  const out: PackedPhoto[] = []
  let total = 0
  for (const p of (await listPhotos(lang)).reverse()) {
    if (total + p.blob.size > maxBytes) continue
    total += p.blob.size
    out.push({ name: p.name, words: p.words, lines: p.lines, at: p.at, data: await toDataUrl(p.blob) })
  }
  return out
}

/** Replace the kept photos of a language with the ones from a project. */
export async function unpackPhotos(lang: string, list: PackedPhoto[]) {
  for (const p of await listPhotos(lang)) await deletePhoto(p.id)
  for (const q of list) {
    const blob = await (await fetch(q.data)).blob()
    await run('readwrite', (s) => s.put({ id: crypto.randomUUID(), lang, name: q.name, blob, words: q.words, lines: q.lines, at: q.at } as StoredPhoto)).catch(() => undefined)
  }
}

/** Save a photo again (for example after its words were marked by hand). */
export const putPhoto = (p: StoredPhoto) => run('readwrite', (s) => s.put(p)).catch(() => undefined)
