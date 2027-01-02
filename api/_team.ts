/// <reference types="node" />
// הצוות של ספר הרכב: אנשים, קודים חד-פעמיים, כניסה אישית והתראות על משימות.
// במסד הנתונים נשמרים רק גיבובים של קודים ושל כניסות, ולכן מי שרואה אותו לא יכול להתחבר בשם מישהו.
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { cleanName, dayIn, DEPTS, isFullName, mayAssign, ROLES, tasksOf, type Actor, type Dept, type Person, type Role } from '../src/carlog/team.js'
import { sameName, UUID, type Data, type Entry } from '../src/carlog/model.js'
import { carLog as t } from '../src/data/carLog.js'
import type { Query } from './_carlog.js'

/** מי פנה לשרת. actor null: הקישור המשותף או קישור הגיבוי. guest: הקישור המשותף, אחרי שהצוות הוקם. */
export type Access = { actor: Actor | null; guest?: boolean; backup?: boolean; token?: string }
type Reply = { status: number; body: unknown }

const CODE_HOURS = 24
/** 8 ספרות ועד 60 טעויות בשעה: אין סיכוי מעשי לנחש קוד לפני שהוא פג */
const MAX_TRIES = 60
const MAX_PEOPLE = 200
/** כל כמה ימים בלי עדכון מזכירים */
const QUIET_DAYS = 3

type Deps = { table: string; key: string; latest: () => Promise<Entry[]>; tell: (people: string[], payload: object) => Promise<void>; now: () => Date }

export function createTeam(q: Query, { table, key, latest, tell, now }: Deps) {
  const w = t.team
  const bad = (error: string = w.badRequest, status = 400): Reply => ({ status, body: { error } })
  const hash = (token: string) => createHash('sha256').update(token).digest('hex')
  const codeHash = (code: string) => createHmac('sha256', key).update(`code:${code}`).digest('hex')

  async function create() {
    await q(`create table if not exists ${table}_people (
      id uuid primary key,
      name text not null,
      depts text not null,
      role text not null,
      active boolean not null default true,
      joined boolean not null default false,
      added_by text not null,
      at timestamptz not null default now()
    )`)
    await q(`create table if not exists ${table}_codes (hash text primary key, person uuid not null, until timestamptz not null)`)
    await q(`create table if not exists ${table}_access (token text primary key, person uuid, at timestamptz not null default now())`)
    await q(`create table if not exists ${table}_master (id int primary key default 1 check (id = 1), hash text not null, at timestamptz not null default now())`)
    await q(`create table if not exists ${table}_tries (at timestamptz not null default now())`)
    await q(`create table if not exists ${table}_reminders (day text primary key)`)
    // קישור גיבוי שלא נועל את כניסת האורח. כך המדריך נכנס לגיבוי, והאורח ממשיך להיכנס כרגיל.
    await q(`create table if not exists ${table}_backup_key (id int primary key default 1 check (id = 1), token text not null, at timestamptz not null default now())`)
  }

  const toPerson = (r: Record<string, unknown>): Person => ({
    id: String(r.id),
    name: String(r.name),
    depts: String(r.depts).split(',').filter(Boolean) as Dept[],
    role: r.role as Role,
    active: !!r.active,
    joined: !!r.joined,
  })
  const people = async () => (await q(`select id, name, depts, role, active, joined from ${table}_people order by name`)).map(toPerson)

  /** מי שמגיע בקישור המשותף. מרגע שיש קוד מאסטר הוא אורח. לפני כן הוא עובד כמו קודם. */
  const shared = async (): Promise<Access | null> =>
    (await locked()) ? null : { actor: null, guest: (await q(`select 1 from ${table}_master`)).length > 0 }

  /** הקישור המשותף נעול מרגע שיש קישור גיבוי נפרד. שורה בלי אדם היא קישור הגיבוי. */
  const locked = async () => (await q(`select 1 from ${table}_access where person is null`)).length > 0

  async function enter(token: string): Promise<Access | null> {
    const id = hash(token)
    const [r] = await q(
      `select a.person, p.id, p.name, p.depts, p.role, p.active, p.joined from ${table}_access a left join ${table}_people p on p.id = a.person where a.token = $1`,
      [id],
    )
    if (!r) return (await q(`select 1 from ${table}_backup_key where token = $1`, [id])).length ? { actor: null, backup: true } : null
    if (!r.person) return { actor: null, backup: true }
    if (!r.active) return null
    const { name, depts, role } = toPerson(r)
    return { actor: { id: String(r.id), name, depts, role }, token: id }
  }

  async function open(person: string): Promise<string> {
    const token = `p_${randomBytes(32).toString('base64url')}`
    await q(`insert into ${table}_access (token, person) values ($1, $2)`, [hash(token), person])
    await q(`update ${table}_people set joined = true where id = $1`, [person])
    return token
  }

  /** כניסה עם שם מלא וקוד: 8 ספרות הוא קוד אישי, 12 ספרות הוא קוד המאסטר */
  async function login(raw: unknown, rawName: unknown): Promise<Reply> {
    const code = typeof raw === 'string' ? raw.replace(/[\s-]/g, '') : ''
    const name = typeof rawName === 'string' ? cleanName(rawName) : ''
    if (!/^(\d{8}|\d{12})$/.test(code)) return bad(w.badCode)
    const [n] = await q(`select count(*) as n from ${table}_tries where at > now() - interval '1 hour'`)
    if (Number(n.n) >= MAX_TRIES) return bad(w.tooMany, 429)
    const wrong = async () => {
      await q(`delete from ${table}_tries where at < now() - interval '1 hour'`)
      await q(`insert into ${table}_tries default values`)
      return bad(w.badCode, 403)
    }
    if (code.length === 12) {
      if (!(await q(`select 1 from ${table}_master where hash = $1`, [codeHash(code)])).length) return wrong()
      if (!isFullName(name)) return bad(w.fullName)
      return { status: 200, body: { token: await open(await boss(name)) } }
    }
    const args = [codeHash(code), now().toISOString()]
    const [who] = await q(`select p.id, p.joined from ${table}_codes c join ${table}_people p on p.id = c.person where c.hash = $1 and c.until > $2 and p.active`, args)
    if (!who) return wrong()
    if (!who.joined) {
      // בכניסה הראשונה נשמר השם שהסטודנט כתב. אחר כך הוא קבוע, כי הרשומות שלו שמורות בשם הזה.
      if (!isFullName(name)) return bad(w.fullName)
      if ((await people()).some((p) => p.active && p.id !== who.id && sameName(p.name, name))) return bad(w.nameTaken)
    }
    // המחיקה היא מה שהופך את הקוד לחד-פעמי, גם אם שניים מנסים יחד
    const [r] = await q(`delete from ${table}_codes where hash = $1 and until > $2 returning person`, args)
    if (!r) return wrong()
    if (!who.joined) await q(`update ${table}_people set name = $2 where id = $1`, [who.id, name])
    return { status: 200, body: { token: await open(String(r.person)) } }
  }

  /** מי שנכנס עם קוד המאסטר הוא מהנדס מערכת. מי שכבר רשום בשם הזה חוזר לרשומה שלו. */
  async function boss(name: string): Promise<string> {
    const same = (await people()).filter((p) => sameName(p.name, name))
    const old = same.find((p) => p.active) ?? same[0]
    if (old) {
      await q(`update ${table}_people set role = 'system', active = true where id = $1`, [old.id])
      return old.id
    }
    const id = randomUUID()
    await q(`insert into ${table}_people (id, name, depts, role, added_by) values ($1, $2, '', 'system', 'קוד מאסטר')`, [id, name])
    return id
  }

  /** יוצר קוד מאסטר. הקוד חוזר פעם אחת בלבד, ובמסד נשמר רק גיבוב שלו. */
  async function newMaster(replace: boolean): Promise<string | null> {
    const code = Array.from({ length: 12 }, () => randomInt(0, 10)).join('')
    const made = await q(
      `insert into ${table}_master (hash) values ($1) on conflict (id) do ${replace ? 'update set hash = excluded.hash, at = now()' : 'nothing'} returning id`,
      [codeHash(code)],
    )
    return made.length ? code : null
  }

  async function newCode(person: string) {
    const code = String(randomInt(0, 100_000_000)).padStart(8, '0')
    await q(`delete from ${table}_codes where person = $1 or until < $2`, [person, now().toISOString()])
    await q(`insert into ${table}_codes (hash, person, until) values ($1, $2, $3)`, [codeHash(code), person, new Date(now().getTime() + CODE_HOURS * 3600e3).toISOString()])
    return code
  }

  const readDepts = (x: unknown): Dept[] | null => (Array.isArray(x) && x.every((d) => DEPTS.includes(d)) ? DEPTS.filter((d) => x.includes(d)) : null)

  async function write(raw: unknown, who: Access): Promise<Reply> {
    const b = (raw ?? {}) as { act?: unknown; id?: unknown; depts?: unknown; role?: unknown }
    const { actor } = who
    const all = await people()
    const done = async (extra: object = {}): Promise<Reply> => ({ status: 200, body: { people: await people(), ...extra } })

    if (b.act === 'master') {
      // הקוד הראשון נוצר פעם אחת, מיד אחרי ההעלאה. מאז רק מהנדס מערכת מחליף אותו.
      const system = actor?.role === 'system'
      const code = system || (!actor && !who.guest) ? await newMaster(system) : null
      return code ? { status: 200, body: { master: code } } : bad(w.onlySystem, 403)
    }
    if (!actor) return bad(w.needLogin, 403)
    if (b.act === 'logout') {
      await q(`delete from ${table}_access where token = $1`, [who.token])
      return { status: 200, body: {} }
    }

    const system = actor.role === 'system'
    /** ראש צוות מנהל רק סטודנטים שכל התחומים שלהם אצלו */
    const mine = (p: Pick<Person, 'role' | 'depts'>) => system || (actor.role === 'lead' && p.role === 'member' && p.depts.length > 0 && p.depts.every((d) => actor.depts.includes(d)))

    if (b.act === 'add') {
      const depts = readDepts(b.depts)
      const role = ROLES.find((r) => r === b.role)
      if (!depts || !role || (role !== 'system' && !depts.length)) return bad(w.badDepts)
      if (!mine({ role, depts })) return bad(w.notYours, 403)
      if (all.length >= MAX_PEOPLE) return bad(w.full, 507)
      // את השם כותב רק מי שנכנס. עד אז יש כינוי ממוספר, כדי להבדיל בין קודים שמחכים.
      const id = randomUUID()
      let n = 1
      while (all.some((p) => p.name === w.people.pending(role, n))) n++
      const name = w.people.pending(role, n)
      await q(`insert into ${table}_people (id, name, depts, role, added_by) values ($1, $2, $3, $4, $5)`, [id, name, depts.join(','), role, actor.name])
      return done({ id, name, code: await newCode(id) })
    }

    if (b.act === 'lock' || b.act === 'unlock') {
      if (!system) return bad(w.onlySystem, 403)
      await q(`delete from ${table}_access where person is null`)
      if (b.act === 'unlock') return done({ locked: false })
      const token = `b_${randomBytes(32).toString('base64url')}`
      await q(`insert into ${table}_access (token) values ($1)`, [hash(token)])
      // טלפונים שנרשמו דרך הקישור המשותף מפסיקים לקבל התראות עד שנכנסים עם קוד
      await q(`delete from ${table}_push where person is null`)
      return done({ locked: true, backupKey: token })
    }

    if (b.act === 'backupKey') {
      if (!system) return bad(w.onlySystem, 403)
      const token = `b_${randomBytes(32).toString('base64url')}`
      await q(`insert into ${table}_backup_key (token) values ($1) on conflict (id) do update set token = excluded.token, at = now()`, [hash(token)])
      return done({ backupKey: token })
    }

    const p = typeof b.id === 'string' && UUID.test(b.id) ? all.find((x) => x.id === b.id) : undefined
    if (!p?.active) return bad(w.noPerson, 404)
    // קוד לטלפון נוסף: כל אחד לעצמו
    if (b.act === 'code' && (p.id === actor.id || mine(p))) return done({ id: p.id, code: await newCode(p.id) })
    if (!mine(p)) return bad(w.notYours, 403)
    const last = p.role === 'system' && all.filter((x) => x.active && x.role === 'system').length === 1
    if (b.act === 'leave') {
      if (last) return bad(w.lastSystem)
      await q(`update ${table}_people set active = false where id = $1`, [p.id])
      for (const x of ['access', 'codes', 'push']) await q(`delete from ${table}_${x} where person = $1`, [p.id])
      return done()
    }
    if (b.act === 'edit') {
      const depts = readDepts(b.depts)
      const role = ROLES.find((r) => r === b.role)
      if (!depts || !role || (role !== 'system' && !depts.length)) return bad(w.badDepts)
      if (!mine({ role, depts })) return bad(w.notYours, 403)
      if (last && role !== 'system') return bad(w.lastSystem)
      await q(`update ${table}_people set depts = $2, role = $3 where id = $1`, [p.id, depts.join(','), role])
      return done()
    }
    return bad()
  }

  async function view(who: Access) {
    if (who.actor) return { me: who.actor, people: await people(), ...(who.actor.role === 'system' && { locked: await locked() }) }
    return { me: null, guest: !!who.guest }
  }

  /** מי שכבר נכנס עם קוד: אי אפשר לרשום בשמו דרך הקישור המשותף */
  const taken = async (name: unknown) => typeof name === 'string' && (await people()).some((p) => p.active && p.joined && sameName(p.name, name))

  /** השם של מי שמקבל משימה, או null אם אסור לתת לו */
  async function assignee(id: string, actor: Actor | null) {
    if (!mayAssign(actor) || !actor) return null
    const p = (await people()).find((x) => x.id === id && x.active && x.joined)
    return p && (actor.role === 'system' || p.id === actor.id || p.depts.some((d) => actor.depts.includes(d))) ? p.name : null
  }

  async function taskNews(e: Entry, prev: Data | null, actor: Actor | null) {
    const { data: d } = e
    const n = w.news
    const leads = async () => (await people()).filter((p) => p.active && (p.role === 'system' || (p.role === 'lead' && p.depts.includes(d.dept as Dept)))).map((p) => p.id)
    const send = (to: string[], title: string, ...lines: (string | undefined)[]) =>
      tell(
        to.filter((id) => id !== actor?.id),
        { title, body: [d.title.slice(0, 200), ...lines.map((x) => x?.slice(0, 300)), `${n.by} ${e.by}`].filter(Boolean).join('\n'), entry: e.id },
      )
    const due = d.due && `${n.due} ${d.due.split('-').reverse().join('.')}`
    if (d.cancelled) return prev?.cancelled ? undefined : send([d.to], n.cancelled, d.cancelled)
    if (!prev || prev.to !== d.to) return send([d.to], n.fresh, due, d.details)
    if (prev.progress !== d.progress) {
      if (d.progress === 'stuck') return send(await leads(), `${n.stuck} ${d.toName}`, `${n.needs} ${d.needs}`, d.update)
      if (d.progress === 'done') return send(await leads(), `${n.done} ${d.toName}`, d.update)
      if (d.progress === 'approved') return send([d.to], n.approved, d.update)
      if (actor?.id !== d.to) return send([d.to], n.back, d.update)
      return
    }
    if (d.update && actor?.id !== d.to) return send([d.to], n.note, d.update)
  }

  /** פעם ביום, בערב. הכתובת פתוחה, ולכן היא לא עושה כלום בשעה אחרת או בפעם השנייה באותו יום. */
  async function remind(): Promise<Reply> {
    const at = now()
    const hour = Number(at.toLocaleString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }))
    const nothing: Reply = { status: 200, body: {} }
    if (hour < 17 || hour > 19) return nothing
    const today = dayIn(at)
    if (!(await q(`insert into ${table}_reminders (day) values ($1) on conflict do nothing returning day`, [today])).length) return nothing
    const tomorrow = dayIn(new Date(at.getTime() + 864e5))
    const active = new Set((await people()).filter((p) => p.active).map((p) => p.id))
    const due = new Map<string, Entry[]>()
    for (const { e } of tasksOf(await latest(), today)) {
      if (!['todo', 'moving'].includes(e.data.progress) || !active.has(e.data.to)) continue
      const quiet = Math.floor((at.getTime() - Date.parse(e.at)) / 864e5)
      if (e.data.due === tomorrow || (quiet > 0 && quiet % QUIET_DAYS === 0)) due.set(e.data.to, [...(due.get(e.data.to) ?? []), e])
    }
    // הודעה אחת לאדם, גם אם יש כמה משימות
    await Promise.all(
      [...due].map(([id, list]) =>
        tell([id], { title: list.length === 1 ? w.news.remind : w.news.remindMany(list.length), body: list.slice(0, 4).map((e) => e.data.title.slice(0, 120)).join('\n'), entry: list[0].id }),
      ),
    )
    return nothing
  }

  return { create, people, shared, enter, login, write, view, taken, assignee, taskNews, remind }
}
