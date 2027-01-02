// איך מציגים ערכים מהספר כטקסט. משותף לדף, לאקסל ולשרת, ולכן בלי React.
import { carLog as t } from '../data/carLog.js'
import { readRef } from './guideRef.js'
import { idsIn, usedOf, type Data, type Entry, type Kind, type PartView } from './model.js'

export const when = (iso: string) =>
  new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' })
export const kmText = (n: number) => `${n.toLocaleString('he-IL', { maximumFractionDigits: 1 })} ${t.card.km}`

/** החלפה ושיפור הם סוגים של "שינוי ברכב", עם טופס ואייקון משלהם */
export const faceOf = (kind: Kind, d: Data) => t.whats[d.what] ?? t.kinds[kind]
export const formOf = (kind: Kind, d: Data) => t.whatForms[d.what] ?? t.forms[kind]
const allFields = (kind: Kind) => {
  const forms = kind === 'change' ? [t.forms.change, ...Object.values(t.whatForms)] : [t.forms[kind]]
  return [...forms.flatMap((x) => [...x.main, ...x.more]), ...t.closeForm, ...t.waitForm.slice(0, 1), t.approvedBy, t.beforeForm]
}

export const labelOf = (kind: Kind, f: string) =>
  allFields(kind).find((x) => x.id === f)?.label ??
  (f === 'photos' ? t.photos.many : f === 'cancelled' ? t.ui.cancelReason : f === 'status' ? t.ui.statusField : f === 'update' ? t.ui.addUpdate : f === 'guide' ? t.guideRef.label : f)

const nameOf = (entries: Entry[], id: string) => entries.find((e) => e.id === id)?.data.title ?? '?'
export const names = (entries: Entry[], ids: string | undefined) => idsIn(ids).map((id) => nameOf(entries, id)).join(', ')
export const usedText = (entries: Entry[], d: Data) => usedOf(d).map(([id, n]) => `${nameOf(entries, id)} × ${n}`).join(', ')

export const showValue = (entries: Entry[], kind: Kind, f: string, v: string | undefined) => {
  if (!v) return t.ui.empty
  if (f === 'status') return t.status[v] ?? v
  if (f === 'photos') return String(v.split(',').length)
  if (f === 'date' || f === 'due') return v.split('-').reverse().join('.')
  if (f === 'guide') {
    const r = readRef(v)
    return r ? [r.no, r.side && t.guideRef.sides[r.side], r.part].filter(Boolean).join(' · ') : v
  }
  if (f === 'used') return usedText(entries, { used: v })
  const def = allFields(kind).find((x) => x.id === f)
  if (def?.type === 'parts' || def?.type === 'waitFor') return names(entries, v)
  return def?.options?.find((o) => o.id === v)?.label ?? v
}

export const slotName = (p: PartView) => [t.slots[p.e.data.slot], p.on && p.pos && t.wheels[p.pos]].filter(Boolean).join(' ')
export const partTag = (p: PartView) =>
  p.on ? { text: t.parts.on, cls: 'done' } : p.e.data.state ? { text: t.parts[p.e.data.state as 'repair' | 'retired'], cls: 'S2' } : { text: t.parts.off, cls: 'off' }
