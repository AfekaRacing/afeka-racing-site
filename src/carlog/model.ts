// ספר הרכב: הכללים. אותו קוד רץ בדף (כדי להראות מה חסר) ובשרת (כדי שאי אפשר יהיה לעקוף).

export type Kind = 'fault' | 'change' | 'note'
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
export type FieldError = { field: string; text: string }

export const MAX_TEXT = 1000
export const MAX_NAME = 40

const FIELDS: Record<Kind, string[]> = {
  fault: ['title', 'severity', 'limit', 'dept', 'details', 'owner', 'status', 'cause', 'fix', 'verified', 'approvedBy'],
  change: ['title', 'dept', 'why', 'before', 'after', 'revert'],
  note: ['title'],
}
const OPTIONS: Record<string, string[]> = {
  severity: ['S1', 'S2', 'S3'],
  status: ['open', 'working', 'closed'],
  dept: ['mechanical', 'electric', 'telemetry', 'shell'],
}
const CLOSING = ['cause', 'fix', 'verified']

export const isKind = (k: unknown): k is Kind => typeof k === 'string' && Object.hasOwn(FIELDS, k)

/** תקלה שעוד לא נסגרה ולא בוטלה */
export const isActive = (kind: Kind, d: Data) => kind === 'fault' && !d.cancelled && d.status !== 'closed'
const isBlocking = (kind: Kind, d: Data) => isActive(kind, d) && d.severity === 'S1'

/** הורדה של תקלה משביתה, בכל דרך (סגירה, ביטול או חומרה נמוכה יותר), דורשת שם של ראש צוות */
export const needsApproval = (kind: Kind, prev: Data | null, next: Data) =>
  !!prev && isBlocking(kind, prev) && !isBlocking(kind, next)

/** מנקה רווחים, שדות ריקים ושדות שלא קשורים לסוג הרשומה */
export function normalize(kind: Kind, raw: Record<string, unknown>): Data {
  const d: Data = {}
  for (const f of [...FIELDS[kind], 'cancelled']) {
    const v = raw[f]
    if (typeof v === 'string' && v.trim()) d[f] = v.trim()
  }
  if (kind !== 'fault') return d
  d.status ??= 'open'
  if (d.severity !== 'S2') delete d.limit
  if (d.status !== 'closed') for (const f of CLOSING) delete d[f]
  // אישור ישן לא תקף אם התקלה שוב משביתה
  if (isBlocking(kind, d)) delete d.approvedBy
  return d
}

export function check(kind: Kind, prev: Data | null, next: Data): FieldError[] {
  const errors: FieldError[] = []
  const need = (field: string, text: string) => {
    if (!next[field]) errors.push({ field, text })
  }
  if (prev?.cancelled) return [{ field: 'cancelled', text: 'הרשומה בוטלה, ואי אפשר לשנות אותה. אפשר לפתוח דיווח חדש.' }]
  need('title', 'צריך לכתוב במשפט אחד מה קרה')
  for (const [f, v] of Object.entries(next)) {
    if (v.length > MAX_TEXT) errors.push({ field: f, text: `הטקסט ארוך מדי (עד ${MAX_TEXT} תווים)` })
    if (OPTIONS[f] && !OPTIONS[f].includes(v)) errors.push({ field: f, text: 'ערך לא מוכר' })
  }
  if (kind === 'fault') {
    need('severity', 'צריך לבחור עד כמה זה חמור')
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
  const state = !entries.some((e) => !e.data.cancelled) ? 'unknown' : worst === 'S1' ? 'blocked' : worst === 'S2' ? 'limited' : 'ok'
  return { state, active }
}

export const changedFields = (a: Data, b: Data) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => (a[f] ?? '') !== (b[f] ?? ''))

/** שניים ערכו יחד: לוקחים את מה ששמור עכשיו, ומוסיפים רק את השדות שאני שיניתי */
export function mergeMine(base: Data, current: Data, mine: Data): Data {
  const out = { ...current }
  for (const f of changedFields(base, mine)) {
    if (mine[f] === undefined) delete out[f]
    else out[f] = mine[f]
  }
  return out
}
