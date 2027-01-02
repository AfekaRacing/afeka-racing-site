import { useState } from 'react'
import { Sheet, Stamp } from '../carlog/Sheet'
import { when } from '../carlog/text'
import type { FieldError } from '../carlog/model'
import { dayIn } from '../carlog/team'
import { guide as t } from '../data/guide'
import type { GuideApi } from './client'
import { Missing, Val } from './Items'
import { checkMeasure, measuresOf, shown, type Item, type Result, type Row } from './model'

export function limitsText(d: Record<string, string>) {
  const unit = d.unit ? ` ${d.unit}` : ''
  if (d.lo && d.hi) return `${d.lo} – ${d.hi}${unit}`
  if (d.lo) return `≥ ${d.lo}${unit}`
  return d.hi ? `≤ ${d.hi}${unit}` : ''
}
const day = (r: Row) => (r.data.date ? r.data.date.split('-').reverse().join('.') : when(r.at))

export function ResultTag({ r }: { r: Row }) {
  const result = r.data.result as Result
  return (
    <span className={`gd-result gd-result--${result}`}>
      <span aria-hidden="true">{t.measure.icons[result]}</span> {t.measure.results[result]}
    </span>
  )
}

/** ימין ושמאל זה ליד זה, עם המדידה האחרונה בכל צד */
export function LastMeasures({ api, dim, sides }: { api: GuideApi; dim: Item; sides: string[] }) {
  const list = measuresOf(api.rows, dim.id)
  return (
    <div className="gd-sides">
      {sides.map((s) => {
        const r = list.find((x) => (x.data.side ?? '') === s)
        return (
          <div key={s} className={r ? `gd-side gd-side--${r.data.result}` : 'gd-side'}>
            {s && <small>{t.sides[s]}</small>}
            {r ? (
              <>
                <strong>
                  <Val>{`${r.data.value} ${r.data.unit ?? ''}`.trim()}</Val>
                </strong>
                <ResultTag r={r} />
                <small>
                  <bdi>{r.data.who ?? r.by}</bdi>, {day(r)}
                </small>
              </>
            ) : (
              <span>{t.measure.never}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}

type Props = { api: GuideApi; dim: Item; sides: string[]; onFault: (r: Row) => void; onSaved: (text: string) => void }

export function MeasureForm({ api, dim, sides, onFault, onSaved }: Props) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [ids, setIds] = useState<Record<string, string>>(() => Object.fromEntries(sides.map((s) => [s, crypto.randomUUID()])))
  const [more, setMore] = useState({ who: '', date: '', note: '' })
  const [errors, setErrors] = useState<FieldError[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [red, setRed] = useState<Row[]>([])
  const d = shown(dim).data
  const filled = sides.filter((s) => values[s]?.trim())

  async function save() {
    if (busy || !filled.length) return
    const bad = filled.flatMap((s) => checkMeasure({ value: values[s].trim(), ...(more.date && { date: more.date }) }).map((e) => (e.field === 'value' ? { ...e, field: `value${s}` } : e)))
    setErrors(bad)
    setMessage('')
    if (bad.length) return
    setBusy(true)
    const out: Row[] = []
    for (const s of filled) {
      const r = await api.act({ act: 'measure', id: ids[s], dim: dim.id, side: s, value: values[s].trim(), ...more })
      if (!r.ok) {
        setBusy(false)
        return setMessage(r.error)
      }
      // מה שנשמר יורד מהטופס, כדי שניסיון נוסף ישלח רק את מה שנשאר
      setValues((v) => ({ ...v, [s]: '' }))
      setIds((x) => ({ ...x, [s]: crypto.randomUUID() }))
      if (r.rows[0].data.result === 'out') out.push(r.rows[0])
    }
    setBusy(false)
    setMore({ who: '', date: '', note: '' })
    setRed(out)
    if (!out.length) onSaved(t.ui.saved)
  }

  return (
    <form
      className="gd-measure"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <h3>{t.measure.add}</h3>
      <div className="gd-sides">
        {sides.map((s) => {
          const error = errors.find((e) => e.field === `value${s}`)?.text
          return (
            <div key={s} className="cl-field">
              <label htmlFor={`gd-v${s}`}>
                {s ? t.sides[s] : t.measure.value} {d.unit && <Val>{`(${d.unit})`}</Val>}
              </label>
              <input id={`gd-v${s}`} className="gd-num" type="text" inputMode="decimal" dir="ltr" autoComplete="off" value={values[s] ?? ''} aria-invalid={!!error} onChange={(e) => setValues((v) => ({ ...v, [s]: e.target.value }))} />
              {error && <p className="cl-error">{error}</p>}
            </div>
          )
        })}
      </div>
      <details className="cl-more">
        <summary>{t.measure.note}, {t.measure.who}</summary>
        {(['who', 'date', 'note'] as const).map((f) => (
          <div key={f} className="cl-field">
            <label htmlFor={`gd-${f}`}>{t.measure[f]}</label>
            <input id={`gd-${f}`} type={f === 'date' ? 'date' : 'text'} max={f === 'date' ? dayIn(new Date()) : undefined} maxLength={300} dir="auto" value={more[f]} onChange={(e) => setMore((m) => ({ ...m, [f]: e.target.value }))} />
          </div>
        ))}
      </details>
      {(message || errors.some((e) => e.field === 'date')) && (
        <p className="cl-error" role="alert">
          {message || errors.find((e) => e.field === 'date')!.text}
        </p>
      )}
      <button type="submit" className="btn btn--green cl-submit" disabled={busy || !filled.length}>
        {busy ? t.ui.saving : t.measure.save}
      </button>
      {red.length > 0 && (
        <div className="gd-red" role="alert">
          {red.map((r) => (
            <div key={r.id}>
              <p>
                <strong>
                  {t.measure.results.out}: <Val>{`${r.data.value} ${r.data.unit ?? ''}`.trim()}</Val> {t.sides[r.data.side]}
                </strong>
              </p>
              <button type="button" className="btn btn--primary" onClick={() => onFault(r)}>
                {t.measure.fault}
              </button>
            </div>
          ))}
          <p>{t.measure.faultNote}</p>
        </div>
      )}
    </form>
  )
}

export function MeasureHistory({ api, dim, onFault }: { api: GuideApi; dim: Item; onFault: (r: Row) => void }) {
  const [cancel, setCancel] = useState<Row | null>(null)
  const list = measuresOf(api.rows, dim.id)
  if (!list.length) return null
  return (
    <details className="cl-more" open>
      <summary>
        {t.measure.history} ({list.length})
      </summary>
      <ul className="gd-log">
        {list.map((r) => (
          <li key={r.id}>
            <p>
              <strong>
                <Val>{`${r.data.value} ${r.data.unit ?? ''}`.trim()}</Val>
              </strong>{' '}
              {t.sides[r.data.side]} <ResultTag r={r} />
            </p>
            <small>
              <bdi>{r.data.who ?? r.by}</bdi>, {day(r)}
              {r.data.who && (
                <>
                  {' '}
                  · {t.measure.entered} <bdi>{r.by}</bdi>, <Stamp iso={r.at} />
                </>
              )}
            </small>
            {limitsText(r.data) ? (
              <small>
                {t.measure.limits}: <Val>{limitsText(r.data)}</Val> · {t.measure.ref} {r.data.ref}
              </small>
            ) : null}
            {r.data.note && <small dir="auto">{r.data.note}</small>}
            <div className="gd-log__go">
              {r.data.result === 'out' && (
                <button type="button" className="cl-link" onClick={() => onFault(r)}>
                  {t.measure.fault}
                </button>
              )}
              {(r.byId === api.me?.id || api.me?.role !== 'member') && (
                <button type="button" className="cl-link" onClick={() => setCancel(r)}>
                  {t.measure.cancel}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {cancel && <CancelMeasure api={api} r={cancel} onClose={() => setCancel(null)} />}
    </details>
  )
}

function CancelMeasure({ api, r, onClose }: { api: GuideApi; r: Row; onClose: () => void }) {
  const [why, setWhy] = useState('')
  const [error, setError] = useState('')
  return (
    <Sheet title={t.measure.cancel} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void api.act({ act: 'unmeasure', id: r.id, note: why }).then((a) => (a.ok ? onClose() : setError(a.error)))
        }}
      >
        <div className="cl-field">
          <label htmlFor="gd-cancel">{t.measure.cancelWhy}</label>
          <input id="gd-cancel" type="text" dir="auto" autoFocus maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} />
        </div>
        {error && <p className="cl-error">{error}</p>}
        <button type="submit" className="btn btn--green cl-submit" disabled={!why.trim()}>
          {t.measure.cancel}
        </button>
      </form>
    </Sheet>
  )
}

/** הערך המאושר של מידה בשורה אחת */
export function Limits({ i }: { i: Item }) {
  const d = i.approved?.data
  const text = d && limitsText(d)
  // הצעה מוצגת כהצעה בלבד. מדידה לא מושווית אליה.
  const offer = i.pending && i.pending.status !== 'returned' ? limitsText(i.pending.data) : ''
  return (
    <span>
      {t.measure.limits}: {text ? <Val>{text}</Val> : <Missing />}
      {!text && offer && (
        <>
          {' '}
          ({t.ui.offered}: <Val>{offer}</Val>)
        </>
      )}
    </span>
  )
}
