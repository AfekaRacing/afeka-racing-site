import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { orna25Page as t } from '../data/orna25'
import type { CalcMessage, TornadoRow } from './calc.worker'
import CalcWorker from './calc.worker?worker'
import { CurveChart, SocChart, Waterfall } from './charts'
import {
  calibration,
  fmt,
  fmtDuration,
  fmtInt,
  groups,
  inputParams,
  lapsOf,
  model,
  modulesOn,
  officialValues,
  paceLaw,
  paramById,
  presets,
  profiles,
  pv,
  sameConstants,
  speedProfile,
  teamEngine,
  tornadoPct,
} from './data'
import type { Row } from './engine.js'
import { ExcelButton } from './ExcelButton'
import { isOn, MODULES, toggleId, type ModuleId, type Result, type Values } from './model.js'
import { useOrna25 } from './store'
import { Delta, LockedField, Num, ParamField, StatusBadge, Tornado } from './ui'

type Calc = { values: Values; result: Result; rows: Row[]; tornado: TornadoRow[] | null; stale: boolean }

const compute = (values: Values): Calc => ({
  values,
  result: model.compute(values, true),
  rows: model.table(values, profiles),
  tornado: null,
  stale: true,
})

/** מחשב ב-Web Worker. אם הדפדפן לא תומך, מחשב כאן (בלי הטורנדו). */
function useCalc(values: Values) {
  const [calc, setCalc] = useState<Calc>(() => compute(values))
  const worker = useRef<Worker | null>(null)
  const sent = useRef(0)
  const sentValues = useRef(values)

  useEffect(() => {
    let w: Worker | null = null
    try {
      w = new CalcWorker()
      w.onmessage = (e: MessageEvent<CalcMessage>) => {
        const m = e.data
        if (m.id !== sent.current) return
        if (m.kind === 'main') setCalc((c) => ({ ...c, values: sentValues.current, result: m.result, rows: m.rows, stale: true }))
        else setCalc((c) => ({ ...c, tornado: m.rows, stale: false }))
      }
      w.onerror = () => {
        worker.current = null
        setCalc(compute(sentValues.current))
      }
      worker.current = w
    } catch {
      worker.current = null
    }
    return () => w?.terminate()
  }, [])

  useEffect(() => {
    sentValues.current = values
    sent.current += 1
    if (worker.current) worker.current.postMessage({ id: sent.current, values })
    else setCalc(compute(values))
  }, [values])

  return calc
}

const COLS = ['Lap Time', 'Energy/Lap (Wh)', 'Total Laps', 'Pit Strategy', 'Charge To', 'Charge Time', 'Pit Time', 'Driver Swaps', 'Final SoC'] as const

const profileOf = (v: Values) => profiles.find((p) => p.lap_time_s === v.lap_time_s && p.lap_energy_wh === v.lap_energy_wh)

export function Calculator() {
  const c = t.calc
  const { calc: values, setCalc, setCalcValue, addScenario } = useOrna25()
  const navigate = useNavigate()
  const { result: r, rows, tornado, stale, values: shown } = useCalc(values)
  const official = useMemo(() => lapsOf(officialValues), [])

  const on = modulesOn(shown)
  const same = sameConstants(shown)
  const badge = on.length ? c.badge.modules : same ? c.badge.same : c.badge.constants
  const plan = r.final._graph_data
  const picked = profileOf(values)
  const active = profileOf(shown)

  const stat = (label: string, value: React.ReactNode) => (
    <div className="o25-stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )

  const tableRow = (row: Row, key: string, label: string, isActive: boolean) => (
    <tr key={key} className={isActive ? 'is-active' : ''}>
      <th scope="row">
        <bdi>{label}</bdi>
      </th>
      {COLS.map((k) => (
        <td key={k}>{k === 'Total Laps' ? <strong>{row[k]}</strong> : row[k]}</td>
      ))}
    </tr>
  )

  return (
    <div className="o25-calc">
      <aside className="o25-calc__result" aria-live="polite">
        <span className="o25-hero__label">{c.teamLaps}</span>
        <span className="o25-calc__laps ltr">{fmtInt(r.teamLaps)}</span>
        <a
          className={`o25-same${!on.length && same ? ' is-same' : ''}`}
          href={`${teamEngine.repo}/blob/${teamEngine.commit}/${teamEngine.file}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {badge}
        </a>
        {on.length > 0 && (
          <div className="o25-calc__mods">
            <p>
              {c.withModules}: <strong className="ltr">{fmtInt(r.laps)}</strong> {c.laps}
            </p>
            <Waterfall r={r} />
          </div>
        )}
        <span className="o25-calc__vs">
          {c.vsOfficial} (<Num>{fmtInt(official)}</Num>): <Delta n={r.laps - official} />
        </span>
        {plan ? (
          <dl className="o25-stats">
            {stat(c.km, <Num>{fmtInt(r.km)}</Num>)}
            {stat(c.stops, <Num>{plan.stops.length}</Num>)}
            {stat(c.pit, fmtDuration(plan.pit_min * 60))}
            {stat(c.swaps, <Num>{plan.swaps}</Num>)}
            {stat(
              c.whUsed,
              <>
                <Num>{fmt(r.inputs.wh)}</Num> Wh
              </>,
            )}
            {stat(c.limit, r.limit === 'energy' ? c.limitEnergy : c.limitTime)}
          </dl>
        ) : (
          <p className="o25-warn">{c.noPlan}</p>
        )}
        <div className="o25-calc__actions">
          <button type="button" className="btn btn--dark" onClick={() => setCalc({ ...officialValues })}>
            {c.reset}
          </button>
          <button
            type="button"
            className="btn btn--outline"
            onClick={() => {
              addScenario({ name: t.scenarios.defaultName, values })
              navigate('/orna-2-5/scenarios')
            }}
          >
            {c.save}
          </button>
          <ExcelButton values={values} disabled={!plan} />
        </div>
      </aside>

      <div className="o25-calc__inputs">
        <h2 className="sr-only">{c.title}</h2>
        <p className="o25-muted">{c.lead}</p>

        <div className="o25-card">
          <h2>{c.soc.title}</h2>
          <SocChart
            team={r.team._graph_data}
            final={on.length ? r.final._graph_data : null}
            startMin={shown.start_elapsed_min as number}
            floor={shown.min_soc_pct as number}
            ceiling={shown.max_charge_soc_pct as number}
          />
        </div>

        <div className="o25-card">
          <h2>{c.table.title}</h2>
          <p className="o25-muted">{c.table.lead}</p>
          <div className="o25-table-wrap" dir="ltr">
            <table className="o25-table o25-pit">
              <thead>
                <tr>
                  <th scope="col">Label</th>
                  {COLS.map((k) => (
                    <th key={k} scope="col">
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => tableRow(row, profiles[i].id, profiles[i].label, profiles[i] === active))}
                {!active && tableRow(r.team, 'mine', c.table.mine, true)}
              </tbody>
            </table>
          </div>
          <ul className="o25-profiles">
            {profiles.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`o25-chip${p === picked ? ' is-on' : ''}`}
                  aria-pressed={p === picked}
                  onClick={() => setCalc({ ...values, lap_time_s: p.lap_time_s, lap_energy_wh: p.lap_energy_wh })}
                >
                  {p.label}
                </button>
                <StatusBadge status={p.status} />
                <span className="o25-muted">
                  {p.source}. {p.note}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {groups.map((g) => {
          const list = inputParams.filter((p) => p.group === g.id && p.module === 'core')
          if (!list.length) return null
          const grid = (
            <div className="o25-fields__grid">
              {list.map((p) =>
                p.locked ? (
                  <LockedField key={p.id} p={p} />
                ) : (
                  <ParamField key={p.id} p={p} value={values[p.id]} onChange={(v) => setCalcValue(p.id, v)} />
                ),
              )}
            </div>
          )
          return g.id === 'start' ? (
            <details key={g.id} className="o25-card o25-more">
              <summary>{g.label}</summary>
              {grid}
            </details>
          ) : (
            <section key={g.id} className="o25-card">
              <h2>{g.label}</h2>
              {grid}
              {g.id === 'pace' && <p className="o25-muted">{paceLaw.note}</p>}
              {g.id === 'battery' && (
                <>
                  <h3>{c.curve.title}</h3>
                  <CurveChart curve={values.charge_curve_kw as number[]} measured={paramById.charge_curve_kw.measuredPct!} />
                </>
              )}
            </section>
          )
        })}

        <div>
          <h2>{c.modulesTitle}</h2>
          <p className="o25-muted">{c.modulesLead}</p>
        </div>
        {MODULES.map((m) => (
          <ModuleCard key={m} id={m} r={r} />
        ))}

        <div className="o25-card">
          <h2>{c.tornadoTitle}</h2>
          <p className="o25-muted">{c.tornadoLead.replace('{pct}', String(tornadoPct))}</p>
          {stale && <p role="status">{c.computing}</p>}
          {tornado && (
            <div className={stale ? 'o25-stale' : ''}>
              <Tornado rows={tornado} pct={tornadoPct} />
            </div>
          )}
          <p className="o25-muted">{c.tornadoNote}</p>
        </div>
      </div>
    </div>
  )
}

function ModuleCard({ id, r }: { id: ModuleId; r: Result }) {
  const c = t.calc
  const { calc: values, setCalc, setCalcValue } = useOrna25()
  const on = isOn(values, id)
  const step = r.steps.find((s) => s.id === id)
  return (
    <section className={`o25-card o25-module${on ? ' is-on' : ''}`}>
      <div className="o25-card__head">
        <label className="o25-check o25-module__switch">
          <input type="checkbox" checked={on} onChange={(e) => setCalcValue(toggleId(id), e.target.checked ? 1 : 0)} />
          <h3>{c.modules[id].title}</h3>
        </label>
        {on && step ? (
          <span>
            <Delta n={step.delta} /> {c.laps}
          </span>
        ) : (
          <span className="o25-muted">{c.off}</span>
        )}
      </div>
      <p className="o25-muted">{c.modules[id].lead}</p>
      {on && (
        <>
          {id === 'physics' && <PhysicsInfo />}
          {id === 'avail' && <Calibrate />}
          {id === 'solar' && (
            <div className="o25-presets">
              {presets.map((p) => (
                <button key={p.id} type="button" className="o25-chip" title={p.source} onClick={() => setCalc({ ...values, ...p.values })}>
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <div className="o25-fields__grid">
            {inputParams
              .filter((p) => p.module === id && p.id !== toggleId(id))
              .map((p) => (
                <ParamField key={p.id} p={p} value={values[p.id]} onChange={(v) => setCalcValue(p.id, v)} />
              ))}
          </div>
          {id === 'solar' && <SolarInfo />}
        </>
      )}
    </section>
  )
}

const to = (n: number, digits: number) => fmt(Number(n.toFixed(digits)))

function PhysicsInfo() {
  const m = t.calc.modules.physics
  const { calc } = useOrna25()
  const p = model.physics(calc)
  return (
    <div className="o25-note">
      <p>
        {m.delta}:{' '}
        <strong className="ltr">
          {p.delta > 0 ? '+' : ''}
          {to(p.delta, 2)} Wh
        </strong>
      </p>
      <p className="o25-muted">
        {m.scratch}: <Num>{to(p.current, 1)} Wh</Num>.{' '}
        {m.explains.replace('{pct}', fmtInt(p.explainedPct)).replace('{wh}', fmt(speedProfile.measured_wh))}
      </p>
    </div>
  )
}

function Calibrate() {
  const m = t.calc.modules.avail
  const { calc, setCalcValue } = useOrna25()
  const [text, setText] = useState('')
  const target = pv(calibration.target)
  const run = () => {
    const pace = { lap_time_s: calibration.lap_time_s, lap_energy_wh: calibration.lap_energy_wh }
    // קבועי המנוע הרשמיים, עם זמני הפיט וההחלפה שהוזנו כאן
    const v = { ...officialValues, t_pit_lane: calc.t_pit_lane, t_charge_setup: calc.t_charge_setup, t_driver_change: calc.t_driver_change }
    const found = model.calibrateDowntime(v, pace, target)
    if (!found) return setText(m.notFound)
    const mid = Math.round((found.from + found.to) / 2)
    setCalcValue('t_downtime_budget', mid)
    setText(m.found.replace('{min}', String(mid)).replace('{from}', String(found.from)).replace('{to}', String(found.to)))
  }
  return (
    <div className="o25-note">
      <button type="button" className="btn btn--outline" onClick={run}>
        {m.calibrate}
      </button>
      <p className="o25-muted">
        {m.calibrateLead
          .replace('{laps}', String(target))
          .replace('{s}', String(calibration.lap_time_s))
          .replace('{wh}', String(calibration.lap_energy_wh))}{' '}
        {calibration.note}
      </p>
      {text && <p role="status">{text}</p>}
    </div>
  )
}

function SolarInfo() {
  const m = t.calc.modules.solar
  const { calc } = useOrna25()
  const s = model.solar(calc)
  const axis = paramById.irradiance_wh_m2.axis!
  return (
    <div className="o25-note">
      <p>
        {m.perLap}: <strong className="ltr">{to(s.whPerLap, 1)} Wh</strong>
      </p>
      <details className="o25-irr">
        <summary>{m.hourly}</summary>
        <ul className="o25-hours">
          {s.hourlyWhPerLap.map((x, i) => (
            <li key={i}>
              <span className="ltr">{String((axis.start + i) % 24).padStart(2, '0')}:00</span>
              <strong className="ltr">{to(x, 1)}</strong>
            </li>
          ))}
        </ul>
      </details>
      <p className="o25-muted">{m.limits}</p>
    </div>
  )
}
