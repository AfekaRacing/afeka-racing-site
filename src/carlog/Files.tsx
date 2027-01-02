import { useState } from 'react'
import { carLog as t } from '../data/carLog'
import { carLogExcel } from '../data/carLogExcel'
import type { CarLogApi } from './client'
import type { Jpeg } from './excel'
import { Stamp } from './Sheet'

/** שבוע, ועוד יום של איחור */
const LATE_DAYS = 8
const SIDE = 900

/** תמונה קטנה יותר, כדי שהקובץ ייפתח גם בטלפון */
async function small(url: string): Promise<Jpeg> {
  const img = new Image()
  img.src = url
  await img.decode()
  const k = Math.min(1, SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.naturalWidth * k))
  c.height = Math.max(1, Math.round(img.naturalHeight * k))
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  const out = c.toDataURL('image/jpeg', 0.7)
  return { base64: out.slice(out.indexOf(',') + 1), width: c.width, height: c.height }
}

export function Files({ api }: { api: CarLogApi }) {
  const [busy, setBusy] = useState('')
  const [said, setSaid] = useState('')

  async function download() {
    if (busy) return
    setSaid('')
    setBusy(t.files.loading)
    try {
      const inside = !!api.me && api.me.role !== 'guest'
      const [{ rows, photos }, { buildCarLog }, guide] = await Promise.all([api.everything(), import('./excel'), inside ? api.guideRows() : undefined])
      const jpegs = new Map<string, Jpeg>()
      for (const [i, p] of photos.entries()) {
        setBusy(t.files.photos(i + 1, photos.length))
        await api.photo(p.id).then(small).then((j) => jpegs.set(p.id, j), () => {})
      }
      setBusy(t.files.building)
      const now = new Date()
      const data = await buildCarLog(rows, photos, { now: now.toISOString(), test: api.test, jpegs, guide }).xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `${carLogExcel.fileName} ${now.toLocaleDateString('sv-SE')}.xlsx`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      const lost = photos.length - jpegs.size
      setSaid(lost ? t.files.lost(lost) : t.files.done)
    } catch {
      setSaid(t.files.failed)
    }
    setBusy('')
  }

  const days = api.backup ? Math.floor((Date.now() - Date.parse(api.backup)) / 864e5) : null
  return (
    <section className="cl-card cl-files" aria-labelledby="cl-files">
      <h2 id="cl-files">{t.files.title}</h2>
      <p>{t.files.lead}</p>
      <button type="button" className="btn btn--green cl-submit" disabled={!!busy} onClick={() => void download()}>
        {busy || t.files.excel}
      </button>
      <p role="status">{said}</p>
      <p className="cl-hint">{t.files.private}</p>
      {days === null ? (
        <p className="cl-todo">{t.files.never}</p>
      ) : (
        <p>
          {t.files.backup} <Stamp iso={api.backup!} />
        </p>
      )}
      {days !== null && days >= LATE_DAYS && <p className="cl-error">{t.files.late(days)}</p>}
    </section>
  )
}
