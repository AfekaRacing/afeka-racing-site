import { classResults } from '../data/belgium'
import { raceStats } from '../data/race'
import { timelinePage } from '../data/timeline'
import { cleanLaps, clock, duration, faultCosts, laps, normalLap, without } from './timelineMath'

const t = timelinePage.whatIf
const rows = classResults.rows
const rivals = rows.filter((r) => !r.us).map((r) => r.laps)
const stat = (unit: string) => raceStats.find((s) => s.unit === unit)?.count ?? 0
const WH_PER_KM = stat('Wh/km')
const KM_PER_LAP = stat('ק״מ') / laps.length

const min = (s: number) => (s / 60).toFixed(1)
/** 4:46.6 */
const exact = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k) => String(values[k]))

/** "מה אם": מורידים תקלות ורואים כמה הקפות הן עלו. off: שעות ההתחלה של התקלות שהורדו */
export function WhatIf({ off, onChange }: { off: ReadonlySet<number>; onChange: (off: Set<number>) => void }) {
  const r = without(off, rivals)
  const all = faultCosts.map((f) => f.stop.from)
  const sum = without(new Set(all), rivals)
  const toggle = (id: number) => {
    const next = new Set(off)
    if (!next.delete(id)) next.add(id)
    onChange(next)
  }

  return (
    <section className="section section--dark wi" aria-labelledby="wi-title">
      <div className="container">
        <h2 id="wi-title">{t.title}</h2>
        <p className="lead">{t.lead}</p>
        <div className="wi__grid">
          <div>
            <div className="wi__faults">
              {faultCosts.map((f) => (
                <label key={f.stop.from} className="wi__fault">
                  <input type="checkbox" checked={off.has(f.stop.from)} onChange={() => toggle(f.stop.from)} />
                  <span>
                    <span className="ltr">{clock(f.stop.from)}</span> {f.stop.title}
                  </span>
                  <b className="ltr">+{f.laps.toFixed(1)}</b>
                </label>
              ))}
            </div>
            <div className="btn-row wi__buttons">
              <button type="button" className="btn btn--primary" onClick={() => onChange(new Set(all))}>
                {t.all}
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => onChange(new Set())} disabled={!off.size}>
                {t.reset}
              </button>
            </div>
          </div>
          <div className="wi__result" aria-live="polite">
            <p className="wi__big">
              <b>{r.total}</b> {t.result}
            </p>
            <p className="wi__gain">
              {off.size ? (
                <>
                  <span className="ltr">+{r.gained}</span> {t.more}
                </>
              ) : (
                t.actual
              )}
            </p>
            <dl>
              <div>
                <dt>{t.saved}</dt>
                <dd>{Math.round(r.lost / 60)}</dd>
              </div>
              <div>
                <dt>{t.place}</dt>
                <dd>
                  {r.place} <small>{`${t.placeOf} ${rows.length}`}</small>
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <h3>{t.how}</h3>
        <ol className="wi__steps">
          {t.steps.map((s) => (
            <li key={s}>{fill(s, { normal: exact(normalLap), clean: cleanLaps.length })}</li>
          ))}
        </ol>
        <div className="wi__scroll" tabIndex={0} role="region" aria-label={t.how}>
          <table>
            <thead>
              <tr>
                {t.head.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {faultCosts.map((f) => (
                <tr key={f.stop.from} className={off.has(f.stop.from) ? 'is-off' : undefined}>
                  <th scope="row">{f.stop.title}</th>
                  <td>{f.stop.lap}</td>
                  <td className="ltr-cell">{duration(f.actual)}</td>
                  <td className="ltr-cell">−{duration(f.normal)}</td>
                  <td className="ltr-cell">{f.swap ? `−${duration(f.swap)}` : ''}</td>
                  <td>
                    {min(f.lost)} {timelinePage.chart.min}
                  </td>
                  <td>{f.laps.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={5}>
                  {t.total}
                </th>
                <td>
                  {min(sum.lost)} {timelinePage.chart.min}
                </td>
                <td>{(sum.lost / normalLap).toFixed(1)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="wi__limits">
          {r.gained ? fill(t.limits, { laps: r.gained, wh: WH_PER_KM, kwh: ((r.gained * KM_PER_LAP * WH_PER_KM) / 1000).toFixed(1) }) : t.limitsNone}
        </p>
      </div>
    </section>
  )
}
