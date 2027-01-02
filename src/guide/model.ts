// מדריך אורנע: הכללים. אותו קוד רץ בדף (כדי להראות מה חסר) ובשרת (כדי שאי אפשר יהיה לעקוף).
// בקוד יש רק מבנה. מספרים, שמות חלקים ותמונות נמצאים רק במסד הנתונים.
import { changedFields, UUID, type Data, type FieldError } from '../carlog/model.js'
export { readRef, refOf } from '../carlog/guideRef.js'
import type { Actor, Dept } from '../carlog/team.js'

/** מה שמציעים ומאשרים: מכלול, שרטוט מפוצץ, חלק, בורג, מידה ושלב */
export const ITEMS = ['asm', 'view', 'part', 'bolt', 'dim', 'step'] as const
export type ItemKind = (typeof ITEMS)[number]
/** measure: מדידה ברכב. run: התחלה של פירוק או הרכבה. event: מה שקרה בזמן העבודה. */
export type GuideKind = ItemKind | 'measure' | 'run' | 'event'
/** draft: הצעה. half: אישור ראשון מתוך שניים. returned: הוחזר לתיקון. saved: רשומה שלא צריכה אישור. */
export type Status = 'draft' | 'half' | 'approved' | 'returned' | 'saved'

export type Row = {
  seq: number
  id: string
  version: number
  kind: GuideKind
  asm: string | null
  status: Status
  data: Data
  /** המקור של כל ערך, לפי שם השדה */
  src: Data
  note: string
  by: string
  byId: string
  at: string
}
export type Item = { id: string; kind: ItemKind; asm: string | null; rows: Row[]; approved: Row | null; /** מה שמחכה: טיוטה, אישור ראשון או החזרה */ pending: Row | null }

/** המערכות של הרכב, והתחום שמאשר כל אחת */
export const SYSTEMS = {
  frontSuspension: 'mechanical',
  rearSuspension: 'mechanical',
  steering: 'mechanical',
  brakes: 'mechanical',
  chassis: 'mechanical',
  battery: 'electric',
  electric: 'electric',
  telemetry: 'telemetry',
  shell: 'shell',
} as const satisfies Record<string, Dept>
export type System = keyof typeof SYSTEMS
/** מערכות שבהן כל אישור דורש שני אנשים שונים */
const TWO_APPROVERS: string[] = ['steering', 'brakes', 'battery']

export const FIELDS: Record<ItemKind, string[]> = {
  asm: ['no', 'title', 'system', 'sided', 'double', 'about'],
  view: ['title', 'side', 'photo', 'points'],
  part: ['no', 'title', 'side', 'qty', 'material', 'match', 'about'],
  bolt: ['title', 'side', 'size', 'qty', 'grade', 'torque', 'lock', 'order', 'hint', 'critical'],
  dim: ['title', 'part', 'nominal', 'lo', 'hi', 'unit', 'how'],
  step: ['mode', 'order', 'title', 'details', 'tool', 'bolts', 'warning', 'photos', 'video'],
}
/** סידור ותצוגה. לא ערך הנדסי, ולכן בלי מקור. */
const NO_SOURCE = ['system', 'sided', 'double', 'side', 'points', 'critical', 'mode', 'part', 'photos', 'video', 'cancelled']
const OPTIONS: Record<string, string[]> = {
  system: Object.keys(SYSTEMS),
  sided: ['yes'],
  double: ['yes'],
  side: ['R', 'L'],
  match: ['same', 'different', 'absent', 'unchecked'],
  critical: ['yes', 'no'],
  mode: ['off', 'on'],
}
const NUMBERS = ['qty', 'torque', 'order', 'nominal', 'lo', 'hi']
const NUMBER = /^-?\d{1,6}(\.\d{1,5})?$/
/** המספר הקבוע נכנס לכתובת של הדף, ולכן רק אותיות באנגלית, ספרות, מקף ונקודה */
export const NO = /^[A-Za-z0-9][A-Za-z0-9.-]{0,19}$/
export const MAX_STEP_PHOTOS = 4
const TEXT = 1000

export const listOf = (v: string | undefined) => (v ? v.split(',') : [])

export type Point = { part: string; x: number; y: number }
/** נקודות על השרטוט, באחוזים מהתמונה. נשמר כ-"מזהה:x:y" */
export const pointsOf = (d: Data): Point[] =>
  listOf(d.points).map((p) => {
    const [part, x, y] = p.split(':')
    return { part, x: Number(x), y: Number(y) }
  })
export const pointsText = (points: Point[]) => points.map((p) => `${p.part}:${p.x.toFixed(1)}:${p.y.toFixed(1)}`).join(',')

export function normalize(kind: ItemKind, raw: Record<string, unknown>): Data {
  const d: Data = {}
  for (const f of [...FIELDS[kind], 'cancelled']) {
    const v = raw[f]
    if (typeof v === 'string' && v.trim()) d[f] = v.trim()
  }
  for (const f of ['photos', 'bolts']) {
    const ids = [...new Set((d[f] ?? '').toLowerCase().split(',').filter((id) => UUID.test(id)))]
    if (ids.length) d[f] = ids.join(',')
    else delete d[f]
  }
  return d
}

/** קישור לסרטון: רק טימס ו-SharePoint */
function isTeamsLink(s: string) {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' && /(^|\.)(sharepoint\.com|teams\.microsoft\.com|teams\.cloud\.microsoft)$/.test(u.hostname)
  } catch {
    return false
  }
}

export function check(kind: ItemKind, d: Data): FieldError[] {
  const errors: FieldError[] = []
  const add = (field: string, text: string) => void errors.push({ field, text })
  if (!d.title) add('title', 'צריך לכתוב שם')
  if (kind === 'asm') {
    if (!d.no) add('no', 'לכל מכלול צריך מספר קבוע. הכתובת של הדף בנויה ממנו.')
    if (!d.system) add('system', 'צריך לבחור מערכת')
  }
  if (d.no && !NO.test(d.no)) add('no', 'רק אותיות באנגלית, ספרות, מקף ונקודה. עד 20 תווים.')
  if (kind === 'view' && !UUID.test(d.photo ?? '')) add('photo', 'צריך להוסיף תמונה של השרטוט')
  if (kind === 'step') {
    if (!d.mode) add('mode', 'צריך לבחור פירוק או הרכבה')
    if (!d.order) add('order', 'צריך לכתוב את מספר השלב')
    if (listOf(d.photos).length > MAX_STEP_PHOTOS) add('photos', `אפשר עד ${MAX_STEP_PHOTOS} תמונות לשלב`)
    if (d.video && !isTeamsLink(d.video)) add('video', 'צריך קישור מלא של טימס או SharePoint')
  }
  if (kind === 'dim') {
    if (!d.unit && (d.nominal || d.lo || d.hi)) add('unit', 'צריך לכתוב יחידה')
    const [n, lo, hi] = [d.nominal, d.lo, d.hi].map((v) => (v && NUMBER.test(v) ? Number(v) : null))
    if (lo !== null && hi !== null && lo > hi) add('hi', 'הגבול העליון קטן מהתחתון')
    // בהתאמת לחץ הנומינלי באמת מחוץ לגבולות, ולכן בודקים רק שלא כתבו סטייה (למשל -0.1) במקום גבול
    else if (n && [lo, hi].some((v) => v !== null && Math.abs(v - n) > Math.abs(n) / 2)) add('nominal', 'הגבולות רחוקים מדי מהערך הנומינלי. כותבים את הגבול עצמו, ולא את הסטייה.')
  }
  for (const [f, v] of Object.entries(d)) {
    if (v.length > (f === 'points' ? 6000 : f === 'bolts' ? 1500 : TEXT)) add(f, `הטקסט ארוך מדי (עד ${TEXT} תווים)`)
    if (OPTIONS[f] && !OPTIONS[f].includes(v)) add(f, 'ערך לא מוכר')
    if (NUMBERS.includes(f) && !NUMBER.test(v)) add(f, 'צריך לכתוב מספר בלבד, עם נקודה עשרונית')
    else if (['qty', 'torque'].includes(f) && Number(v) <= 0) add(f, 'צריך מספר גדול מאפס')
  }
  if (kind === 'view') {
    const ok = pointsOf(d).every((p) => UUID.test(p.part) && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100)
    if (!ok) add('points', 'נקודה לא תקינה')
  }
  return errors
}

/** ערכים שהשתנו וצריך לכתוב מאיפה הם */
export const needSource = (prev: Data, next: Data) => changedFields(prev, next).filter((f) => next[f] && !NO_SOURCE.includes(f))
/** המקור נשמר ליד כל ערך, ולכן שינוי של המומנט לא מוחק את המקור של המידה */
export function sources(prev: Data, prevSrc: Data, next: Data, source: string): Data {
  const src: Data = {}
  const fresh = needSource(prev, next)
  for (const f of Object.keys(next)) if (!NO_SOURCE.includes(f)) src[f] = fresh.includes(f) ? source : (prevSrc[f] ?? '')
  return src
}

const isItem = (k: GuideKind): k is ItemKind => (ITEMS as readonly string[]).includes(k)
export function itemOf(rows: Row[]): Item {
  const last = rows.at(-1)!
  return {
    id: last.id,
    kind: last.kind as ItemKind,
    asm: last.asm,
    rows,
    approved: [...rows].reverse().find((r) => r.status === 'approved') ?? null,
    pending: last.status === 'approved' ? null : last,
  }
}
/** כל הפריטים, לפי סדר היצירה */
export function itemsOf(rows: Row[]): Item[] {
  const by = new Map<string, Row[]>()
  for (const r of rows) if (isItem(r.kind)) by.set(r.id, [...(by.get(r.id) ?? []), r])
  return [...by.values()].map(itemOf)
}
/** מה שמציגים: המאושר. אם עוד לא אושר כלום, הטיוטה, והמסך מסמן אותה. */
export const shown = (i: Item): Row => i.approved ?? i.rows.at(-1)!
export const isGone = (i: Item) => !!i.approved?.data.cancelled

const byOrder = (a: Item, b: Item) => Number(shown(a).data.order ?? 1e9) - Number(shown(b).data.order ?? 1e9)
export const partsIn = (items: Item[], asm: string, kind: ItemKind) => {
  const list = items.filter((i) => i.kind === kind && i.asm === asm && !isGone(i))
  if (kind === 'step' || kind === 'bolt') return list.sort(byOrder)
  return kind === 'part' ? list.sort((a, b) => (shown(a).data.no ?? '~').localeCompare(shown(b).data.no ?? '~', 'en', { numeric: true })) : list
}
/** פריט בלי צד שייך לשני הצדדים */
export const onSide = (d: Data, side: string) => !d.side || !side || d.side === side

/* ---------- מי רשאי ---------- */

export const mayApprove = (actor: Actor | null, system: string | undefined) =>
  actor?.role === 'system' || (actor?.role === 'lead' && actor.depts.includes(SYSTEMS[system as System]))

/** מי שכתב ערכים בהצעה מאז המאושר האחרון. סימון "קריטי" הוא החלטה של ראש הצוות, ולכן לא נחשב, אבל הורדה שלו כן. */
export const proposers = (i: Item) => {
  const from = i.approved ? i.rows.indexOf(i.approved) + 1 : 0
  return i.rows.filter((r, n) => {
    if (n < from || r.status !== 'draft') return false
    const prev = i.rows[n - 1]?.data ?? {}
    return changedFields(prev, r.data).some((f) => !NO_SOURCE.includes(f) || f === 'cancelled' || (f === 'critical' && prev.critical === 'yes'))
  })
}
/** בורג קריטי או מידה: מי שהציע לא מאשר את עצמו. גם הורדה של "קריטי" נחשבת. */
export const isSensitive = (i: Item) => i.kind === 'dim' || (i.kind === 'bolt' && [i.approved, i.pending].some((r) => r?.data.critical === 'yes'))
/** האם צריך שני מאשרים: לפי המערכת, או לפי סימון במכלול. סימון שכבר אושר לא יורד באישור אחד. */
export const isDouble = (asm: Item) => [asm.approved, asm.rows.at(-1)!].some((r) => r && (r.data.double === 'yes' || TWO_APPROVERS.includes(r.data.system)))
export const firstApprover = (i: Item) => (i.pending?.status === 'half' ? i.pending : null)

/** ריק: מותר לאשר. אחרת, ההסבר שמציגים. */
export function whyNotApprove(i: Item, asm: Item, actor: Actor | null): string {
  if (!i.pending || i.pending.status === 'returned') return 'אין כאן הצעה שמחכה לאישור'
  if (!actor || !mayApprove(actor, shown(asm).data.system)) return 'מאשר רק ראש הצוות של התחום או מהנדס מערכת'
  if (isSensitive(i) && proposers(i).some((r) => r.byId === actor.id)) return 'בורג קריטי ומידה מאשר מי שלא הציע אותם'
  if (firstApprover(i)?.byId === actor.id) return 'כבר אישרתם. צריך אישור של אדם נוסף.'
  return ''
}

/* ---------- מדידות ---------- */

export type Result = 'in' | 'out' | 'none'
/** הגבולות עצמם נחשבים תקינים. אפשר גם גבול אחד בלבד. */
export function judge(value: string, ref: Data | null): Result {
  if (!ref || (!ref.lo && !ref.hi)) return 'none'
  const v = Number(value)
  return (ref.lo && v < Number(ref.lo)) || (ref.hi && v > Number(ref.hi)) ? 'out' : 'in'
}
export function checkMeasure(d: Data): FieldError[] {
  const errors: FieldError[] = []
  if (!NUMBER.test(d.value ?? '')) errors.push({ field: 'value', text: 'צריך לכתוב מספר בלבד, עם נקודה עשרונית' })
  if (d.side && !OPTIONS.side.includes(d.side)) errors.push({ field: 'side', text: 'ערך לא מוכר' })
  if (d.date && !(/^\d{4}-\d\d-\d\d$/.test(d.date) && Date.parse(d.date) <= Date.now() + 864e5)) errors.push({ field: 'date', text: 'תאריך לא תקין' })
  for (const f of ['who', 'note']) if ((d[f]?.length ?? 0) > 300) errors.push({ field: f, text: 'הטקסט ארוך מדי' })
  return errors
}
/** המדידות שלא בוטלו, מהחדשה לישנה */
export function measuresOf(rows: Row[], dim?: string): Row[] {
  const last = new Map<string, Row>()
  for (const r of rows) if (r.kind === 'measure') last.set(r.id, r)
  const when = (r: Row) => r.data.date ?? r.at
  return [...last.values()].filter((r) => !r.data.cancelled && (!dim || r.data.dim === dim)).sort((a, b) => when(b).localeCompare(when(a)) || b.seq - a.seq)
}

/* ---------- מצב עבודה ---------- */

/** מה שנעלו בתחילת העבודה: מזהה וגרסה של כל שלב ובורג */
export const snapOf = (d: Data) => new Map(listOf(d.snap).map((x) => [x.split(':')[0], Number(x.split(':')[1])]))

/** ההוראות המאושרות עכשיו: השלבים לפי הסדר, והברגים שמופיעים בהם */
export function planOf(items: Item[], asm: string, mode: string): Row[] {
  const steps = items.filter((i) => i.kind === 'step' && i.asm === asm && i.approved && !isGone(i) && i.approved.data.mode === mode).sort((a, b) => Number(a.approved!.data.order) - Number(b.approved!.data.order))
  const used = new Set(steps.flatMap((s) => listOf(s.approved!.data.bolts)))
  return [...steps, ...items.filter((i) => used.has(i.id) && i.approved && !isGone(i))].map((i) => i.approved!)
}
export const snapText = (plan: Row[]) => plan.map((r) => `${r.id}:${r.version}`).join(',')

export type Mark = { by: string; at: string; /** השעה בטלפון, כשהסימון נשלח מאוחר יותר */ said?: string; waiting?: boolean }
export type RunView = { run: Row; steps: Row[]; bolts: Map<string, Row>; done: Map<string, Mark>; tight: Map<string, Mark>; photos: { step: string; photo: string; by: string; at: string }[]; finished: Row | null }
type EventRow = Pick<Row, 'data' | 'by' | 'at'> & { waiting?: boolean }

export function runView(run: Row, rows: Row[], waiting: EventRow[] = []): RunView {
  const snap = snapOf(run.data)
  const locked = rows.filter((r) => snap.get(r.id) === r.version)
  const view: RunView = {
    run,
    steps: locked.filter((r) => r.kind === 'step').sort((a, b) => Number(a.data.order) - Number(b.data.order)),
    bolts: new Map(locked.filter((r) => r.kind === 'bolt').map((r) => [r.id, r])),
    done: new Map(),
    tight: new Map(),
    photos: [],
    finished: null,
  }
  const events: EventRow[] = [...rows.filter((r) => r.kind === 'event' && r.data.run === run.id), ...waiting.filter((w) => w.data.run === run.id)]
  for (const e of events) {
    const { type, step, bolt, photo, said, off } = e.data
    const mark: Mark = { by: e.by, at: e.at, said, waiting: e.waiting }
    const [map, key] = type === 'tight' ? [view.tight, bolt] : type === 'done' ? [view.done, step] : [null, '']
    if (map && off) map.delete(key)
    else if (map) map.set(key, mark)
    if (type === 'photo') view.photos.push({ step, photo, by: e.by, at: e.at })
    if (type === 'finish' && !e.waiting) view.finished = e as Row
  }
  return view
}
/** הברגים של שלב, לפי הגרסה שננעלה */
export const boltsOf = (v: RunView, step: Row) => listOf(step.data.bolts).map((id) => v.bolts.get(id)).filter((b): b is Row => !!b)

export function runSummary(v: RunView) {
  const critical = [...v.bolts.values()].filter((b) => b.data.critical === 'yes')
  const ready = critical.filter((b) => b.data.torque)
  return {
    steps: v.steps.length,
    done: v.steps.filter((s) => v.done.has(s.id)).length,
    critical: critical.length,
    tight: ready.filter((b) => v.tight.has(b.id)).length,
    noTorque: critical.length - ready.length,
  }
}
