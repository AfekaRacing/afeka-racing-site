// ספר הרכב מול Postgres אמיתי (PGlite, בזיכרון): הרשאה, גרסאות, התנגשויות וכללי הסגירה
import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createCarLog, type Query } from '../api/_carlog'
import { carState, check, mergeMine, normalize, type Data, type Entry, type Kind } from '../src/carlog/model'

const db = new PGlite()
const q: Query = async (text, params) => (await db.query(text, params as unknown[])).rows as Record<string, unknown>[]
const call = createCarLog(q, { key: 'secret', test: false })
type Any = { entry: Entry; current: Entry; entries?: Entry[]; versions: Entry[]; rev: string; errors: { field: string }[]; error: string }
const send = async (method: string, x: { params?: object; body?: unknown; key?: string } = {}) => {
  const r = await call({ method, key: x.key ?? 'secret', params: x.params ?? {}, body: x.body })
  return { status: r.status, body: r.body as Any }
}
const post = (id: string, base: number, data: Data, by = 'בודק א', kind: Kind = 'fault') => send('POST', { body: { id, base, kind, data, by } })
const S1 = { title: 'בלם לא מגיב', severity: 'S1' }
const closing = { status: 'closed', cause: 'דליפה', fix: 'הוחלף צינור', verified: 'לחיצה חוזרת' }

beforeAll(async () => void (await send('GET')), 30_000)

describe('כניסה', () => {
  it('בלי מפתח נכון לא רואים ולא כותבים', async () => {
    for (const key of ['', 'wrong', 'secret ']) {
      const r = await send('GET', { key })
      expect(r.status).toBe(401)
      expect(r.body.entries).toBeUndefined()
      expect((await send('POST', { key, body: {} })).status).toBe(401)
    }
  })
})

describe('שום דבר לא נדרס', () => {
  it('עריכה יוצרת גרסה חדשה והקודמת נשמרת עם השם', async () => {
    const id = randomUUID()
    expect((await post(id, 0, S1)).body.entry).toMatchObject({ version: 1, by: 'בודק א', createdBy: 'בודק א' })
    const r = await post(id, 1, { ...S1, owner: 'מטפל' }, 'בודק ב')
    expect(r.body.entry).toMatchObject({ version: 2, by: 'בודק ב', createdBy: 'בודק א' })
    const h = (await send('GET', { params: { entry: id } })).body.versions
    expect(h.map((v) => [v.version, v.by])).toEqual([[2, 'בודק ב'], [1, 'בודק א']])
  })

  it('מסד הנתונים חוסם עדכון ומחיקה', async () => {
    for (const s of ['delete from car_log', "update car_log set by_name = 'x'", 'truncate car_log']) {
      await expect(db.query(s)).rejects.toThrow('append only')
    }
  })

  it('שניים עורכים יחד: אחד נשמר, השני מקבל את הגרסה הנוכחית', async () => {
    const id = randomUUID()
    await post(id, 0, S1)
    const rs = await Promise.all([post(id, 1, { ...S1, owner: 'א' }, 'בודק א'), post(id, 1, { ...S1, owner: 'ב' }, 'בודק ב')])
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409])
    expect(rs.find((r) => r.status === 409)!.body.current.version).toBe(2)
  })

  it('שליחה חוזרת אחרי תקלת רשת לא יוצרת כפילות', async () => {
    const id = randomUUID()
    await post(id, 0, S1)
    const again = await post(id, 0, S1)
    expect([again.status, again.body.entry.version]).toEqual([200, 1])
  })

  it('מיזוג: נשארים השינויים של שנינו', () => {
    expect(mergeMine({ title: 'א', dept: 'shell' }, { title: 'א', dept: 'shell', owner: 'דנה' }, { title: 'ב' })).toEqual({ title: 'ב', owner: 'דנה' })
  })

  it('הדף מקבל נתונים רק כשמשהו השתנה', async () => {
    const { rev } = (await send('GET')).body
    expect((await send('GET', { params: { since: rev } })).body.entries).toBeUndefined()
    await post(randomUUID(), 0, { title: 'הערה' }, 'בודק א', 'note')
    expect((await send('GET', { params: { since: rev } })).body.entries!.length).toBeGreaterThan(0)
  })
})

describe('כללים', () => {
  const fields = (r: { body: Any }) => r.body.errors?.map((e) => e.field)

  it('תקלה משביתה לא יורדת בלי אישור, בשום דרך', async () => {
    const id = randomUUID()
    await post(id, 0, S1)
    expect(fields(await post(id, 1, { ...S1, ...closing }))).toEqual(['approvedBy'])
    expect(fields(await post(id, 1, { ...S1, severity: 'S3' }))).toEqual(['approvedBy'])
    expect(fields(await post(id, 1, { ...S1, cancelled: 'טעות' }))).toEqual(['approvedBy'])
    expect((await post(id, 1, { ...S1, ...closing, approvedBy: 'ראש צוות' })).status).toBe(200)
    // פתיחה מחדש מוחקת את האישור הישן
    const re = await post(id, 2, { ...S1, ...closing, status: 'open', approvedBy: 'ראש צוות' })
    expect(re.body.entry.data).toEqual({ ...S1, status: 'open' })
  })

  it('סגירה דורשת גורם, תיקון ובדיקה', () => {
    const d = { title: 'רעש', severity: 'S3', status: 'closed' }
    expect(check('fault', { ...d, status: 'open' }, d).map((e) => e.field)).toEqual(['cause', 'fix', 'verified'])
  })

  it('רשומה שבוטלה נעולה', async () => {
    const id = randomUUID()
    await post(id, 0, { title: 'כפול' }, 'בודק א', 'note')
    expect((await post(id, 1, { title: 'כפול', cancelled: 'נרשם פעמיים' }, 'בודק א', 'note')).status).toBe(200)
    expect((await post(id, 2, { title: 'כפול' }, 'בודק א', 'note')).status).toBe(400)
  })

  it('קלט לא תקין נדחה', async () => {
    expect((await post('x', 0, S1)).status).toBe(400)
    expect((await post(randomUUID(), 0, S1, ' ')).status).toBe(400)
    expect((await post(randomUUID(), 0, S1, 'בודק', 'toString' as Kind)).status).toBe(400)
    expect((await post(randomUUID(), 3, S1)).status).toBe(404)
    expect(fields(await post(randomUUID(), 0, { severity: 'S9' }))).toEqual(['title', 'severity'])
    expect(normalize('note', { title: ' א ', hack: 'x', severity: 'S1' })).toEqual({ title: 'א' })
  })

  it('מצב הרכב נקבע לפי התקלה הפתוחה הכי חמורה', () => {
    const e = (data: Data, kind: Kind = 'fault'): Entry => ({ id: '', version: 1, kind, data, by: '', at: '', createdBy: '', createdAt: '' })
    const f = (severity: string, status = 'open') => e({ title: 'x', severity, status })
    expect(carState([]).state).toBe('unknown')
    expect(carState([e({ title: 'x' }, 'note')]).state).toBe('ok')
    expect(carState([f('S3')]).state).toBe('ok')
    expect(carState([f('S3'), f('S2')]).state).toBe('limited')
    expect(carState([f('S2'), f('S1', 'working')]).state).toBe('blocked')
    expect(carState([f('S1', 'closed')]).state).toBe('ok')
  })
})
