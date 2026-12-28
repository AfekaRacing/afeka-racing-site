import { useId, useState } from 'react'
import { orna25Page as t } from '../data/orna25'
import { fmt, fmtInt, paramById, signed, TBD, type Criteria, type Param } from './data'
import type { Value, Values } from './model.js'

const clamp = (n: number, p: Param) => Math.min(p.max, Math.max(p.min, n))

/** מנקה ערכים שהגיעו מבחוץ (קישור שיתוף): רק פרמטרים מוכרים, ובטווח min/max */
export function sanitizeValues(values: unknown): Values {
  const out: Values = {}
  if (!values || typeof values !== 'object') return out
  for (const [id, raw] of Object.entries(values as Record<string, unknown>)) {
    const p = paramById[id]
    if (!p || !p.input || p.locked) continue
    if (Array.isArray(p.value)) {
      if (Array.isArray(raw) && raw.length === p.value.length && raw.every((x) => typeof x === 'number' && Number.isFinite(x))) {
        out[id] = (raw as number[]).map((x) => clamp(x, p))
      }
    } else if (raw === null && p.nullable) {
      out[id] = null
    } else if (typeof raw === 'number' && Number.isFinite(raw)) {
      out[id] = clamp(raw, p)
    }
  }
  return out
}

export function Num({ children }: { children: React.ReactNode }) {
  return <span className="ltr">{children}</span>
}

/** ערך פרמטר לתצוגה, כולל [להשלים] */
export function ParamValue({ p, value }: { p: Param; value?: Value }) {
  const v = value === undefined ? p.value : value
  if (p.kind === 'toggle') return <>{v ? t.calc.on : t.calc.off}</>
  if (Array.isArray(v) && p.unit !== 'Wh/m²') {
    return (
      <bdi>
        <Num>
          {fmt(Math.min(...v))}–{fmt(Math.max(...v))}
        </Num>{' '}
        {p.unit}
      </bdi>
    )
  }
  if (Array.isArray(v)) {
    const sum = v.reduce((a, b) => a + b, 0)
    return (
      <bdi>
        {t.numbers.total} <Num>{fmtInt(sum)}</Num> {p.unit}
      </bdi>
    )
  }
  if (v === null || Number.isNaN(v)) return value === undefined ? <span className="o25-tbd">{TBD}</span> : <>{t.calc.unused}</>
  return (
    <bdi>
      <Num>{value === undefined && p.display ? p.display : fmt(v)}</Num> {p.unit}
    </bdi>
  )
}

const statusClass: Record<string, string> = {
  נמדד: 'ok',
  מחושב: 'calc',
  'ערך תכנון': 'assume',
  הנחה: 'assume',
  בבדיקה: 'check',
  לאמת: 'verify',
}

export function StatusBadge({ status }: { status: string }) {
  return <span className={`o25-badge o25-badge--${statusClass[status] ?? 'check'}`}>{status}</span>
}

export function Tbd({ text }: { text: string }) {
  if (!text || text === TBD) return <span className="o25-tbd">{TBD}</span>
  return <>{text}</>
}

const axisLabel = (p: Param, i: number) => {
  const a = p.axis ?? { start: 1, step: 1, unit: '' }
  const n = a.start + i * a.step
  return `${a.mod ? String(n % a.mod).padStart(2, '0') : n}${a.unit}`
}

/** שדה + סליידר לפרמטר אחד. מתג, רשימה, או מספר שיכול להיות ריק. */
export function ParamField({ p, value, onChange }: { p: Param; value: Value; onChange: (v: Value) => void }) {
  const id = useId()
  // מה שמקלידים נשמר כטקסט, ונכנס לחישוב רק כשהוא מספר בטווח
  const [draft, setDraft] = useState<string | null>(null)
  const changed = JSON.stringify(value) !== JSON.stringify(p.value)
  const back = changed && (
    <button type="button" className="o25-link" onClick={() => onChange(p.value)}>
      {t.calc.official}: <ParamValue p={p} />
    </button>
  )

  if (p.kind === 'toggle') {
    return (
      <div className={`o25-field${changed ? ' is-changed' : ''}`}>
        <label className="o25-check">
          <input type="checkbox" checked={value === 1} onChange={(e) => onChange(e.target.checked ? 1 : 0)} />
          <span className="o25-field__label">{p.label}</span>
        </label>
        <p className="o25-field__note">{p.note}</p>
      </div>
    )
  }

  if (Array.isArray(value)) {
    return (
      <div className={`o25-field${changed ? ' is-changed' : ''}`}>
        <div className="o25-field__head">
          <span className="o25-field__label">{p.label}</span>
          <StatusBadge status={p.status} />
        </div>
        <p className="o25-field__note">{p.note}</p>
        <details className="o25-irr">
          <summary>
            {t.calc.listEdit} · <ParamValue p={p} value={value} />
          </summary>
          <div className="o25-irr__grid">
            {value.map((x, i) => (
              <label key={i}>
                <span className="ltr">{axisLabel(p, i)}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={p.min}
                  max={p.max}
                  step={p.step}
                  value={x}
                  onChange={(e) => {
                    const next = [...value]
                    next[i] = clamp(Number(e.target.value) || 0, p)
                    onChange(next)
                  }}
                />
              </label>
            ))}
          </div>
        </details>
        {back}
      </div>
    )
  }

  return (
    <div className={`o25-field${changed ? ' is-changed' : ''}`}>
      <div className="o25-field__head">
        <label className="o25-field__label" htmlFor={id}>
          {p.label}
        </label>
        <StatusBadge status={p.status} />
      </div>
      <p className="o25-field__note">{p.note}</p>
      <div className="o25-field__row">
        <input
          id={id}
          className="o25-field__num"
          type="number"
          inputMode="decimal"
          min={p.min}
          max={p.max}
          step={p.step}
          placeholder={p.nullable ? t.calc.empty : undefined}
          value={draft ?? value ?? ''}
          onChange={(e) => {
            const text = e.target.value
            const n = Number(text)
            setDraft(text)
            if (text === '') {
              if (p.nullable && !e.target.validity.badInput) onChange(null)
            } else if (n >= p.min && n <= p.max && (!p.integer || Number.isInteger(n))) onChange(n)
          }}
          onBlur={() => {
            if (draft !== null && draft !== '') onChange(clamp(p.integer ? Math.round(Number(draft)) : Number(draft), p))
            setDraft(null)
          }}
        />
        <span className="o25-field__unit">{p.unit}</span>
      </div>
      {value === null ? (
        <p className="o25-field__note">{p.base == null ? t.calc.unused : t.calc.usesBase}</p>
      ) : (
        <input
          className="o25-range"
          type="range"
          aria-label={p.label}
          min={p.min}
          max={p.max}
          step={p.step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      )}
      {back}
    </div>
  )
}

/** שדה קבוע: רואים את הערך, בלי אפשרות לשנות */
export function LockedField({ p }: { p: Param }) {
  return (
    <div className="o25-field o25-field--locked">
      <div className="o25-field__head">
        <span className="o25-field__label">{p.label}</span>
        <span className="o25-badge">{t.calc.locked}</span>
      </div>
      <p className="o25-field__note">{p.note}</p>
      <p className="o25-field__fixed">
        <ParamValue p={p} />
      </p>
    </div>
  )
}

export const safetyOk = (c: Criteria) => c.safety === 'עומד'

/** כרטיס הקריטריונים: קבוע בכל פרויקט ובכל תרחיש */
export function CriteriaCard({
  criteria,
  laps,
  onChange,
}: {
  criteria: Criteria
  laps: React.ReactNode
  onChange?: (c: Criteria) => void
}) {
  const c = t.criteria
  const edit = !!onChange
  const set = (patch: Partial<Criteria>) => onChange?.({ ...criteria, ...patch })
  const blocked = !safetyOk(criteria)
  const text = (key: keyof Criteria, label: string, hint?: string) =>
    edit ? (
      <input type="text" aria-label={label} placeholder={hint} value={criteria[key]} onChange={(e) => set({ [key]: e.target.value })} />
    ) : (
      <Tbd text={criteria[key]} />
    )
  const select = (key: keyof Criteria, label: string, options: { id: string; label: string }[]) =>
    edit ? (
      <select aria-label={label} value={criteria[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">—</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    ) : (
      <Tbd text={options.find((o) => o.id === criteria[key])?.label ?? ''} />
    )
  const opts = (list: string[]) => list.map((x) => ({ id: x, label: x }))

  return (
    <div className={`o25-crit${blocked ? ' is-blocked' : ''}`}>
      <div className="o25-crit__question">
        <strong>{c.question}:</strong> {text('question', c.question)}
      </div>
      <div className="o25-table-wrap">
        <table className="o25-table">
          <thead>
            <tr>
              <th scope="col">{c.criterion}</th>
              <th scope="col">{c.value}</th>
              <th scope="col">{c.note}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{c.laps}</th>
              <td className="o25-crit__laps">{laps}</td>
              <td>{c.lapsNote}</td>
            </tr>
            <tr>
              <th scope="row">{c.cost}</th>
              <td>{text('cost', c.cost)}</td>
              <td />
            </tr>
            <tr>
              <th scope="row">{c.schedule}</th>
              <td>{text('readyDate', c.readyDate, c.readyDate)}</td>
              <td>
                {c.milestone} {select('meetsMilestone', c.milestone, opts(c.yesNo))}
              </td>
            </tr>
            <tr>
              <th scope="row">{c.risk}</th>
              <td>{select('risk', c.risk, opts(c.risks))}</td>
              <td>{text('riskNote', c.riskNote, c.riskNote)}</td>
            </tr>
            <tr>
              <th scope="row">{c.resources}</th>
              <td>{text('resources', c.resources, c.resourcesHint)}</td>
              <td />
            </tr>
            <tr className="o25-crit__safety">
              <th scope="row">{c.safety}</th>
              <td>{select('safety', c.safety, c.safetyOptions)}</td>
              <td>
                {c.safetyRef}: {text('safetyRef', c.safetyRef)}
              </td>
            </tr>
            <tr>
              <th scope="row">{c.assumptions}</th>
              <td colSpan={2}>{text('assumptions', c.assumptions, c.assumptionsHint)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {blocked && (
        <p className="o25-crit__blocked" role="note">
          {c.blocked}
        </p>
      )}
    </div>
  )
}

/** הפרש הקפות עם צבע */
export function Delta({ n }: { n: number }) {
  return <span className={`o25-delta ${n > 0 ? 'is-up' : n < 0 ? 'is-down' : ''}`}>{<Num>{signed(n)}</Num>}</span>
}

/** גרף טורנדו: פסים לשני הכיוונים מקו האפס */
export function Tornado({ rows, pct }: { rows: { id: string; down: number; up: number }[]; pct: number }) {
  const max = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.down), Math.abs(r.up)]))
  const bar = (n: number, dir: string) => {
    const w = (Math.abs(n) / max) * 50
    const left = n < 0 ? 50 - w : 50
    return n === 0 ? null : (
      <span className={`o25-tor__bar ${n > 0 ? 'is-up' : 'is-down'}`} style={{ left: `${left}%`, width: `${w}%` }} title={dir} />
    )
  }
  return (
    <ul className="o25-tor">
      {rows.map((r) => {
        const p = paramById[r.id]
        return (
          <li key={r.id} className="o25-tor__row">
            <span className="o25-tor__label">{p.label}</span>
            <span className="o25-tor__track" aria-hidden="true">
              <span className="o25-tor__axis" />
              {bar(r.down, `−${pct}%`)}
              {bar(r.up, `+${pct}%`)}
            </span>
            <span className="o25-tor__nums">
              <span>
                <Num>−{pct}%</Num>: <Delta n={r.down} />
              </span>
              <span>
                <Num>+{pct}%</Num>: <Delta n={r.up} />
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
