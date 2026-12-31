import { useId, useState } from 'react'
import { carLog as t, type FieldDef } from '../data/carLog'
import type { CarLogApi } from './client'
import { core, idsIn, sparesOf, toBuy, usedOf, type Data, type Entry, type SpareView } from './model'
import { Sheet, Stamp } from './Sheet'
import { showValue } from './text'

const round = (n: number) => Math.round(n * 1000) / 1000
const note = (s: SpareView) => [s.e.data.sku, s.e.data.place].filter(Boolean).join(' · ')
const tagOf = (s: SpareView) => (s.qty !== null && s.qty <= 0 ? { text: t.spares.out, cls: 'S1' } : s.low ? { text: t.spares.low, cls: 'S1' } : null)

export function SpareRow({ s, onOpen }: { s: SpareView; onOpen: (id: string) => void }) {
  const tag = tagOf(s)
  return (
    <button type="button" className={`cl-part${tag ? ' cl-part--low' : ''}`} onClick={() => onOpen(s.e.id)}>
      <span>
        <strong dir="auto">{s.e.data.title}</strong>
        {note(s) && <small dir="auto">{note(s)}</small>}
        {s.waiting.length > 0 && <small>⚠️ {t.status.waiting}</small>}
      </span>
      <span className="cl-part__km">
        {s.qty === null ? (
          <small className="cl-todo">{t.spares.unknown}</small>
        ) : (
          <strong>
            <bdi dir="ltr">{s.qty}</bdi> {t.spares.qty}
          </strong>
        )}
        {s.min !== undefined && (
          <small>
            {t.spares.min} {s.min}
          </small>
        )}
        {tag && <span className={`cl-tag cl-tag--${tag.cls}`}>{tag.text}</span>}
      </span>
    </button>
  )
}

type CardProps = { entries: Entry[]; onOpen: (id: string) => void; onAdd: () => void; onAll: () => void; onBuy: () => void }

export function CarSpares({ entries, view, onOpen, onAdd, onAll, onBuy }: CardProps & { view: boolean }) {
  const all = sparesOf(entries)
  const urgent = all.filter((s) => tagOf(s) || s.waiting.length > 0)
  const missing = all.filter((s) => s.qty === null || s.min === undefined).length
  const buy = toBuy(entries).length
  return (
    <section className="cl-card cl-km" aria-labelledby="cl-spares">
      <h2 id="cl-spares">{t.spares.title}</h2>
      {all.length === 0 ? <p>{t.spares.empty}</p> : !all.some((s) => s.low) && <p>{t.spares.fine}</p>}
      {urgent.map((s) => (
        <SpareRow key={s.e.id} s={s} onOpen={onOpen} />
      ))}
      {missing > 0 && <p className="cl-todo">{t.spares.noMin(missing)}</p>}
      <div className="cl-km__go">
        {!view && (
          <button type="button" className="btn btn--green" onClick={onAdd}>
            {t.spares.add}
          </button>
        )}
        {buy > 0 && (
          <button type="button" className="btn btn--ghost" onClick={onBuy}>
            {t.spares.buy} ({buy})
          </button>
        )}
      </div>
      {all.length > 0 && (
        <button type="button" className="cl-link" onClick={onAll}>
          {t.spares.all} ({t.spares.kinds(all.length)})
        </button>
      )}
    </section>
  )
}

export function AllSpares({ entries, onOpen, onClose }: { entries: Entry[]; onOpen: (id: string) => void; onClose: () => void }) {
  const [dept, setDept] = useState('all')
  const all = sparesOf(entries)
  const depts = [...new Set(all.map((s) => s.e.data.dept ?? ''))]
  const list = all.filter((s) => dept === 'all' || (s.e.data.dept ?? '') === dept)
  return (
    <Sheet title={`${t.kinds.spare.icon} ${t.spares.all}`} onClose={onClose}>
      {depts.length > 1 && (
        <div className="cl-filters" role="group" aria-label={t.spares.dept}>
          {['all', ...depts].map((d) => (
            <button key={d} type="button" aria-pressed={dept === d} onClick={() => setDept(d)}>
              {d === 'all' ? t.ui.all : d ? showValue(entries, 'spare', 'dept', d) : t.spares.noDept}
            </button>
          ))}
        </div>
      )}
      {list.length === 0 && <p className="cl-hint">{t.spares.none}</p>}
      {list.map((s) => (
        <SpareRow key={s.e.id} s={s} onOpen={onOpen} />
      ))}
    </Sheet>
  )
}

export function ShoppingList({ entries, onClose }: { entries: Entry[]; onClose: () => void }) {
  const [said, setSaid] = useState('')
  const rows = toBuy(entries).map(({ s, need }) => {
    const d = s.e.data
    const amount = need === null ? t.spares.needWait : `${t.spares.need} ${need}`
    return { id: s.e.id, name: [d.title, d.sku].filter(Boolean).join(', '), amount, from: [d.supplier, d.link].filter(Boolean).join(' · ') }
  })
  const text = [t.spares.buyTitle, ...rows.map((r) => `• ${r.name}\n  ${r.amount}${r.from ? `\n  ${r.from}` : ''}`)].join('\n')
  return (
    <Sheet title={t.spares.buy} onClose={onClose}>
      <p className="cl-hint">{rows.length ? t.spares.buyLead : t.spares.buyEmpty}</p>
      <ul className="cl-buy">
        {rows.map((r) => (
          <li key={r.id}>
            <strong dir="auto">{r.name}</strong>
            <span>{r.amount}</span>
            {r.from && <small dir="auto">{r.from}</small>}
          </li>
        ))}
      </ul>
      {rows.length > 0 && (
        <div className="cl-actions">
          <button
            type="button"
            className="btn btn--green"
            onClick={() => navigator.clipboard.writeText(text).then(() => setSaid(t.spares.copied), () => setSaid(t.spares.copyFailed))}
          >
            {t.spares.copy}
          </button>
          {'share' in navigator && (
            <button type="button" className="btn btn--ghost" onClick={() => void navigator.share({ text }).catch(() => {})}>
              {t.spares.share}
            </button>
          )}
        </div>
      )}
      <p role="status">{said}</p>
    </Sheet>
  )
}

const NUMBER = /^\d{1,7}(\.\d{1,3})?$/

/** כפתורי + ו-−, עם אפשרות להקליד */
function Stepper({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const step = (n: number) => onChange(String(Math.max(0, round((Number(value) || 0) + n))))
  return (
    <div className="cl-step" role="group" aria-label={label}>
      <button type="button" aria-label={t.spares.more} onClick={() => step(1)}>
        +
      </button>
      <input type="text" inputMode="decimal" dir="ltr" aria-label={label} value={value} onChange={(e) => onChange(e.target.value.trim())} />
      <button type="button" aria-label={t.spares.less} onClick={() => step(-1)}>
        −
      </button>
    </div>
  )
}

/** הכמות במלאי, עדכון שלה, ולאן החלקים הלכו */
export function SpareStock({ api, by, id, onOpen, may }: { api: CarLogApi; by: string; id: string; onOpen: (id: string) => void; may: boolean }) {
  const [to, setTo] = useState<string | null>(null)
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const s = sparesOf(api.entries).find((x) => x.e.id === id)
  if (!s) return null
  const tag = tagOf(s)
  const value = to ?? (s.qty === null ? '' : String(s.qty))
  const changed = to !== null && to !== '' && Number(to) !== s.qty

  async function save() {
    if (busy || !s) return
    if (!NUMBER.test(value)) return setError(t.spares.bad)
    setBusy(true)
    setError('')
    let from = s.e
    // ההפרש, ולא המספר הסופי: אם מישהו עדכן באותו רגע, שני העדכונים נספרים
    const delta = s.qty === null ? null : Number(value) - s.qty
    for (let tries = 3; ; tries--) {
      const qty = delta === null ? Number(value) + s.used : Number(from.data.qty) + delta
      const data: Data = { ...core(from.data), qty: String(Math.max(0, round(qty))), ...(why.trim() && { update: why.trim() }) }
      const r = await api.save({ id, base: from.version, kind: 'spare', data, by })
      if (r.ok) {
        setTo(null)
        setWhy('')
        break
      }
      if (r.current && tries > 0 && delta !== null && r.current.data.qty !== undefined && !r.current.data.cancelled) {
        from = r.current
        continue
      }
      setError(r.current ? t.conflict.title : r.offline ? t.ui.offlineEdit : (r.errors?.[0].text ?? r.error ?? t.loadError))
      break
    }
    setBusy(false)
  }

  return (
    <div className="cl-stock">
      <p className="cl-sum">
        {s.qty === null ? t.spares.unknown : <><bdi dir="ltr">{s.qty}</bdi> {t.spares.qty}</>} {tag && <span className={`cl-tag cl-tag--${tag.cls}`}>{tag.text}</span>}
      </p>
      {s.qty !== null && s.qty < 0 && <p className="cl-error">{t.spares.negative}</p>}
      {may && (
        <>
          <p>
            <strong>{t.spares.set}</strong>
          </p>
          <Stepper label={t.spares.set} value={value} onChange={setTo} />
        </>
      )}
      {changed && (
        <>
          <div className="cl-field">
            <label htmlFor="cl-why">{t.spares.why}</label>
            <input id="cl-why" type="text" dir="auto" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} />
            <p className="cl-hint">{t.spares.whyHint}</p>
          </div>
          <button type="button" className="btn btn--green" disabled={busy} onClick={() => void save()}>
            {busy ? t.ui.saving : t.spares.save}
          </button>
        </>
      )}
      {error && (
        <p className="cl-error" role="alert">
          {error}
        </p>
      )}
      {s.waiting.length > 0 && <h3 className="cl-sub">⚠️ {t.spares.waiting}</h3>}
      {s.waiting.map((e) => (
        <button key={e.id} type="button" className="cl-link" onClick={() => onOpen(e.id)}>
          {e.data.title}
        </button>
      ))}
      <h3 className="cl-sub">{t.spares.log}</h3>
      {s.uses.length === 0 && <p className="cl-hint">{t.spares.noLog}</p>}
      <ol className="cl-history">
        {s.uses.map(({ c, n }) => (
          <li key={c.id}>
            <button type="button" className="cl-link" onClick={() => onOpen(c.id)}>
              <bdi dir="ltr">−{n}</bdi> · {c.data.title}
            </button>
            <p className="cl-by">
              <bdi>{c.by}</bdi>, <Stamp iso={c.at} />
            </p>
          </li>
        ))}
      </ol>
    </div>
  )
}

type FieldProps = { f: FieldDef; value: string; error?: string; onChange: (v: string) => void }

/** כמה חלקים מהמלאי שימשו בתקלה או בשינוי */
export function UsedPicker({ entries, f, value, error, onChange }: FieldProps & { entries: Entry[] }) {
  const id = useId()
  const now = usedOf({ used: value })
  const list = sparesOf(entries)
  const set = (x: string, n: string) => {
    const rest = now.filter(([y]) => y !== x)
    const i = now.findIndex(([y]) => y === x)
    if (n !== '') rest.splice(i < 0 ? rest.length : i, 0, [x, Number(n) || 0])
    onChange(rest.map(([y, m]) => `${y}:${m}`).join(','))
  }
  return (
    <fieldset className="cl-field" data-invalid={error ? true : undefined}>
      <legend>{f.label}</legend>
      {now.map(([x, n]) => (
        <div key={x} className="cl-used">
          <strong dir="auto">{entries.find((e) => e.id === x)?.data.title ?? '?'}</strong>
          <Stepper label={f.label} value={String(n)} onChange={(v) => /^\d{0,5}$/.test(v) && set(x, v === '0' ? '' : v || '0')} />
        </div>
      ))}
      <select id={id} aria-label={f.label} value="" onChange={(e) => e.target.value && set(e.target.value, '1')}>
        <option value="">{t.ui.choose}</option>
        {list
          .filter((s) => !now.some(([x]) => x === s.e.id))
          .map((s) => (
            <option key={s.e.id} value={s.e.id}>
              {[s.e.data.title, s.e.data.sku, s.qty === null ? t.spares.unknown : `${s.qty} ${t.spares.qty}`].filter(Boolean).join(' · ')}
            </option>
          ))}
      </select>
      <p className="cl-hint">{f.hint}</p>
      {error && <p className="cl-error">{error}</p>}
    </fieldset>
  )
}

/** לאיזה חלק התקלה מחכה. אפשר לרשום במקום חלק שעוד לא ברשימה. */
export function SparePicker({ api, by, f, value, error, onChange }: FieldProps & { api: CarLogApi; by: string }) {
  const id = useId()
  const [adding, setAdding] = useState('')
  const [name, setName] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const chosen = idsIn(value)
  const list = sparesOf(api.entries)
  async function add() {
    if (busy || !name.trim()) return
    setBusy(true)
    const r = await api.save({ id: adding, base: 0, kind: 'spare', data: { title: name.trim() }, by })
    setBusy(false)
    if (!r.ok) return setProblem(r.offline ? t.ui.offlineEdit : (r.errors?.[0].text ?? r.error ?? t.loadError))
    onChange([...chosen, r.entry.id].join(','))
    setAdding('')
    setName('')
    setProblem('')
  }
  return (
    <fieldset className="cl-field" data-invalid={error ? true : undefined}>
      <legend>{f.label}</legend>
      {list.length === 0 && <p className="cl-hint">{t.spares.listEmpty}</p>}
      {list.map((s) => (
        <label key={s.e.id} className="cl-check">
          <input
            type="checkbox"
            checked={chosen.includes(s.e.id)}
            onChange={(e) => onChange((e.target.checked ? [...chosen, s.e.id] : chosen.filter((x) => x !== s.e.id)).join(','))}
          />
          <span>
            <strong dir="auto">{s.e.data.title}</strong>
            <small>{[note(s), s.qty === null ? t.spares.unknown : `${s.qty} ${t.spares.qty}`].filter(Boolean).join(' · ')}</small>
          </span>
        </label>
      ))}
      {!adding ? (
        <button type="button" className="cl-link" onClick={() => setAdding(crypto.randomUUID())}>
          {t.spares.notListed}
        </button>
      ) : (
        <div className="cl-newpart">
          <label htmlFor={id}>{t.spares.newName}</label>
          <input
            id={id}
            type="text"
            dir="auto"
            autoFocus
            maxLength={200}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              void add()
            }}
          />
          <button type="button" className="btn btn--ghost" disabled={busy || !name.trim()} onClick={() => void add()}>
            {busy ? t.ui.saving : t.spares.newSave}
          </button>
        </div>
      )}
      {problem && (
        <p className="cl-error" role="alert">
          {problem}
        </p>
      )}
      {error && <p className="cl-error">{error}</p>}
    </fieldset>
  )
}
