// מדריך אורנע מול Postgres אמיתי בזיכרון. כל השמות והמספרים כאן הם דוגמה, ולא נתונים של הרכב.
import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createCarLog, type Query } from '../api/_carlog'
import type { Data, Entry } from '../src/carlog/model'
import { check, itemOf, judge, normalize, runView, type ItemKind, type Row } from '../src/guide/model'

const db = new PGlite()
const q: Query = async (text, params) => (await db.query(text, params as unknown[])).rows as Record<string, unknown>[]
const call = createCarLog(q, { key: 'secret', test: false })
type Any = { rows: Row[]; entries: Entry[]; errors?: { field: string }[]; error: string; token: string; code: string; id: string; master: string; backupKey: string; jpeg: string; photos: object[]; next: number | null; xlsx: string }
const send = async (key: string, body?: unknown, params: object = {}) => {
  const r = await call({ method: body ? 'POST' : 'GET', key, params, body })
  return { status: r.status, body: r.body as Any }
}
const T: Record<string, string> = {}
const g = (who: string, x: object) => send(T[who] ?? who, { guide: x })
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD'

async function join(name: string, role: string, depts: string[]) {
  const r = await send(T['מערכת דוגמה'], { team: { act: 'add', role, depts } })
  T[name] = (await send('', { login: r.body.code, name })).body.token
}
type Extra = { asm?: string; source?: string; base?: number; id?: string }
const save = async (who: string, kind: ItemKind, data: Data, x: Extra = {}) => {
  const id = x.id ?? randomUUID()
  const r = await g(who, { act: 'save', id, base: x.base ?? 0, kind, asm: x.asm, data, source: x.source ?? 'שרטוט דוגמה' })
  return { ...r, id }
}
const approve = (who: string, id: string, base: number) => g(who, { act: 'approve', id, base })
const STUDENT = 'סטודנט דוגמה'
const LEAD = 'ראש מכנית'
const LEAD2 = 'ראש נוסף'
const ELEC = 'ראש חשמל'
const SYS = 'מערכת דוגמה'
/** פריט מאושר: סטודנט מציע וראש צוות מאשר */
async function ready(kind: ItemKind, data: Data, asm?: string) {
  const r = await save(STUDENT, kind, kind === 'bolt' ? { ...data, critical: '' } : data, { asm })
  expect(r.status, r.body.error).toBe(200)
  let base = 1
  if (kind === 'bolt') {
    expect((await save(LEAD, kind, { ...data, critical: data.critical ?? 'no' }, { asm, id: r.id, base: base++ })).status).toBe(200)
  }
  const a = await approve(LEAD, r.id, base)
  expect(a.status, a.body.error).toBe(200)
  return r.id
}
let ASM = ''

beforeAll(async () => {
  await send('secret')
  const master = (await send('secret', { team: { act: 'master' } })).body.master
  T[SYS] = (await send('', { login: master, name: SYS })).body.token
  await join(LEAD, 'lead', ['mechanical'])
  await join(LEAD2, 'lead', ['mechanical'])
  await join(ELEC, 'lead', ['electric'])
  await join(STUDENT, 'member', ['mechanical'])
  ASM = await ready('asm', { no: 'DEMO-01', title: 'מכלול דוגמה', system: 'frontSuspension', sided: 'yes' })
}, 60_000)

describe('מי נכנס', () => {
  it('אורח ומי שאין לו קישור לא רואים כלום, גם לא תמונה', async () => {
    const photo = randomUUID()
    expect((await g(STUDENT, { act: 'photo', id: photo, jpeg: JPEG })).status).toBe(200)
    for (const p of [{ guide: '0' }, { gphoto: photo }, { gphotos: '1' }]) {
      const guest = await send('secret', undefined, p)
      expect(guest.status).toBe(403)
      expect(JSON.stringify(guest.body)).not.toContain('דוגמה')
      expect((await send('wrong', undefined, p)).status).toBe(401)
      expect((await send(T[STUDENT], undefined, p)).status).toBe(200)
    }
    // גם דרך הכתובת של תמונות ספר הרכב היא לא נמצאת
    expect((await send('secret', undefined, { photo })).status).toBe(404)
    for (const act of ['save', 'approve', 'measure', 'start', 'event', 'photo']) {
      expect((await send('secret', { guide: { act, id: randomUUID() }, by: 'אורח כלשהו' })).status).toBe(403)
    }
  })

  it('האקסל של אורח בלי המדריך, ושל הצוות איתו', async () => {
    const { default: ExcelJS } = await import('exceljs')
    const names = async (key: string) => {
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(Buffer.from((await send(key, undefined, { xlsx: '1' })).body.xlsx, 'base64') as unknown as ArrayBuffer)
      return wb.worksheets.map((w) => w.name)
    }
    expect(await names('secret')).not.toContain('מדריך')
    expect(await names(T[STUDENT])).toContain('מדריך')
  })

  it('קישור גיבוי קורא את המדריך, לא כותב, והאורח ממשיך להיכנס', async () => {
    expect((await send(T[LEAD], { team: { act: 'backupKey' } })).status).toBe(403)
    const key = (await send(T[SYS], { team: { act: 'backupKey' } })).body.backupKey
    expect((await send(key, undefined, { guide: '0' })).body.rows.length).toBeGreaterThan(0)
    expect((await send(key, undefined, { gphotos: '1' })).body.photos).toHaveLength(1)
    expect((await send(key, { guide: { act: 'save' } })).status).toBe(403)
    expect((await send('secret')).status).toBe(200)
  })
})

describe('הצעה ואישור', () => {
  it('ההצעה לא מחליפה את הערך המאושר עד שמאשרים', async () => {
    const id = await ready('part', { title: 'חלק דוגמה', qty: '1', material: 'חומר א' }, ASM)
    const change = await save(STUDENT, 'part', { title: 'חלק דוגמה', qty: '2', material: 'חומר א' }, { asm: ASM, id, base: 2, source: 'מקור אחר' })
    const item = itemOf((await send(T[STUDENT], undefined, { guide: '0' })).body.rows.filter((r) => r.id === id))
    expect(item.approved?.data.qty).toBe('1')
    expect(item.pending?.data.qty).toBe('2')
    // כל ערך שומר את המקור שלו
    expect(change.body.rows[0].src).toMatchObject({ qty: 'מקור אחר', material: 'שרטוט דוגמה' })
    expect((await approve(STUDENT, id, 3)).status).toBe(403)
    expect((await approve(ELEC, id, 3)).status).toBe(403)
    const ok = await approve(LEAD, id, 3)
    expect(ok.body.rows[0]).toMatchObject({ status: 'approved', by: LEAD, data: { qty: '2' } })
    expect((await approve(LEAD, id, 3)).body.rows[0].version).toBe(4) // לחיצה כפולה
  })

  it('ערך בלי מקור לא נשמר', async () => {
    const r = await save(STUDENT, 'part', { title: 'בלי מקור' }, { asm: ASM, source: '' })
    expect(r.body.errors?.[0].field).toBe('source')
  })

  it('החזרה לתיקון דורשת הסבר, ואחריה אי אפשר לאשר עד שמתקנים', async () => {
    const { id } = await save(STUDENT, 'part', { title: 'להחזרה' }, { asm: ASM })
    expect((await g(LEAD, { act: 'return', id, base: 1 })).body.errors?.[0].field).toBe('note')
    expect((await g(STUDENT, { act: 'return', id, base: 1, note: 'x' })).status).toBe(403)
    expect((await g(LEAD, { act: 'return', id, base: 1, note: 'חסרה כמות' })).body.rows[0].status).toBe('returned')
    expect((await approve(LEAD, id, 2)).status).toBe(403)
    expect((await save(STUDENT, 'part', { title: 'להחזרה', qty: '3' }, { asm: ASM, id, base: 2 })).status).toBe(200)
    expect((await approve(LEAD, id, 3)).status).toBe(200)
  })

  it('מידה ובורג קריטי: מי שהציע לא מאשר את עצמו. בשאר מותר', async () => {
    const dim = await save(LEAD, 'dim', { title: 'מידת דוגמה', nominal: '5', unit: 'mm' }, { asm: ASM })
    expect((await approve(LEAD, dim.id, 1)).status).toBe(403)
    expect((await approve(LEAD2, dim.id, 1)).status).toBe(200)
    const bolt = await save(LEAD, 'bolt', { title: 'בורג דוגמה', torque: '7', critical: 'yes' }, { asm: ASM })
    expect((await approve(LEAD, bolt.id, 1)).status).toBe(403)
    // גם הורדה של "קריטי" היא הצעה שצריך אדם אחר כדי לאשר
    expect((await approve(LEAD2, bolt.id, 1)).status).toBe(200)
    expect((await save(LEAD, 'bolt', { title: 'בורג דוגמה', torque: '7', critical: 'no' }, { asm: ASM, id: bolt.id, base: 2 })).status).toBe(200)
    expect((await approve(LEAD, bolt.id, 3)).status).toBe(403)
    const part = await save(LEAD, 'part', { title: 'חלק של ראש צוות' }, { asm: ASM })
    expect((await approve(LEAD, part.id, 1)).status).toBe(200)
  })

  it('רק ראש צוות קובע אם בורג קריטי, וחייבים לקבוע לפני האישור', async () => {
    expect((await save(STUDENT, 'bolt', { title: 'בורג', critical: 'no' }, { asm: ASM })).status).toBe(403)
    const { id } = await save(STUDENT, 'bolt', { title: 'בורג', torque: '9' }, { asm: ASM })
    expect((await approve(LEAD, id, 1)).body.errors?.[0].field).toBe('critical')
    // הסימון עצמו לא הופך את ראש הצוות למציע של הערך
    await save(LEAD, 'bolt', { title: 'בורג', torque: '9', critical: 'yes' }, { asm: ASM, id, base: 1 })
    expect((await approve(LEAD, id, 2)).status).toBe(200)
  })

  it('בלמים, היגוי וסוללה דורשים שני אנשים שונים', async () => {
    const { id } = await save(STUDENT, 'asm', { no: 'DEMO-BR', title: 'בלם דוגמה', system: 'brakes' })
    expect((await approve(LEAD, id, 1)).body.rows[0].status).toBe('half')
    expect((await approve(LEAD, id, 2)).status).toBe(403)
    expect((await approve(SYS, id, 2)).body.rows[0].status).toBe('approved')
  })

  it('מספר קבוע לא משתנה ולא חוזר לשימוש, גם אחרי הסרה', async () => {
    const id = await ready('part', { no: 'DEMO-77', title: 'ממוספר' }, ASM)
    expect((await save(STUDENT, 'part', { no: 'DEMO-78', title: 'ממוספר' }, { asm: ASM, id, base: 2 })).body.errors?.[0].field).toBe('no')
    await save(STUDENT, 'part', { no: 'DEMO-77', title: 'ממוספר', cancelled: 'הוסר' }, { asm: ASM, id, base: 2 })
    expect((await approve(LEAD, id, 3)).status).toBe(200)
    expect((await save(STUDENT, 'part', { no: 'demo-77', title: 'אחר' }, { asm: ASM })).body.errors?.[0].field).toBe('no')
  })

  it('שניים עורכים יחד: השני מקבל את מה שנשמר', async () => {
    const { id } = await save(STUDENT, 'part', { title: 'א' }, { asm: ASM })
    expect((await save(LEAD, 'part', { title: 'ב' }, { asm: ASM, id, base: 0 })).status).toBe(409)
  })

  it('שום שורה לא משתנה ולא נמחקת', async () => {
    for (const sql of ['update car_log_guide set note = 1', 'delete from car_log_guide', 'delete from car_log_guide_photos', 'delete from car_log_guide_numbers']) await expect(q(sql)).rejects.toThrow()
  })
})

describe('מדידות', () => {
  it('הגבולות עצמם תקינים, וגם גבול אחד מספיק', () => {
    const r = { lo: '9.99', hi: '10.01' }
    expect(['9.989', '9.99', '9.990', '10', '10.01', '10.011'].map((v) => judge(v, r))).toEqual(['out', 'in', 'in', 'in', 'in', 'out'])
    expect([judge('3', { hi: '3' }), judge('3.001', { hi: '3' }), judge('-9', { hi: '3' })]).toEqual(['in', 'out', 'in'])
    expect([judge('0', { lo: '0' }), judge('-0.1', { lo: '0' })]).toEqual(['in', 'out'])
    expect([judge('1', null), judge('1', { nominal: '1' })]).toEqual(['none', 'none'])
  })

  it('סטייה במקום גבול נתפסת', () => {
// התאמת לחץ: הנומינלי מחוץ לשני הגבולות, וזה תקין
    expect(check('dim', normalize('dim', { title: 'x', nominal: '20', lo: '19.9', hi: '19.95', unit: 'mm' }))).toEqual([])
        expect(check('dim', normalize('dim', { title: 'x', nominal: '20', lo: '-0.1', hi: '0.1', unit: 'mm' }))[0].field).toBe('nominal')
    expect(check('dim', normalize('dim', { title: 'x', lo: '2', hi: '1', unit: 'mm' }))[0].field).toBe('hi')
  })

  it('מדידה שומרת את הגבולות שמולם הושוותה, ולא משנה את הערך המאושר', async () => {
    const id = await ready('dim', { title: 'קוטר דוגמה', lo: '1', hi: '2', unit: 'mm' }, ASM)
    const measure = (x: object) => g(STUDENT, { act: 'measure', id: randomUUID(), dim: id, side: 'R', ...x })
    expect((await measure({ value: '2', side: '' })).body.errors?.[0].field).toBe('side')
    const first = (await measure({ value: '2' })).body.rows[0]
    expect(first.data).toMatchObject({ result: 'in', ref: '2', lo: '1', hi: '2' })
    await save(STUDENT, 'dim', { title: 'קוטר דוגמה', lo: '1', hi: '1.5', unit: 'mm' }, { asm: ASM, id, base: 2 })
    expect((await measure({ value: '2' })).body.rows[0].data.result).toBe('in') // ההצעה עוד לא אושרה
    await approve(LEAD, id, 3)
    expect((await measure({ value: '2', side: 'L' })).body.rows[0].data).toMatchObject({ result: 'out', ref: '4' })
    const rows = (await send(T[STUDENT], undefined, { guide: '0' })).body.rows
    expect(rows.find((r) => r.id === first.id)?.data.result).toBe('in')
    expect(itemOf(rows.filter((r) => r.id === id)).approved?.data.nominal).toBeUndefined()
    // מדידה אדומה לא פותחת תקלה לבד
    expect((await send(T[STUDENT])).body.entries.filter((e) => e.kind === 'fault')).toEqual([])
  })

  it('בלי ערך מאושר התוצאה אפורה, ומדידה שנשלחה פעמיים נרשמת פעם אחת', async () => {
    const { id } = await save(STUDENT, 'dim', { title: 'טיוטה', lo: '1', hi: '2', unit: 'mm' }, { asm: ASM })
    const m = { act: 'measure', id: randomUUID(), dim: id, side: 'L', value: '50' }
    expect((await g(STUDENT, m)).body.rows[0].data.result).toBe('none')
    expect((await g(STUDENT, m)).status).toBe(200)
    expect((await send(T[STUDENT], undefined, { guide: '0' })).body.rows.filter((r) => r.id === m.id)).toHaveLength(1)
    expect((await g(ELEC, { act: 'unmeasure', id: m.id, note: 'טעות' })).status).toBe(403)
    expect((await g(STUDENT, { act: 'unmeasure', id: m.id, note: 'טעות' })).body.rows[0].data.cancelled).toBe('טעות')
  })
})

describe('מצב עבודה', () => {
  let critical = ''
  let empty = ''
  let step = ''
  let step2 = ''
  const run = randomUUID()
  const event = (x: object, who = STUDENT) => g(who, { act: 'event', id: randomUUID(), run, ...x })
  const rows = async () => (await send(T[STUDENT], undefined, { guide: '0' })).body.rows
  const view = async () => {
    const all = await rows()
    return runView(all.find((r) => r.id === run)!, all)
  }

  it('מתחילים רק עם שלבים מאושרים, וההוראות ננעלות', async () => {
    critical = await ready('bolt', { title: 'קריטי עם מומנט', torque: '11', critical: 'yes' }, ASM)
    empty = await ready('bolt', { title: 'קריטי בלי מומנט', critical: 'yes' }, ASM)
    expect((await g(STUDENT, { act: 'start', id: run, asm: ASM, side: 'R', mode: 'on' })).status).toBe(400)
    step = await ready('step', { mode: 'on', order: '1', title: 'שלב א', bolts: `${critical},${empty}` }, ASM)
    step2 = await ready('step', { mode: 'on', order: '2', title: 'שלב ב' }, ASM)
    expect((await g(STUDENT, { act: 'start', id: run, asm: ASM, mode: 'on' })).body.errors?.[0].field).toBe('side')
    expect((await g(STUDENT, { act: 'start', id: run, asm: ASM, side: 'R', mode: 'on' })).status).toBe(200)
    await save(STUDENT, 'step', { mode: 'on', order: '1', title: 'שלב א, נוסח חדש', bolts: critical }, { asm: ASM, id: step, base: 2 })
    await approve(LEAD, step, 3)
    expect((await view()).steps.map((s) => s.data.title)).toEqual(['שלב א', 'שלב ב'])
  })

  it('שלב לא מאושר כל עוד הבורג שלו טיוטה', async () => {
    const draft = await save(STUDENT, 'bolt', { title: 'בורג בטיוטה' }, { asm: ASM })
    const s = await save(STUDENT, 'step', { mode: 'off', order: '1', title: 'x', bolts: draft.id }, { asm: ASM })
    expect((await approve(LEAD, s.id, 1)).body.error).toContain('בורג בטיוטה')
  })

  it('בורג קריטי נחתם בשם ובשעה, ובלי מומנט מאושר אי אפשר', async () => {
    expect((await event({ type: 'tight', bolt: empty })).status).toBe(403)
    const ok = await event({ type: 'tight', bolt: critical, said: '2027-01-01T10:00:00Z' })
    expect(ok.body.rows[0]).toMatchObject({ by: STUDENT, data: { torque: '11', said: '2027-01-01T10:00:00.000Z' } })
    expect((await view()).tight.get(critical)?.by).toBe(STUDENT)
  })

  it('שליחה חוזרת אחרי ניתוק לא מכפילה, והביטול נשמר', async () => {
    const e = { act: 'event', id: randomUUID(), run, type: 'done', step }
    await g(STUDENT, e)
    await g(STUDENT, e)
    expect((await rows()).filter((r) => r.id === e.id)).toHaveLength(1)
    await event({ type: 'done', step: step2 })
    await event({ type: 'done', step: step2, off: 'yes' })
    expect([...(await view()).done.keys()]).toEqual([step])
  })

  it('סיום פעמיים, גם משני טלפונים יחד, יוצר רשומה אחת ביומן', async () => {
    const before = (await send(T[STUDENT])).body.entries.length
    const ends = await Promise.all([event({ type: 'finish' }), event({ type: 'finish' }, LEAD)])
    expect(ends.map((r) => r.status)).toEqual([200, 200])
    await event({ type: 'finish' })
    const entries = (await send(T[STUDENT])).body.entries
    expect(entries.length).toBe(before + 1)
    const note = entries.find((e) => e.id === run)!
    expect(note).toMatchObject({ kind: 'note', version: 1, data: { guide: 'DEMO-01/R' } })
    expect(note.data.title).toContain('סומנו 1 מתוך 2 שלבים. הודקו במומנט 1 מתוך 2 ברגים קריטיים')
    expect((await event({ type: 'done', step: step2 })).status).toBe(409)
  })
})

describe('הקישור לספר הרכב', () => {
  it('תקלה שומרת את המכלול, וקישור לא תקין נמחק', async () => {
    const fault = (ref: string) => send(T[STUDENT], { id: randomUUID(), base: 0, kind: 'fault', data: { title: 'תקלת דוגמה', severity: 'S3', guide: ref } })
    expect((await fault('DEMO-01/R#DEMO-77')).body).toMatchObject({ entry: { data: { guide: 'DEMO-01/R#DEMO-77' } } })
    expect(JSON.stringify((await fault('<script>')).body)).not.toContain('script')
  })

  it('סרטון: רק קישור של טימס', () => {
    const video = (v: string) => check('step', { mode: 'on', order: '1', title: 'x', video: v }).length
    expect(['https://demo.sharepoint.com/x', 'https://teams.microsoft.com/l/x'].map(video)).toEqual([0, 0])
    expect(['http://demo.sharepoint.com/x', 'https://sharepoint.com.evil.example/x', 'javascript:alert(1)'].map(video)).toEqual([1, 1, 1])
  })
})
