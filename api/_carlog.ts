/// <reference types="node" />
// הלוגיקה של שרת ספר הרכב, בלי תלות ב-Vercel או ב-Neon, כדי שאפשר יהיה לבדוק אותה מקומית.
// כל שמירה מוסיפה שורה. אין בקוד עדכון או מחיקה, וגם מסד הנתונים עצמו חוסם אותם.
import { createHash, timingSafeEqual } from 'node:crypto'
import { CARD_ID, carState, changedFields, check, checkParts, isCommon, isKind, MAX_NAME, MAX_PHOTO_BYTES, normalize, photosOf, sameName, UUID, type Data, type Entry, type LogRow, type PhotoRow } from '../src/carlog/model.js'

import { carLog as t } from '../src/data/carLog.js'

export type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
export type CarLogRequest = {
  method: string
  key: string
  params: { since?: string; entry?: string; photo?: string; push?: string; all?: string; xlsx?: string }
  body?: unknown
}
export type PushSub = { endpoint: string; p256dh: string; auth: string }
export type Push = { publicKey: string; send: (sub: PushSub, payload: string) => Promise<number> }
type Reply = { status: number; body: unknown }

const MAX_BODY = 20_000
/** כמה שורות בכל חלק של הייצוא, כדי לא לעבור את גודל התשובה המותר ב-Vercel */
const PAGE = 200
/** המסלול החינמי הוא 1GB. עוצרים תמונות לפני שהמקום נגמר, כדי שתמיד יהיה מקום לדיווחים. */
const PHOTO_SPACE = 800_000_000

const MAX_DEVICES = 300
/** שולחים רק לשירותי ההתראות של הדפדפנים, כדי שאי אפשר יהיה לכוון את השרת לכתובת אחרת */
const PUSH_HOST = /^(fcm\.googleapis\.com|web\.push\.apple\.com|[\w-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com)$/

function readSub(x: unknown): PushSub | null {
  const s = x as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null
  const ok = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && /^[\w-]+={0,2}$/.test(v)
  if (typeof s?.endpoint !== 'string' || s.endpoint.length > 1000 || !ok(s.keys?.p256dh, 120) || !ok(s.keys?.auth, 60)) return null
  try {
    const u = new URL(s.endpoint)
    if (u.protocol !== 'https:' || u.port || !PUSH_HOST.test(u.hostname)) return null
  } catch {
    return null
  }
  return { endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth }
}

/** מה שמופיע על המסך: מה קרה, באיזה דיווח, מי ומתי. null: לא שולחים, כדי לא להציף. */
export function message(e: Entry, prev: Data | null, about = '') {
  const { data: d, kind } = e
  if (kind !== 'fault' && kind !== 'change') return null
  const n = t.push.news
  const level = kind === 'fault' ? ` · ${t.severity[d.severity].label}: ${t.severity[d.severity].note}` : ''
  const face = t.whats[d.what] ?? t.kinds[kind]
  const icon = face.icon
  const photos = photosOf(d).some((p) => !photosOf(prev ?? {}).includes(p))
  let title = ''
  let extra: string | undefined = d.update
  if (!prev) {
    title = `${icon} ${face.label}${level}`
    extra = d.what ? d.why : d.limit
  } else if (d.cancelled) {
    title = `${n.cancelled}: ${t.kinds[kind].label}`
    extra = d.cancelled
  } else if (d.status !== prev.status && d.status === 'closed') {
    title = n.closed
    extra = `${n.fixed} ${d.fix}`
  } else if (d.status !== prev.status && prev.status === 'closed') {
    title = `${n.reopened}${level}`
  } else if (d.severity !== prev.severity) {
    title = `${n.severity}${level}`
    extra = d.update ?? d.limit
  } else if (d.status !== prev.status && d.status === 'working') {
    title = n.working
    extra = d.owner && `${n.owner} ${d.owner}`
  } else if (d.status !== prev.status && d.status === 'waiting') {
    title = n.waiting
    extra = `${n.waitFor} ${about}`
  } else if (d.limit !== prev.limit) {
    title = n.limit
    extra = d.limit
  } else if (d.update || photos) {
    title = `${icon} ${n.update[kind]}`
    extra = d.update ?? n.photo
  } else return null // תיקון ניסוח של המדווח
  const at = new Date(e.at).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' })
  return {
    title,
    body: [d.status !== 'waiting' && about.slice(0, 200), d.title.slice(0, 200), extra?.slice(0, 300), `${prev ? n.by : t.ui.reportedBy} ${e.by}, ${at}`].filter(Boolean).join('\n'),
    entry: e.id,
  }
}

const sha = (s: string) => createHash('sha256').update(s).digest()
const sameKey = (a: string, b: string) => timingSafeEqual(sha(a), sha(b))

async function createTable(q: Query, table: string) {
  await q(`create table if not exists ${table} (
    seq bigint generated always as identity primary key,
    entry_id uuid not null,
    version int not null check (version > 0),
    kind text not null,
    data jsonb not null,
    by_name text not null,
    at timestamptz not null default now(),
    unique (entry_id, version)
  )`)
  await q(`create table if not exists ${table}_photos (
    id uuid primary key,
    entry_id uuid not null,
    jpeg bytea not null,
    by_name text not null,
    at timestamptz not null default now()
  )`)
  // טלפונים שביקשו התראות. זו לא רשומה בספר, ולכן כאן כן מוחקים.
  await q(`create table if not exists ${table}_push (
    endpoint text primary key,
    p256dh text not null,
    auth text not null,
    by_name text not null,
    at timestamptz not null default now()
  )`)
  // מתי נשמר גיבוי מחוץ למסד הנתונים. ככה רואים בדף אם הגיבוי הפסיק לרוץ.
  await q(`create table if not exists ${table}_backups (
    at timestamptz not null default now(),
    last_seq bigint not null,
    photos int not null
  )`)
  await q(`create or replace function ${table}_locked() returns trigger language plpgsql as
    $$ begin raise exception 'car log is append only'; end $$`)
  for (const x of [table, `${table}_photos`]) {
    await q(`create or replace trigger ${table}_locked before update or delete or truncate on ${x}
      for each statement execute function ${table}_locked()`)
  }
}

export function createCarLog(q: Query, opts: { key: string; test: boolean; photoSpace?: number; push?: Push }) {
  // נתוני ניסיון נשמרים בטבלה נפרדת, כי אי אפשר למחוק רשומות
  const table = opts.test ? 'car_log_test' : 'car_log'
  let ready: Promise<void> | null = null
  const setup = () =>
    (ready ??= createTable(q, table)
      // שתי בקשות ראשונות יחד יכולות להתנגש ביצירת הטבלה, אז מנסים פעם נוספת
      .catch(() => createTable(q, table))
      .catch((e) => {
        ready = null
        throw e
      }))

  const latest = async (id?: string) =>
    ((await q(
      `select distinct on (l.entry_id) l.entry_id as id, l.version, l.kind, l.data, l.by_name as by, l.at,
        f.by_name as "createdBy", f.at as "createdAt"
       from ${table} l join ${table} f on f.entry_id = l.entry_id and f.version = 1
       ${id ? 'where l.entry_id = $1' : ''}
       order by l.entry_id, l.version desc`,
      id ? [id] : [],
    )) as unknown as Entry[]).map((e) => ({
      ...e,
      // מסד הנתונים מחזיר תאריך כאובייקט, והכללים המשותפים משווים טקסט
      at: new Date(e.at).toISOString(),
      createdAt: new Date(e.createdAt).toISOString(),
    }))

  /** כל הגרסאות של כל הרשומות, לפי סדר השמירה */
  const history = async (after = 0, limit = 1_000_000) =>
    ((await q(
      `select seq, entry_id as id, version, kind, data, by_name as by, at from ${table} where seq > $1 order by seq limit ${limit}`,
      [after],
    )) as unknown as LogRow[]).map((r) => ({ ...r, seq: Number(r.seq), at: new Date(r.at).toISOString() }))
  const photoList = async () =>
    ((await q(`select id, entry_id as entry, by_name as by, at from ${table}_photos order by at, id`)) as unknown as PhotoRow[]).map((r) => ({
      ...r,
      at: new Date(r.at).toISOString(),
    }))

  async function read(p: CarLogRequest['params']): Promise<Reply> {
    if (p.all !== undefined) {
      if (!/^\d{1,15}$/.test(p.all)) return { status: 400, body: { error: 'בקשה לא תקינה' } }
      const rows = await history(Number(p.all), PAGE)
      const next = rows.length === PAGE ? rows[PAGE - 1].seq : null
      return { status: 200, body: { test: opts.test, rows, next, ...(p.all === '0' && { photos: await photoList() }) } }
    }
    if (p.xlsx) {
      const { buildCarLog } = await import('../src/carlog/excel.js')
      const wb = buildCarLog(await history(), await photoList(), { now: new Date().toISOString(), test: opts.test })
      return { status: 200, body: { xlsx: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64') } }
    }
    if (p.push) return opts.push ? { status: 200, body: { publicKey: opts.push.publicKey } } : { status: 503, body: { error: t.push.off } }
    if (p.photo) {
      if (!UUID.test(p.photo)) return { status: 400, body: { error: 'בקשה לא תקינה' } }
      const [r] = await q(`select encode(jpeg, 'base64') as jpeg from ${table}_photos where id = $1`, [p.photo])
      if (!r) return { status: 404, body: { error: 'התמונה לא נמצאה' } }
      return { status: 200, body: { jpeg: String(r.jpeg).replace(/\s/g, '') } }
    }
    if (p.entry) {
      if (!UUID.test(p.entry)) return { status: 400, body: { error: 'בקשה לא תקינה' } }
      const versions = await q(
        `select version, data, by_name as by, at from ${table} where entry_id = $1 order by version desc`,
        [p.entry],
      )
      return { status: 200, body: { versions } }
    }
    const [r] = await q(`select coalesce(max(seq), 0) as last, count(*) as n, (select max(at) from ${table}_backups) as backup from ${table}`)
    const backup = r.backup ? new Date(r.backup as string).toISOString() : null
    const rev = `${r.last}-${r.n}`
    if (p.since === rev) return { status: 200, body: { rev, test: opts.test, backup } }
    return { status: 200, body: { rev, test: opts.test, backup, entries: await latest() } }
  }

  /** תקלה בשליחה אף פעם לא מפילה את שמירת הדיווח */
  async function deliver(subs: PushSub[], payload: object): Promise<number> {
    const text = JSON.stringify(payload)
    const sent = await Promise.all(
      subs.map(async (s) => {
        const code = await Promise.race([opts.push!.send(s, text).catch(() => 0), new Promise<number>((r) => setTimeout(r, 6000, 0))])
        // הטלפון ביטל את ההתראות, או שהקישור הסודי הוחלף
        if ([403, 404, 410].includes(code)) await q(`delete from ${table}_push where endpoint = $1`, [s.endpoint]).catch(() => {})
        return code >= 200 && code < 300
      }),
    )
    return sent.filter(Boolean).length
  }

  async function notify(entry: Entry, prev: Data | null, all: Entry[]) {
    // בשיפור הכותרת היא מה ששופר, אז מוסיפים באיזה רכיב. בתקלה שמחכה, לאיזה חלק.
    const about = all.filter((e) => (entry.data.part ?? entry.data.waitFor)?.includes(e.id)).map((e) => e.data.title).join(', ')
    const m = message(entry, prev, about)
    if (!opts.push || !m) return
    try {
      await deliver((await q(`select endpoint, p256dh, auth from ${table}_push`)) as unknown as PushSub[], m)
    } catch (e) {
      console.error('car-log push failed', e instanceof Error ? e.message : 'unknown')
    }
  }

  async function writePush(b: { push?: unknown; sub?: unknown; by?: unknown }): Promise<Reply> {
    const sub = readSub(b.sub)
    const by = typeof b.by === 'string' ? b.by.trim() : ''
    if (!opts.push) return { status: 503, body: { error: t.push.off } }
    if (!sub || by.length < 2 || by.length > MAX_NAME) return { status: 400, body: { error: 'בקשה לא תקינה' } }
    if (b.push === 'off') {
      await q(`delete from ${table}_push where endpoint = $1`, [sub.endpoint])
      return { status: 200, body: {} }
    }
    if (b.push === 'on') {
      const [n] = await q(`select count(*) as n from ${table}_push where endpoint <> $1`, [sub.endpoint])
      if (Number(n.n) >= MAX_DEVICES) return { status: 507, body: { error: t.push.fullUp } }
      await q(
        `insert into ${table}_push (endpoint, p256dh, auth, by_name) values ($1, $2, $3, $4)
         on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, by_name = excluded.by_name`,
        [sub.endpoint, sub.p256dh, sub.auth, by],
      )
      return { status: 200, body: {} }
    }
    if (b.push === 'test') {
      const ok = await deliver([sub], { title: t.push.testTitle, body: `${t.push.testBody} ${by}` })
      return ok ? { status: 200, body: {} } : { status: 502, body: { error: t.push.testFailed } }
    }
    return { status: 400, body: { error: 'בקשה לא תקינה' } }
  }

  /** התמונה נשמרת לפני הדיווח. שליחה חוזרת של אותה תמונה לא יוצרת כפילות. */
  async function writePhoto(b: { photo?: unknown; entry?: unknown; jpeg?: unknown; by?: unknown }): Promise<Reply> {
    const by = typeof b.by === 'string' ? b.by.trim() : ''
    const jpeg = typeof b.jpeg === 'string' ? b.jpeg : ''
    // /9j/ הוא תחילת קובץ JPEG
    const valid = jpeg.startsWith('/9j/') && jpeg.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(jpeg)
    if (typeof b.photo !== 'string' || !UUID.test(b.photo) || typeof b.entry !== 'string' || !UUID.test(b.entry) || !valid) {
      return { status: 400, body: { error: 'התמונה לא תקינה' } }
    }
    if (by.length < 2 || by.length > MAX_NAME) return { status: 400, body: { error: 'חסר שם המדווח' } }
    if (jpeg.length * 0.75 > MAX_PHOTO_BYTES + 3) return { status: 413, body: { error: 'התמונה גדולה מדי' } }
    const [size] = await q('select pg_database_size(current_database()) as bytes')
    if (Number(size.bytes) > (opts.photoSpace ?? PHOTO_SPACE)) {
      return { status: 507, body: { error: 'נגמר המקום לתמונות. אפשר לשמור את הדיווח בלי תמונה.' } }
    }
    await q(`insert into ${table}_photos (id, entry_id, jpeg, by_name) values ($1, $2, decode($3, 'base64'), $4) on conflict (id) do nothing`, [
      b.photo,
      b.entry,
      jpeg,
      by,
    ])
    return { status: 200, body: {} }
  }

  async function write(body: unknown): Promise<Reply> {
    if (body && typeof body === 'object' && 'photo' in body) return writePhoto(body)
    if (body && typeof body === 'object' && 'push' in body) return writePush(body)
    if (body && typeof body === 'object' && 'backup' in body) {
      const { last, photos } = (body.backup ?? {}) as { last?: unknown; photos?: unknown }
      if (![last, photos].every((n) => Number.isSafeInteger(n) && (n as number) >= 0)) return { status: 400, body: { error: 'בקשה לא תקינה' } }
      await q(`insert into ${table}_backups (last_seq, photos) values ($1, $2)`, [last, photos])
      return { status: 200, body: {} }
    }
    const b = body as { id?: unknown; base?: unknown; kind?: unknown; data?: unknown; by?: unknown } | null
    const by = typeof b?.by === 'string' ? b.by.trim() : ''
    if (
      !b ||
      JSON.stringify(b).length > MAX_BODY ||
      typeof b.id !== 'string' ||
      !UUID.test(b.id) ||
      !isKind(b.kind) ||
      // כרטיס הרכב הוא רשומה אחת, ורק היא
      (b.kind === 'card') !== (b.id === CARD_ID) ||
      !Number.isInteger(b.base) ||
      (b.base as number) < 0 ||
      !b.data ||
      typeof b.data !== 'object'
    ) {
      return { status: 400, body: { error: 'בקשה לא תקינה' } }
    }
    if (by.length < 2 || by.length > MAX_NAME) return { status: 400, body: { error: 'חסר שם המדווח' } }

    const base = b.base as number
    const next = normalize(b.kind, b.data as Record<string, unknown>)
    const settle = async (): Promise<Reply> => {
      const [now] = await latest(b.id as string)
      if (!now) return { status: 404, body: { error: 'הרשומה לא נמצאה' } }
      // אותה שמירה נשלחה שוב כי התשובה הראשונה אבדה בדרך
      if (now.version === base + 1 && now.by === by && !changedFields(now.data, next).length) return { status: 200, body: { entry: now } }
      return { status: 409, body: { error: 'מישהו עדכן את הרשומה', current: now } }
    }

    const [current] = await latest(b.id)
    if ((current?.version ?? 0) !== base) return settle()
    if (current && current.kind !== b.kind) return { status: 400, body: { error: 'אי אפשר לשנות סוג של רשומה' } }

    const errors = check(b.kind, (current?.data as Data) ?? null, next, !current || isCommon(b.kind) || sameName(current.createdBy, by))
    if (errors.length) return { status: 400, body: { error: 'חסרים פרטים', errors } }
    const all = ['trip', 'change', 'part'].includes(b.kind) || next.used || next.waitFor ? await latest() : []
    const bad = checkParts(b.kind, b.id, (current?.data as Data) ?? null, next, all)
    if (bad.length) return { status: 400, body: { error: 'צריך לבדוק את הרכיבים', errors: bad } }
    if (b.kind === 'trip' && !current && !next.before && carState(all).state === 'blocked') {
      return { status: 400, body: { error: 'הרכב מושבת', errors: [{ field: 'before', text: t.blockedTrip }] } }
    }
    const old = photosOf(current?.data ?? {})
    const added = photosOf(next).filter((p) => !old.includes(p))
    if (added.length) {
      const found = await q(
        `select id from ${table}_photos where entry_id = $1 and id in (${added.map((_, i) => `$${i + 2}`).join(', ')})`,
        [b.id, ...added],
      )
      if (found.length !== added.length) return { status: 400, body: { error: 'חלק מהתמונות לא נשמרו. נסו שוב.' } }
    }

    try {
      await q(`insert into ${table} (entry_id, version, kind, data, by_name) values ($1, $2, $3, $4::jsonb, $5)`, [
        b.id,
        base + 1,
        b.kind,
        JSON.stringify(next),
        by,
      ])
    } catch (e) {
      // מישהו הספיק לשמור את אותה גרסה רגע לפני
      if ((e as { code?: string }).code === '23505') return settle()
      throw e
    }
    const [entry] = await latest(b.id)
    await notify(entry, (current?.data as Data) ?? null, all)
    return { status: 200, body: { entry } }
  }

  return async (req: CarLogRequest): Promise<Reply> => {
    if (!sameKey(req.key, opts.key)) return { status: 401, body: { error: 'הקישור לא תקף' } }
    if (req.method !== 'GET' && req.method !== 'POST') return { status: 405, body: { error: 'פעולה לא מוכרת' } }
    await setup()
    return req.method === 'GET' ? read(req.params) : write(req.body)
  }
}
