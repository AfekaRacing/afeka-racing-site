import { useState } from 'react'
import { RaceTimeline } from './RaceTimeline'
import { range } from './timelineMath'
import { WhatIf } from './WhatIf'
import { stops, timelinePage as page, type StopKind } from '../data/timeline'
import '../styles/timeline.css'

// ראש עמוד בלגיה: ציר הזמן של 24 השעות. כל הטקסטים והנתונים ב-src/data/timeline.ts
export function TimelineSection() {
  // התקלות שהורדו ב"מה אם", מסומנות גם על הציר
  const [off, onChange] = useState<ReadonlySet<number>>(new Set())
  return (
    <>
      <section className="page-header tl-header">
        <div className="tl-header__in">
          <span className="eyebrow">{page.eyebrow}</span>
          <h1 className="page-header__title">{page.title}</h1>
          <p className="lead">{page.lead}</p>
        </div>
      </section>

      <section className="section--white tl-section on-light" aria-label={page.chart.title}>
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
        <a href="#story" className="btn btn--primary tl-to-story">
          {page.toStory} <span aria-hidden>↓</span>
        </a>
        <p className="tl-note tl-note--top">
          {page.chart.how} <span className="tl-hover">{page.chart.hover}</span>
          <span className="tl-touch">{page.chart.touch}</span>
        </p>
        <p className="tl-note">{page.chart.source}</p>
        <details className="tl-stops">
          <summary>{page.table.title}</summary>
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
        </details>
      </section>

      <WhatIf off={off} onChange={onChange} />

      <section className="section--dark tl-stats" aria-label={page.statsLabel}>
        <div className="container">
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
    </>
  )
}
