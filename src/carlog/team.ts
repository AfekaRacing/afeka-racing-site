// ספר הרכב: מי רשאי לעשות מה. אותו קוד רץ בדף (כדי להסתיר כפתורים) ובשרת (כדי שאי אפשר יהיה לעקוף).
import { changedFields, core, idsIn, needsApproval, photosOf, sameName, SHARED, CARD, type CardGroup, type Data, type Entry, type FieldError, type Kind, type Slot, MAX_NAME } from './model.js'

export const DEPTS = ['mechanical', 'electric', 'telemetry', 'shell', 'strategy'] as const
export type Dept = (typeof DEPTS)[number]
/** member: סטודנט. lead: ראש צוות. system: מהנדס המערכת. */
export const ROLES = ['member', 'lead', 'system'] as const
export type Role = (typeof ROLES)[number]
export type Person = { id: string; name: string; depts: Dept[]; role: Role; active: boolean; /** האם התחבר אי פעם */ joined: boolean }
export type Actor = Pick<Person, 'id' | 'name' | 'depts'> & { role: Role | 'guest' }

/** אורח: מי שנכנס בקישור הצוות בלי קוד אישי. השם שלו לא מאומת, ולכן הוא מסומן בכל רשומה. */
const GUEST_MARK = ' (אורח)'
export const guestActor = (name: string): Actor => ({ id: 'guest', name: name.replace(/\s*\(אורח\)/g, '').trim() + GUEST_MARK, depts: [], role: 'guest' })
const GUEST_KINDS: Kind[] = ['fault', 'note']

/** שם מלא: לפחות שתי מילים, של שתי אותיות ומעלה */
export const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ')
export const isFullName = (s: string) => /^\p{L}[^\s]+( [^\s]+)* \p{L}[^\s]+$/u.test(cleanName(s)) && cleanName(s).length <= MAX_NAME

/** לאיזה תחום שייך כל סוג רכיב. null: כל תחום. זו חלוקה התחלתית שהצוות צריך לאשר. */
export const SLOT_DEPT: Record<Slot, Dept | null> = {
  tires: 'mechanical', pads: 'mechanical', drive: 'mechanical', springs: 'mechanical',
  battery: 'electric', bms: 'electric', motor: 'electric', controller: 'electric', panels: 'electric', mppt: 'electric', wiring: 'electric',
  computer: 'telemetry', comms: 'telemetry',
  canopy: 'shell',
  other: null,
}

/** התחומים של רשומה. ריק: לא שייכת לתחום מסוים. */
export function deptsOf(kind: Kind, d: Data, entries: Entry[]): string[] {
  const slots =
    kind === 'part' || d.what === 'swap'
      ? [d.slot]
      : d.what === 'improve'
        ? idsIn(d.part).map((id) => entries.find((e) => e.id === id)?.data.slot)
        : null
  if (slots) return [...new Set(slots.map((s) => SLOT_DEPT[s as Slot]).filter((x): x is Dept => !!x))]
  return ['fault', 'change', 'spare', 'task'].includes(kind) && d.dept ? [d.dept] : []
}

export type Rights = { details: boolean; treat: boolean; close: boolean; cancel: boolean }

/** מה מותר לעשות ברשומה קיימת. עדכון ותמונה מותרים תמיד לכולם. actor null: הקישור המשותף, כמו שהיה לפני הכניסה האישית. */
export function rightsOf(actor: Actor | null, e: Pick<Entry, 'kind' | 'data' | 'createdBy'>, entries: Entry[], guest = ''): Rights {
  const { kind, data } = e
  const common = kind === 'card' || kind === 'part' || kind === 'spare'
  if (!actor) {
    const own = kind !== 'task' && (common || sameName(e.createdBy, guest))
    return { details: own, treat: kind !== 'task', close: kind !== 'task', cancel: own }
  }
  if (actor.role === 'system') return { details: true, treat: true, close: true, cancel: true }
  const own = sameName(e.createdBy, actor.name)
  if (actor.role === 'guest') {
    const mine = own && GUEST_KINDS.includes(kind)
    return { details: mine, treat: false, close: false, cancel: mine }
  }
  const depts = deptsOf(kind, data, entries)
  const mine = depts.some((x) => actor.depts.includes(x as Dept))
  const lead = actor.role === 'lead' && (mine || !depts.length)
  if (kind === 'task') return { details: lead, treat: lead || data.to === actor.id, close: lead, cancel: lead }
  if (kind === 'trip' || kind === 'note') return { details: own || lead, treat: own || lead, close: lead, cancel: own || lead }
  if (kind === 'part' || kind === 'spare') return { details: mine || !depts.length, treat: mine || !depts.length, close: lead, cancel: lead || own }
  // תקלה או שינוי: מי שדיווח מתקן את מה שכתב, והתחום מטפל
  return { details: own || mine || lead, treat: mine || lead || (kind === 'change' && own), close: lead, cancel: own || lead }
}

/** מי רשאי לעדכן קבוצה בכרטיס הרכב. כללי ובטיחות: ראשי צוותים. */
export const mayCard = (actor: Actor | null, group: CardGroup) =>
  !actor || actor.role === 'system' || ((DEPTS as readonly string[]).includes(group) ? actor.depts.includes(group as Dept) : actor.role === 'lead')

export const mayAssign = (actor: Actor | null) => actor?.role === 'lead' || actor?.role === 'system'

/** תקלה משביתה יורדת רק באישור. מי שמחובר בשמו, האישור נרשם על שמו ולא בכתיבה חופשית. */
export const signed = (kind: Kind, prev: Data | null, next: Data, actor: Actor | null): Data =>
  actor && needsApproval(kind, prev, next) ? { ...next, approvedBy: actor.name } : next

const LOCKED = 'זה לא בתחום שלכם. אפשר להוסיף עדכון או תמונה, או לפתוח דיווח.'

/** האם השמירה הזאת מותרת. ריק: מותרת. */
export function allowed(kind: Kind, prev: Entry | null, next: Data, actor: Actor | null, entries: Entry[]): FieldError[] {
  const no = (text = LOCKED): FieldError[] => [{ field: 'own', text }]
  if (!actor) return kind === 'task' ? no('משימות פתוחות רק למי שנכנס עם קוד אישי') : []
  if (actor.role === 'system') return []
  if (kind === 'card') {
    const changed = changedFields(core(prev?.data ?? {}), core(next))
    const groups = (Object.keys(CARD) as CardGroup[]).filter((g) => (CARD[g] as readonly string[]).some((f) => changed.includes(f)))
    return groups.every((g) => mayCard(actor, g)) ? [] : no('את הפרטים האלה מעדכן רק התחום שלהם. פרטים כלליים ובטיחות מעדכנים ראשי הצוותים.')
  }
  if (!prev) {
    if (actor.role === 'guest') return GUEST_KINDS.includes(kind) ? [] : no('אורח יכול לדווח על תקלה או לכתוב הערה. לשאר נכנסים עם קוד אישי.')
    if (['fault', 'trip', 'note'].includes(kind)) return [] // כל אחד יכול לדווח על מה שהוא רואה
    const r = rightsOf(actor, { kind, data: next, createdBy: '' }, entries)
    if (kind === 'task') return r.details ? [] : no('משימות פותחים ראשי צוותים, בתחום שלהם')
    const depts = deptsOf(kind, next, entries)
    return r.treat || !depts.length ? [] : no('זה לא בתחום שלכם. אפשר לדווח על זה כתקלה או כהערה, והתחום המתאים יטפל.')
  }
  const r = rightsOf(actor, prev, entries)
  const was = core(prev.data)
  const changed = changedFields(was, core(next)).filter((f) => f !== 'photos')
  if (!photosOf(was).every((p) => photosOf(next).includes(p)) && !r.details) return no()
  if (changed.includes('cancelled')) {
    if (!r.cancel) return no('לבטל יכול רק מי שדיווח או ראש הצוות של התחום')
  }
  if (kind === 'task') {
    if (changed.includes('progress') && (next.progress === 'approved' || was.progress === 'approved') && !r.close) return no('משימה מאשר רק ראש הצוות')
    if (changed.some((f) => f === 'progress' || f === 'needs') && !r.treat) return no('את ההתקדמות מעדכן רק מי שקיבל את המשימה, או ראש הצוות')
    return changed.some((f) => !['progress', 'needs', 'cancelled'].includes(f)) && !r.details ? no('את פרטי המשימה משנה רק ראש הצוות') : []
  }
  if (kind === 'fault') {
    if (!r.close && changed.includes('status') && next.status === 'closed') return no('תקלה סוגר רק ראש הצוות של התחום. אפשר להוסיף עדכון שהיא תוקנה.')
    if (!r.close && needsApproval(kind, was, next)) return no('תקלה משביתה יורדת רק באישור ראש הצוות של התחום')
    // מי שדיווח ורואה שהתקלה חזרה, יכול לפתוח אותה שוב
    const back = was.status === 'closed' && next.status === 'open' && sameName(prev.createdBy, actor.name)
    if (!r.treat && !back && changed.some((f) => SHARED.includes(f))) return no('בתקלה מטפל רק התחום שלה. אפשר להוסיף עדכון או תמונה.')
  }
  return changed.some((f) => f !== 'cancelled' && !(kind === 'fault' && SHARED.includes(f))) && !r.details && !(kind === 'change' && r.treat) ? no() : []
}

export type TaskView = { e: Entry; late: boolean; fault?: Entry }
/** משימות פתוחות: קודם מה שתקוע, אחר כך מה שמחכה לאישור, ואז לפי תאריך היעד */
export function tasksOf(entries: Entry[], today: string): TaskView[] {
  const order = ['stuck', 'done', 'moving', 'todo']
  return entries
    .filter((e) => e.kind === 'task' && !e.data.cancelled && e.data.progress !== 'approved')
    .map((e) => ({ e, late: !!e.data.due && e.data.due < today && e.data.progress !== 'done', fault: entries.find((f) => f.id === e.data.fault) }))
    .sort(
      (a, b) =>
        order.indexOf(a.e.data.progress) - order.indexOf(b.e.data.progress) ||
        (a.e.data.due ?? '9').localeCompare(b.e.data.due ?? '9') ||
        a.e.createdAt.localeCompare(b.e.createdAt),
    )
}
/** התאריך בישראל, בצורה 2026-12-30 */
export const dayIn = (now: Date) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
