// ספר הרכב: הכללים. אותו קוד רץ בדף (כדי להראות מה חסר) ובשרת (כדי שאי אפשר יהיה לעקוף).
import { GUIDE_REF } from './guideRef.js'

/** card: כרטיס הרכב. רשומה אחת קבועה. part: רכיב אחד, כמו צמיג או מחשב רכב. spare: סוג של חלק חילוף במלאי. את שלושתם כל אחד מעדכן. */
export type Kind = 'fault' | 'change' | 'trip' | 'note' | 'card' | 'part' | 'spare' | 'task'
export const isCommon = (k: Kind) => k === 'card' || k === 'part' || k === 'spare'
/** כל השדות הם טקסט. שדה ריק לא נשמר בכלל. */
export type Data = Record<string, string>

export type Entry = {
  id: string
  version: number
  kind: Kind
  data: Data
  by: string
  at: string
  createdBy: string
  createdAt: string
}

export type Version = Pick<Entry, 'version' | 'data' | 'by' | 'at'>
/** שורה אחת במסד הנתונים: גרסה אחת של רשומה. זה מה שנכנס לגיבוי ולאקסל. */
export type LogRow = Version & { seq: number; id: string; kind: Kind }
export type PhotoRow = { id: string; entry: string; by: string; at: string }
export type FieldError = { field: string; text: string }

export const MAX_TEXT = 1000
export const MAX_NAME = 40
export const MAX_PHOTOS = 6
export const MAX_PHOTO_BYTES = 700_000
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const CARD_ID = '00000000-0000-4000-8000-0000000000ca'
/** השדות של כרטיס הרכב, לפי קבוצה. השמות שמוצגים נמצאים ב-src/data/carLog.ts. */
export const CARD = {
  general: ['kmBefore', 'mass', 'length', 'width', 'height', 'wheelbase', 'clearance', 'topSpeed', 'extra'],
  mechanical: ['pressureFront', 'pressureRear', 'toe', 'camber'],
  electric: ['fuses'],
  telemetry: ['pitApp', 'sim'],
  shell: ['windows', 'body', 'stickers'],
  safety: ['extinguisher', 'belts', 'helmet'],
} as const
export type CardGroup = keyof typeof CARD
const CARD_FIELDS: string[] = Object.values(CARD).flat()

/** סוגי הרכיבים. השמות שמוצגים נמצאים ב-src/data/carLog.ts. */
export const SLOTS = ['tires', 'pads', 'drive', 'springs', 'battery', 'bms', 'motor', 'controller', 'panels', 'mppt', 'wiring', 'computer', 'comms', 'canopy', 'other'] as const
export type Slot = (typeof SLOTS)[number]
/** שני גלגלים מקדימה ואחד מאחור. כל צמיג הוא רכיב נפרד, והשדה בהחלפה הוא הצמיג שנכנס לגלגל הזה. */
export const WHEELS = ['wheelFR', 'wheelFL', 'wheelR'] as const
export type Wheel = (typeof WHEELS)[number]

const FIELDS: Record<Kind, string[]> = {
  // to: מזהה של אדם. toName: השם שלו בזמן השמירה, והשרת כותב אותו.
  task: ['title', 'dept', 'to', 'toName', 'due', 'fault', 'details', 'progress', 'needs', 'update', 'photos'],
  spare: ['title', 'dept', 'sku', 'qty', 'min', 'place', 'supplier', 'link', 'details', 'update', 'photos'],
  part: ['title', 'slot', 'version', 'onCar', 'pos', 'kmBefore', 'serial', 'state', 'details', 'update', 'photos'],
  trip: ['title', 'by', 'km', 'odoStart', 'odoEnd', 'laps', 'lapKm', 'parts', 'before', 'date', 'purpose', 'drivers', 'minutes', 'socStart', 'socEnd', 'weather', 'details', 'update', 'photos'],
  card: CARD_FIELDS,
  fault: ['title', 'severity', 'limit', 'dept', 'details', 'owner', 'status', 'waitFor', 'cause', 'fix', 'verified', 'used', 'approvedBy', 'update', 'photos'],
  change: ['title', 'what', 'slot', 'partOut', 'partIn', ...WHEELS, 'part', 'ver', 'date', 'dept', 'why', 'before', 'after', 'revert', 'used', 'update', 'photos'],
  note: ['title', 'update', 'photos'],
}
/** רשומות שיכולות להצביע על מכלול במדריך אורנע */
const LINKED: Kind[] = ['fault', 'change', 'part', 'note']
const OPTIONS: Record<string, string[]> = {
  progress: ['todo', 'moving', 'stuck', 'done', 'approved'],
  severity: ['S1', 'S2', 'S3'],
  status: ['open', 'working', 'waiting', 'closed'],
  dept: ['mechanical', 'electric', 'telemetry', 'shell', 'strategy'],
  by: ['km', 'odo', 'laps'],
  purpose: ['test', 'training', 'demo', 'race'],
  slot: [...SLOTS],
  what: ['swap', 'improve'],
  onCar: ['yes'],
  pos: [...WHEELS],
  state: ['repair', 'retired'],
}
/** רשימות של מזהי רכיבים */
const REFS = ['parts', 'partOut', 'partIn', ...WHEELS, 'part']
/** שדות של מספר בלבד */
const NUMBERS = ['km', 'odoStart', 'odoEnd', 'laps', 'lapKm', 'minutes', 'socStart', 'socEnd', 'kmBefore', 'qty', 'min']
/** איך נמדד המרחק, ואיזה שדות צריך לכל דרך */
const DISTANCE: Record<string, string[]> = { km: ['km'], odo: ['odoStart', 'odoEnd'], laps: ['laps', 'lapKm'] }
const MAX_TRIP = 5000
const CLOSING = ['cause', 'fix', 'verified']

/** מה שגם מי שלא דיווח יכול לשנות: טיפול, סגירה, עדכון ותמונות. את השאר משנה רק המדווח. */
export const SHARED = ['status', 'owner', 'waitFor', 'used', ...CLOSING, 'approvedBy', 'update', 'photos']

const plainName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
export const sameName = (a: string, b: string) => plainName(a) === plainName(b)

export const photosOf = (d: Data) => (d.photos ? d.photos.split(',') : [])
/** עדכון שייך רק לגרסה שבה נכתב, ולכן לא עובר לגרסה הבאה */
export function core(d: Data): Data {
  const { update: _, ...rest } = d
  return rest
}

export const isKind = (k: unknown): k is Kind => typeof k === 'string' && Object.hasOwn(FIELDS, k)

/** null: אי אפשר לחשב */
export function tripKm(d: Data): number | null {
  const v = (DISTANCE[d.by] ?? []).map((f) => (d[f] ? Number(d[f]) : NaN))
  const km = d.by === 'odo' ? v[1] - v[0] : d.by === 'laps' ? v[0] * v[1] : (v[0] ?? NaN)
  return Number.isFinite(km) && km > 0 ? Math.round(km * 100) / 100 : null
}

/** הק"מ של הרכב: מה שהיה לפני הספר, ועוד כל הנסיעות שלא בוטלו */
export function odometer(entries: Entry[]) {
  const trips = entries.filter((e) => e.kind === 'trip' && !e.data.cancelled)
  const before = entries.find((e) => e.kind === 'card')?.data.kmBefore
  const logged = trips.reduce((sum, e) => sum + (tripKm(e.data) ?? 0), 0)
  return { trips, logged, before, total: Math.round((logged + Number(before ?? 0)) * 100) / 100 }
}

export const idsIn = (v: string | undefined) => (v ? v.split(',') : [])

const round = (n: number) => Math.round(n * 1000) / 1000
/** חלקים מהמלאי ששימשו ברשומה. נשמר כ-"מזהה:כמות" */
export const usedOf = (d: Data): [string, number][] => idsIn(d.used).map((x) => [x.split(':')[0], Number(x.split(':')[1])])

/** qty: null כשעוד לא ספרו. used: כמה ירדו דרך תקלות ושינויים. */
export type SpareView = { e: Entry; qty: number | null; used: number; min?: number; low: boolean; uses: { c: Entry; n: number }[]; waiting: Entry[] }

/** המלאי: מה שנספר ידנית, פחות מה ששימש בתקלות ובשינויים. ביטול של רשומה מחזיר את החלק למלאי לבד. */
export function sparesOf(entries: Entry[]): SpareView[] {
  const live = entries.filter((e) => !e.data.cancelled)
  return live
    .filter((e) => e.kind === 'spare')
    .map((e) => {
      const uses = live.flatMap((c) => usedOf(c.data).filter(([id]) => id === e.id).map(([, n]) => ({ c, n }))).sort((a, b) => b.c.at.localeCompare(a.c.at))
      const used = round(uses.reduce((n, u) => n + u.n, 0))
      const qty = e.data.qty === undefined ? null : round(Number(e.data.qty) - used)
      const min = e.data.min === undefined ? undefined : Number(e.data.min)
      const waiting = live.filter((c) => c.data.status === 'waiting' && idsIn(c.data.waitFor).includes(e.id))
      return { e, qty, used, min, low: qty !== null && min !== undefined && qty < min, uses, waiting }
    })
    .sort((a, b) => Number(b.low) - Number(a.low) || a.e.data.title.localeCompare(b.e.data.title, 'he'))
}

/** מה לקנות: כל מה שמתחת למינימום, ומה שתקלה מחכה לו ואין במלאי. need: null כשלא יודעים כמה. */
export const toBuy = (entries: Entry[]) =>
  sparesOf(entries)
    .filter((s) => s.low || (s.waiting.length > 0 && !(s.qty !== null && s.qty > 0)))
    .map((s) => ({ s, need: s.low ? round(s.min! - s.qty!) : null }))
/** מתי זה קרה באמת. תאריך שנכתב ידנית נחשב לסוף אותו יום. */
export const happened = (d: Data, createdAt: string) => (d.date ? `${d.date}T23:59:59Z` : createdAt)

export type PartView = { e: Entry; on: boolean; since: Entry | null; pos?: string; version?: string; km: number; trips: number; minutes: number; log: { c: Entry; what: 'in' | 'out' | 'improve' }[] }

/** מה מותקן, באיזו גרסה וכמה נסע כל רכיב. הכל נגזר מהרשומות, ולכן ביטול של החלפה מחזיר את המצב לבד. */
export function partsOf(entries: Entry[], until = '9'): PartView[] {
  const trips = entries.filter((e) => e.kind === 'trip' && !e.data.cancelled)
  const changes = entries
    .filter((e) => e.kind === 'change' && e.data.what && !e.data.cancelled && happened(e.data, e.createdAt) <= until)
    .sort((a, b) => happened(a.data, a.createdAt).localeCompare(happened(b.data, b.createdAt)) || a.createdAt.localeCompare(b.createdAt))
  const parts = entries
    .filter((e) => e.kind === 'part' && !e.data.cancelled)
    .map((e): PartView => ({ e, on: !!e.data.onCar, since: null, pos: e.data.pos, version: e.data.version, km: 0, trips: 0, minutes: 0, log: [] }))
  const move = (p: PartView, c: Entry, on: boolean, pos?: string) => {
    Object.assign(p, { on, since: c, pos })
    p.log.unshift({ c, what: on ? 'in' : 'out' })
  }
  for (const c of changes) {
    const wheels = WHEELS.filter((w) => c.data[w])
    const moved = wheels.map((w) => c.data[w])
    // מי שהיה בגלגל יורד, אלא אם באותה החלפה הוא עבר לגלגל אחר
    for (const p of parts) if (p.on && wheels.includes(p.pos as Wheel) && !moved.includes(p.e.id)) move(p, c, false)
    for (const p of parts) {
      const w = wheels.find((x) => c.data[x] === p.e.id)
      if (w) move(p, c, true, w)
      if (idsIn(c.data.partOut).includes(p.e.id)) move(p, c, false)
      if (idsIn(c.data.partIn).includes(p.e.id)) move(p, c, true)
      if (idsIn(c.data.part).includes(p.e.id)) {
        p.log.unshift({ c, what: 'improve' })
        if (c.data.ver) p.version = c.data.ver
      }
    }
  }
  return parts
    .map((p) => {
      const { e } = p
      const mine = trips.filter((x) => idsIn(x.data.parts).includes(e.id))
      p.trips = mine.length
      p.km = Math.round(mine.reduce((n, x) => n + (tripKm(x.data) ?? 0), Number(e.data.kmBefore ?? 0)) * 100) / 100
      p.minutes = mine.reduce((n, x) => n + Number(x.data.minutes ?? 0), 0)
      return p
    })
    .sort((a, b) => SLOTS.indexOf(a.e.data.slot as Slot) - SLOTS.indexOf(b.e.data.slot as Slot) || Number(b.on) - Number(a.on) || WHEELS.indexOf(a.pos as Wheel) - WHEELS.indexOf(b.pos as Wheel) || a.e.data.title.localeCompare(b.e.data.title))
}

/** בדיקות שצריכות לראות את שאר הספר: האם הרכיבים קיימים, והאם ההחלפה אפשרית */
export function checkParts(kind: Kind, id: string, prev: Data | null, next: Data, entries: Entry[]): FieldError[] {
  if (kind === 'part' && next.cancelled) {
    const p = partsOf(entries).find((x) => x.e.id === id)
    const used = !!p && (p.log.length > 0 || p.trips > 0)
    return used ? [{ field: 'cancelled', text: 'הרכיב כבר נסע, הוחלף או שופר, ולכן לא מבטלים אותו. אפשר לסמן אותו כ"נפסל" בעריכה.' }] : []
  }
  if (next.cancelled) return []
  if (kind === 'task') {
    const changed = !!next.fault && next.fault !== prev?.fault
    return changed && !entries.some((e) => e.id === next.fault && e.kind === 'fault') ? [{ field: 'fault', text: 'התקלה לא נמצאה' }] : []
  }
  const parts = partsOf(entries)
  const errors: FieldError[] = []
  const there = kind === 'part' && !prev && next.pos && parts.find((p) => p.on && p.pos === next.pos && p.e.id !== id)
  if (there) errors.push({ field: 'pos', text: `בגלגל הזה כבר רשום ${there.e.data.title}. אם הוא הוחלף, רשמו "החלפת רכיב".` })
  for (const f of REFS) {
    const known = idsIn(prev?.[f])
    for (const x of idsIn(next[f])) {
      if (known.includes(x)) continue
      const p = parts.find((y) => y.e.id === x)
      const text = !p || (next.slot && p.e.data.slot !== next.slot)
          ? 'רכיב לא מוכר. בחרו שוב מהרשימה.'
          : prev || next.date
            ? '' // תיקון, או החלפה מהעבר: אי אפשר להשוות למה שמותקן עכשיו
            : f === 'partOut' && !p.on
              ? `${p.e.data.title} כבר לא מותקן ברכב. אולי מישהו כבר רשם את ההחלפה.`
              : f === 'partIn' && p.on
                ? `${p.e.data.title} כבר מותקן ברכב. אולי מישהו כבר רשם את ההחלפה.`
                : p.on && p.pos === f
                  ? `${p.e.data.title} כבר רשום בגלגל הזה. אולי מישהו כבר רשם את ההחלפה.`
                  : ''
      if (text) errors.push({ field: f, text })
    }
  }
  const refs: [string, string[], string[]][] = [
    ['waitFor', idsIn(next.waitFor), idsIn(prev?.waitFor)],
    ['used', usedOf(next).map(([x]) => x), usedOf(prev ?? {}).map(([x]) => x)],
  ]
  for (const [field, ids, known] of refs) {
    if (ids.some((x) => !known.includes(x) && !entries.some((e) => e.id === x && e.kind === 'spare' && !e.data.cancelled))) {
      errors.push({ field, text: 'חלק חילוף לא מוכר. בחרו שוב מהרשימה.' })
    }
  }
  return errors
}

/** תקלה שעוד לא נסגרה ולא בוטלה */
export const isActive = (kind: Kind, d: Data) => kind === 'fault' && !d.cancelled && d.status !== 'closed'
const isBlocking = (kind: Kind, d: Data) => isActive(kind, d) && d.severity === 'S1'

/** הורדה של תקלה משביתה, בכל דרך (סגירה, ביטול או חומרה נמוכה יותר), דורשת שם של ראש צוות */
export const needsApproval = (kind: Kind, prev: Data | null, next: Data) =>
  !!prev && isBlocking(kind, prev) && !isBlocking(kind, next)

/** מנקה רווחים, שדות ריקים ושדות שלא קשורים לסוג הרשומה */
export function normalize(kind: Kind, raw: Record<string, unknown>): Data {
  const d: Data = {}
  for (const f of kind === 'card' ? FIELDS.card : [...FIELDS[kind], ...(LINKED.includes(kind) ? ['guide'] : []), 'cancelled']) {
    const v = raw[f]
    if (typeof v === 'string' && v.trim()) d[f] = v.trim()
  }
  if (d.guide && !GUIDE_REF.test(d.guide)) delete d.guide
  // 1,200 נשמר כ-1200
  for (const f of NUMBERS) if (d[f] && /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(d[f])) d[f] = d[f].replace(/,/g, '')
  if (kind === 'trip') for (const [by, fields] of Object.entries(DISTANCE)) if (by !== d.by) for (const f of fields) delete d[f]
  if (kind === 'change') {
    if (d.what !== 'swap') for (const f of ['slot', 'partOut', 'partIn']) delete d[f]
    for (const f of d.slot === 'tires' ? ['partOut', 'partIn'] : WHEELS) delete d[f]
    if (d.what !== 'improve') for (const f of ['part', 'ver']) delete d[f]
  }
  if (kind === 'part' && !(d.slot === 'tires' && d.onCar)) delete d.pos
  if (kind === 'task') {
    d.progress ??= 'todo'
    if (d.progress !== 'stuck') delete d.needs
    for (const f of ['to', 'fault']) if (d[f] && !UUID.test(d[f])) delete d[f]
  }
  for (const f of [...REFS, 'waitFor']) {
    const ids = [...new Set((d[f] ?? '').toLowerCase().split(',').filter((id) => UUID.test(id)))]
    if (ids.length) d[f] = ids.join(',')
    else delete d[f]
  }
  if (d.used) {
    const sum = new Map<string, number>()
    for (const [id, n] of usedOf({ used: d.used.toLowerCase() })) if (UUID.test(id) && n > 0 && n < 100_000) sum.set(id, round((sum.get(id) ?? 0) + n))
    if (sum.size) d.used = [...sum].map(([id, n]) => `${id}:${n}`).join(',')
    else delete d.used
  }
  const photos = [...new Set((d.photos ?? '').toLowerCase().split(',').filter((id) => UUID.test(id)))]
  if (photos.length) d.photos = photos.join(',')
  else delete d.photos
  if (kind !== 'fault') return d
  d.status ??= 'open'
  if (d.severity !== 'S2') delete d.limit
  if (d.status !== 'waiting') delete d.waitFor
  if (d.status !== 'closed') for (const f of CLOSING) delete d[f]
  // אישור ישן לא תקף אם התקלה שוב משביתה
  if (isBlocking(kind, d)) delete d.approvedBy
  return d
}

/** own: האם מי ששומר הוא מי שדיווח */
export function check(kind: Kind, prev: Data | null, next: Data, own = true): FieldError[] {
  const errors: FieldError[] = []
  const need = (field: string, text: string) => {
    if (!next[field]) errors.push({ field, text })
  }
  if (prev?.cancelled) return [{ field: 'cancelled', text: 'הרשומה בוטלה, ואי אפשר לשנות אותה. אפשר לפתוח דיווח חדש.' }]
  if (prev && !own) {
    const foreign = changedFields(prev, next).filter((f) => !SHARED.includes(f))
    const kept = photosOf(prev).every((id) => photosOf(next).includes(id))
    if (foreign.length || !kept) return [{ field: 'own', text: 'רק מי שדיווח יכול לשנות את הפרטים או לבטל. אפשר להוסיף עדכון.' }]
  }
  if (photosOf(next).length > MAX_PHOTOS) errors.push({ field: 'photos', text: `אפשר לצרף עד ${MAX_PHOTOS} תמונות לדיווח` })
  if (kind !== 'card') need('title', isCommon(kind) ? 'צריך לכתוב שם, כדי שיידעו במי מדובר' : 'צריך לכתוב במשפט אחד מה קרה')
  if (kind === 'task') {
    need('to', 'צריך לבחור מי מקבל את המשימה')
    need('dept', 'צריך לבחור תחום')
    if (next.progress === 'stuck') need('needs', 'כתבו מה חסר כדי להמשיך')
    if (next.due && !(/^\d{4}-\d\d-\d\d$/.test(next.due) && Number.isFinite(Date.parse(next.due)))) errors.push({ field: 'due', text: 'תאריך לא תקין' })
    if (!prev && next.progress !== 'todo') errors.push({ field: 'progress', text: 'משימה חדשה מתחילה מ"עוד לא התחלתי"' })
  }
  if (kind === 'part') need('slot', 'צריך לבחור סוג')
  if (kind === 'part' && next.slot === 'tires' && next.onCar) need('pos', 'צריך לבחור באיזה גלגל')
  if (kind === 'change' && next.what === 'swap') {
    need('slot', 'צריך לבחור מה החלפתם')
    const wheels = WHEELS.map((w) => next[w]).filter(Boolean)
    if (next.slot === 'tires') {
      if (!wheels.length) need(WHEELS[0], 'צריך לבחור צמיג לגלגל אחד לפחות')
      if (new Set(wheels).size < wheels.length || wheels.some((x) => x.includes(','))) errors.push({ field: WHEELS[0], text: 'צמיג אחד יכול להיות רק בגלגל אחד' })
    } else if (next.slot && !next.partOut) need('partIn', 'צריך לבחור מה יצא או מה נכנס')
    if (idsIn(next.partIn).some((id) => idsIn(next.partOut).includes(id))) errors.push({ field: 'partIn', text: 'אותו רכיב מסומן גם כיצא וגם כנכנס' })
  }
  if (kind === 'change' && next.what === 'improve') need('part', 'צריך לבחור איזה רכיב שופר')
  if (kind === 'trip' && next.before && next.before !== 'yes') errors.push({ field: 'before', text: 'ערך לא מוכר' })
  for (const [f, v] of Object.entries(next)) {
    if (v.length > ([...REFS, 'waitFor', 'used'].includes(f) ? 2500 : MAX_TEXT)) errors.push({ field: f, text: `הטקסט ארוך מדי (עד ${MAX_TEXT} תווים)` })
    if (OPTIONS[f] && !OPTIONS[f].includes(v)) errors.push({ field: f, text: 'ערך לא מוכר' })
    if (NUMBERS.includes(f) && !/^\d{1,7}(\.\d{1,3})?$/.test(v)) errors.push({ field: f, text: 'צריך לכתוב מספר בלבד' })
  }
  if (kind === 'trip') {
    need('by', 'צריך לבחור איך נמדד המרחק')
    const fields = DISTANCE[next.by] ?? []
    for (const f of fields) need(f, 'צריך למלא כדי לדעת כמה ק"מ נסעתם')
    if (fields.length && !errors.some((e) => fields.includes(e.field))) {
      const km = tripKm(next)
      if (km === null) errors.push({ field: fields.at(-1)!, text: next.by === 'odo' ? 'הקריאה בסוף צריכה להיות גדולה מהקריאה בהתחלה' : 'המרחק צריך להיות גדול מאפס' })
      else if (km > MAX_TRIP) errors.push({ field: fields.at(-1)!, text: `יצא ${km} ק"מ. זה נראה גבוה מדי, בדקו את המספרים.` })
    }
    for (const f of ['socStart', 'socEnd']) if (Number(next[f]) > 100) errors.push({ field: f, text: 'אחוז טעינה הוא עד 100' })
  }
  // יום קדימה, בגלל הפרש השעות בין השרת לישראל
  if (next.date && !(/^\d{4}-\d\d-\d\d$/.test(next.date) && Date.parse(next.date) <= Date.now() + 864e5)) errors.push({ field: 'date', text: 'תאריך לא תקין' })
  if (kind === 'fault') {
    need('severity', 'צריך לבחור עד כמה זה חמור')
    if (next.status === 'waiting') need('waitFor', 'צריך לבחור לאיזה חלק מחכים')
    if (next.status === 'closed' && !next.cancelled) {
      need('cause', 'מה גרם לתקלה?')
      need('fix', 'מה תוקן?')
      need('verified', 'איך בדקתם שזה תוקן?')
    }
    if (needsApproval(kind, prev, next)) need('approvedBy', 'תקלה משביתה יורדת רק באישור ראש צוות. מי אישר?')
  }
  if (!prev && (next.cancelled || next.status === 'closed')) errors.push({ field: 'status', text: 'דיווח חדש חייב להיות פתוח' })
  return errors
}

export type CarState = 'unknown' | 'ok' | 'limited' | 'blocked'

/** מצב הרכב נגזר רק מהתקלות הפתוחות. אין דרך לשנות אותו בלי רשומה. */
export function carState(entries: Entry[]): { state: CarState; active: Entry[] } {
  const active = entries
    .filter((e) => isActive(e.kind, e.data))
    .sort((a, b) => a.data.severity.localeCompare(b.data.severity) || b.createdAt.localeCompare(a.createdAt))
  const worst = active[0]?.data.severity
  const state = !entries.some((e) => !isCommon(e.kind) && e.kind !== 'task' && !e.data.cancelled) ? 'unknown' : worst === 'S1' ? 'blocked' : worst === 'S2' ? 'limited' : 'ok'
  return { state, active }
}

export const changedFields = (a: Data, b: Data) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => (a[f] ?? '') !== (b[f] ?? ''))

/** שניים ערכו יחד: לוקחים את מה ששמור עכשיו, ומוסיפים רק את השדות שאני שיניתי */
export function mergeMine(base: Data, current: Data, mine: Data): Data {
  const out = { ...current }
  for (const f of changedFields(base, mine)) {
    if (f === 'photos') {
      // תמונות של שני הצדדים נשמרות, ויורדות רק אלה שאני הורדתי
      const [was, now] = [photosOf(base), photosOf(mine)]
      const all = [...new Set([...photosOf(current), ...now])].filter((id) => now.includes(id) || !was.includes(id))
      if (all.length) out.photos = all.join(',')
      else delete out.photos
      continue
    }
    if (mine[f] === undefined) delete out[f]
    else out[f] = mine[f]
  }
  return out
}
