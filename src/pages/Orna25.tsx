import { useEffect, useMemo } from 'react'
import { Link, Navigate, NavLink, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { orna25Page as t } from '../data/orna25'
import { Calculator } from '../orna25/Calculator'
import { fmt, fmtInt, groups, lapsOf, model, officialValues, paramById, params, pv, sanityChecks, withOfficial } from '../orna25/data'
import { parseProcess } from '../orna25/process'
import { Orna25Provider } from '../orna25/store'
import { Delta, ParamValue, StatusBadge } from '../orna25/ui'
import { Decisions, Projects, Scenarios, Updates } from '../orna25/views'
import '../styles/orna25.css'
import '../styles/orna25-calc.css'

const process = parseProcess()

export default function Orna25() {
  const { tab = 'overview' } = useParams()

  useEffect(() => {
    const title = document.title
    const meta = document.querySelector('meta[name="description"]')
    const description = meta?.getAttribute('content') ?? ''
    document.title = t.meta.title
    meta?.setAttribute('content', t.meta.description)
    return () => {
      document.title = title
      meta?.setAttribute('content', description)
    }
  }, [])

  if (!t.tabs.some((x) => x.id === tab)) return <Navigate to="/orna-2-5" replace />

  return (
    <Orna25Provider>
      <PageHeader eyebrow={t.eyebrow} title={t.title}>
        {t.lead}
      </PageHeader>

      <div className="o25">
        <Link to="/orna-2-5/decisions" className="o25-bar">
          <div className="container">{process.bar}</div>
        </Link>

        <nav className="o25-tabs" aria-label={t.title}>
          <div className="container o25-tabs__inner">
            {t.tabs.map((x) => (
              <NavLink key={x.id} to={x.id === 'overview' ? '/orna-2-5' : `/orna-2-5/${x.id}`} end className="o25-tab">
                {x.label}
              </NavLink>
            ))}
          </div>
        </nav>

        <section className="section o25-section">
          <div className="container">
            {tab === 'overview' && <Overview />}
            {tab === 'numbers' && <Numbers />}
            {tab === 'calculator' && <Calculator />}
            {tab === 'projects' && <Projects />}
            {tab === 'updates' && <Updates />}
            {tab === 'scenarios' && <Scenarios />}
            {tab === 'decisions' && <Decisions process={process} />}
          </div>
        </section>
      </div>
    </Orna25Provider>
  )
}

function Overview() {
  const o = t.overview
  const r = useMemo(() => model.compute(officialValues), [])
  const target = pv('target_laps')
  const gap = r.laps - target
  const checks = useMemo(
    () => sanityChecks.map((c) => ({ ...c, model: lapsOf(withOfficial(c.values)), real: pv(c.compareTo) })),
    [],
  )
  const row = (label: string, plan: React.ReactNode, actual: React.ReactNode) => (
    <tr>
      <th scope="row">{label}</th>
      <td>{plan}</td>
      <td>{actual}</td>
    </tr>
  )
  const val = (id: string) => <ParamValue p={paramById[id]} />
  const dash = '—'

  return (
    <div className="o25-stack">
      <div className="o25-hero">
        <div className="o25-hero__main">
          <span className="o25-hero__label">{o.computed}</span>
          <span className="o25-hero__num ltr">{fmtInt(r.laps)}</span>
          <span className="o25-hero__sub">{o.computedNote}</span>
        </div>
        <div className="o25-hero__side">
          <div>
            <span className="o25-hero__label">{o.target}</span>
            <span className="o25-hero__mid ltr">{fmtInt(target)}</span>
            <span className="o25-hero__sub">{paramById.target_laps.label}</span>
          </div>
          <div>
            <span className="o25-hero__label">{o.gap}</span>
            <span className="o25-hero__mid">
              <Delta n={gap} />
            </span>
            <span className="o25-hero__sub">{t.calc.laps}</span>
          </div>
        </div>
        <p className="o25-hero__limit">{r.limit === 'energy' ? o.limitEnergy : o.limitTime}</p>
      </div>

      <div className="o25-card">
        <h2>{o.planTitle}</h2>
        <div className="o25-table-wrap">
          <table className="o25-table">
            <thead>
              <tr>
                <th scope="col" />
                <th scope="col">{o.planCol}</th>
                <th scope="col">{o.actualCol}</th>
              </tr>
            </thead>
            <tbody>
              {row(paramById.lap_time_s.label, val('plan_lap_s'), val('actual_lap_profile_s'))}
              {row(paramById.lap_energy_wh.label, val('plan_lap_wh'), val('actual_lap_wh'))}
              {row(t.calc.laps, val('plan_laps'), val('actual_laps'))}
              {row(t.calc.km, dash, val('actual_km'))}
              {row(paramById.actual_net_kwh.label, dash, val('actual_net_kwh'))}
              {row(paramById.actual_wh_km.label, dash, val('actual_wh_km'))}
              {row(paramById.actual_best_lap_s.label, dash, val('actual_best_lap_s'))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="o25-card">
        <h2>{o.sanityTitle}</h2>
        <div className="o25-grid2">
          {checks.map((c) => (
            <div key={c.id} className="o25-sanity">
              <h3>{c.label}</h3>
              <p className="o25-sanity__nums">
                {o.sanityModel}: <strong className="ltr">{fmtInt(c.model)}</strong> · {o.sanityReal}:{' '}
                <strong className="ltr">{fmtInt(c.real)}</strong> · <Delta n={c.model - c.real} />
              </p>
              {c.note && <p>{c.note}</p>}
            </div>
          ))}
        </div>
      </div>

      <div className="o25-card">
        <h2>{o.modelTitle}</h2>
        <ol className="o25-steps-list">
          {o.modelSteps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="o25-muted">{o.modelV2}</p>
      </div>
    </div>
  )
}

function Numbers() {
  const n = t.numbers
  return (
    <div className="o25-stack">
      {groups.map((g) => (
        <div key={g.id} className="o25-card">
          <h2>{g.label}</h2>
          <ul className="o25-params">
            {params
              .filter((p) => p.group === g.id)
              .map((p) => (
                <li key={p.id} className="o25-param">
                  <div className="o25-param__head">
                    <h3>{p.label}</h3>
                    <StatusBadge status={p.status} />
                  </div>
                  <p className="o25-param__value">
                    <ParamValue p={p} />
                  </p>
                  {Array.isArray(p.value) && !p.hideSeries && (
                    <p className="o25-param__series ltr">{p.value.map((x) => fmt(x)).join(' · ')}</p>
                  )}
                  <p className="o25-param__note">{p.note}</p>
                  {p.code && <p className="o25-param__code ltr">{p.code}</p>}
                  <dl className="o25-param__meta">
                    <div>
                      <dt>{n.source}</dt>
                      <dd>{p.source}</dd>
                    </div>
                    <div>
                      <dt>{n.owner}</dt>
                      <dd className={p.owner === '[להשלים]' ? 'o25-tbd' : ''}>{p.owner}</dd>
                    </div>
                    <div>
                      <dt>{n.updated}</dt>
                      <dd className="ltr">{p.updated}</dd>
                    </div>
                  </dl>
                  {p.module === 'info' && p.id !== 'gravity' && <p className="o25-muted">{n.notInput}</p>}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
