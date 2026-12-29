// חלקי חילוף, ייצוא לאקסל וגיבוי, מול Postgres אמיתי בזיכרון
import { PGlite } from '@electric-sql/pglite'
import ExcelJS from 'exceljs'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createCarLog, message, type Query } from '../api/_carlog'
import { buildCarLog, entriesOf } from '../src/carlog/excel'
import { sparesOf, toBuy, type Data, type Entry, type Kind, type LogRow, type PhotoRow } from '../src/carlog/model'
import { carLogExcel as x } from '../src/data/carLogExcel'

type Any = { entry: Entry; current: Entry; entries: Entry[]; errors: { field: string }[]; rows: LogRow[]; photos: PhotoRow[]; next: number | null; xlsx: string; backup: string | null }
function open() {
  const db = new PGlite()
  const q: Query = async (text, params) => (await db.query(text, params as unknown[])).rows as Record<string, unknown>[]
  const call = createCarLog(q, { key: 'secret', test: false })
  const get = async (params = {}) => (await call({ method: 'GET', key: 'secret', params })).body as Any
  const post = async (body: unknown) => {
    const r = await call({ method: 'POST', key: 'secret', params: {}, body })
    return { status: r.status, body: r.body as Any }
  }
  const save = (id: string, base: number, kind: Kind, data: Data, by = 'בודק א') => post({ id, base, kind, data, by })
  const pages = async () => {
    const rows: LogRow[] = []
    let photos: PhotoRow[] = []
    for (let after: number | null = 0; after !== null; ) {
      const r: Any = await get({ all: String(after) })
      rows.push(...r.rows)
      photos = r.photos ?? photos
      after = r.next
    }
    return { rows, photos }
  }
  return { db, call, get, post, save, pages }
}
const log = open()
const { get, post, save, pages } = log
const spare = async (id: string) => sparesOf((await get()).entries).find((s) => s.e.id === id)!
beforeAll(async () => void (await get()), 30_000)

describe('חלקי חילוף', () => {
  const [bolt, belt, fault] = [randomUUID(), randomUUID(), randomUUID()]

  it('כמות שלא נספרה היא לא אפס, ולא נכנסת לרשימת הקניות', async () => {
    expect((await save(bolt, 0, 'spare', { title: 'בורג', min: '4' })).status).toBe(200)
    expect(await spare(bolt)).toMatchObject({ qty: null, low: false })
    expect(toBuy((await get()).entries)).toEqual([])
    expect((await save(randomUUID(), 0, 'spare', { title: 'x', qty: '-2' })).body.errors[0].field).toBe('qty')
    expect((await save(randomUUID(), 0, 'spare', { qty: '2' })).body.errors[0].field).toBe('title')
  })

  it('כל אחד מעדכן כמות. בדיוק במינימום זה עוד לא חסר, ומתחת כן', async () => {
    await save(bolt, 1, 'spare', { title: 'בורג', min: '4', qty: '4' }, 'בודק ב')
    expect(await spare(bolt)).toMatchObject({ qty: 4, low: false })
    await save(bolt, 2, 'spare', { title: 'בורג', min: '4', qty: '3', update: 'נשבר' }, 'בודק ג')
    expect(await spare(bolt)).toMatchObject({ qty: 3, low: true })
    expect(toBuy((await get()).entries).map((b) => b.need)).toEqual([1])
  })

  it('חלק ששימש בשינוי יורד לבד, וביטול מחזיר אותו', async () => {
    const id = randomUUID()
    const d = { title: 'הידוק', used: `${bolt}:2` }
    expect((await save(id, 0, 'change', d)).status).toBe(200)
    expect(await spare(bolt)).toMatchObject({ qty: 1, used: 2 })
    await save(id, 1, 'change', { ...d, cancelled: 'טעות' })
    expect(await spare(bolt)).toMatchObject({ qty: 3, used: 0 })
  })

  it('תקלה מחכה לחלק: חובה לבחור איזה, והוא נכנס לרשימת הקניות', async () => {
    await save(belt, 0, 'spare', { title: 'רצועה' })
    const d: Data = { title: 'רצועה קרועה', severity: 'S1' }
    await save(fault, 0, 'fault', d)
    expect((await save(fault, 1, 'fault', { ...d, status: 'waiting' })).body.errors[0].field).toBe('waitFor')
    expect((await save(fault, 1, 'fault', { ...d, status: 'waiting', waitFor: randomUUID() })).body.errors[0].field).toBe('waitFor')
    // גם מי שלא דיווח יכול
    const r = await save(fault, 1, 'fault', { ...d, status: 'waiting', waitFor: belt }, 'בודק ב')
    expect(r.status).toBe(200)
    const buy = toBuy((await get()).entries)
    expect(buy.find((b) => b.s.e.id === belt)).toMatchObject({ need: null })
    const m = message(r.body.entry, { ...d, status: 'open' }, 'רצועה')!
    expect([m.title, m.body]).toEqual([expect.stringContaining('מחכה לחלק'), expect.stringContaining('מחכים ל: רצועה')])
  })

  it('סגירה עם חלק מהמלאי: המלאי יורד, וההמתנה נגמרת', async () => {
    await save(belt, 1, 'spare', { title: 'רצועה', qty: '1' })
    const r = await save(fault, 2, 'fault', { title: 'רצועה קרועה', severity: 'S1', status: 'closed', cause: 'בלאי', fix: 'הוחלפה', verified: 'סיבוב', approvedBy: 'ראש צוות', waitFor: belt, used: `${belt}:1,${belt}:0` }, 'בודק ב')
    expect(r.status).toBe(200)
    expect(r.body.entry.data).toMatchObject({ used: `${belt}:1` })
    expect(r.body.entry.data.waitFor).toBeUndefined()
    expect(await spare(belt)).toMatchObject({ qty: 0, waiting: [] })
  })

  it('חלק לא מוכר נדחה, ורישום מלאי לא שולח התראה', async () => {
    expect((await save(randomUUID(), 0, 'change', { title: 'x', used: `${randomUUID()}:1` })).body.errors[0].field).toBe('used')
    expect((await save(randomUUID(), 0, 'change', { title: 'x', used: `${fault}:1` })).body.errors[0].field).toBe('used')
    expect(message((await spare(bolt)).e, null)).toBeNull()
  })
})

describe('אקסל וגיבוי', () => {
  const jpeg = `/9j/${'A'.repeat(8)}`
  const photo = randomUUID()

  it('הייצוא מגיע בחלקים ולא מאבד אף גרסה', async () => {
    const trip = randomUUID()
    await post({ photo, entry: trip, jpeg, by: 'בודק א' })
    await save(trip, 0, 'trip', { title: '=1+1', by: 'km', km: '12.5', photos: photo })
    for (let i = 0; i < 210; i++) await save(randomUUID(), 0, 'note', { title: `הערה ${i}` })
    const { rows, photos } = await pages()
    const n = (await log.db.query<{ n: number }>('select count(*)::int as n from car_log')).rows[0].n
    expect(n).toBeGreaterThan(200)
    expect([rows.length, new Set(rows.map((r) => r.seq)).size, photos.length]).toEqual([n, n, 1])
    // המצב שמחושב מהייצוא זהה למצב שהדף מציג
    const sort = (e: Entry[]) => [...e].sort((a, b) => a.id.localeCompare(b.id))
    expect(sort(entriesOf(rows))).toEqual(sort((await get()).entries))
  })

  it('בלי המפתח אין ייצוא, אין אקסל ואי אפשר לסמן גיבוי', async () => {
    for (const params of [{ all: '0' }, { xlsx: '1' }]) expect((await log.call({ method: 'GET', key: 'x', params })).status).toBe(401)
    expect((await log.call({ method: 'POST', key: 'x', params: {}, body: { backup: { last: 1, photos: 0 } } })).status).toBe(401)
    expect((await log.call({ method: 'GET', key: 'secret', params: { all: '1;drop' } })).status).toBe(400)
  })

  it('האקסל נפתח, עם כל הגיליונות והערכים', async () => {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(Buffer.from((await get({ xlsx: '1' })).xlsx, 'base64') as unknown as ArrayBuffer)
    expect(wb.worksheets.map((w) => w.name)).toEqual(Object.values(x.sheets))
    const cells = (name: string) => {
      const out: unknown[][] = []
      wb.getWorksheet(name)!.eachRow((r) => out.push((r.values as unknown[]).slice(1)))
      return out
    }
    const bolt = cells(x.sheets.spares).find((r) => r[0] === 'בורג')!
    expect(bolt.slice(3, 6)).toEqual([3, 4, 1])
    // טקסט שנראה כמו נוסחה נשאר טקסט
    const trip = cells(x.sheets.trips)[1]
    expect([trip[0], trip[2]]).toEqual(['=1+1', 12.5])
    expect(cells(x.sheets.notes).length).toBe(211)
    expect(cells(x.sheets.faults)[1]).toEqual(expect.arrayContaining(['רצועה קרועה', 'נסגרה', 'רצועה × 1']))
    expect(cells(x.sheets.history).some((r) => r.includes('נשבר'))).toBe(true)
  })

  it('השעה באקסל היא שעון ישראל, גם בקיץ, והתמונה בפנים', () => {
    const row = (at: string): LogRow => ({ seq: 1, id: randomUUID(), version: 1, kind: 'note', data: { title: 'x', photos: photo }, by: 'א', at })
    for (const [at, hour] of [['2026-07-01T09:30:00Z', 12], ['2026-12-01T09:30:00Z', 11]] as const) {
      const r = row(at)
      const wb = buildCarLog([r], [{ id: photo, entry: r.id, by: 'א', at }], { now: at, jpegs: new Map([[photo, { base64: jpeg, width: 4, height: 3 }]]) })
      expect((wb.getWorksheet(x.sheets.notes)!.getCell('C2').value as Date).getUTCHours()).toBe(hour)
      expect(wb.getWorksheet(x.sheets.photos)!.getImages().length).toBe(1)
    }
  })

  it('ספר ריק נותן קובץ תקין', async () => {
    const wb = buildCarLog([], [], { now: '2026-01-01T00:00:00Z' })
    expect((await wb.xlsx.writeBuffer()).byteLength).toBeGreaterThan(1000)
  })

  it('הדף יודע מתי היה הגיבוי האחרון', async () => {
    expect((await get()).backup).toBeNull()
    expect((await post({ backup: { last: -1, photos: 0 } })).status).toBe(400)
    expect((await post({ backup: null })).status).toBe(400)
    expect((await post({ backup: { last: 5, photos: 1 } })).status).toBe(200)
    expect(Date.now() - Date.parse((await get()).backup!)).toBeLessThan(60_000)
  })

  it('אפשר לשחזר את הספר מהגיבוי', async () => {
    const { rows, photos } = await pages()
    const fresh = open()
    await fresh.get()
    for (const p of photos) {
      await fresh.db.query(`insert into car_log_photos (id, entry_id, jpeg, by_name, at) values ($1, $2, decode($3, 'base64'), $4, $5)`, [p.id, p.entry, jpeg, p.by, p.at])
    }
    for (const r of rows) {
      await fresh.db.query(
        `insert into car_log (seq, entry_id, version, kind, data, by_name, at) overriding system value values ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
        [r.seq, r.id, r.version, r.kind, JSON.stringify(r.data), r.by, r.at],
      )
    }
    await fresh.db.query(`select setval(pg_get_serial_sequence('car_log', 'seq'), (select max(seq) from car_log))`)
    expect((await fresh.get()).entries).toEqual((await get()).entries)
    expect(await fresh.pages()).toEqual({ rows, photos })
    // וממשיכים לרשום כרגיל
    expect((await fresh.save(randomUUID(), 0, 'note', { title: 'אחרי שחזור' })).status).toBe(200)
  })
})
