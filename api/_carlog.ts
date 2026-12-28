/// <reference types="node" />
// הלוגיקה של שרת ספר הרכב, בלי תלות ב-Vercel או ב-Neon, כדי שאפשר יהיה לבדוק אותה מקומית.
// כל שמירה מוסיפה שורה. אין בקוד עדכון או מחיקה, וגם מסד הנתונים עצמו חוסם אותם.
import { createHash, timingSafeEqual } from 'node:crypto'
import { changedFields, check, isKind, MAX_NAME, MAX_PHOTO_BYTES, normalize, photosOf, sameName, UUID, type Data, type Entry } from '../src/carlog/model.js'

export type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
export type CarLogRequest = {
  method: string
  key: string
  params: { since?: string; entry?: string; photo?: string }
  body?: unknown
}
type Reply = { status: number; body: unknown }

const MAX_BODY = 20_000
/** המסלול החינמי הוא 1GB. עוצרים תמונות לפני שהמקום נגמר, כדי שתמיד יהיה מקום לדיווחים. */
const PHOTO_SPACE = 800_000_000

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
  await q(`create or replace function ${table}_locked() returns trigger language plpgsql as
    $$ begin raise exception 'car log is append only'; end $$`)
  for (const x of [table, `${table}_photos`]) {
    await q(`create or replace trigger ${table}_locked before update or delete or truncate on ${x}
      for each statement execute function ${table}_locked()`)
  }
}

export function createCarLog(q: Query, opts: { key: string; test: boolean; photoSpace?: number }) {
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
    (await q(
      `select distinct on (l.entry_id) l.entry_id as id, l.version, l.kind, l.data, l.by_name as by, l.at,
        f.by_name as "createdBy", f.at as "createdAt"
       from ${table} l join ${table} f on f.entry_id = l.entry_id and f.version = 1
       ${id ? 'where l.entry_id = $1' : ''}
       order by l.entry_id, l.version desc`,
      id ? [id] : [],
    )) as unknown as Entry[]

  async function read(p: CarLogRequest['params']): Promise<Reply> {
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
    const [r] = await q(`select coalesce(max(seq), 0) as last, count(*) as n from ${table}`)
    const rev = `${r.last}-${r.n}`
    if (p.since === rev) return { status: 200, body: { rev, test: opts.test } }
    return { status: 200, body: { rev, test: opts.test, entries: await latest() } }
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
    const b = body as { id?: unknown; base?: unknown; kind?: unknown; data?: unknown; by?: unknown } | null
    const by = typeof b?.by === 'string' ? b.by.trim() : ''
    if (
      !b ||
      JSON.stringify(b).length > MAX_BODY ||
      typeof b.id !== 'string' ||
      !UUID.test(b.id) ||
      !isKind(b.kind) ||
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

    const errors = check(b.kind, (current?.data as Data) ?? null, next, !current || sameName(current.createdBy, by))
    if (errors.length) return { status: 400, body: { error: 'חסרים פרטים', errors } }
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
    return { status: 200, body: { entry } }
  }

  return async (req: CarLogRequest): Promise<Reply> => {
    if (!sameKey(req.key, opts.key)) return { status: 401, body: { error: 'הקישור לא תקף' } }
    if (req.method !== 'GET' && req.method !== 'POST') return { status: 405, body: { error: 'פעולה לא מוכרת' } }
    await setup()
    return req.method === 'GET' ? read(req.params) : write(req.body)
  }
}
