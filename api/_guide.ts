/// <reference types="node" />
// השרת של מדריך אורנע. רץ בתוך ספר הרכב, עם אותה כניסה ואותן הרשאות.
// גם כאן כל שמירה מוסיפה שורה, והמסד חוסם עדכון ומחיקה. אורח לא מקבל כלום, גם לא תמונה.
import { changedFields, MAX_PHOTO_BYTES, UUID, type Data } from '../src/carlog/model.js'
import type { Actor } from '../src/carlog/team.js'
import {
  check, checkMeasure, firstApprover, isDouble, ITEMS, itemOf, itemsOf, judge, listOf, mayApprove, needSource, normalize, planOf, pointsOf, refOf, runSummary, runView, shown, snapOf, snapText, sources, whyNotApprove,
  type GuideKind, type ItemKind, type Row, type Status,
} from '../src/guide/model.js'
import { guide as t } from '../src/data/guide.js'
import type { Query } from './_carlog.js'

type Reply = { status: number; body: unknown }
type Deps = {
  table: string
  /** שורה אחת ביומן של ספר הרכב. קריאה חוזרת עם אותו מזהה לא יוצרת רשומה נוספת. */
  addNote: (id: string, data: Data, by: string) => Promise<void>
  /** האם נשאר מקום לתמונות */
  room: () => Promise<boolean>
}
const PAGE = 400
const MAX_BODY = 40_000
const EVENTS = ['done', 'tight', 'photo', 'finish'] as const

export function createGuide(q: Query, { table: log, addNote, room }: Deps) {
  const table = `${log}_guide`
  const bad = (error: string = t.errors.bad, status = 400): Reply => ({ status, body: { error } })
  const wrong = (errors: { field: string; text: string }[], status = 400): Reply => ({ status, body: { error: errors[0].text, errors } })

  async function create() {
    await q(`create table if not exists ${table} (
      seq bigint generated always as identity primary key,
      item_id uuid not null,
      version int not null check (version > 0),
      kind text not null,
      asm uuid,
      status text not null,
      data jsonb not null,
      src jsonb not null default '{}',
      note text not null default '',
      by_name text not null,
      by_id text not null,
      at timestamptz not null default now(),
      unique (item_id, version)
    )`)
    await q(`create table if not exists ${table}_photos (
      id uuid primary key,
      jpeg bytea not null,
      by_name text not null,
      at timestamptz not null default now()
    )`)
    // המספר הקבוע: מי שתפס אותו ראשון. גם מסד הנתונים חוסם שני פריטים עם אותו מספר.
    await q(`create table if not exists ${table}_numbers (no text primary key, item_id uuid not null unique)`)
    for (const x of [table, `${table}_photos`, `${table}_numbers`]) {
      await q(`create or replace trigger ${table}_locked before update or delete or truncate on ${x}
        for each statement execute function ${log}_locked()`)
    }
  }

  const COLS = `seq, item_id as id, version, kind, asm, status, data, src, note, by_name as by, by_id as "byId", at`
  const rows = async (where = '', params: unknown[] = []) =>
    ((await q(`select ${COLS} from ${table} ${where}`, params)) as unknown as Row[]).map((r) => ({ ...r, seq: Number(r.seq), at: new Date(r.at).toISOString() }))
  const one = (id: string) => rows('where item_id = $1 order by version', [id])
  const all = () => rows('order by seq')

  /** מוסיף שורה. null: מישהו כבר שמר את אותה גרסה. */
  async function add(r: { id: string; version: number; kind: GuideKind; asm: string | null; status: Status; data: Data; src?: Data; note?: string }, actor: Actor): Promise<Row | null> {
    await q(
      `insert into ${table} (item_id, version, kind, asm, status, data, src, note, by_name, by_id) values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10) on conflict (item_id, version) do nothing`,
      [r.id, r.version, r.kind, r.asm, r.status, JSON.stringify(r.data), JSON.stringify(r.src ?? {}), r.note ?? '', actor.name, actor.id],
    )
    const [saved] = await rows('where item_id = $1 and version = $2', [r.id, r.version])
    const mine = saved.byId === actor.id && saved.kind === r.kind && saved.status === r.status && !changedFields(saved.data, r.data).length
    return mine ? saved : null
  }
  const done = (...list: Row[]): Reply => ({ status: 200, body: { rows: list } })
  const conflict = async (id: string): Promise<Reply> => ({ status: 409, body: { error: t.errors.conflict, rows: await one(id) } })

  async function read(p: { guide?: string; gphoto?: string; gphotos?: string }, mayRead: boolean): Promise<Reply> {
    if (!mayRead) return bad(t.errors.guest, 403)
    if (p.gphoto) {
      if (!UUID.test(p.gphoto)) return bad()
      const [r] = await q(`select encode(jpeg, 'base64') as jpeg from ${table}_photos where id = $1`, [p.gphoto])
      return r ? { status: 200, body: { jpeg: String(r.jpeg).replace(/\s/g, '') } } : bad(t.errors.noPhoto, 404)
    }
    if (p.gphotos) return { status: 200, body: { photos: await q(`select id, by_name as by, at from ${table}_photos order by at, id`) } }
    if (!/^\d{1,15}$/.test(p.guide ?? '')) return bad()
    const list = await rows(`where seq > $1 order by seq limit ${PAGE}`, [Number(p.guide)])
    return { status: 200, body: { rows: list, next: list.length === PAGE ? list[PAGE - 1].seq : null } }
  }

  const has = async (photos: string[]) =>
    !photos.length || (await q(`select id from ${table}_photos where id in (${photos.map((_, i) => `$${i + 1}`).join(', ')})`, photos)).length === photos.length

  const findAsm = async (id: string | null) => {
    const found = id ? await one(id) : []
    return found[0]?.kind === 'asm' ? itemOf(found) : null
  }

  async function save(b: Record<string, unknown>, actor: Actor): Promise<Reply> {
    const { id, base, kind } = b
    if (typeof id !== 'string' || !UUID.test(id) || !Number.isInteger(base) || !ITEMS.includes(kind as ItemKind) || !b.data || typeof b.data !== 'object') return bad()
    const k = kind as ItemKind
    const source = typeof b.source === 'string' ? b.source.trim() : ''
    const note = typeof b.note === 'string' ? b.note.trim() : ''
    if (source.length > 300 || note.length > 500) return bad(t.errors.long)
    const old = await one(id)
    const item = old.length ? itemOf(old) : null
    const last = old.at(-1)
    if (item && item.kind !== k) return bad()
    const asmId = k === 'asm' ? null : item ? item.asm : typeof b.asm === 'string' && UUID.test(b.asm) ? b.asm : null
    const asm = k === 'asm' ? null : await findAsm(asmId)
    if (k !== 'asm' && !asm) return bad(t.errors.noAsm)

    const next = normalize(k, b.data as Record<string, unknown>)
    const row = { id, version: (base as number) + 1, kind: k, asm: asmId, status: 'draft' as const, data: next, src: sources(last?.data ?? {}, last?.src ?? {}, next, source), note }
    if ((last?.version ?? 0) !== base) {
      // אותה שמירה נשלחה שוב כי התשובה הראשונה אבדה בדרך
      const again = old.find((r) => r.version === row.version)
      return again && again.byId === actor.id && !changedFields(again.data, next).length ? done(again) : conflict(id)
    }
    if (item?.approved?.data.cancelled) return bad(t.errors.gone)
    if (last && last.status !== 'returned' && !changedFields(last.data, next).length) return bad(t.errors.same)
    const errors = check(k, next)
    if (needSource(last?.data ?? {}, next).length && !source) errors.push({ field: 'source', text: t.errors.source })
    if (item?.approved?.data.no && next.no !== item.approved.data.no) errors.push({ field: 'no', text: t.errors.noFixed })
    if (next.cancelled && !item) errors.push({ field: 'cancelled', text: t.errors.bad })
    if (errors.length) return wrong(errors)
    const system = k === 'asm' ? next.system : shown(asm!).data.system
    const approver = mayApprove(actor, system)
    if ((last?.data.critical ?? '') !== (next.critical ?? '') && !approver) return wrong([{ field: 'critical', text: t.errors.critical }], 403)
    if (!(await has([...listOf(next.photos), ...(next.photo ? [next.photo] : [])]))) return bad(t.errors.photoFirst)
    const refs = [...pointsOf(next).map((p) => [p.part, 'part']), ...listOf(next.bolts).map((x) => [x, 'bolt']), ...(next.part ? [[next.part, 'part']] : [])]
    if (refs.length) {
      const near = itemsOf(await rows('where asm = $1 order by seq', [asmId]))
      if (refs.some(([ref, want]) => !near.some((i) => i.id === ref && i.kind === want))) return bad(t.errors.ref)
    }
    if (next.no) {
      const no = next.no.toUpperCase()
      const [holder] = await q(`select item_id from ${table}_numbers where no = $1`, [no])
      const pending = (await rows(`where upper(data->>'no') = $1 and item_id <> $2 order by seq`, [no, id])).length
        ? itemsOf(await all()).some((i) => i.id !== id && i.rows.at(-1)!.data.no?.toUpperCase() === no)
        : false
      if ((holder && holder.item_id !== id) || pending) return wrong([{ field: 'no', text: t.errors.noTaken }])
    }
    const saved = await add(row, actor)
    return saved ? done(saved) : conflict(id)
  }

  async function decide(b: Record<string, unknown>, actor: Actor): Promise<Reply> {
    if (typeof b.id !== 'string' || !UUID.test(b.id)) return bad()
    const found = await one(b.id)
    const last = found.at(-1)
    if (!last || !ITEMS.includes(last.kind as ItemKind)) return bad(t.errors.missing, 404)
    const item = itemOf(found)
    const note = typeof b.note === 'string' ? b.note.trim() : ''
    if (note.length > 500) return bad(t.errors.long)
    const asm = item.kind === 'asm' ? item : await findAsm(item.asm)
    if (!asm) return bad(t.errors.noAsm)
    // לחיצה שנייה על אותו כפתור
    if (last.version === (b.base as number) + 1 && last.byId === actor.id && last.status !== 'draft') return done(last)
    if (last.version !== b.base) return conflict(b.id)
    const row = { id: item.id, version: last.version + 1, kind: item.kind, asm: item.asm, data: last.data, src: last.src, note }
    if (b.act === 'return') {
      if (!item.pending || last.status === 'returned') return bad(t.errors.nothing)
      if (!mayApprove(actor, shown(asm).data.system)) return bad(t.errors.onlyLead, 403)
      if (!note) return wrong([{ field: 'note', text: t.errors.why }])
      const saved = await add({ ...row, status: 'returned' }, actor)
      return saved ? done(saved) : conflict(b.id)
    }
    const no = whyNotApprove(item, asm, actor)
    if (no) return bad(no, 403)
    if (!last.data.cancelled) {
      if (item.kind === 'bolt' && !last.data.critical) return wrong([{ field: 'critical', text: t.errors.decide }])
      if (item.kind !== 'asm' && !asm.approved) return bad(t.errors.asmFirst)
      // הוראה מאושרת לא יכולה להפנות לבורג או לחלק שעוד לא אושר
      const refs = [...listOf(last.data.bolts), ...pointsOf(last.data).map((p) => p.part), ...(last.data.part ? [last.data.part] : [])]
      if (refs.length) {
        const near = itemsOf(await rows('where asm = $1 order by seq', [item.asm]))
        const waiting = near.filter((i) => refs.includes(i.id) && !i.approved)
        if (waiting.length) return bad(`${t.errors.refFirst} ${[...new Set(waiting.map((i) => shown(i).data.title))].slice(0, 4).join(', ')}`)
      }
    }
    const final = !isDouble(asm) || !!firstApprover(item)
    if (final && last.data.no) {
      // תופסים את המספר לתמיד. גם אם הפריט יבוטל, הוא לא יחזור לשימוש.
      await q(`insert into ${table}_numbers (no, item_id) values ($1, $2) on conflict do nothing`, [last.data.no.toUpperCase(), item.id])
      const [holder] = await q(`select item_id from ${table}_numbers where no = $1`, [last.data.no.toUpperCase()])
      if (holder?.item_id !== item.id) return wrong([{ field: 'no', text: t.errors.noTaken }])
    }
    const saved = await add({ ...row, status: final ? 'approved' : 'half' }, actor)
    return saved ? done(saved) : conflict(b.id)
  }

  async function measure(b: Record<string, unknown>, actor: Actor): Promise<Reply> {
    if (typeof b.id !== 'string' || !UUID.test(b.id)) return bad()
    const old = await one(b.id)
    if (b.act === 'unmeasure') {
      const why = typeof b.note === 'string' ? b.note.trim().slice(0, 300) : ''
      const m = old.at(-1)
      if (m?.kind !== 'measure') return bad(t.errors.missing, 404)
      if (m.data.cancelled) return done(m)
      const asm = await findAsm(m.asm)
      if (old[0].byId !== actor.id && !mayApprove(actor, asm ? shown(asm).data.system : undefined)) return bad(t.errors.notMine, 403)
      if (!why) return wrong([{ field: 'note', text: t.errors.why }])
      const saved = await add({ id: m.id, version: m.version + 1, kind: 'measure', asm: m.asm, status: 'saved', data: { ...m.data, cancelled: why } }, actor)
      return saved ? done(saved) : conflict(m.id)
    }
    const text = (f: string) => (typeof b[f] === 'string' ? (b[f] as string).trim() : '')
    const d: Data = {}
    for (const f of ['dim', 'side', 'value', 'date', 'who', 'note']) if (text(f)) d[f] = text(f)
    if (old.length) {
      const same = old[0].kind === 'measure' && old[0].byId === actor.id && ['dim', 'side', 'value'].every((f) => (old[0].data[f] ?? '') === (d[f] ?? ''))
      return same ? done(old.at(-1)!) : bad()
    }
    const errors = checkMeasure(d)
    if (errors.length) return wrong(errors)
    const found = UUID.test(d.dim ?? '') ? await one(d.dim) : []
    if (found[0]?.kind !== 'dim') return bad(t.errors.missing, 404)
    const dim = itemOf(found)
    if (dim.approved?.data.cancelled) return bad(t.errors.gone)
    const asm = await findAsm(dim.asm)
    if (asm && shown(asm).data.sided === 'yes' && !d.side) return wrong([{ field: 'side', text: t.errors.side }])
    // הגבולות נשמרים בתוך המדידה, כדי ששינוי עתידי לא ישנה תוצאה ישנה
    const ref = dim.approved
    for (const f of ['nominal', 'lo', 'hi', 'unit']) if (ref?.data[f]) d[f] = ref.data[f]
    if (!d.unit && shown(dim).data.unit) d.unit = shown(dim).data.unit
    if (ref) d.ref = String(ref.version)
    d.result = judge(d.value, ref?.data ?? null)
    const saved = await add({ id: b.id, version: 1, kind: 'measure', asm: dim.asm, status: 'saved', data: d }, actor)
    return saved ? done(saved) : conflict(b.id)
  }

  async function start(b: Record<string, unknown>, actor: Actor): Promise<Reply> {
    if (typeof b.id !== 'string' || !UUID.test(b.id) || (b.mode !== 'on' && b.mode !== 'off')) return bad()
    const old = await one(b.id)
    if (old.length) return old[0].kind === 'run' && old[0].byId === actor.id ? done(old[0]) : bad()
    const asm = await findAsm(typeof b.asm === 'string' && UUID.test(b.asm) ? b.asm : null)
    if (!asm?.approved || asm.approved.data.cancelled) return bad(t.errors.asmFirst)
    const sided = asm.approved.data.sided === 'yes'
    if (sided && b.side !== 'R' && b.side !== 'L') return wrong([{ field: 'side', text: t.errors.side }])
    const plan = planOf(itemsOf(await rows('where asm = $1 order by seq', [asm.id])), asm.id, b.mode)
    if (!plan.length) return bad(t.errors.noSteps)
    const data: Data = { mode: b.mode, no: asm.approved.data.no, title: asm.approved.data.title, snap: snapText(plan), ...(sided && { side: b.side as string }) }
    const saved = await add({ id: b.id, version: 1, kind: 'run', asm: asm.id, status: 'saved', data }, actor)
    return saved ? done(saved) : conflict(b.id)
  }

  async function event(b: Record<string, unknown>, actor: Actor): Promise<Reply> {
    const type = EVENTS.find((e) => e === b.type)
    if (typeof b.id !== 'string' || !UUID.test(b.id) || typeof b.run !== 'string' || !UUID.test(b.run) || !type) return bad()
    const old = await one(b.id)
    // שליחה חוזרת אחרי ניתוק
    if (old.length) return old[0].kind === 'event' && old[0].byId === actor.id && old[0].data.run === b.run ? done(old[0]) : bad()
    const [run] = await one(b.run)
    if (run?.kind !== 'run') return bad(t.errors.missing, 404)
    const mine = await rows(`where (kind = 'event' and data->>'run' = $1) or asm = $2 order by seq`, [run.id, run.asm])
    const view = runView(run, mine)
    if (view.finished) return type === 'finish' ? done(view.finished) : bad(t.errors.finished, 409)
    const said = typeof b.said === 'string' && Number.isFinite(Date.parse(b.said)) ? new Date(b.said).toISOString() : ''
    const data: Data = { run: run.id, type, ...(said && { said }) }
    const snap = snapOf(run.data)
    if (type === 'done' || type === 'photo') {
      if (!view.steps.some((s) => s.id === b.step)) return bad()
      data.step = b.step as string
    }
    if (type === 'photo') {
      if (typeof b.photo !== 'string' || !UUID.test(b.photo) || !(await has([b.photo]))) return bad(t.errors.photoFirst)
      data.photo = b.photo
    }
    if (type === 'tight') {
      const bolt = typeof b.bolt === 'string' && snap.has(b.bolt) ? view.bolts.get(b.bolt) : undefined
      if (!bolt || bolt.data.critical !== 'yes') return bad()
      if (!bolt.data.torque) return bad(t.errors.noTorque, 403)
      Object.assign(data, { bolt: bolt.id, torque: bolt.data.torque })
    }
    if (b.off === 'yes' && (type === 'done' || type === 'tight')) data.off = 'yes'
    if (type === 'finish') {
      // קודם היומן: המזהה הוא של העבודה עצמה, ולכן גם שני טלפונים יחד יוצרים רשומה אחת
      await addNote(run.id, { title: t.logTitle(run.data, runSummary(view)), guide: refOf(run.data.no, run.data.side) }, actor.name)
    }
    const saved = await add({ id: b.id, version: 1, kind: 'event', asm: run.asm, status: 'saved', data }, actor)
    return saved ? done(saved) : conflict(b.id)
  }

  async function photo(b: Record<string, unknown>, actor: Actor): Promise<Reply> {
    const jpeg = typeof b.jpeg === 'string' ? b.jpeg : ''
    const valid = jpeg.startsWith('/9j/') && jpeg.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(jpeg)
    if (typeof b.id !== 'string' || !UUID.test(b.id) || !valid) return bad(t.errors.badPhoto)
    if (jpeg.length * 0.75 > MAX_PHOTO_BYTES + 3) return bad(t.errors.bigPhoto, 413)
    if (!(await room())) return bad(t.errors.full, 507)
    await q(`insert into ${table}_photos (id, jpeg, by_name) values ($1, decode($2, 'base64'), $3) on conflict (id) do nothing`, [b.id, jpeg, actor.name])
    return { status: 200, body: {} }
  }

  async function write(raw: unknown, actor: Actor | null): Promise<Reply> {
    if (!actor || actor.role === 'guest') return bad(t.errors.guest, 403)
    if (!raw || typeof raw !== 'object') return bad()
    const b = raw as Record<string, unknown>
    if (b.act === 'photo') return photo(b, actor)
    if (JSON.stringify(b).length > MAX_BODY) return bad(t.errors.long)
    if (b.act === 'save') return save(b, actor)
    if (b.act === 'approve' || b.act === 'return') return decide(b, actor)
    if (b.act === 'measure' || b.act === 'unmeasure') return measure(b, actor)
    if (b.act === 'start') return start(b, actor)
    if (b.act === 'event') return event(b, actor)
    return bad()
  }

  return { create, read, write, all }
}
