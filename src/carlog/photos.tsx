import { useEffect, useRef, useState } from 'react'
import { carLog as t } from '../data/carLog'
import type { CarLogApi } from './client'
import { MAX_PHOTO_BYTES, MAX_PHOTOS } from './model'

/** גם מדריך אורנע משתמש ברכיבים האלה, עם התמונות שלו */
export type PhotoSource = Pick<CarLogApi, 'photo'>

/** תמונה שנבחרה ועוד לא נשמרה. נשארת בזיכרון עד השמירה. */
export type NewPhoto = { id: string; url: string; sent?: boolean }

const SIDE = 1600
const base64 = (url: string) => url.slice(url.indexOf(',') + 1)

/** מקטין ל-JPEG. הציור מחדש גם מוחק את פרטי הצילום, כולל המיקום. */
export async function shrink(file: File): Promise<string> {
  const src = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = src
    await img.decode()
    for (const [side, quality] of [[SIDE, 0.75], [SIDE, 0.5], [1000, 0.5]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.naturalWidth * k))
      c.height = Math.max(1, Math.round(img.naturalHeight * k))
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'
      g.fillRect(0, 0, c.width, c.height)
      g.drawImage(img, 0, 0, c.width, c.height)
      const url = c.toDataURL('image/jpeg', quality)
      if (base64(url).length * 0.75 <= MAX_PHOTO_BYTES) return url
    }
    throw new Error('too big')
  } finally {
    URL.revokeObjectURL(src)
  }
}

export const photoBody = (p: NewPhoto) => base64(p.url)

function Saved({ api, id, n, onRemove }: { api: PhotoSource; id: string; n: number; onRemove?: () => void }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const load = () => {
    setFailed(false)
    api.photo(id).then(setUrl, () => setFailed(true))
  }
  useEffect(load, [api.photo, id])
  if (failed) {
    return (
      <li>
        <button type="button" className="cl-thumb cl-thumb--off" onClick={load}>
          {t.photos.loadError}
        </button>
      </li>
    )
  }
  return url ? <Thumb url={url} n={n} onRemove={onRemove} /> : <li className="cl-thumb cl-thumb--off">{t.photos.loading}</li>
}

function Thumb({ url, n, onRemove }: { url: string; n: number; onRemove?: () => void }) {
  const full = useRef<HTMLDialogElement>(null)
  return (
    <li>
      <button type="button" className="cl-thumb" onClick={() => full.current?.showModal()} aria-label={`${t.photos.open} ${n}`}>
        <img src={url} alt="" />
      </button>
      {onRemove && (
        <button type="button" className="cl-thumb__x" onClick={onRemove} aria-label={`${t.photos.remove} ${n}`}>
          ✕
        </button>
      )}
      <dialog ref={full} className="cl-full" aria-label={`${t.photos.one} ${n}`} onCancel={(e) => e.stopPropagation()} onClick={() => full.current?.close()}>
        <button type="button" className="cl-full__x" aria-label={t.photos.close}>
          ✕
        </button>
        <img src={url} alt={`${t.photos.one} ${n}`} />
      </dialog>
    </li>
  )
}

export function Gallery({ api, ids }: { api: PhotoSource; ids: string[] }) {
  if (!ids.length) return null
  return (
    <ul className="cl-photos">
      {ids.map((id, i) => (
        <Saved key={id} api={api} id={id} n={i + 1} />
      ))}
    </ul>
  )
}

type PickerProps = {
  api: PhotoSource
  saved: string[]
  added: NewPhoto[]
  /** רק מי שדיווח יכול להוריד תמונה ששמורה כבר */
  onDrop?: (id: string) => void
  max?: number
  onAdded: (f: (list: NewPhoto[]) => NewPhoto[]) => void
}

export function PhotoPicker({ api, saved, added, onDrop, onAdded, max = MAX_PHOTOS }: PickerProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const room = max - saved.length - added.length

  async function pick(files: File[]) {
    if (!files.length) return
    setBusy(true)
    setError(files.length > room ? t.photos.tooMany : '')
    for (const f of files.slice(0, room)) {
      try {
        const url = await shrink(f)
        onAdded((list) => [...list, { id: crypto.randomUUID(), url }])
      } catch {
        setError(t.photos.bad)
      }
    }
    setBusy(false)
  }
  const input = (label: string, camera: boolean) => (
    <label className={`cl-pick${camera ? ' cl-pick--camera' : ''}`}>
      <input
        type="file"
        accept="image/*"
        multiple={!camera}
        capture={camera ? 'environment' : undefined}
        disabled={busy}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          void pick(files)
        }}
      />
      <span>{label}</span>
    </label>
  )
  return (
    <div className="cl-field" role="group" aria-label={t.photos.title}>
      <p>
        <strong>{t.photos.title}</strong>
      </p>
      {saved.length + added.length > 0 && (
        <ul className="cl-photos">
          {saved.map((id, i) => (
            <Saved key={id} api={api} id={id} n={i + 1} onRemove={onDrop && (() => onDrop(id))} />
          ))}
          {added.map((p, i) => (
            <Thumb key={p.id} url={p.url} n={saved.length + i + 1} onRemove={() => onAdded((list) => list.filter((x) => x.id !== p.id))} />
          ))}
        </ul>
      )}
      {room > 0 ? (
        <div className="cl-picks">
          {input(t.photos.camera, true)}
          {input(t.photos.choose, false)}
        </div>
      ) : (
        <p className="cl-hint">{t.photos.full}</p>
      )}
      <p role="status">{busy ? t.photos.preparing : ''}</p>
      {error && (
        <p className="cl-error" role="alert">
          {error}
        </p>
      )}
      {added.length > 0 && <p className="cl-hint">{t.photos.unsaved}</p>}
    </div>
  )
}
