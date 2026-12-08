import { useEffect, useRef, useState } from 'react'
import { orna25Page as t } from '../data/orna25'
import { fmt, fmtInt } from './data'
import type { Plan } from './engine.js'
import type { Result } from './model.js'
import { Delta, Num } from './ui'

const M = { top: 14, right: 18, bottom: 34, left: 42 }

/** רוחב אמיתי בפיקסלים, כדי שהטקסט בגרף יישאר קריא גם בטלפון */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(300)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(220, Math.floor(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
const hhmm = (min: number) => `${Math.floor(min / 60)}:${String(Math.floor(min % 60)).padStart(2, '0')}`

/** מצב הסוללה לאורך המרוץ. מצייר את ה-trace של המנוע (_replay) ולא מחשב כלום מחדש. */
export function SocChart({
  team,
  final,
  startMin,
  floor,
  ceiling,
}: {
  team: Plan | null
  final: Plan | null
  startMin: number
  floor: number
  ceiling: number
}) {
  const c = t.calc.soc
  const [ref, w] = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const series = [
    { id: 'team', label: t.calc.team, plan: team },
    { id: 'final', label: t.calc.withModules, plan: final },
  ].flatMap((s) => (s.plan ? [{ ...s, plan: s.plan }] : []))

  const h = 280
  const end = startMin + Math.max(1, ...series.map((s) => s.plan.total_time_min))
  const x = (min: number) => M.left + ((min - startMin) / (end - startMin)) * (w - M.left - M.right)
  const y = (soc: number) => M.top + (1 - soc / 100) * (h - M.top - M.bottom)
  const span = (end - startMin) / 60
  const stepH = [0.25, 0.5, 1, 2, 3, 4, 6].find((s) => span / s <= w / 70) ?? 6
  const ticks: number[] = []
  for (let k = Math.ceil(startMin / 60 / stepH) * stepH; k <= end / 60 + 1e-9; k += stepH) ticks.push(k)
  const soc = (p: Plan, wh: number) => (wh / p.capacity_wh) * 100
  const at = (p: Plan, min: number) => {
    let last = p.trace[0]
    for (const q of p.trace) {
      if (startMin + q[0] > min) break
      last = q
    }
    return last
  }

  return (
    <figure className="o25-chart">
      {series.length > 1 && (
        <div className="o25-legend">
          {series.map((s) => (
            <span key={s.id}>
              <i className={`o25-key o25-key--${s.id}`} /> {s.label}
            </span>
          ))}
        </div>
      )}
      <div ref={ref} className="o25-chart__box">
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={c.title}
          onPointerMove={(e) => {
            const px = e.clientX - e.currentTarget.getBoundingClientRect().left
            const min = startMin + ((px - M.left) / (w - M.left - M.right)) * (end - startMin)
            setHover(min >= startMin && min <= end ? min : null)
          }}
          onPointerLeave={() => setHover(null)}
        >
          {[0, 25, 50, 75, 100].map((s) => (
            <g key={s}>
              <line className="o25-grid" x1={M.left} x2={w - M.right} y1={y(s)} y2={y(s)} />
              <text x={M.left - 6} y={y(s) + 4} textAnchor="end">
                {s}%
              </text>
            </g>
          ))}
          {ticks.map((k) => (
            <text key={k} x={x(k * 60)} y={h - 14} textAnchor="middle">
              {hhmm(k * 60)}
            </text>
          ))}
          {[floor, ceiling].map((s, i) => (
            <line key={i} className="o25-limit" x1={M.left} x2={w - M.right} y1={y(s)} y2={y(s)} />
          ))}
          {series.map((s) => (
            <g key={s.id}>
              <path
                className={`o25-line o25-line--${s.id}`}
                d={path(s.plan.trace.map(([m, wh]) => [x(startMin + m), y(soc(s.plan, wh))]))}
              />
              {s.plan.stops.map((p) => (
                <circle key={p.number} className={`o25-dot o25-dot--${s.id}`} cx={x(startMin + p.at_min)} cy={y(p.soc_before)} r={5} />
              ))}
            </g>
          ))}
          {hover !== null && <line className="o25-cross" x1={x(hover)} x2={x(hover)} y1={M.top} y2={h - M.bottom} />}
        </svg>
        {hover !== null && (
          <div className="o25-tip" style={x(hover) > w / 2 ? { right: w - x(hover) + 10 } : { left: x(hover) + 10 }}>
            <strong className="ltr">{hhmm(hover)}</strong>
            {series.map((s) => {
              const laps = s.plan.trace.filter((r) => r[2] === 'lap' && startMin + r[0] <= hover).length
              return (
                <span key={s.id}>
                  <i className={`o25-key o25-key--${s.id}`} /> <Num>{fmtInt(soc(s.plan, at(s.plan, hover)[1]))}%</Num> · {t.calc.laps}:{' '}
                  <Num>{laps}</Num>
                </span>
              )
            })}
          </div>
        )}
      </div>
      <figcaption>
        {c.caption.replace('{floor}', fmt(floor)).replace('{ceiling}', fmt(ceiling))}
        {team && final && final.total_time_min < team.total_time_min && ` ${c.downtime}`}
      </figcaption>
    </figure>
  )
}

/** עקום הטעינה. הטווח שנמדד בקו רציף, וההערכה בקו מקווקו. */
export function CurveChart({ curve, measured }: { curve: number[]; measured: [number, number] }) {
  const c = t.calc.curve
  const [ref, w] = useWidth()
  const h = 220
  const top = Math.max(2, Math.ceil(Math.max(...curve) / 2) * 2)
  const x = (s: number) => M.left + (s / 100) * (w - M.left - M.right)
  const y = (kw: number) => M.top + (1 - kw / top) * (h - M.top - M.bottom)
  const power = (s: number) => {
    const i = Math.min(curve.length - 2, Math.max(0, Math.floor(s / 5) - 1))
    return curve[i] + ((s - (i + 1) * 5) / 5) * (curve[i + 1] - curve[i])
  }
  const part = (a: number, b: number) => {
    const inner = curve.map((_, i) => (i + 1) * 5).filter((s) => s > a && s < b)
    return path([a, ...inner, b].map((s) => [x(s), y(power(s))]))
  }
  const [lo, hi] = measured
  const step = Math.max(1, Math.ceil(top / 5))
  return (
    <figure className="o25-chart">
      <div className="o25-legend">
        <span>
          <i className="o25-key o25-key--team" /> {c.measured} <Num>{`${lo}%–${hi}%`}</Num>
        </span>
        <span>
          <i className="o25-key o25-key--est" /> {c.estimated}
        </span>
      </div>
      <div ref={ref} className="o25-chart__box">
        <svg width={w} height={h} role="img" aria-label={c.title}>
          <rect className="o25-band" x={x(lo)} width={x(hi) - x(lo)} y={M.top} height={h - M.top - M.bottom} />
          {Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).map((kw) => (
            <g key={kw}>
              <line className="o25-grid" x1={M.left} x2={w - M.right} y1={y(kw)} y2={y(kw)} />
              <text x={M.left - 6} y={y(kw) + 4} textAnchor="end">
                {kw}
              </text>
            </g>
          ))}
          {[0, 20, 40, 60, 80, 100].map((s) => (
            <text key={s} x={x(s)} y={h - 14} textAnchor="middle">
              {s}%
            </text>
          ))}
          <path className="o25-line o25-line--est" d={part(5, lo)} />
          <path className="o25-line o25-line--est" d={part(hi, 100)} />
          <path className="o25-line o25-line--team" d={part(lo, hi)} />
        </svg>
      </div>
      <figcaption>{c.caption}</figcaption>
    </figure>
  )
}

/** מפל: מנוע הצוות, כמה כל מודול שינה, והתוצאה */
export function Waterfall({ r }: { r: Result }) {
  const all = [r.teamLaps, ...r.steps.map((s) => s.laps)]
  const pad = Math.max(4, (Math.max(...all) - Math.min(...all)) * 0.15)
  const min = Math.min(...all) - pad
  const max = Math.max(...all) + pad
  const pos = (n: number) => ((n - min) / (max - min)) * 100
  const mark = (n: number) => <i className="o25-wf__mark" style={{ left: `${pos(n)}%` }} />
  const total = (label: string, n: number) => (
    <li>
      <span>{label}</span>
      <span className="o25-wf__track" aria-hidden="true">
        {mark(n)}
      </span>
      <strong>
        <Num>{fmtInt(n)}</Num>
      </strong>
    </li>
  )
  return (
    <ul className="o25-wf">
      {total(t.calc.team, r.teamLaps)}
      {r.steps.map((s) => {
        const from = s.laps - s.delta
        const a = pos(Math.min(from, s.laps))
        const b = pos(Math.max(from, s.laps))
        return (
          <li key={s.id}>
            <span>{t.calc.modules[s.id].title}</span>
            <span className="o25-wf__track" aria-hidden="true">
              {s.delta === 0 ? (
                mark(from)
              ) : (
                <i className={`o25-wf__bar ${s.delta > 0 ? 'is-up' : 'is-down'}`} style={{ left: `${a}%`, width: `${b - a}%` }} />
              )}
            </span>
            <Delta n={s.delta} />
          </li>
        )
      })}
      {total(t.calc.withModules, r.laps)}
    </ul>
  )
}
