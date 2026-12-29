// ספר הרכב מול Postgres אמיתי (PGlite, בזיכרון): הרשאה, גרסאות, התנגשויות וכללי הסגירה
import { PGlite } from '@electric-sql/pglite'
import { createECDH, randomBytes, randomUUID } from 'node:crypto'
import { generateRequestDetails } from 'web-push'
import { beforeAll, describe, expect, it } from 'vitest'
import { createCarLog, message, type Query } from '../api/_carlog'
import { createPush, vapidFrom } from '../api/_push'
import { CARD_ID, carState, check, mergeMine, normalize, odometer, partsOf, tripKm, type Data, type Entry, type Kind } from '../src/carlog/model'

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

describe('מי עורך מה', () => {
  const own = (r: { body: Any }) => r.body.errors?.map((e) => e.field)

  it('רק המדווח משנה פרטים או מבטל', async () => {
    const id = randomUUID()
    const d = { title: 'רעש', severity: 'S3' }
    await post(id, 0, d, 'דנה  כהן')
    expect(own(await post(id, 1, { ...d, title: 'אחר' }, 'בודק ב'))).toEqual(['own'])
    expect(own(await post(id, 1, { ...d, severity: 'S2' }, 'בודק ב'))).toEqual(['own'])
    expect(own(await post(id, 1, { ...d, cancelled: 'סתם' }, 'בודק ב'))).toEqual(['own'])
    expect((await post(id, 1, { ...d, title: 'רעש מימין' }, ' דנה כהן ')).status).toBe(200)
  })

  it('כל אחד מוסיף עדכון, מטפל וסוגר, והעדכון שייך רק לגרסה שלו', async () => {
    const id = randomUUID()
    const d = { title: 'רעש', severity: 'S3' }
    await post(id, 0, d)
    const u = await post(id, 1, { ...d, update: 'נשמע גם היום' }, 'בודק ב')
    expect(u.body.entry).toMatchObject({ by: 'בודק ב', createdBy: 'בודק א', data: { update: 'נשמע גם היום' } })
    expect((await post(id, 2, { ...d, ...closing }, 'בודק ג')).body.entry.data.update).toBeUndefined()
    const h = (await send('GET', { params: { entry: id } })).body.versions
    expect(h[1].data.update).toBe('נשמע גם היום')
  })
})

describe('תמונות', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString('base64')
  const photo = (entry: string, x: object = {}, c = call) =>
    c({ method: 'POST', key: 'secret', params: {}, body: { photo: randomUUID(), entry, jpeg, by: 'בודק א', ...x } })

  it('נשמרת, חוזרת זהה, ושליחה חוזרת לא יוצרת כפילות', async () => {
    const [id, p] = [randomUUID(), randomUUID()]
    expect((await photo(id, { photo: p })).status).toBe(200)
    expect((await photo(id, { photo: p })).status).toBe(200)
    expect((await post(id, 0, { title: 'סדק', photos: p }, 'בודק א', 'note')).body.entry.data.photos).toBe(p)
    expect((await send('GET', { params: { photo: p } })).body).toEqual({ jpeg })
    expect((await send('GET', { params: { photo: p }, key: 'wrong' })).status).toBe(401)
    expect((await send('GET', { params: { photo: randomUUID() } })).status).toBe(404)
    await expect(db.query('delete from car_log_photos')).rejects.toThrow('append only')
  })

  it('אי אפשר לשייך תמונה שלא עלתה או ששייכת לדיווח אחר', async () => {
    const [id, p] = [randomUUID(), randomUUID()]
    await photo(randomUUID(), { photo: p })
    expect((await post(id, 0, { title: 'א', photos: p }, 'בודק א', 'note')).status).toBe(400)
    expect((await post(id, 0, { title: 'א', photos: randomUUID() }, 'בודק א', 'note')).status).toBe(400)
  })

  it('כל אחד מוסיף תמונה, ורק המדווח מוריד', async () => {
    const [id, a, b] = [randomUUID(), randomUUID(), randomUUID()]
    await photo(id, { photo: a })
    await photo(id, { photo: b })
    await post(id, 0, { title: 'סדק', photos: a }, 'בודק א', 'note')
    expect((await post(id, 1, { title: 'סדק', photos: a + ',' + b }, 'בודק ב', 'note')).status).toBe(200)
    expect((await post(id, 2, { title: 'סדק', photos: b }, 'בודק ב', 'note')).body.errors[0].field).toBe('own')
    expect((await post(id, 2, { title: 'סדק', photos: b }, 'בודק א', 'note')).body.entry.data.photos).toBe(b)
  })

  it('קובץ שהוא לא JPEG, גדול מדי או בלי מקום נדחה', async () => {
    const id = randomUUID()
    expect((await photo(id, { jpeg: Buffer.from('<svg>').toString('base64') })).status).toBe(400)
    expect((await photo(id, { jpeg: '/9j/' + 'A'.repeat(1_000_000) })).status).toBe(413)
    expect((await photo(id, { by: '' })).status).toBe(400)
    const small = createCarLog(q, { key: 'secret', test: false, photoSpace: 1 })
    expect((await photo(id, {}, small)).status).toBe(507)
    const many = Array.from({ length: 7 }, () => randomUUID()).join(',')
    expect(check('note', null, normalize('note', { title: 'א', photos: many })).map((e) => e.field)).toEqual(['photos'])
  })

  it('מיזוג: תמונות של שנינו נשארות, ומה שהורדתי יורד', () => {
    const [a, b, c] = ['a', 'b', 'c']
    expect(mergeMine({ photos: 'a' }, { photos: 'a,b' }, { photos: 'a,c' }).photos.split(',').sort()).toEqual([a, b, c])
    expect(mergeMine({ photos: 'a' }, { photos: 'a,b' }, {}).photos).toBe(b)
  })
})

describe('התראות', () => {
  const sent: { endpoint: string; m: { title: string; body: string; entry: string } }[] = []
  const codes: Record<string, number> = {}
  const c = createCarLog(q, {
    key: 'secret',
    test: false,
    push: { publicKey: 'pub', send: async (s, p) => (sent.push({ endpoint: s.endpoint, m: JSON.parse(p) }), codes[s.endpoint] ?? 201) },
  })
  const go = async (body: object, key = 'secret') => (await c({ method: 'POST', key, params: {}, body })).status
  const at = (x: string) => `https://fcm.googleapis.com/fcm/send/${x}`
  const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: 'BAbc_-1', auth: 'xyz_-9' } })
  const report = (id: string, base = 0, data: Data = { title: 'בלם לא מגיב', severity: 'S1' }) => ({ id, base, kind: 'fault', by: 'דנה', data })

  it('דיווח חדש מגיע לכל הטלפונים עם התיאור ומי דיווח, ורק פעם אחת', async () => {
    expect(await go({ push: 'on', sub: sub(at('a')), by: 'בודק א' })).toBe(200)
    expect(await go({ push: 'on', sub: sub(at('a')), by: 'בודק א' })).toBe(200)
    expect(await go({ push: 'on', sub: sub(at('b')), by: 'בודק ב' })).toBe(200)
    const id = randomUUID()
    await go(report(id))
    await go(report(id)) // שליחה חוזרת אחרי תקלת רשת
    expect(sent.map((s) => s.endpoint).sort()).toEqual([at('a'), at('b')])
    expect(sent[0].m.title).toContain('משבית')
    expect(sent[0].m.body).toMatch(/^בלם לא מגיב\nדיווח: דנה, \d\d:\d\d$/)
    expect(sent[0].m.entry).toBe(id)
  })

  it('עדכון שולח התראה עם מה שהשתנה ומי עדכן, ותיקון ניסוח לא', async () => {
    const id = randomUUID()
    const d = { title: 'רעש', severity: 'S3' }
    await go(report(id, 0, d))
    const next = async (base: number, data: Data) => {
      sent.length = 0
      expect(await go(report(id, base, data))).toBe(200)
      return sent[0]?.m
    }
    expect((await next(1, { ...d, update: 'נשמע גם היום' })).body).toMatch(/^רעש\nנשמע גם היום\nעדכון: דנה, /)
    expect(await next(2, { ...d, dept: 'shell', details: 'מימין' })).toBeUndefined()
    expect((await next(3, { ...d, status: 'working', owner: 'בודק ב' })).title).toContain('לטפל')
    expect((await next(4, { ...d, severity: 'S2', limit: 'נסיעה איטית', status: 'working' })).title).toContain('מגביל')
    expect((await next(5, { ...d, ...closing })).body).toContain('הוחלף צינור')
    expect((await next(6, { ...d, status: 'open' })).title).toContain('חזרה')
    expect((await next(7, { ...d, cancelled: 'כפול' })).body).toContain('כפול')
  })

  it('שינוי ברכב שולח התראה, והערה אף פעם לא', async () => {
    const [n, c1] = [randomUUID(), randomUUID()]
    sent.length = 0
    await go({ id: n, base: 0, kind: 'note', by: 'דנה', data: { title: 'הערה' } })
    await go({ id: n, base: 1, kind: 'note', by: 'דנה', data: { title: 'הערה', update: 'עוד' } })
    expect(sent).toEqual([])
    await go({ id: c1, base: 0, kind: 'change', by: 'דנה', data: { title: 'הוחלף צמיג' } })
    await go({ id: c1, base: 1, kind: 'change', by: 'בודק', data: { title: 'הוחלף צמיג', update: 'כוון לחץ' } })
    expect([...new Set(sent.map((s) => s.m.title))]).toEqual(['🔧 שינוי ברכב', '🔧 עדכון לשינוי ברכב'])
  })

  it('טלפון שביטל יורד מהרשימה, ותקלה בשליחה לא מפילה את הדיווח', async () => {
    codes[at('a')] = 410
    codes[at('b')] = 0
    expect(await go(report(randomUUID()))).toBe(200)
    sent.length = 0
    expect(await go(report(randomUUID()))).toBe(200)
    expect(sent.map((s) => s.endpoint)).toEqual([at('b')])
    expect(await go({ push: 'off', sub: sub(at('b')), by: 'בודק ב' })).toBe(200)
    sent.length = 0
    await go(report(randomUUID()))
    expect(sent).toEqual([])
  })

  it('בלי מפתח או עם כתובת שאינה שירות התראות נדחה', async () => {
    expect(await go({ push: 'on', sub: sub(at('x')), by: 'בודק' }, 'wrong')).toBe(401)
    for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://localhost/x', 'https://fcm.googleapis.com:8080/x']) {
      expect(await go({ push: 'on', sub: sub(bad), by: 'בודק' })).toBe(400)
    }
  })

  it('מפתח החתימה קבוע לכל קישור, ומשתנה כשמחליפים אותו', () => {
    expect(vapidFrom('one')).toEqual(vapidFrom('one'))
    expect(vapidFrom('one').publicKey).not.toBe(vapidFrom('two').publicKey)
    expect(Buffer.from(createPush('one').publicKey, 'base64url').length).toBe(65)
  })

  it('ההודעה מוצפנת ונחתמת עם המפתח שנגזר', () => {
    const phone = createECDH('prime256v1')
    const keys = { p256dh: phone.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') }
    const d = generateRequestDetails({ endpoint: at('z'), keys }, 'תיאור התקלה', {
      vapidDetails: { subject: 'https://afeka-racing-site.vercel.app', ...vapidFrom('one') },
    })
    expect(d.headers.Authorization).toContain(`k=${vapidFrom('one').publicKey}`)
    expect(String(d.body)).not.toContain('תיאור')
  })
})

describe('נסיעות וכרטיס הרכב', () => {
  const fields = (d: Data) => check('trip', null, normalize('trip', d)).map((e) => e.field)
  const own = createCarLog(async (text, params) => q(text.replaceAll('car_log', 'car_log_x'), params), { key: 'secret', test: false })
  const save = async (id: string, base: number, kind: Kind, data: Data, by = 'בודק א') => {
    const r = await own({ method: 'POST', key: 'secret', params: {}, body: { id, base, kind, data, by } })
    return { status: r.status, body: r.body as Any }
  }
  const all = async () => ((await own({ method: 'GET', key: 'secret', params: {} })).body as Any).entries!

  it('המרחק מחושב בשלוש הדרכים', () => {
    expect(tripKm({ by: 'km', km: '12.5' })).toBe(12.5)
    expect(tripKm({ by: 'odo', odoStart: '100.2', odoEnd: '112.7' })).toBe(12.5)
    expect(tripKm({ by: 'laps', laps: '197', lapKm: '4' })).toBe(788)
    expect(tripKm({ by: 'odo', odoStart: '10', odoEnd: '5' })).toBeNull()
    expect(tripKm({ by: 'km' })).toBeNull()
  })

  it('חסר או לא הגיוני נדחה, ושדות של דרך אחרת לא נשמרים', () => {
    expect(fields({ title: 'א' })).toEqual(['by'])
    expect(fields({ title: 'א', by: 'laps', laps: '3' })).toEqual(['lapKm'])
    expect(fields({ title: 'א', by: 'odo', odoStart: '10', odoEnd: '5' })).toEqual(['odoEnd'])
    expect(fields({ title: 'א', by: 'km', km: 'הרבה' })).toEqual(['km'])
    expect(fields({ title: 'א', by: 'km', km: '0' })).toEqual(['km'])
    expect(fields({ title: 'א', by: 'km', km: '99999' })).toEqual(['km'])
    expect(fields({ title: 'א', by: 'km', km: '5', socStart: '120', date: '2999-01-01' })).toEqual(['socStart', 'date'])
    expect(normalize('trip', { title: 'א', by: 'km', km: '1,200', laps: '4' })).toEqual({ title: 'א', by: 'km', km: '1200' })
  })

  it('סה"כ ק"מ: נסיעות ומה שלפני הספר, בלי מה שבוטל', async () => {
    const id = randomUUID()
    await save(randomUUID(), 0, 'trip', { title: 'חניון', by: 'km', km: '10' })
    await save(id, 0, 'trip', { title: 'כפול', by: 'laps', laps: '5', lapKm: '4' })
    expect(odometer(await all())).toMatchObject({ total: 30, before: undefined })
    await save(id, 1, 'trip', { title: 'כפול', by: 'laps', laps: '5', lapKm: '4', cancelled: 'נרשם פעמיים' })
    await save(CARD_ID, 0, 'card', { kmBefore: '100' })
    expect(odometer(await all()).total).toBe(110)
  })

  it('כרטיס הרכב: אחד בלבד, כל אחד מעדכן, ושדה לא מוכר לא נשמר', async () => {
    const r = await save(CARD_ID, 1, 'card', { kmBefore: '100', sim: 'סים א', hack: 'x' }, 'בודק ב')
    expect(r.body.entry).toMatchObject({ by: 'בודק ב', data: { kmBefore: '100', sim: 'סים א' } })
    expect(r.body.entry.data.hack).toBeUndefined()
    expect((await save(randomUUID(), 0, 'card', { mass: '1' })).status).toBe(400)
    expect((await save(CARD_ID, 0, 'note', { title: 'א' })).status).toBe(400)
    expect((await save(CARD_ID, 2, 'card', { kmBefore: 'מאה' })).body.errors[0].field).toBe('kmBefore')
  })

  it('רכב מושבת: אין רישום נסיעה, אלא אם היא הייתה לפני התקלה', async () => {
    // שתיים באותה חומרה, כדי שגם המיון לפי זמן ירוץ בשרת
    await save(randomUUID(), 0, 'fault', S1)
    await save(randomUUID(), 0, 'fault', S1)
    const d = { title: 'חניון', by: 'km', km: '3' }
    expect((await save(randomUUID(), 0, 'trip', d)).body.errors[0].field).toBe('before')
    expect((await save(randomUUID(), 0, 'trip', { ...d, before: 'yes' })).status).toBe(200)
  })

  it('כרטיס לבד לא קובע שהרכב תקין', () => {
    const e: Entry = { id: CARD_ID, version: 1, kind: 'card', data: { mass: '1' }, by: '', at: '', createdBy: '', createdAt: '' }
    expect(carState([e]).state).toBe('unknown')
  })
})

describe('רכיבים, החלפות ושיפורים', () => {
  const own = createCarLog(async (text, params) => q(text.replaceAll('car_log', 'car_log_p'), params), { key: 'secret', test: false })
  const save = async (id: string, base: number, kind: Kind, data: Data, by = 'בודק א') => {
    const r = await own({ method: 'POST', key: 'secret', params: {}, body: { id, base, kind, data, by } })
    return { status: r.status, body: r.body as Any }
  }
  const all = async () => ((await own({ method: 'GET', key: 'secret', params: {} })).body as Any).entries!
  const part = async (id: string) => partsOf(await all()).find((p) => p.e.id === id)!
  const [a, b, pi5, pi4, swap] = Array.from({ length: 5 }, () => randomUUID())
  const trip = (km: string, parts: string[]) => ({ title: 'נסיעה', by: 'km', km, parts: parts.join(',') })

  it('כל צמיג סופר רק את הנסיעות שלו', async () => {
    expect((await save(a, 0, 'part', { title: 'צמיג 1', slot: 'tires', onCar: 'yes', pos: 'wheelR', kmBefore: '50' })).status).toBe(200)
    await save(b, 0, 'part', { title: 'צמיג 2', slot: 'tires' })
    await save(randomUUID(), 0, 'trip', trip('10', [a]))
    expect((await save(randomUUID(), 0, 'change', { title: 'x', what: 'swap', slot: 'tires', wheelR: b })).status).toBe(200)
    await save(randomUUID(), 0, 'trip', trip('7', [b]))
    expect([(await part(a)).km, (await part(a)).on, (await part(b)).km, (await part(b)).on]).toEqual([60, false, 7, true])
  })

  it('החלפת מחשב: המותקן מתעדכן, וביטול מחזיר אחורה', async () => {
    await save(pi5, 0, 'part', { title: 'פאי 5', slot: 'computer', onCar: 'yes' })
    await save(pi4, 0, 'part', { title: 'פאי 4', slot: 'computer' })
    const d = { title: 'x', what: 'swap', slot: 'computer', partOut: pi5, partIn: pi4 }
    await save(swap, 0, 'change', d)
    expect([(await part(pi5)).on, (await part(pi4)).on]).toEqual([false, true])
    // מישהו אחר רושם את אותה החלפה שוב
    expect((await save(randomUUID(), 0, 'change', d, 'בודק ב')).body.errors.map((e) => e.field)).toEqual(['partOut', 'partIn'])
    await save(swap, 1, 'change', { ...d, cancelled: 'טעות' })
    expect([(await part(pi5)).on, (await part(pi4)).on]).toEqual([true, false])
  })

  it('החלפה עם תאריך מהעבר נכנסת במקום הנכון בסדר', async () => {
    const c = randomUUID()
    await save(c, 0, 'part', { title: 'צמיג 3', slot: 'tires' })
    await save(randomUUID(), 0, 'change', { title: 'x', what: 'swap', slot: 'tires', wheelR: c, date: '2026-01-05' })
    // ההחלפה המאוחרת יותר עדיין קובעת: רק צמיג 2 בגלגל האחורי
    expect([(await part(a)).on, (await part(b)).on, (await part(c)).on]).toEqual([false, true, false])
    expect(partsOf(await all(), '2026-01-04T00:00:00Z').find((p) => p.e.id === c)!.on).toBe(false)
    expect(partsOf(await all(), '2026-01-06T00:00:00Z').find((p) => p.e.id === c)!.on).toBe(true)
  })

  it('שיפור מעדכן גרסה, והגרסה הקודמת נשארת ברשומה', async () => {
    await save(randomUUID(), 0, 'change', { title: 'עדכון תוכנה', what: 'improve', part: pi5, ver: '2.1' }, 'בודק ב')
    const p = await part(pi5)
    expect([p.version, p.e.data.version]).toEqual(['2.1', undefined])
  })

  it('רכיב לא קיים, מסוג אחר, או חסר נדחה', async () => {
    const bad = async (d: Data) => (await save(randomUUID(), 0, 'change', { title: 'x', ...d })).body.errors?.map((e) => e.field)
    expect(await bad({ what: 'swap', slot: 'tires', wheelR: randomUUID() })).toEqual(['wheelR'])
    expect(await bad({ what: 'swap', slot: 'tires', wheelR: pi4 })).toEqual(['wheelR'])
    expect(await bad({ what: 'swap', slot: 'tires' })).toEqual(['wheelFR'])
    expect(await bad({ what: 'swap', slot: 'battery' })).toEqual(['partIn'])
    expect(await bad({ what: 'improve' })).toEqual(['part'])
    expect((await save(randomUUID(), 0, 'part', { title: 'א' })).body.errors[0].field).toBe('slot')
  })

  it('כל אחד מעדכן רכיב, אבל רכיב שכבר נסע לא מבטלים', async () => {
    expect((await save(a, 1, 'part', { title: 'צמיג 1', slot: 'tires', onCar: 'yes', pos: 'wheelR', kmBefore: '55' }, 'בודק ב')).status).toBe(200)
    expect((await save(a, 2, 'part', { title: 'צמיג 1', slot: 'tires', cancelled: 'טעות' })).body.errors[0].field).toBe('cancelled')
  })

  it('שלושה גלגלים: החלפה באחד, והעברה בין גלגלים', async () => {
    const [r, l, spare] = [randomUUID(), randomUUID(), randomUUID()]
    await save(r, 0, 'part', { title: 'ימני', slot: 'tires', onCar: 'yes', pos: 'wheelFR' })
    await save(l, 0, 'part', { title: 'שמאלי', slot: 'tires', onCar: 'yes', pos: 'wheelFL' })
    await save(spare, 0, 'part', { title: 'ספייר', slot: 'tires' })
    // כבר יש צמיג בגלגל הזה, ובלי גלגל אי אפשר
    expect((await save(randomUUID(), 0, 'part', { title: 'x', slot: 'tires', onCar: 'yes', pos: 'wheelFL' })).body.errors[0].field).toBe('pos')
    expect((await save(randomUUID(), 0, 'part', { title: 'x', slot: 'tires', onCar: 'yes' })).body.errors[0].field).toBe('pos')
    const swapWheels = (d: Data) => save(randomUUID(), 0, 'change', { title: 'x', what: 'swap', slot: 'tires', ...d })
    const where = async () => Promise.all([r, l, spare].map(async (x) => ((p) => (p.on ? p.pos : 'off'))(await part(x))))
    expect((await swapWheels({ wheelFR: l, wheelFL: r })).status).toBe(200)
    expect(await where()).toEqual(['wheelFL', 'wheelFR', 'off'])
    await swapWheels({ wheelFR: spare })
    expect(await where()).toEqual(['wheelFL', 'off', 'wheelFR'])
    expect((await swapWheels({ wheelFR: spare })).body.errors[0].field).toBe('wheelFR')
    expect((await swapWheels({ wheelFR: r, wheelR: r })).body.errors[0].field).toBe('wheelFR')
    expect((await part(b)).pos).toBe('wheelR')
  })

  it('שינוי רגיל עם "איך היה לפני" נשמר', async () => {
    expect((await save(randomUUID(), 0, 'change', { title: 'כיוון', before: 'רופף', after: 'הדוק' })).status).toBe(200)
  })

  it('ההתראה אומרת מה הוחלף או שופר ולמה, ורישום רכיב לא שולח', () => {
    const e = (kind: Kind, data: Data): Entry => ({ id: a, version: 1, kind, data, by: 'בודק', at: '2026-01-01T10:00:00Z', createdBy: 'בודק', createdAt: '2026-01-01T10:00:00Z' })
    const m = message(e('change', { title: 'מחשב רכב: יצא א, נכנס ב', what: 'swap', why: 'התחמם' }), null)!
    expect(m.title).toContain('החלפת רכיב')
    expect(m.body).toContain('התחמם')
    expect(message(e('change', { title: 'עדכון', what: 'improve' }), null, 'פאי 4')!.body).toContain('פאי 4')
    expect(message(e('part', { title: 'א', slot: 'tires' }), null)).toBeNull()
  })
})
