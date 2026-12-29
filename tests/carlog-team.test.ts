// ספר הרכב: כניסה עם קוד, הרשאות לפי תחום, משימות והתראות אישיות
import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createCarLog, type Query } from '../api/_carlog'
import { buildCarLog } from '../src/carlog/excel'
import type { Data, Entry, Kind } from '../src/carlog/model'
import type { Person } from '../src/carlog/team'

const db = new PGlite()
const q: Query = async (text, params) => (await db.query(text, params as unknown[])).rows as Record<string, unknown>[]
let now = new Date()
const sent: { to: string; title: string; body: string; entry?: string }[] = []
const push = {
  publicKey: 'x',
  send: async (s: { endpoint: string }, payload: string) => {
    sent.push({ to: s.endpoint.split('/').at(-1)!, ...JSON.parse(payload) })
    return 201
  },
}
const call = createCarLog(q, { key: 'secret', test: false, push, now: () => now })
type Any = { entry: Entry; entries: Entry[]; me: { name: string } | null; setup?: boolean; people: Person[]; token: string; code: string; id: string; backupKey: string; error: string; rows: never[]; photos: never[] }
const send = async (key: string, body?: unknown, params: object = {}) => {
  const r = await call({ method: body ? 'POST' : 'GET', key, params, body })
  return { status: r.status, body: r.body as Any }
}
const save = (key: string, kind: Kind, data: Data, id: string = randomUUID(), base = 0) => send(key, { id, base, kind, data, by: 'שם מזויף' })
const team = (key: string, x: object) => send(key, { team: x })

const T: Record<string, string> = {}
const ID: Record<string, string> = {}
async function join(by: string, who: string, role: string, depts: string[]) {
  const r = await team(by, { act: 'add', name: who, role, depts })
  expect(r.status, r.body.error).toBe(200)
  ID[who] = r.body.id
  T[who] = (await send('', { login: r.body.code })).body.token
  await send(T[who], { push: 'on', sub: { endpoint: `https://fcm.googleapis.com/${who === 'חשמלאי' ? 'elec' : who === 'מכונאי' ? 'mech' : who === 'ראש חשמל' ? 'leadE' : 'leadM'}`, keys: { p256dh: 'aa', auth: 'bb' } } })
}
const news = () => sent.splice(0).map((s) => [s.to, s.title] as const)

beforeAll(async () => {
  expect((await send('secret')).body).toMatchObject({ me: null, setup: true })
  T.system = (await team('secret', { act: 'first', name: 'מהנדסת' })).body.token
  await join(T.system, 'ראש חשמל', 'lead', ['electric'])
  await join(T.system, 'ראש מכנית', 'lead', ['mechanical'])
  await join(T['ראש חשמל'], 'חשמלאי', 'member', ['electric'])
  await join(T['ראש מכנית'], 'מכונאי', 'member', ['mechanical'])
}, 60_000)

describe('כניסה עם קוד', () => {
  it('ההקמה אפשרית פעם אחת', async () => {
    expect((await team('secret', { act: 'first', name: 'מישהו' })).status).toBe(403)
    expect((await send('secret')).body.setup).toBe(false)
  })
  it('קוד עובד פעם אחת, ופג אחרי יממה', async () => {
    const { code } = (await team(T.system, { act: 'code', id: ID['חשמלאי'] })).body
    expect((await send('', { login: `${code.slice(0, 4)} ${code.slice(4)}` })).status).toBe(200)
    expect((await send('', { login: code })).status).toBe(403)
    const next = (await team(T.system, { act: 'code', id: ID['חשמלאי'] })).body.code
    const real = now
    now = new Date(now.getTime() + 25 * 3600e3)
    expect((await send('', { login: next })).status).toBe(403)
    now = real
  })
  it('קוד חדש מבטל את הקודם', async () => {
    const a = (await team(T.system, { act: 'code', id: ID['חשמלאי'] })).body.code
    const b = (await team(T.system, { act: 'code', id: ID['חשמלאי'] })).body.code
    expect((await send('', { login: a })).status).toBe(403)
    expect((await send('', { login: b })).status).toBe(200)
  })
  it('הקוד והכניסה לא נשמרים בגלוי', async () => {
    const { code } = (await team(T.system, { act: 'code', id: ID['חשמלאי'] })).body
    const dump = JSON.stringify([await q('select * from car_log_codes'), await q('select * from car_log_access')])
    expect(dump).not.toContain(code)
    expect(dump).not.toContain(T.system)
  })
  it('כניסה מזויפת או ריקה נדחית', async () => {
    for (const k of ['', 'p_', `p_${'a'.repeat(43)}`, `b_${'a'.repeat(43)}`]) expect((await send(k)).status).toBe(401)
    for (const c of ['', null, 12345678, '1234567', "1' or '1'='1"]) expect((await send('', { login: c })).status).toBe(400)
  })
  it('השם נקבע לפי הכניסה, ולא לפי מה שנשלח', async () => {
    expect((await save(T['חשמלאי'], 'note', { title: 'הערה' })).body.entry.by).toBe('חשמלאי')
  })
  it('דרך הקישור המשותף אי אפשר לרשום בשם של מי שנכנס עם קוד', async () => {
    const r = await send('secret', { id: randomUUID(), base: 0, kind: 'note', data: { title: 'x' }, by: ' חשמלאי ' })
    expect(r.status).toBe(403)
    expect((await send('secret', { id: randomUUID(), base: 0, kind: 'note', data: { title: 'x' }, by: 'אורח' })).status).toBe(200)
  })
})

describe('מי מנהל את הצוות', () => {
  it('ראש צוות מוסיף רק סטודנטים בתחום שלו', async () => {
    const k = T['ראש חשמל']
    for (const x of [{ role: 'member', depts: ['mechanical'] }, { role: 'lead', depts: ['electric'] }, { role: 'system', depts: [] }]) {
      expect((await team(k, { act: 'add', name: 'חדש', ...x })).status).toBe(403)
    }
    expect((await team(k, { act: 'code', id: ID['מכונאי'] })).status).toBe(403)
    expect((await team(k, { act: 'leave', id: ID['מכונאי'] })).status).toBe(403)
    expect((await team(k, { act: 'edit', id: ID['ראש חשמל'], role: 'system', depts: [] })).status).toBe(403)
  })
  it('סטודנט והקישור המשותף לא מנהלים', async () => {
    for (const k of [T['חשמלאי'], 'secret']) {
      expect((await team(k, { act: 'add', name: 'חדש', role: 'member', depts: ['electric'] })).status).toBe(403)
      expect((await team(k, { act: 'edit', id: ID['חשמלאי'], role: 'lead', depts: ['electric'] })).status).toBe(403)
      expect((await team(k, { act: 'lock' })).status).toBe(403)
    }
    expect((await team(T['חשמלאי'], { act: 'code', id: ID['חשמלאי'] })).status).toBe(200)
  })
  it('מהנדס המערכת האחרון לא יכול לרדת', async () => {
    const id = (await send(T.system)).body.people.find((p) => p.role === 'system')!.id
    expect((await team(T.system, { act: 'leave', id })).status).toBe(400)
    expect((await team(T.system, { act: 'edit', id, role: 'member', depts: ['electric'] })).status).toBe(400)
  })
  it('מי שהוסר מאבד גישה מיד', async () => {
    const r = (await team(T.system, { act: 'add', name: 'זמני', role: 'member', depts: ['shell'] })).body
    const { token } = (await send('', { login: r.code })).body
    expect((await send(token)).status).toBe(200)
    await team(T.system, { act: 'leave', id: r.id })
    expect((await send(token)).status).toBe(401)
  })
})

describe('הרשאות לפי תחום', () => {
  const fault = { title: 'כבל קרוע', severity: 'S1', dept: 'electric' }
  const closing = { status: 'closed', cause: 'א', fix: 'ב', verified: 'ג' }
  it('כל אחד מדווח על כל תחום, ומוסיף עדכון, אבל לא מטפל ולא סוגר', async () => {
    const id = randomUUID()
    const m = T['מכונאי']
    expect((await save(m, 'fault', fault, id)).status).toBe(200)
    expect((await save(m, 'fault', { ...fault, update: 'ראיתי עוד אחד' }, id, 1)).status).toBe(200)
    expect((await save(m, 'fault', { ...fault, details: 'ליד הסוללה' }, id, 2)).status).toBe(200)
    for (const x of [{ status: 'working' }, { owner: 'אני' }, closing, { severity: 'S3' }, { cancelled: 'טעות' }]) {
      expect((await save(m, 'fault', { ...fault, details: 'ליד הסוללה', ...x }, id, 3)).status).toBe(403)
    }
    // התחום מטפל, ורק ראש הצוות סוגר. האישור נרשם על שמו.
    const d = { ...fault, details: 'ליד הסוללה' }
    expect((await save(T['חשמלאי'], 'fault', { ...d, status: 'working' }, id, 3)).status).toBe(200)
    expect((await save(T['חשמלאי'], 'fault', { ...d, ...closing, approvedBy: 'ראש חשמל' }, id, 4)).status).toBe(403)
    expect((await save(T['ראש מכנית'], 'fault', { ...d, ...closing }, id, 4)).status).toBe(403)
    const r = await save(T['ראש חשמל'], 'fault', { ...d, ...closing, approvedBy: 'מישהו אחר' }, id, 4)
    expect(r.body.entry.data.approvedBy).toBe('ראש חשמל')
    expect((await save(m, 'fault', { ...d, status: 'open', update: 'חזר' }, id, 5)).status).toBe(200)
  })
  it('שינוי, רכיב ומלאי רק בתחום', async () => {
    expect((await save(T['מכונאי'], 'part', { title: 'סוללה 1', slot: 'battery' })).status).toBe(403)
    expect((await save(T['מכונאי'], 'part', { title: 'צמיג 1', slot: 'tires' })).status).toBe(200)
    const id = randomUUID()
    expect((await save(T['חשמלאי'], 'part', { title: 'סוללה 1', slot: 'battery' }, id)).status).toBe(200)
    expect((await save(T['מכונאי'], 'change', { what: 'improve', part: id, title: 'שיפור' })).status).toBe(403)
    expect((await save(T['חשמלאי'], 'change', { what: 'improve', part: id, title: 'שיפור' })).status).toBe(200)
    expect((await save(T['מכונאי'], 'change', { title: 'כיוון', dept: 'electric' })).status).toBe(403)
    expect((await save(T['מכונאי'], 'spare', { title: 'נתיך', dept: 'electric', qty: '3' })).status).toBe(403)
  })
  it('כרטיס הרכב: כל תחום את שלו', async () => {
    const id = '00000000-0000-4000-8000-0000000000ca'
    expect((await save(T['חשמלאי'], 'card', { fuses: 'א' }, id)).status).toBe(200)
    expect((await save(T['חשמלאי'], 'card', { fuses: 'א', toe: 'ב' }, id, 1)).status).toBe(403)
    expect((await save(T['מכונאי'], 'card', { fuses: 'א', toe: 'ב' }, id, 1)).status).toBe(200)
    expect((await save(T['מכונאי'], 'card', { fuses: 'א', toe: 'ב', mass: '1' }, id, 2)).status).toBe(403)
  })
})

describe('משימות', () => {
  const id = randomUUID()
  let d: Data
  it('רק ראש צוות פותח, בתחום שלו ולמי שבתחום', async () => {
    d = { title: 'להחליף כבל', dept: 'electric', to: ID['חשמלאי'] }
    for (const k of [T['חשמלאי'], T['ראש מכנית'], 'secret']) expect((await save(k, 'task', d)).status).not.toBe(200)
    expect((await save(T['ראש חשמל'], 'task', { ...d, to: ID['מכונאי'] })).status).toBe(400)
    expect((await save(T['ראש חשמל'], 'task', { ...d, fault: randomUUID() })).status).toBe(400)
    news()
    const r = await save(T['ראש חשמל'], 'task', { ...d, toName: 'שם מזויף' }, id)
    expect(r.body.entry.data).toMatchObject({ toName: 'חשמלאי', progress: 'todo' })
    expect(news()).toEqual([['elec', '📋 קיבלתם משימה חדשה']])
  })
  it('רק מי שקיבל עונה, ורק ראש הצוות מאשר', async () => {
    expect((await save(T['מכונאי'], 'task', { ...d, progress: 'moving' }, id, 1)).status).toBe(403)
    expect((await save(T['חשמלאי'], 'task', { ...d, title: 'אחר' }, id, 1)).status).toBe(403)
    expect((await save(T['חשמלאי'], 'task', { ...d, progress: 'approved' }, id, 1)).status).toBe(403)
    expect((await save(T['חשמלאי'], 'task', { ...d, progress: 'stuck' }, id, 1)).status).toBe(400)
    news()
    expect((await save(T['חשמלאי'], 'task', { ...d, progress: 'moving' }, id, 1)).status).toBe(200)
    expect(news()).toEqual([])
    await save(T['חשמלאי'], 'task', { ...d, progress: 'stuck', needs: 'כבל' }, id, 2)
    expect(news()).toEqual([['leadE', '🚨 משימה תקועה: חשמלאי']])
    await save(T['חשמלאי'], 'task', { ...d, progress: 'done' }, id, 3)
    expect(news()).toEqual([['leadE', '✋ מחכה לאישור שלכם: חשמלאי']])
    await save(T['ראש חשמל'], 'task', { ...d, progress: 'approved' }, id, 4)
    expect(news()).toEqual([['elec', '✅ המשימה שלכם אושרה']])
    expect((await save(T['חשמלאי'], 'task', { ...d, progress: 'todo' }, id, 5)).status).toBe(403)
  })
  it('תזכורת: פעם ביום, רק בערב, רק למי שצריך', async () => {
    await save(T['ראש חשמל'], 'task', { ...d, title: 'שקטה' })
    await save(T['ראש חשמל'], 'task', { ...d, title: 'מחר', due: '2027-06-02' })
    news()
    now = new Date('2027-06-01T09:00:00Z')
    await send('', undefined, { remind: '1' })
    expect(news()).toEqual([])
    now = new Date('2027-06-01T15:10:00Z')
    const r = await send('', undefined, { remind: '1' })
    expect(r.body).toEqual({})
    const got = news()
    expect(got.length).toBe(1)
    expect(got[0][0]).toBe('elec')
    await send('', undefined, { remind: '1' })
    expect(news()).toEqual([])
    now = new Date()
  })
  it('המשימות מופיעות באקסל', async () => {
    const all = (await send(T.system, undefined, { all: '0' })).body
    expect((all.people as Person[]).length).toBeGreaterThan(4)
    const ws = buildCarLog(all.rows, all.photos, { now: new Date().toISOString() }).getWorksheet('משימות')!
    expect(ws.getColumn(2).values).toContain('חשמלאי')
  })
})

describe('סגירת הקישור המשותף', () => {
  it('הקישור הישן נחסם, וקישור הגיבוי רק קורא', async () => {
    const { backupKey: b } = (await team(T.system, { act: 'lock' })).body
    expect((await send('secret')).status).toBe(401)
    expect((await send('secret', undefined, { all: '0' })).status).toBe(401)
    expect((await send(T['חשמלאי'])).status).toBe(200)
    expect((await send(b, undefined, { all: '0' })).status).toBe(200)
    expect((await send(b, undefined, { xlsx: '1' })).status).toBe(200)
    expect((await send(b, { backup: { last: 1, photos: 0 } })).status).toBe(200)
    expect((await send(b)).status).toBe(403)
    expect((await save(b, 'note', { title: 'x' })).status).toBe(403)
    expect((await send(b, { backup: { last: 1, photos: 0 }, team: { act: 'unlock' } })).status).not.toBe(200)
    await team(T.system, { act: 'unlock' })
    expect((await send('secret')).status).toBe(200)
    expect((await send(b, undefined, { all: '0' })).status).toBe(401)
  })
  it('אחרי יותר מדי ניסיונות גם קוד נכון נדחה לשעה', async () => {
    const { code } = (await team(T.system, { act: 'code', id: ID['חשמלאי'] })).body
    let last = 0
    for (let i = 0; i < 61 && last !== 429; i++) last = (await send('', { login: '00000000' })).status
    expect(last).toBe(429)
    expect((await send('', { login: code })).status).toBe(429)
  })
})
