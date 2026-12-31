import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { RaceTimeline } from '../components/RaceTimeline'
import { range } from '../components/timelineMath'
import { WhatIf } from '../components/WhatIf'
import { stops, timelinePage as page, type StopKind } from '../data/timeline'
import '../styles/timeline.css'

// ציר הזמן של 24 השעות בזולדר. כל הטקסטים והנתונים ב-src/data/timeline.ts
export default function Timeline() {
  const [off, setOff] = useState<ReadonlySet<number>>(new Set())
  useEffect(() => {
    const title = document.title
    const meta = document.querySelector('meta[name="description"]')
    const description = meta?.getAttribute('content') ?? ''
    document.title = page.meta.title
    meta?.setAttribute('content', page.meta.description)
    return () => {
      document.title = title
      meta?.setAttribute('content', description)
    }
  }, [])

  return (
    <>
      <section className="page-header tl-header">
        <div className="container">
          <span className="eyebrow">{page.eyebrow}</span>
          <h1 className="page-header__title">{page.title}</h1>
          <p className="lead">{page.lead}</p>
          <dl className="stats">
            {page.stats.map((s) => (
              <div key={s.label} className="stat">
                <dt className="stat__label">{s.label}</dt>
                <dd className="stat__value">
                  {s.prefix && <span className="stat__unit">{s.prefix}</span>}
                  {s.value}
                  {s.unit && <span className="stat__unit">{s.unit}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="section--white tl-section on-light" aria-labelledby="tl-title">
        <h2 id="tl-title">{page.chart.title}</h2>
        <p className="tl-note">
          {page.chart.how} <span className="tl-hover">{page.chart.hover}</span>
          <span className="tl-touch">{page.chart.touch}</span>
        </p>
        <div className="tl-legend">
          <h3>{page.chart.legend}</h3>
          <ul>
          <li>
            <i className="tl__k--drive" />
            {page.chart.drive}
          </li>
          {(Object.keys(page.kinds) as StopKind[]).map((k) => (
            <li key={k}>
              <i className={`tl__k--${k}`} />
              {page.kinds[k]}
            </li>
          ))}
          {([['dot', page.chart.dot], ['best', page.chart.best], ['battery', page.chart.batteryKey], ['night', page.chart.nightKey]] as const).map(([k, label]) => (
            <li key={k}>
              <i className={`tl-key--${k}`} />
              {label}
            </li>
          ))}
          </ul>
        </div>
        <RaceTimeline off={off} />
        <p className="tl-note">{page.chart.source}</p>
      </section>

      <WhatIf off={off} onChange={setOff} />

      <section className="section on-light" aria-labelledby="tl-stops">
        <div className="container">
          <h2 id="tl-stops">{page.table.title}</h2>
          <table className="tl-table">
            <thead>
              <tr>
                {page.table.head.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stops.map((s) => (
                <tr key={s.from}>
                  <td data-l={page.table.head[0]} className="tl-table__time">
                    {range(s.from, s.to)}
                  </td>
                  <td data-l={page.table.head[1]}>{s.lap}</td>
                  <td data-l={page.table.head[2]}>
                    {s.minutes} {page.chart.min}
                  </td>
                  <td data-l={page.table.head[3]}>
                    <i className={`tl__k--${s.kind}`} />
                    <b>{s.title}.</b> {s.detail}
                  </td>
                  <td data-l={page.table.head[4]}>{s.driver}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Link to="/belgium#race" className="btn btn--ghost tl-back">
            {page.back}
          </Link>
        </div>
      </section>
    </>
  )
}
