// קובץ האקסל של המחשבון: נוסחאות חיות, ולא רק תוצאות.
// כל נוסחה נשמרת יחד עם הערך שלה (v), כדי שהקובץ יציג מספרים גם בתצוגה מוגנת ובטלפון.
// האימות מול המנוע: tests/excel.test.ts, ומול אקסל עצמו: scripts/check-excel.ps1.
import ExcelJS from 'exceljs'
import { orna25Excel as t } from '../data/orna25Excel'
import { createEngine, type Plan } from './engine.js'
import { diffValues, lapsOf, model, officialValues, paramById, params, speedProfile, type Param } from './data'
import { isOn, type Value, type Values } from './model.js'

type Cell = string | number | null | { f: string; v: string | number }
type Style = 'head' | 'input' | 'title' | 'note' | 'total' | undefined

const FILL = { head: 'FF141A17', input: 'FFFFF4D6', total: 'FFE9F8F0' }
const S = t.sheets
const at = (sheet: string, cell: string) => `'${sheet}'!${cell}`
/** עיגול למטה שלא נופל כשהחלוקה יוצאת 212.9999999. אותו תיקון בנוסחאות: INT(...+EPS). */
const EPS = '0.000000001'
const down = (x: number) => Math.floor(x + 1e-9)
const num = (v: Values, id: string) => v[id] as number

function sheet(wb: ExcelJS.Workbook, name: string, widths: number[], frozen = 0) {
  const ws = wb.addWorksheet(name, { views: [frozen ? { rightToLeft: true, state: 'frozen', ySplit: frozen } : { rightToLeft: true }] })
  ws.columns = widths.map((width) => ({ width }))
  const put = (row: number, col: number, x: Cell, style?: Style, fmt?: string) => {
    const c = ws.getCell(row, col)
    c.value = x !== null && typeof x === 'object' ? { formula: x.f, result: x.v } : x
    c.alignment = { vertical: 'top', horizontal: 'right', wrapText: style === 'head', readingOrder: 'rtl' }
    if (fmt) c.numFmt = fmt
    if (style === 'title') c.font = { bold: true, size: 14 }
    if (style === 'note') c.font = { color: { argb: 'FF3D4A43' } }
    if (style === 'head') c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    if (style === 'total') c.font = { bold: true }
    if (style === 'head' || style === 'input' || style === 'total') {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[style] } }
    }
    return c
  }
  const row = (r: number, cells: Cell[], style?: Style, fmt?: string) => cells.forEach((x, i) => put(r, i + 1, x, style, fmt))
  /** טקסט ארוך על פני כמה עמודות */
  const text = (r: number, s: string, cols: number, lines = 1, style: Style = 'note') => {
    put(r, 1, s, style).alignment = { wrapText: true, vertical: 'top', horizontal: 'right', readingOrder: 'rtl' }
    ws.mergeCells(r, 1, r, cols)
    ws.getRow(r).height = 16 * lines
  }
  return { ws, put, row, text }
}

const valueText = (p: Param, v: Value): string | number => {
  if (v === null) return t.changes.unused
  if (Array.isArray(v)) return t.changes.list
  return p.kind === 'toggle' ? (v ? t.changes.on : t.changes.off) : v
}

export function buildWorkbook(v: Values, today: string) {
  const r = model.compute(v, false)
  if (!r.team._graph_data || !r.final._graph_data) return null
  const wb = new ExcelJS.Workbook()
  wb.calcProperties.fullCalcOnLoad = true

  const summary = sheet(wb, S.summary, [46, 18, 60])
  addChanges(wb, v)
  addInputs(wb, v)
  const inputs = addEngine(wb, v)
  const clock = addCurve(wb, v)
  const team = addPlan(wb, S.team, 'B', v, inputs.team, r.team._graph_data, clock)
  // תמיד יש גיליון עם התוספות, גם כשהן כבויות, כדי שאפשר יהיה להדליק אותן גם באקסל
  const last = addPlan(wb, S.final, 'E', v, inputs.final, r.final._graph_data, clock)
  addLaps(wb, last)
  addPhysics(wb, v)
  addSolar(wb, v)

  // סיכום
  const s = t.summary
  const official = lapsOf(officialValues)
  summary.put(1, 1, s.title, 'title')
  summary.row(2, [s.made, today])
  summary.put(4, 1, s.result, 'title')
  summary.row(5, [s.team, { f: at(S.team, team.cells.laps), v: team.laps }], 'total')
  summary.row(6, [s.final, { f: at(S.final, last.cells.laps), v: last.laps }], 'total')
  summary.row(7, [s.official, official])
  summary.row(8, [s.diff, { f: 'B6-B7', v: last.laps - official }], undefined, '+0;-0;0')
  summary.row(9, [s.km, { f: 'B6*lap_km', v: last.laps * num(v, 'lap_km') }], undefined, '#,##0.0')
  summary.row(10, [s.pit, { f: at(S.final, last.cells.pit), v: last.pit }], undefined, '0')
  summary.row(11, [s.stops, r.final._graph_data.stops.length])
  summary.put(13, 1, s.check, 'title')
  summary.row(14, [s.siteTeam, r.teamLaps, { f: `IF(B5=B14,"${s.ok}","${s.bad}")`, v: team.laps === r.teamLaps ? s.ok : s.bad }])
  summary.row(15, [s.siteFinal, r.laps, { f: `IF(B6=B15,"${s.ok}","${s.bad}")`, v: last.laps === r.laps ? s.ok : s.bad }])
  summary.put(17, 1, s.limitTitle, 'title')
  summary.text(18, s.limit, 3, 3)
  summary.put(20, 1, s.guideTitle, 'title')
  summary.text(21, t.colors, 3)
  s.guide.forEach((x, i) => summary.text(22 + i, x, 3))
  return wb
}

/* ===== מה שונה ===== */
function addChanges(wb: ExcelJS.Workbook, v: Values) {
  const c = t.changes
  const { put, row, text } = sheet(wb, S.changes, [34, 14, 18, 18, 12, 18, 60], 1)
  row(1, c.cols, 'head')
  const diff = diffValues(v)
  const ids = Object.keys(diff)
  if (!ids.length) return text(2, c.none, 7)
  ids.forEach((id, i) => {
    const p = paramById[id]
    const x = diff[id]
    const n = i + 2
    const alone = lapsOf(model.enableFor({ ...officialValues, [id]: x }, [id])) - lapsOf(model.enableFor(officialValues, [id]))
    row(n, [p.label, p.unit, valueText(p, p.value), valueText(p, x)])
    if (typeof x === 'number' && typeof p.value === 'number' && p.kind !== 'toggle') put(n, 5, { f: `D${n}-C${n}`, v: x - p.value })
    put(n, 6, alone, undefined, '+0;-0;0')
    put(n, 7, p.source)
  })
  const n = ids.length + 2
  row(n, [c.total, '', '', '', '', lapsOf(v) - lapsOf(officialValues)], 'total', '+0;-0;0')
  text(n + 2, c.note, 7, 2)
}

/* ===== קלטים: לכל פרמטר תא עם שם, והנוסחאות משתמשות בשמות ===== */
function addInputs(wb: ExcelJS.Workbook, v: Values) {
  const c = t.inputs
  const { put, row, text } = sheet(wb, S.inputs, [34, 13, 14, 13, 9, 13, 44, 60, 20, 26], 1)
  row(1, c.cols, 'head')
  const list = params.filter((p) => !Array.isArray(p.value) && (p.input || p.id === 'gravity' || p.id === 'tire_diameter_m'))
  list.forEach((p, i) => {
    const n = i + 2
    const now = v[p.id] as number | null
    const same = now === p.value
    put(n, 1, p.label)
    put(n, 2, now, p.locked ? undefined : 'input')
    put(n, 3, p.kind === 'toggle' ? c.toggle : p.unit)
    put(n, 4, p.value as number | null)
    // השוואה כטקסט, כדי שתא ריק ואפס לא ייחשבו זהים
    put(n, 5, { f: `IF(B${n}&""=D${n}&"","","${c.changed}")`, v: same ? '' : c.changed })
    ;[p.status, p.source, p.note, p.id, p.code ?? ''].forEach((x, k) => put(n, 6 + k, x))
    wb.definedNames.add(`'${S.inputs}'!$B$${n}`, p.id)
  })
  text(list.length + 3, c.note, 8)
  text(list.length + 4, t.colors, 8)
  text(list.length + 5, c.pace, 8)
}

/* ===== קלט למנוע: מה כל תוספת משנה ===== */
type EngineIn = { time: number; lap: number; wh: number; extra: number; swap: number }

function addEngine(wb: ExcelJS.Workbook, v: Values) {
  const e = t.engine
  const { put, row, text } = sheet(wb, S.engine, [36, 16, 16, 16, 16, 70], 1)
  row(1, e.cols, 'head')
  const phys = isOn(v, 'physics')
  const avail = isOn(v, 'avail')
  const solar = isOn(v, 'solar')
  const base = model.teamInputs(v)
  const team: EngineIn = { time: base.time_left_min, lap: base.lap_time_s, wh: base.wh, extra: 0, swap: base.driver_change_min }
  const wh1 = team.wh + (phys ? model.physics(v).delta : 0)
  const wh3 = wh1 - (solar ? model.solar(v).whPerLap : 0)
  const time2 = team.time - (avail ? num(v, 't_downtime_budget') : 0)
  const extra2 = avail ? num(v, 't_pit_lane') + num(v, 't_charge_setup') : 0
  const swap2 = avail && v.t_driver_change !== null ? num(v, 't_driver_change') : team.swap

  const keep = (n: number, col: string, x: number) => ({ f: `${col}${n}`, v: x })
  const line = (n: number, name: string[], cells: Cell[]) => {
    put(n, 1, name[0])
    cells.forEach((x, i) => put(n, i + 2, x, i === 3 ? 'total' : undefined, '0.00'))
    put(n, 6, name[1], 'note')
  }
  line(2, e.rows.time, [
    { f: 'race_hours*60-start_elapsed_min', v: team.time },
    keep(2, 'B', team.time),
    { f: 'C2-IF(mod_avail=1,t_downtime_budget,0)', v: time2 },
    keep(2, 'D', time2),
  ])
  line(3, e.rows.lap, [{ f: 'lap_time_s', v: team.lap }, keep(3, 'B', team.lap), keep(3, 'C', team.lap), keep(3, 'D', team.lap)])
  line(4, e.rows.wh, [
    { f: 'lap_energy_wh', v: team.wh },
    { f: `B4+IF(mod_physics=1,${at(S.physics, PHYS_DELTA)},0)`, v: wh1 },
    keep(4, 'C', wh1),
    { f: `D4-IF(mod_solar=1,${at(S.solar, SOLAR_LAP)},0)`, v: wh3 },
  ])
  line(5, e.rows.extra, [0, keep(5, 'B', 0), { f: 'IF(mod_avail=1,t_pit_lane+t_charge_setup,0)', v: extra2 }, keep(5, 'D', extra2)])
  line(6, e.rows.swap, [
    { f: 'driver_swap_min', v: team.swap },
    keep(6, 'B', team.swap),
    { f: 'IF(AND(mod_avail=1,NOT(ISBLANK(t_driver_change))),t_driver_change,C6)', v: swap2 },
    keep(6, 'D', swap2),
  ])
  text(8, e.note, 6)
  return { team, final: { time: time2, lap: team.lap, wh: wh3, extra: extra2, swap: swap2 } }
}

/* ===== עקום הטעינה והשעון ===== */
type Clock = { min: number[]; engine: ReturnType<typeof createEngine> }
const CLK = `'${S.curve}'!$G$3:$G$1003`

function addCurve(wb: ExcelJS.Workbook, v: Values): Clock {
  const c = t.curve
  const { put, row, text, ws } = sheet(wb, S.curve, [12, 13, 12, 4, 12, 16, 14], 2)
  const curve = v.charge_curve_kw as number[]
  const engine = createEngine(model.config(v, model.teamInputs(v)))
  put(1, 1, c.title, 'title')
  put(1, 5, c.clock, 'title')
  row(2, [c.soc, c.kw, c.range], 'head')
  c.clockCols.forEach((x, i) => put(2, 5 + i, x, 'head'))
  const [lo, hi] = paramById.charge_curve_kw.measuredPct!
  curve.forEach((kw, i) => {
    const soc = (i + 1) * 5
    put(3 + i, 1, soc)
    put(3 + i, 2, kw)
    put(3 + i, 3, soc >= lo && soc <= hi ? c.measured : c.estimated)
  })
  const kw = '$B$3:$B$22'
  const cap = num(v, 'battery_full_wh')
  const min = [0]
  put(3, 5, 0)
  put(3, 6, null)
  put(3, 7, 0)
  for (let i = 1; i <= 1000; i++) {
    const n = 3 + i
    const mid = i * 0.1 + 0.05
    const p = engine.get_charging_power(mid)
    min.push(min[i - 1] + ((cap * 0.001) / (p * 1000)) * 60)
    put(n, 5, i / 10, undefined, '0.0')
    const m = `(E${n}+0.05)`
    put(
      n,
      6,
      {
        f: `IF(${m}<=5,INDEX(${kw},1),IF(${m}>=100,INDEX(${kw},20),INDEX(${kw},INT(${m}/5))+(${m}/5-INT(${m}/5))*(INDEX(${kw},INT(${m}/5)+1)-INDEX(${kw},INT(${m}/5)))))`,
        v: p,
      },
      undefined,
      '0.000',
    )
    put(n, 7, { f: `G${n - 1}+battery_full_wh*0.1/100/(F${n}*1000)*60`, v: min[i] }, undefined, '0.00')
  }
  text(24, c.note, 3, 4)
  ws.getRow(2).height = 32
  return { min, engine }
}

/* ===== תוכנית: מקטע אחרי מקטע ===== */
type PlanOut = {
  name: string
  laps: number
  pit: number
  cells: { laps: string; pit: string }
  segments: { laps: number; start: number; startWh: number; swaps: number; target: number | null; end: number }[]
  lap: number
  wh: number
  swap: number
  first: number
  capacity: number
  elapsed: number
}

function addPlan(wb: ExcelJS.Workbook, name: string, col: string, v: Values, i: EngineIn, plan: Plan, clock: Clock): PlanOut {
  const c = t.plan
  const { put, row, text, ws } = sheet(wb, name, [34, 16, ...Array(15).fill(14)])
  const cap = num(v, 'battery_full_wh')
  const lap = i.lap / 60
  const floor = (cap * num(v, 'min_soc_pct')) / 100
  const startWh = Math.min((cap * num(v, 'start_soc_pct')) / 100, cap)
  const L = down(num(v, 'stint_min') / lap)
  const maxStop = Math.max(num(v, 'min_stop_min'), num(v, 'max_stop_min'))
  const ceiling = num(v, 'max_charge_soc_pct')

  const base: [string, Cell][] = [
    [c.base.time, { f: at(S.engine, `${col}2`), v: i.time }],
    [c.base.lap, { f: `${at(S.engine, `${col}3`)}/60`, v: lap }],
    [c.base.wh, { f: at(S.engine, `${col}4`), v: i.wh }],
    [c.base.extra, { f: at(S.engine, `${col}5`), v: i.extra }],
    [c.base.swap, { f: at(S.engine, `${col}6`), v: i.swap }],
    [c.base.floor, { f: 'battery_full_wh*min_soc_pct/100', v: floor }],
    [c.base.start, { f: 'battery_full_wh*start_soc_pct/100', v: startWh }],
    [c.base.stint, { f: `INT(stint_min/B3+${EPS})`, v: L }],
    [c.base.cap, { f: 'MAX(min_stop_min,max_stop_min)', v: maxStop }],
  ]
  put(1, 1, name, 'title')
  base.forEach(([label, x], k) => row(2 + k, [label, x], undefined, k === 7 ? '0' : '0.00'))
  const H = 12
  row(H, c.cols, 'head')
  ws.getRow(H).height = 64

  const T = '$B$2'
  const LAP = '$B$3'
  const WH = '$B$4'
  const SW = '$B$6'
  const FL = '$B$7'
  const ST = '$B$9'
  const minutes = (soc: string) => `INDEX(${CLK},INT(${soc}*10)+1)+(${soc}*10-INT(${soc}*10))*(INDEX(${CLK},MIN(INT(${soc}*10)+2,1001))-INDEX(${CLK},INT(${soc}*10)+1))`

  const segments: PlanOut['segments'] = []
  let time = 0
  let wh = startWh
  let done = 0
  let charge = 0
  const count = plan.stops.length + 1
  for (let k = 0; k < count; k++) {
    const n = H + 1 + k
    const stop = plan.stops[k]
    const planned = stop ? stop.after_lap - done : null
    const cyc = L * lap + i.swap
    const left = i.time - time
    const byTime = Math.max(0, down(left / cyc) * L + Math.min(L, down((left - down(left / cyc) * cyc) / lap)))
    const byWh = Math.max(0, down((wh - floor) / i.wh))
    const laps = planned === null ? Math.min(byTime, byWh) : Math.min(planned, byTime, byWh)
    const swaps = Math.max(0, Math.ceil(laps / L) - 1)
    const end = time + laps * lap + swaps * i.swap
    const endWh = wh - laps * i.wh
    const soc = (endWh / cap) * 100

    put(n, 1, k + 1)
    put(n, 2, planned, stop ? 'input' : undefined)
    put(n, 3, k ? { f: `J${n - 1}+Q${n - 1}`, v: time } : 0, undefined, '0.0')
    put(n, 4, k ? { f: `battery_full_wh*O${n - 1}/100`, v: wh } : { f: '$B$8', v: wh }, undefined, '0')
    put(n, 5, {
      f: `MAX(0,INT((${T}-C${n})/(${ST}*${LAP}+${SW})+${EPS})*${ST}+MIN(${ST},INT(((${T}-C${n})-INT((${T}-C${n})/(${ST}*${LAP}+${SW})+${EPS})*(${ST}*${LAP}+${SW}))/${LAP}+${EPS})))`,
      v: byTime,
    })
    put(n, 6, { f: `MAX(0,INT((D${n}-${FL})/${WH}+${EPS}))`, v: byWh })
    put(n, 7, { f: stop ? `MIN(B${n},E${n},F${n})` : `MIN(E${n},F${n})`, v: laps }, 'total')
    put(n, 8, { f: `MAX(0,ROUNDUP(G${n}/${ST},0)-1)`, v: swaps })
    put(n, 9, { f: `G${n}*${LAP}`, v: laps * lap }, undefined, '0.0')
    put(n, 10, { f: `C${n}+I${n}+H${n}*${SW}`, v: end }, undefined, '0.0')
    put(n, 11, { f: `D${n}-G${n}*${WH}`, v: endWh }, undefined, '0')
    put(n, 12, { f: `K${n}/battery_full_wh*100`, v: soc }, undefined, '0.0')
    let target: number | null = null
    if (stop) {
      const reach = clock.engine.charge_soc_after_min(soc, maxStop)
      // יעד שנחתך בגלל מגבלת הזמן: שומרים את התקרה, כדי שהיעד יתעדכן אם משנים קלט
      const want = Math.abs(stop.soc_after - reach) < 1e-9 ? ceiling : stop.soc_after
      target = Math.min(want, reach)
      const mins = Math.min(maxStop, clock.engine.charging_time_min(soc, target))
      const dur = Math.max(num(v, 'min_stop_min'), mins) + i.extra
      const from = `MAX(L${n},min_soc_pct)`
      // הפוך משעון הטעינה: מוצאים את השורה שבה נגמר הזמן המותר, ומשלימים ליניארית
      const goal = `(${minutes(from)}+$B$10)`
      const m = `MATCH(${goal},${CLK},1)`
      put(n, 13, want, 'input')
      put(
        n,
        14,
        {
          f: `IF(${goal}>=INDEX(${CLK},1001),MAX(L${n},max_charge_soc_pct),MIN(MAX(L${n},max_charge_soc_pct),MAX(L${n},(${m}-1+(${goal}-INDEX(${CLK},${m}))/(INDEX(${CLK},${m}+1)-INDEX(${CLK},${m})))/10)))`,
          v: reach,
        },
        undefined,
        '0.0',
      )
      put(n, 15, { f: `MIN(M${n},N${n})`, v: target }, undefined, '0.0')
      put(n, 16, { f: `MIN($B$10,MAX(0,${minutes(`O${n}`)}-(${minutes(from)})))`, v: mins }, undefined, '0.0')
      put(n, 17, { f: `MAX(min_stop_min,P${n})+$B$5`, v: dur }, undefined, '0.0')
      charge += dur
      segments.push({ laps, start: time, startWh: wh, swaps, target, end })
      time = end + dur
      wh = (cap * target) / 100
    } else {
      segments.push({ laps, start: time, startWh: wh, swaps, target, end })
    }
    done += laps
  }

  const a = H + 1
  const z = H + count
  const n = z + 2
  const last = segments[segments.length - 1]
  const swaps = segments.reduce((s, x) => s + x.swaps, 0)
  const pit = charge + swaps * i.swap
  const endSoc = ((last.startWh - last.laps * i.wh) / cap) * 100
  const totals: [string, Cell, string][] = [
    [c.totals.laps, { f: `SUM(G${a}:G${z})`, v: done }, '0'],
    [c.totals.km, { f: `B${n}*lap_km`, v: done * num(v, 'lap_km') }, '0.0'],
    [c.totals.charge, { f: `SUM(Q${a}:Q${z})`, v: charge }, '0.0'],
    [c.totals.swaps, { f: `SUM(H${a}:H${z})`, v: swaps }, '0'],
    [c.totals.swapTime, { f: `B${n + 3}*$B$6`, v: swaps * i.swap }, '0.0'],
    [c.totals.pit, { f: `B${n + 2}+B${n + 4}`, v: pit }, '0.0'],
    [c.totals.used, { f: `J${z}`, v: last.end }, '0.0'],
    [c.totals.idle, { f: `$B$2-B${n + 6}`, v: i.time - last.end }, '0.0'],
    [c.totals.soc, { f: `L${z}`, v: endSoc }, '0.0'],
  ]
  totals.forEach(([label, x, fmt], k) => row(n + k, [label, x], k ? undefined : 'total', fmt))
  text(n + totals.length + 1, c.last, 10)
  text(n + totals.length + 2, c.full, 10)
  text(n + totals.length + 3, t.colors, 10)

  return {
    name,
    laps: done,
    pit,
    cells: { laps: `B${n}`, pit: `B${n + 5}` },
    segments,
    lap,
    wh: i.wh,
    swap: i.swap,
    first: a,
    capacity: cap,
    elapsed: num(v, 'start_elapsed_min'),
  }
}

/* ===== הקפות: שורה לכל הקפה ===== */
function addLaps(wb: ExcelJS.Workbook, p: PlanOut) {
  const c = t.laps
  const { put, row, text, ws } = sheet(wb, S.laps, [9, 9, 11, 11, 15, 16, 13, 13, 22], 2)
  text(1, c.note, 9)
  row(2, c.cols, 'head')
  ws.getRow(2).height = 32
  const P = (cell: string) => at(p.name, cell)
  const a = p.first
  const z = a + p.segments.length - 1
  const seg = (col: string, n: number) => `INDEX(${P(`$${col}$${a}:$${col}$${z}`)},B${n})`
  const spare = 40 // שורות ריקות, למקרה שמשנים באקסל קלט ויוצאות יותר הקפות
  let k = 0
  let j = 0
  for (let lap = 1; lap <= p.laps + spare; lap++) {
    const n = lap + 2
    const real = lap <= p.laps
    if (real) {
      j += 1
      while (j > p.segments[k].laps) {
        j = 1
        k += 1
      }
    }
    const s = p.segments[k]
    const b = Math.floor(s.laps / (s.swaps + 1))
    const rem = s.laps % (s.swaps + 1)
    const stint = j <= rem * (b + 1) ? Math.floor((j - 1) / (b + 1)) : rem + Math.floor((j - 1 - rem * (b + 1)) / b)
    const nextStint = j + 1 <= rem * (b + 1) ? Math.floor(j / (b + 1)) : rem + Math.floor((j - rem * (b + 1)) / b)
    const min = s.start + j * p.lap + stint * p.swap
    const wh = s.startWh - j * p.wh
    const event = j === s.laps ? (k < p.segments.length - 1 ? c.stop : c.end) : nextStint !== stint ? c.swap : ''
    const f = (formula: string, x: string | number) => ({ f: `IF(A${n}="","",${formula})`, v: real ? x : '' })

    put(n, 1, { f: `IF(ROW()-2<=${P(`$${p.cells.laps[0]}$${p.cells.laps.slice(1)}`)},ROW()-2,"")`, v: real ? lap : '' })
    // המקטע: כמה מקטעים כבר נגמרו לפני ההקפה הזו
    const before = p.segments.slice(1).map((_, q) => `(A${n}>SUM(${P(`$G$${a}:$G$${a + q}`)}))`)
    put(n, 2, f(['1', ...before].join('+'), k + 1))
    put(n, 3, f(`A${n}-SUM(${P(`$G$${a}`)}:${seg('G', n)})+${seg('G', n)}`, j))
    const B = `INT(${seg('G', n)}/(${seg('H', n)}+1))`
    const R = `(${seg('G', n)}-${B}*(${seg('H', n)}+1))`
    const st = (x: string) => `IF(${x}<=${R}*(${B}+1),INT((${x}-1)/(${B}+1)),${R}+INT((${x}-1-${R}*(${B}+1))/MAX(1,${B})))`
    put(n, 4, f(`${st(`C${n}`)}+1`, stint + 1))
    put(n, 5, f(`${seg('C', n)}+C${n}*${P('$B$3')}+(D${n}-1)*${P('$B$6')}`, min), undefined, '0.0')
    put(n, 6, f(`(E${n}+start_elapsed_min)/1440`, (min + p.elapsed) / 1440), undefined, '[h]:mm')
    put(n, 7, f(`${seg('D', n)}-C${n}*${P('$B$4')}`, wh), undefined, '0')
    put(n, 8, f(`G${n}/battery_full_wh*100`, (wh / p.capacity) * 100), undefined, '0.0')
    put(
      n,
      9,
      f(
        `IF(C${n}=${seg('G', n)},IF(B${n}<${p.segments.length},"${c.stop}","${c.end}"),IF(${st(`(C${n}+1)`)}+1<>D${n},"${c.swap}",""))`,
        event,
      ),
    )
  }
  ws.addConditionalFormatting({
    ref: `H3:H${p.laps + spare + 2}`,
    rules: [
      {
        type: 'dataBar',
        priority: 1,
        cfvo: [
          { type: 'num', value: 0 },
          { type: 'num', value: 100 },
        ],
        color: { argb: 'FF19BE73' },
      } as unknown as ExcelJS.ConditionalFormattingRule,
    ],
  })
}

/* ===== פיזיקה ===== */
const PHYS_IDS = [
  'mass_kg',
  'crr',
  'cda_m2',
  'eta_drive',
  'eta_regen',
  'rho',
  'p_aux_w',
  'f_drag_const_n',
  'v_pack_v',
  'r_pack_ohm',
  'wheel_inertia_kgm2',
]
const PHYS_DELTA = '$C$18'

function addPhysics(wb: ExcelJS.Workbook, v: Values) {
  const c = t.physics
  const { put, row, text, ws } = sheet(wb, S.physics, [40, 13, 13, 13, 15, 15, 15, 15, 15])
  put(1, 1, c.title, 'title')
  row(2, c.cols, 'head')
  const base: Record<string, number | null> = {}
  const now: Record<string, number | null> = {}
  PHYS_IDS.forEach((id, k) => {
    const p = paramById[id]
    const n = 3 + k
    base[id] = p.base ?? null
    now[id] = (v[id] as number | null) ?? base[id]
    put(n, 1, p.label)
    put(n, 2, base[id])
    put(n, 3, { f: `IF(ISBLANK(${id}),IF(ISBLANK(B${n}),"",B${n}),${id})`, v: now[id] ?? '' })
    put(n, 4, p.unit)
  })
  const g = num(v, 'gravity')
  const radius = num(v, 'tire_diameter_m') / 2
  const derived = (x: Record<string, number | null>) => ({
    roll: x.crr! * x.mass_kg! * g + (x.f_drag_const_n ?? 0),
    aero: 0.5 * x.rho! * x.cda_m2!,
    mass: x.mass_kg! + (x.wheel_inertia_kgm2 ?? 0) / (radius * radius),
  })
  const d0 = derived(base)
  const d1 = derived(now)
  const both = (n: number, label: string, f: (col: string) => string, a: number, b: number) =>
    row(n, [label, { f: f('B'), v: a }, { f: f('C'), v: b }], undefined, '0.0000')
  both(14, c.roll, (q) => `${q}4*${q}3*gravity+N(${q}10)`, d0.roll, d1.roll)
  both(15, c.aero, (q) => `0.5*${q}8*${q}5`, d0.aero, d1.aero)
  both(16, c.mass, (q) => `${q}3+N(${q}13)/(tire_diameter_m/2)^2`, d0.mass, d1.mass)

  const H = 21
  row(H, c.steps, 'head')
  ws.getRow(H).height = 32
  const { ds_m: ds, v_ms: s } = speedProfile
  let e0 = 0
  let e1 = 0
  row(H + 1, [0, s[0]])
  for (let i = 1; i < s.length; i++) {
    const n = H + 1 + i
    const avg = (s[i] + s[i - 1]) / 2
    const dt = ds / avg
    const step = (x: Record<string, number | null>, d: ReturnType<typeof derived>) => {
      const force = d.roll + d.aero * avg * avg + (d.mass * (s[i] ** 2 - s[i - 1] ** 2)) / (2 * ds)
      const w = force * ds
      return { force, e: (w > 0 ? w / x.eta_drive! : w * x.eta_regen!) + (x.p_aux_w ?? 0) * dt }
    }
    const a = step(base, d0)
    const b = step(now, d1)
    const loss = now.v_pack_v && now.r_pack_ohm !== null ? (b.e / dt / now.v_pack_v) ** 2 * now.r_pack_ohm * dt : 0
    e0 += a.e
    e1 += b.e + loss
    const dx = `(A${n}-A${n - 1})`
    const force = (q: string) => `${q}$14+${q}$15*C${n}^2+${q}$16*(B${n}^2-B${n - 1}^2)/(2*${dx})`
    const energy = (q: string, cell: string) =>
      `IF(${cell}>0,${cell}*${dx}/${q}$6,${cell}*${dx}*${q}$7)+N(${q}$9)*D${n}`
    row(
      n,
      [
        i * ds,
        s[i],
        { f: `(B${n}+B${n - 1})/2`, v: avg },
        { f: `${dx}/C${n}`, v: dt },
        { f: force('$B'), v: a.force },
        { f: energy('$B', `E${n}`), v: a.e },
        { f: force('$C'), v: b.force },
        { f: energy('$C', `G${n}`), v: b.e },
        { f: `IF(AND(N($C$11)>0,N($C$12)>0),(H${n}/D${n}/$C$11)^2*$C$12*D${n},0)`, v: loss },
      ],
      undefined,
      '0.00',
    )
  }
  const from = H + 2
  const z = H + s.length
  row(17, [c.total, { f: `SUM(F${from}:F${z})/3600`, v: e0 / 3600 }, { f: `(SUM(H${from}:H${z})+SUM(I${from}:I${z}))/3600`, v: e1 / 3600 }], undefined, '0.00')
  row(18, [c.delta, '', { f: 'C17-B17', v: (e1 - e0) / 3600 }], 'total', '0.00')
  text(19, c.note, 8, 2)
}

/* ===== סולארי ===== */
const SOLAR_LAP = '$B$14'

function addSolar(wb: ExcelJS.Workbook, v: Values) {
  const c = t.solar
  const { put, row, text } = sheet(wb, S.solar, [46, 16, 18, 14, 20])
  const s = model.solar(v)
  const irr = v.irradiance_wh_m2 as number[]
  const temp = v.gamma_per_c !== null && v.t_cell_c !== null ? 1 + num(v, 'gamma_per_c') * (num(v, 't_cell_c') - 25) : 1
  const factor =
    v.solar_rain === 1
      ? 0
      : num(v, 'panel_area_m2') *
        (num(v, 'panel_eff_pct') / 100) *
        ((v.eta_mppt as number | null) ?? 1) *
        temp *
        ((v.f_geom as number | null) ?? 1)
  put(1, 1, c.title, 'title')
  const ref = (n: number, id: string) => {
    const p = paramById[id]
    row(n, [p.label, { f: `IF(ISBLANK(${id}),"${t.changes.unused}",${id})`, v: (v[id] as number | null) ?? t.changes.unused }, p.unit])
  }
  ;['panel_area_m2', 'panel_eff_pct', 'eta_mppt', 'gamma_per_c', 't_cell_c', 'f_geom', 'solar_rain'].forEach((id, k) => ref(2 + k, id))
  row(10, [c.temp, { f: 'IF(OR(ISBLANK(gamma_per_c),ISBLANK(t_cell_c)),1,1+gamma_per_c*(t_cell_c-25))', v: temp }], undefined, '0.0000')
  row(
    11,
    [
      c.factor,
      { f: 'IF(solar_rain=1,0,panel_area_m2*panel_eff_pct/100*IF(ISBLANK(eta_mppt),1,eta_mppt)*B10*IF(ISBLANK(f_geom),1,f_geom))', v: factor },
    ],
    undefined,
    '0.0000',
  )
  const a = 18
  const z = a + irr.length - 1
  row(13, [c.avg, { f: `SUMPRODUCT(C${a}:C${z},D${a}:D${z})/(race_hours-start_elapsed_min/60)`, v: s.avgW }], undefined, '0.00')
  row(14, [c.perLap, { f: 'B13*lap_time_s/3600', v: s.whPerLap }], 'total', '0.00')
  text(15, c.note, 5)
  row(17, c.cols, 'head')
  const axis = paramById.irradiance_wh_m2.axis!
  const from = num(v, 'start_elapsed_min') / 60
  const to = num(v, 'race_hours')
  irr.forEach((x, h) => {
    const n = a + h
    put(n, 1, `${String((axis.start + h) % 24).padStart(2, '0')}:00`)
    put(n, 2, x, 'input')
    put(
      n,
      3,
      {
        f: `MAX(0,MIN(race_hours,ROW()-${a - 1})-MAX(start_elapsed_min/60,ROW()-${a}))`,
        v: Math.max(0, Math.min(to, h + 1) - Math.max(from, h)),
      },
      undefined,
      '0.00',
    )
    put(n, 4, { f: `B${n}*$B$11`, v: s.hourlyW[h] }, undefined, '0.0')
    put(n, 5, { f: `D${n}*lap_time_s/3600`, v: s.hourlyWhPerLap[h] }, undefined, '0.0')
  })
}

/** מוריד את הקובץ בדפדפן. מחזיר false אם אין תוכנית לייצא. */
export async function downloadExcel(v: Values, name: string) {
  const today = new Date().toISOString().slice(0, 10)
  const wb = buildWorkbook(v, today)
  if (!wb) return false
  const data = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${[t.fileName, name, today].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]/g, ' ')}.xlsx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return true
}
