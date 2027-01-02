// קובץ האקסל של ספר הרכב. אותו קוד רץ בדף (עם התמונות) ובשרת (לגיבוי השבועי, שבו התמונות נשמרות כקבצים).
import ExcelJS from 'exceljs'
import { carLog as t } from '../data/carLog.js'
import { carLogExcel as x } from '../data/carLogExcel.js'
import { CARD, CARD_ID, carState, changedFields, core, odometer, partsOf, photosOf, sparesOf, tripKm, type CardGroup, type Data, type Entry, type Kind, type LogRow, type PhotoRow } from './model.js'
import { guide as gt } from '../data/guide.js'
import { ITEMS, itemsOf, measuresOf, runSummary, runView, shown, type Row as GuideRow } from '../guide/model.js'
import { faceOf, labelOf, names, partTag, showValue, slotName, usedText } from './text.js'

export type Jpeg = { base64: string; width: number; height: number }
type Cell = string | number | Date | null | undefined

/** המצב הנוכחי של כל רשומה, מתוך כל הגרסאות */
export function entriesOf(rows: LogRow[]): Entry[] {
  const first = new Map<string, LogRow>()
  const last = new Map<string, LogRow>()
  for (const r of rows) {
    if (r.version === 1) first.set(r.id, r)
    if (r.version >= (last.get(r.id)?.version ?? 0)) last.set(r.id, r)
  }
  return [...last.values()].map(({ seq: _, ...r }) => {
    const f = first.get(r.id) ?? r
    return { ...r, createdBy: f.by, createdAt: f.at }
  })
}

/** אקסל לא מכיר אזורי זמן, ולכן נכתבת השעה כפי שהיא בישראל */
function local(iso: string): Date {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(iso))
      .map((y) => [y.type, Number(y.value)]),
  )
  return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second))
}
const day = (d: string | undefined) => (d ? new Date(`${d}T00:00:00Z`) : null)
const num = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v))

export function buildCarLog(rows: LogRow[], photos: PhotoRow[], opts: { now: string; test?: boolean; jpegs?: Map<string, Jpeg>; /** רק למי שנכנס עם קוד אישי ולגיבוי */ guide?: GuideRow[] }) {
  const entries = entriesOf(rows)
  const wb = new ExcelJS.Workbook()
  const missing = t.card.missing
  const show = (e: { kind: Kind; data: Data }, f: string) => (e.data[f] ? showValue(entries, e.kind, f, e.data[f]) : null)
  const byNew = (a: Entry, b: Entry) => b.createdAt.localeCompare(a.createdAt)
  const of = (kind: Kind) => entries.filter((e) => e.kind === kind).sort(byNew)

  function table(name: string, cols: [string, number][], lines: Cell[][], red?: (i: number) => boolean) {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] })
    ws.columns = cols.map(([, width]) => ({ width }))
    const style = (c: ExcelJS.Cell, v: Cell) => {
      c.value = v ?? null
      c.alignment = { vertical: 'top', horizontal: 'right', wrapText: true, readingOrder: 'rtl' }
      if (v instanceof Date) c.numFmt = v.getTime() % 864e5 ? 'dd.mm.yyyy hh:mm' : 'dd.mm.yyyy'
      if (v === missing) c.font = { color: { argb: 'FF9A5B00' } }
    }
    cols.forEach(([label], i) => {
      const c = ws.getCell(1, i + 1)
      style(c, label)
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF141A17' } }
    })
    lines.forEach((line, i) =>
      line.forEach((v, j) => {
        const c = ws.getCell(i + 2, j + 1)
        style(c, v)
        if (red?.(i)) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBD9D9' } }
      }),
    )
    if (lines.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: lines.length + 1, column: cols.length } }
    else style(ws.getCell(2, 1), x.empty)
    return ws
  }

  const h = x.cols
  /** מי ומתי: בסוף כל גיליון */
  const signCols: [string, number][] = [[h.by, 18], [h.at, 17], [h.lastBy, 18], [h.lastAt, 17], [h.cancelled, 24], [h.photos, 9]]
  const sign = (e: Entry): Cell[] => [e.createdBy, local(e.createdAt), e.version > 1 ? e.by : null, e.version > 1 ? local(e.at) : null, e.data.cancelled, photosOf(e.data).length || null]

  // סיכום
  const { trips, total, before } = odometer(entries)
  const { state, active } = carState(entries)
  const spares = sparesOf(entries)
  const parts = partsOf(entries)
  table(x.sheets.summary, [[t.title, 34], [t.car, 60]], [
    ...(opts.test ? [[t.testBanner, null]] : []),
    [x.made, local(opts.now)],
    [x.state, t.state[state].label],
    [t.activeTitle, active.length],
    [`${t.card.total} (${t.card.km})`, total],
    [x.kmBefore, num(before) ?? missing],
    [x.trips, trips.length],
    [x.installed, parts.filter((p) => p.on).length],
    [x.low, spares.filter((s) => s.low).length],
    [x.versions, rows.length],
    [x.privacy, t.files.private],
  ])

  const faults = of('fault')
  table(
    x.sheets.faults,
    [[h.title, 40], [h.severity, 11], [h.status, 13], [h.limit, 28], [h.dept, 11], [h.details, 36], [h.owner, 16], [h.waitFor, 22], [h.cause, 30], [h.fix, 30], [h.verified, 30], [h.used, 26], [h.approvedBy, 16], ...signCols],
    faults.map((e) => [...['title', 'severity', 'status', 'limit', 'dept', 'details', 'owner', 'waitFor', 'cause', 'fix', 'verified', 'used', 'approvedBy'].map((f) => show(e, f)), ...sign(e)]),
    (i) => active.includes(faults[i]) && faults[i].data.severity === 'S1',
  )

  table(
    x.sheets.trips,
    [[h.title, 40], [h.date, 17], [h.km, 10], [h.measured, 14], [h.minutes, 10], [h.drivers, 22], [h.purpose, 13], [h.parts, 40], [h.socStart, 11], [h.socEnd, 11], [h.odoStart, 12], [h.odoEnd, 12], [h.laps, 9], [h.lapKm, 11], [h.weather, 20], [h.details, 36], ...signCols],
    of('trip').map((e) => {
      const d = e.data
      return [d.title, day(d.date) ?? local(e.createdAt), tripKm(d), show(e, 'by'), num(d.minutes), d.drivers, show(e, 'purpose'), names(entries, d.parts), num(d.socStart), num(d.socEnd), num(d.odoStart), num(d.odoEnd), num(d.laps), num(d.lapKm), d.weather, d.details, ...sign(e)]
    }),
  )

  table(
    x.sheets.changes,
    [[h.kind, 15], [h.title, 40], [h.date, 17], [h.dept, 11], [h.out, 28], [h.in, 28], [h.part, 24], [h.version, 16], [h.why, 34], [h.before, 24], [h.after, 24], [h.used, 26], [h.revert, 30], ...signCols],
    of('change').map((e) => {
      const d = e.data
      const wheels = Object.entries(t.wheels).filter(([w]) => d[w]).map(([w, label]) => `${label}: ${names(entries, d[w])}`)
      return [faceOf('change', d).label, d.title, day(d.date) ?? local(e.createdAt), show(e, 'dept'), names(entries, d.partOut), wheels.join(', ') || names(entries, d.partIn), names(entries, d.part), d.ver, d.why, d.before, d.after, usedText(entries, d), d.revert, ...sign(e)]
    }),
  )

  const idle = entries.filter((e) => e.kind === 'part' && e.data.cancelled)
  table(
    x.sheets.parts,
    [[h.slot, 20], [h.title, 26], [h.version, 20], [h.status, 12], [h.wheel, 13], [`${t.card.km}`, 10], [x.trips, 9], [h.hours, 11], [h.kmBefore, 13], [h.since, 17], [h.serial, 18], [h.details, 36], ...signCols],
    [
      ...parts.map((p): Cell[] => [
        t.slots[p.e.data.slot], p.e.data.title, p.version, partTag(p).text, p.on && p.pos ? t.wheels[p.pos] : null, p.km, p.trips, p.minutes ? Math.round(p.minutes / 6) / 10 : null, num(p.e.data.kmBefore) ?? missing,
        p.since ? (day(p.since.data.date) ?? local(p.since.createdAt)) : null, p.e.data.serial, p.e.data.details, ...sign(p.e),
      ]),
      ...idle.map((e): Cell[] => [t.slots[e.data.slot], e.data.title, e.data.version, t.ui.cancelled, null, null, null, null, null, null, e.data.serial, e.data.details, ...sign(e)]),
    ],
  )
  table(
    x.sheets.partLog,
    [[h.title, 26], [h.slot, 18], [h.happened, 16], [h.date, 17], [h.version, 18], [h.change, 40], [h.by, 18]],
    parts.flatMap((p) =>
      p.log.map(({ c, what }): Cell[] => [
        p.e.data.title, slotName({ ...p, on: false }), what === 'in' ? t.parts.installed : what === 'out' ? t.parts.uninstalled : t.parts.improved,
        day(c.data.date) ?? local(c.createdAt), what === 'improve' ? c.data.ver : null, c.data.title, c.createdBy,
      ]),
    ),
  )

  const offSpares = entries.filter((e) => e.kind === 'spare' && e.data.cancelled)
  table(
    x.sheets.spares,
    [[h.title, 30], [h.sku, 22], [h.dept, 11], [h.stock, 12], [h.min, 12], [h.need, 14], [h.usedTotal, 14], [h.place, 20], [h.supplier, 20], [h.link, 34], [h.details, 34], ...signCols],
    [
      ...spares.map((s): Cell[] => [
        s.e.data.title, s.e.data.sku, show(s.e, 'dept'), s.qty ?? missing, s.min ?? missing, s.low ? Math.round((s.min! - s.qty!) * 1000) / 1000 : null, s.used || null,
        s.e.data.place, s.e.data.supplier, s.e.data.link, s.e.data.details, ...sign(s.e),
      ]),
      ...offSpares.map((e): Cell[] => [e.data.title, e.data.sku, show(e, 'dept'), null, null, null, null, e.data.place, e.data.supplier, e.data.link, e.data.details, ...sign(e)]),
    ],
    (i) => !!spares[i]?.low,
  )

  // פרטי הרכב: ליד כל פרט, מי עדכן אותו ומתי
  const versions = rows.filter((r) => r.id === CARD_ID).sort((a, b) => b.version - a.version)
  const card = versions[0]?.data ?? {}
  table(
    x.sheets.card,
    [[h.group, 14], [h.field, 30], [h.value, 40], [h.lastBy, 18], [h.lastAt, 17]],
    (Object.keys(CARD) as CardGroup[]).flatMap((g) =>
      t.cardGroups[g].fields.map((f): Cell[] => {
        const v = card[f.id] ? versions.find((r, i) => (versions[i + 1]?.data[f.id] ?? '') !== (r.data[f.id] ?? '')) : undefined
        return [t.cardGroups[g].label, f.label, card[f.id] ?? missing, v?.by, v && local(v.at)]
      }),
    ),
  )
  table(x.sheets.notes, [[h.title, 70], ...signCols], of('note').map((e) => [e.data.title, ...sign(e)]))

  table(
    x.sheets.tasks,
    [[h.title, 40], [h.owner, 18], [h.dept, 11], [h.status, 15], [h.due, 12], [h.needs, 34], [h.fault, 34], [h.details, 36], ...signCols],
    of('task').map((e) => [e.data.title, e.data.toName, show(e, 'dept'), show(e, 'progress'), day(e.data.due), e.data.needs, show(e, 'fault'), e.data.details, ...sign(e)]),
  )

  // כל הגרסאות: כל מה שאי פעם נשמר, שורה לכל שדה שהשתנה
  const at = new Map(rows.map((r) => [`${r.id}.${r.version}`, r]))
  const title = (id: string, d: Data) => (id === CARD_ID ? t.card.title : (d.title ?? ''))
  table(
    x.sheets.history,
    [[h.at, 17], [h.by, 18], [h.kind, 15], [h.title, 36], [h.n, 8], [h.field, 28], [h.from, 36], [h.to, 44]],
    [...rows]
      .sort((a, b) => b.seq - a.seq)
      .flatMap((r) => {
        const prev = at.get(`${r.id}.${r.version - 1}`)
        const lead: Cell[] = [local(r.at), r.by, faceOf(r.kind, r.data).label, title(r.id, r.data), r.version]
        const old = core(prev?.data ?? {})
        const lines = changedFields(old, core(r.data)).filter((f) => f !== 'to').map((f): Cell[] => {
          const label = f === 'qty' ? x.counted : f === 'what' ? h.kind : labelOf(r.kind, f)
          const text = (d: Data) => (d[f] ? (f === 'what' ? faceOf(r.kind, d).label : showValue(entries, r.kind, f, d[f])) : null)
          return [...lead, label, prev ? text(old) : null, text(r.data)]
        })
        if (r.data.update) lines.unshift([...lead, x.update, null, r.data.update])
        return lines.length ? lines : [[...lead, x.noChange, null, null]]
      }),
  )

  if (opts.guide) {
    const all = opts.guide
    const items = itemsOf(all)
    const g = gt.excel
    const c = g.cols
    const nameOf = (id: string | null | undefined) => {
      const i = items.find((y) => y.id === id)
      return i ? [shown(i).data.no, shown(i).data.title].filter(Boolean).join(' ') : null
    }
    const text = (kind: GuideRow['kind'], f: string, v: string | undefined): Cell => {
      if (!v) return null
      if (f === 'part' || f === 'bolts') return v.split(',').map(nameOf).join(', ')
      if (f === 'photo' || f === 'photos') return v.split(',').map((p) => `${p}.jpg`).join(', ')
      if (f === 'points') return v.split(',').length
      const def = gt.fields[kind as 'part']?.find((y) => y.id === f)
      return def?.options?.find((o) => o.id === v)?.label ?? (def?.type === 'number' ? num(v) : v)
    }
    const sorted = [...items].sort((a, b) => (nameOf(a.asm ?? a.id) ?? '').localeCompare(nameOf(b.asm ?? b.id) ?? '') || ITEMS.indexOf(a.kind) - ITEMS.indexOf(b.kind))
    table(
      g.sheets.items,
      [[c.asm, 26], [c.kind, 10], [c.name, 30], [c.field, 18], [c.value, 28], [c.source, 34], [c.offered, 28], [c.status, 22], [c.by, 18], [c.at, 17]],
      sorted.filter((i) => !i.approved?.data.cancelled).flatMap((i) =>
        gt.fields[i.kind].filter((f) => f.show || shown(i).data[f.id] || i.pending?.data[f.id]).map((f): Cell[] => {
          const [a, p] = [i.approved, i.pending]
          const offered = p && (p.data[f.id] ?? '') !== (a?.data[f.id] ?? '') ? text(i.kind, f.id, p.data[f.id]) : null
          const from = a ?? p!
          return [nameOf(i.asm ?? i.id), gt.kinds[i.kind].one, shown(i).data.title, f.label, text(i.kind, f.id, a?.data[f.id]) ?? gt.missing, (a?.data[f.id] ? a.src[f.id] : p?.src[f.id]) || null, offered, a ? gt.ui.approved : gt.ui.draft, from.by, local(from.at)]
        }),
      ),
    )
    table(
      g.sheets.measures,
      [[c.asm, 26], [c.name, 30], [c.side, 9], [c.measured, 12], [c.unit, 9], [c.nominal, 11], [c.lo, 12], [c.hi, 12], [c.result, 24], [c.who, 18], [c.at, 17], [c.by, 18], [c.note, 34]],
      measuresOf(all).map((r) => [nameOf(r.asm), nameOf(r.data.dim), gt.sides[r.data.side], num(r.data.value), r.data.unit, num(r.data.nominal), num(r.data.lo), num(r.data.hi), gt.measure.results[r.data.result as 'in'], r.data.who ?? r.by, day(r.data.date) ?? local(r.at), r.by, r.data.note]),
    )
    table(
      g.sheets.runs,
      [[c.asm, 26], [c.kind, 11], [c.side, 9], [c.by, 18], [c.at, 17], [c.summary, 70]],
      all.filter((r) => r.kind === 'run').reverse().map((r) => {
        const v = runView(r, all)
        return [nameOf(r.asm), gt.modes[r.data.mode], gt.sides[r.data.side], r.by, local(r.at), v.finished ? gt.logTitle(r.data, runSummary(v)) : gt.work.open]
      }),
    )
    table(
      g.sheets.log,
      [[c.at, 17], [c.by, 18], [c.status, 18], [c.asm, 26], [c.kind, 10], [c.name, 30], [c.n, 8], [c.field, 18], [c.value, 34], [c.source, 34], [c.note, 34]],
      [...all].reverse().filter((r) => (ITEMS as readonly string[]).includes(r.kind)).flatMap((r) => {
        const prev = all.find((y) => y.id === r.id && y.version === r.version - 1)?.data ?? {}
        const lead: Cell[] = [local(r.at), r.by, gt.ui.by[r.status], nameOf(r.asm ?? r.id), gt.kinds[r.kind as 'part'].one, r.data.title, r.version]
        const lines = changedFields(prev, r.data).map((f): Cell[] => [...lead, gt.fields[r.kind as 'part'].find((y) => y.id === f)?.label ?? t.ui.cancelReason, text(r.kind, f, r.data[f]), r.src[f] || null, r.note || null])
        return lines.length ? lines : [[...lead, null, null, null, r.note || null]]
      }),
    )
  }

  const owner = (p: PhotoRow) => entries.find((e) => e.id === p.entry)
  const list = [...photos].sort((a, b) => b.at.localeCompare(a.at))
  const ws = table(
    x.sheets.photos,
    [[h.kind, 15], [h.title, 36], [h.by, 18], [h.at, 17], [h.file, 42], [h.picture, 44]],
    list.map((p) => {
      const e = owner(p)
      return [e && faceOf(e.kind, e.data).label, e?.data.title ?? x.orphan, p.by, local(p.at), `${p.id}.jpg`, !opts.jpegs ? x.inFolder : opts.jpegs.has(p.id) ? null : x.lost]
    }),
  )
  list.forEach((p, i) => {
    const j = opts.jpegs?.get(p.id)
    if (!j) return
    const k = Math.min(300 / j.width, 225 / j.height)
    ws.getRow(i + 2).height = (j.height * k * 72) / 96 + 6
    ws.addImage(wb.addImage({ base64: j.base64, extension: 'jpeg' }), { tl: { col: 5, row: i + 1 }, ext: { width: j.width * k, height: j.height * k } })
  })
  return wb
}
