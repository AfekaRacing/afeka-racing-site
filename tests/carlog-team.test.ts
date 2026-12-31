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
type Any = { entry: Entry; entries: Entry[]; me: { name: string } | null; guest?: boolean; master: string; people: Person[]; token: string; code: string; id: string; backupKey: string; error: string; rows: never[]; photos: never[] }
const send = async (key: string, body?: unknown, params: object = {}) => {
  const r = await call({ method: body ? 'POST' : 'GET', key, params, body })
  return { status: r.status, body: r.body as Any }
}
const save = (key: string, kind: Kind, data: Data, id: string = randomUUID(), base = 0) => send(key, { id, base, kind, data, by: 'שם מזויף' })
const team = (key: string, x: object) => send(key, { team: x })

const T: Record<string, string> = {}
const ID: Record<string, string> = {}
let MASTER = ''
async function join(by: string, who: string, role: string, depts: string[]) {
  const r = await team(by, { act: 'add', name: who, role, depts })
  expect(r.status, r.body.error).toBe(200)
  ID[who] = r.body.id
  T[who] = (await send('', { login: r.body.code, name: who })).body.token
  await send(T[who], { push: 'on', sub: { endpoint: `https://fcm.googleapis.com/${who === 'חשמלאי לדוגמה' ? 'elec' : who === 'מכונאי לדוגמה' ? 'mech' : who === 'ראש חשמל' ? 'leadE' : 'leadM'}`, keys: { p256dh: 'aa', auth: 'bb' } } })
}
const news = () => sent.splice(0).map((s) => [s.to, s.title] as const)

beforeAll(async () => {
  expect((await send('secret')).body).toMatchObject({ me: null, guest: false })
  MASTER = (await team('secret', { act: 'master' })).body.master
  T.system = (await send('', { login: MASTER, name: 'מהנדסת מערכת' })).body.token
  await join(T.system, 'ראש חשמל', 'lead', ['electric'])
  await join(T.system, 'ראש מכנית', 'lead', ['mechanical'])
  await join(T['ראש חשמל'], 'חשמלאי לדוגמה', 'member', ['electric'])
  await join(T['ראש מכנית'], 'מכונאי לדוגמה', 'member', ['mechanical'])
}, 60_000)

describe('כניסה עם קוד', () => {
  it('קוד המאסטר נוצר פעם אחת, ורק מהנדס מערכת מחליף אותו', async () => {
    expect(MASTER).toMatch(/^\d{12}$/)
    for (const k of ['secret', T['חשמלאי לדוגמה'], T['ראש חשמל']]) expect((await team(k, { act: 'master' })).status).toBe(403)
    expect(JSON.stringify(await q('select * from car_log_master'))).not.toContain(MASTER)
    const next = (await team(T.system, { act: 'master' })).body.master
    expect(next).not.toBe(MASTER)
    expect((await send('', { login: MASTER, name: 'מהנדסת מערכת' })).status).toBe(403)
    MASTER = next
  })
  it('מי שנכנס עם קוד המאסטר הוא מהנדס מערכת, גם בפעם השנייה', async () => {
    const spaced = MASTER.replace(/(\d{4})(?=\d)/g, '$1 ')
    for (let i = 0; i < 2; i++) {
      const { token } = (await send('', { login: spaced, name: ' בודק  מערכת ' })).body
      expect((await send(token)).body.me).toMatchObject({ name: 'בודק מערכת', role: 'system' })
    }
    const list = (await send(T.system)).body.people.filter((p) => p.name === 'בודק מערכת')
    expect(list.length).toBe(1)
    await team(T.system, { act: 'leave', id: list[0].id })
  })
  it('בלי שם מלא לא נכנסים, והקוד לא מתבזבז', async () => {
    for (const name of ['', 'דנה', 'דנה ל', undefined]) expect((await send('', { login: MASTER, name })).status).toBe(400)
    const r = (await team(T['ראש חשמל'], { act: 'add', name: 'דני', role: 'member', depts: ['electric'] })).body
    expect((await send('', { login: r.code, name: 'דני' })).status).toBe(400)
    expect((await send('', { login: r.code, name: 'ראש מכנית' })).status).toBe(400)
    const { token } = (await send('', { login: r.code, name: 'דניאל כהן לדוגמה' })).body
    expect((await send(token)).body.me!.name).toBe('דניאל כהן לדוגמה')
    // בטלפון נוסף השם הקיים נשאר
    const again = (await team(token, { act: 'code', id: r.id })).body.code
    const second = (await send('', { login: again, name: 'שם אחר לגמרי' })).body.token
    expect((await send(second)).body.me!.name).toBe('דניאל כהן לדוגמה')
    await team(T.system, { act: 'leave', id: r.id })
  })
  it('אחרי ההקמה, הקישור המשותף הוא כניסת אורח', async () => {
    expect((await send('secret')).body.guest).toBe(true)
    const as = (kind: Kind, data: Data, id: string = randomUUID(), base = 0, by = 'אורחת לדוגמה') => send('secret', { id, base, kind, data, by })
    const id = randomUUID()
    const f = { title: 'רעש', severity: 'S1', dept: 'electric' }
    expect((await as('fault', f, id)).body.entry.by).toBe('אורחת לדוגמה (אורח)')
    expect((await as('fault', { ...f, details: 'מאחור' }, id, 1)).status).toBe(200)
    expect((await as('fault', { ...f, details: 'מאחור', update: 'שוב' }, id, 2, 'אורח אחר')).status).toBe(200)
    const d = { ...f, details: 'מאחור' }
    for (const x of [{ status: 'working' }, { severity: 'S3' }, { status: 'closed', cause: 'א', fix: 'ב', verified: 'ג', approvedBy: 'אני' }]) {
      expect((await as('fault', { ...d, ...x }, id, 3)).status).toBe(403)
    }
    expect((await as('fault', { ...d, details: 'אחר' }, id, 3, 'אורח אחר')).status).toBe(403)
    for (const [k, x] of [['part', { title: 'א', slot: 'other' }], ['spare', { title: 'א', qty: '1' }], ['change', { title: 'א' }], ['trip', { title: 'א', by: 'km', km: '1' }], ['task', { title: 'א', to: ID['חשמלאי לדוגמה'] }]] as [Kind, Data][]) {
      expect((await as(k, x)).status, k).not.toBe(200)
    }
    expect((await as('card', { toe: 'א' }, '00000000-0000-4000-8000-0000000000ca')).status).toBe(403)
    expect((await as('note', { title: 'x' }, randomUUID(), 0, 'חשמלאי לדוגמה (אורח)')).status).toBe(403)
    expect((await save(T['ראש חשמל'], 'fault', { ...d, cancelled: 'בדיקה' }, id, 3)).status).toBe(200)
  })
  it('קוד עובד פעם אחת, ופג אחרי יממה', async () => {
    const { code } = (await team(T.system, { act: 'code', id: ID['חשמלאי לדוגמה'] })).body
    expect((await send('', { login: `${code.slice(0, 4)} ${code.slice(4)}`, name: 'חשמלאי לדוגמה' })).status).toBe(200)
    expect((await send('', { login: code })).status).toBe(403)
    const next = (await team(T.system, { act: 'code', id: ID['חשמלאי לדוגמה'] })).body.code
    const real = now
    now = new Date(now.getTime() + 25 * 3600e3)
    expect((await send('', { login: next })).status).toBe(403)
    now = real
  })
  it('קוד חדש מבטל את הקודם', async () => {
    const a = (await team(T.system, { act: 'code', id: ID['חשמלאי לדוגמה'] })).body.code
    const b = (await team(T.system, { act: 'code', id: ID['חשמלאי לדוגמה'] })).body.code
    expect((await send('', { login: a })).status).toBe(403)
    expect((await send('', { login: b })).status).toBe(200)
  })
  it('הקוד והכניסה לא נשמרים בגלוי', async () => {
    const { code } = (await team(T.system, { act: 'code', id: ID['חשמלאי לדוגמה'] })).body
    const dump = JSON.stringify([await q('select * from car_log_codes'), await q('select * from car_log_access')])
    expect(dump).not.toContain(code)
    expect(dump).not.toContain(T.system)
  })
  it('כניסה מזויפת או ריקה נדחית', async () => {
    for (const k of ['', 'p_', `p_${'a'.repeat(43)}`, `b_${'a'.repeat(43)}`]) expect((await send(k)).status).toBe(401)
    for (const c of ['', null, 12345678, '1234567', "1' or '1'='1"]) expect((await send('', { login: c })).status).toBe(400)
  })
  it('השם נקבע לפי הכניסה, ולא לפי מה שנשלח', async () => {
    expect((await save(T['חשמלאי לדוגמה'], 'note', { title: 'הערה' })).body.entry.by).toBe('חשמלאי לדוגמה')
  })
  it('דרך הקישור המשותף אי אפשר לרשום בשם של מי שנכנס עם קוד', async () => {
    const r = await send('secret', { id: randomUUID(), base: 0, kind: 'note', data: { title: 'x' }, by: ' חשמלאי לדוגמה ' })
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
    expect((await team(k, { act: 'code', id: ID['מכונאי לדוגמה'] })).status).toBe(403)
    expect((await team(k, { act: 'leave', id: ID['מכונאי לדוגמה'] })).status).toBe(403)
    expect((await team(k, { act: 'edit', id: ID['ראש חשמל'], role: 'system', depts: [] })).status).toBe(403)
  })
  it('קוד יוצא בלי שם, ועד הכניסה אי אפשר לתת משימה', async () => {
    const k = T['ראש חשמל']
    const a = (await team(k, { act: 'add', role: 'member', depts: ['electric'] })).body
    const b = (await team(k, { act: 'add', role: 'member', depts: ['electric'] })).body
    const names = [a, b].map((x) => x.people.find((p) => p.id === x.id)!.name)
    expect(names.every((n) => /^סטודנט חדש \d+$/.test(n)) && names[0] !== names[1]).toBe(true)
    const task = { title: 'בדיקה', dept: 'electric', to: a.id }
    expect((await save(k, 'task', task)).status).toBe(400)
    await send('', { login: a.code, name: 'יעל כהן לדוגמה' })
    expect((await send(k)).body.people.find((p) => p.id === a.id)).toMatchObject({ name: 'יעל כהן לדוגמה', joined: true })
    for (const x of [a, b]) await team(T.system, { act: 'leave', id: x.id })
  })
  it('סטודנט והקישור המשותף לא מנהלים', async () => {
    for (const k of [T['חשמלאי לדוגמה'], 'secret']) {
      expect((await team(k, { act: 'add', name: 'חדש', role: 'member', depts: ['electric'] })).status).toBe(403)
      expect((await team(k, { act: 'edit', id: ID['חשמלאי לדוגמה'], role: 'lead', depts: ['electric'] })).status).toBe(403)
      expect((await team(k, { act: 'lock' })).status).toBe(403)
    }
    expect((await team(T['חשמלאי לדוגמה'], { act: 'code', id: ID['חשמלאי לדוגמה'] })).status).toBe(200)
  })
  it('מהנדס המערכת האחרון לא יכול לרדת', async () => {
    const id = (await send(T.system)).body.people.find((p) => p.role === 'system' && p.active)!.id
    expect((await team(T.system, { act: 'leave', id })).status).toBe(400)
    expect((await team(T.system, { act: 'edit', id, role: 'member', depts: ['electric'] })).status).toBe(400)
  })
  it('מי שהוסר מאבד גישה מיד', async () => {
    const r = (await team(T.system, { act: 'add', name: 'זמני', role: 'member', depts: ['shell'] })).body
    const { token } = (await send('', { login: r.code, name: 'זמני לדוגמה' })).body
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
    const m = T['מכונאי לדוגמה']
    expect((await save(m, 'fault', fault, id)).status).toBe(200)
    expect((await save(m, 'fault', { ...fault, update: 'ראיתי עוד אחד' }, id, 1)).status).toBe(200)
    expect((await save(m, 'fault', { ...fault, details: 'ליד הסוללה' }, id, 2)).status).toBe(200)
    for (const x of [{ status: 'working' }, { owner: 'אני' }, closing, { severity: 'S3' }, { cancelled: 'טעות' }]) {
      expect((await save(m, 'fault', { ...fault, details: 'ליד הסוללה', ...x }, id, 3)).status).toBe(403)
    }
    // התחום מטפל, ורק ראש הצוות סוגר. האישור נרשם על שמו.
    const d = { ...fault, details: 'ליד הסוללה' }
    expect((await save(T['חשמלאי לדוגמה'], 'fault', { ...d, status: 'working' }, id, 3)).status).toBe(200)
    expect((await save(T['חשמלאי לדוגמה'], 'fault', { ...d, ...closing, approvedBy: 'ראש חשמל' }, id, 4)).status).toBe(403)
    expect((await save(T['ראש מכנית'], 'fault', { ...d, ...closing }, id, 4)).status).toBe(403)
    const r = await save(T['ראש חשמל'], 'fault', { ...d, ...closing, approvedBy: 'מישהו אחר' }, id, 4)
    expect(r.body.entry.data.approvedBy).toBe('ראש חשמל')
    expect((await save(m, 'fault', { ...d, status: 'open', update: 'חזר' }, id, 5)).status).toBe(200)
  })
  it('שינוי, רכיב ומלאי רק בתחום', async () => {
    expect((await save(T['מכונאי לדוגמה'], 'part', { title: 'סוללה 1', slot: 'battery' })).status).toBe(403)
    expect((await save(T['מכונאי לדוגמה'], 'part', { title: 'צמיג 1', slot: 'tires' })).status).toBe(200)
    const id = randomUUID()
    expect((await save(T['חשמלאי לדוגמה'], 'part', { title: 'סוללה 1', slot: 'battery' }, id)).status).toBe(200)
    expect((await save(T['מכונאי לדוגמה'], 'change', { what: 'improve', part: id, title: 'שיפור' })).status).toBe(403)
    expect((await save(T['חשמלאי לדוגמה'], 'change', { what: 'improve', part: id, title: 'שיפור' })).status).toBe(200)
    expect((await save(T['מכונאי לדוגמה'], 'change', { title: 'כיוון', dept: 'electric' })).status).toBe(403)
    expect((await save(T['מכונאי לדוגמה'], 'spare', { title: 'נתיך', dept: 'electric', qty: '3' })).status).toBe(403)
  })
  it('כרטיס הרכב: כל תחום את שלו', async () => {
    const id = '00000000-0000-4000-8000-0000000000ca'
    expect((await save(T['חשמלאי לדוגמה'], 'card', { fuses: 'א' }, id)).status).toBe(200)
    expect((await save(T['חשמלאי לדוגמה'], 'card', { fuses: 'א', toe: 'ב' }, id, 1)).status).toBe(403)
    expect((await save(T['מכונאי לדוגמה'], 'card', { fuses: 'א', toe: 'ב' }, id, 1)).status).toBe(200)
    expect((await save(T['מכונאי לדוגמה'], 'card', { fuses: 'א', toe: 'ב', mass: '1' }, id, 2)).status).toBe(403)
  })
})

describe('משימות', () => {
  const id = randomUUID()
  let d: Data
  it('רק ראש צוות פותח, בתחום שלו ולמי שבתחום', async () => {
    d = { title: 'להחליף כבל', dept: 'electric', to: ID['חשמלאי לדוגמה'] }
    for (const k of [T['חשמלאי לדוגמה'], T['ראש מכנית'], 'secret']) expect((await save(k, 'task', d)).status).not.toBe(200)
    expect((await save(T['ראש חשמל'], 'task', { ...d, to: ID['מכונאי לדוגמה'] })).status).toBe(400)
    expect((await save(T['ראש חשמל'], 'task', { ...d, fault: randomUUID() })).status).toBe(400)
    news()
    const r = await save(T['ראש חשמל'], 'task', { ...d, toName: 'שם מזויף' }, id)
    expect(r.body.entry.data).toMatchObject({ toName: 'חשמלאי לדוגמה', progress: 'todo' })
    expect(news()).toEqual([['elec', '📋 קיבלתם משימה חדשה']])
  })
  it('רק מי שקיבל עונה, ורק ראש הצוות מאשר', async () => {
    expect((await save(T['מכונאי לדוגמה'], 'task', { ...d, progress: 'moving' }, id, 1)).status).toBe(403)
    expect((await save(T['חשמלאי לדוגמה'], 'task', { ...d, title: 'אחר' }, id, 1)).status).toBe(403)
    expect((await save(T['חשמלאי לדוגמה'], 'task', { ...d, progress: 'approved' }, id, 1)).status).toBe(403)
    expect((await save(T['חשמלאי לדוגמה'], 'task', { ...d, progress: 'stuck' }, id, 1)).status).toBe(400)
    news()
    expect((await save(T['חשמלאי לדוגמה'], 'task', { ...d, progress: 'moving' }, id, 1)).status).toBe(200)
    expect(news()).toEqual([])
    await save(T['חשמלאי לדוגמה'], 'task', { ...d, progress: 'stuck', needs: 'כבל' }, id, 2)
    expect(news()).toEqual([['leadE', '🚨 משימה תקועה: חשמלאי לדוגמה']])
    await save(T['חשמלאי לדוגמה'], 'task', { ...d, progress: 'done' }, id, 3)
    expect(news()).toEqual([['leadE', '✋ מחכה לאישור שלכם: חשמלאי לדוגמה']])
    await save(T['ראש חשמל'], 'task', { ...d, progress: 'approved' }, id, 4)
    expect(news()).toEqual([['elec', '✅ המשימה שלכם אושרה']])
    expect((await save(T['חשמלאי לדוגמה'], 'task', { ...d, progress: 'todo' }, id, 5)).status).toBe(403)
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
    expect(ws.getColumn(2).values).toContain('חשמלאי לדוגמה')
  })
})

describe('סגירת הקישור המשותף', () => {
  it('הקישור הישן נחסם, וקישור הגיבוי רק קורא', async () => {
    const { backupKey: b } = (await team(T.system, { act: 'lock' })).body
    expect((await send('secret')).status).toBe(401)
    expect((await send('secret', undefined, { all: '0' })).status).toBe(401)
    expect((await send(T['חשמלאי לדוגמה'])).status).toBe(200)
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
    const { code } = (await team(T.system, { act: 'code', id: ID['חשמלאי לדוגמה'] })).body
    let last = 0
    for (let i = 0; i < 61 && last !== 429; i++) last = (await send('', { login: '00000000' })).status
    expect(last).toBe(429)
    expect((await send('', { login: code })).status).toBe(429)
  })
})
