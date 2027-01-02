import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Gallery, PhotoPicker, type NewPhoto } from '../carlog/photos'
import { Sheet, Stamp } from '../carlog/Sheet'
import { changedFields, type Data, type FieldError } from '../carlog/model'
import { guide as t, type GuideField } from '../data/guide'
import { findItem, type GuideApi } from './client'
import { check, isDouble, isGone, itemOf, listOf, mayApprove, MAX_STEP_PHOTOS, needSource, normalize, partsIn, pointsOf, pointsText, proposers, shown, whyNotApprove, type Item, type ItemKind, type Point, type Row } from './model'

const HEBREW = /[\u0590-\u05ff]/
/** מספרים, יחידות וסימנים כמו ± נקראים משמאל לימין גם בתוך שורה בעברית */
export const Val = ({ children }: { children: string }) => <bdi dir={HEBREW.test(children) ? 'rtl' : 'ltr'}>{children}</bdi>
export const Missing = () => <span className="gd-missing">{t.missing}</span>

const nameOf = (api: GuideApi, id: string) => {
  const i = findItem(api, id)
  return i ? [shown(i).data.no, shown(i).data.title].filter(Boolean).join(' · ') : '?'
}

export function FieldValue({ api, f, v }: { api: GuideApi; f: GuideField; v: string | undefined }) {
  if (!v) return f.show ? <Missing /> : <>{f.options?.find((o) => o.id === '')?.label ?? '-'}</>
  if (f.type === 'photo' || f.type === 'photos') return <Gallery api={api} ids={listOf(v)} />
  if (f.type === 'points') return <>{listOf(v).length}</>
  if (f.type === 'parts' || f.type === 'bolts') {
    return (
      <>
        {listOf(v).map((id) => (
          <span key={id} className="gd-line">
            {nameOf(api, id)}
          </span>
        ))}
      </>
    )
  }
  return <Val>{f.options?.find((o) => o.id === v)?.label ?? (f.unit ? `${v} ${f.unit}` : v)}</Val>
}

export function StatusTag({ i }: { i: Item }) {
  const p = i.pending
  if (!p) return null
  const text = p.status === 'returned' ? t.ui.returned : p.status === 'half' ? t.ui.half : p.data.cancelled ? t.ui.removed : i.approved ? t.ui.pending : t.ui.draft
  return <span className={`gd-tag gd-tag--${p.status}`}>{text}</span>
}

type FormProps = { api: GuideApi; kind: ItemKind; asm: string | null; item?: Item; start?: Data; onClose: () => void; onSaved: (text: string) => void }

/** הצעה חדשה או שינוי. מתחילים מההצעה האחרונה, כדי לא לדרוס מה שמישהו אחר הציע. */
export function ItemForm({ api, kind, asm, item, start, onClose, onSaved }: FormProps) {
  const [id] = useState(() => item?.id ?? crypto.randomUUID())
  const [prev] = useState<Row | undefined>(() => item?.rows.at(-1))
  const [data, setData] = useState<Data>(() => prev?.data ?? start ?? {})
  const [source, setSource] = useState('')
  const [note, setNote] = useState('')
  const [added, setAdded] = useState<NewPhoto[]>([])
  const [errors, setErrors] = useState<FieldError[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const { me } = api
  const asmItem = kind === 'asm' ? item : findItem(api, asm ?? '')
  const system = kind === 'asm' ? data.system : asmItem && shown(asmItem).data.system
  const approver = mayApprove(me, system)
  const set = (f: string, v: string) => {
    setData((d) => ({ ...d, [f]: v }))
    setErrors((e) => e.filter((x) => x.field !== f))
  }
  useEffect(() => {
    if (errors.length) form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid] input')?.focus()
  }, [errors])

  const build = () => {
    const photos = kind === 'view' ? (added.length ? { photo: added.at(-1)!.id } : {}) : kind === 'step' ? { photos: [...listOf(data.photos), ...added.map((p) => p.id)].join(',') } : {}
    return normalize(kind, { ...data, ...photos })
  }
  const next = build()
  const sourceNeeded = needSource(prev?.data ?? {}, next).length > 0
  // איך ההצעה תיראה אחרי השמירה, כדי לדעת אם מותר לשומר גם לאשר
  const fake = { id, kind, asm, version: (prev?.version ?? 0) + 1, status: 'draft', data: next, byId: me?.id ?? '' } as Row
  const after = itemOf([...(item?.rows ?? []), fake])
  const canBoth = approver && !whyNotApprove(after, asmItem ?? after, me) && (kind !== 'bolt' || !!next.critical) && !isDouble(asmItem ?? after)

  async function send(both: boolean) {
    if (busy) return
    const bad = check(kind, next)
    if (sourceNeeded && !source.trim()) bad.push({ field: 'source', text: t.errors.source })
    setErrors(bad)
    setMessage('')
    if (bad.length) return
    setBusy(true)
    const fail = (error: string, list?: FieldError[]) => {
      setBusy(false)
      if (list) setErrors(list)
      setMessage(error)
    }
    for (const p of kind === 'view' ? added.slice(-1) : added) {
      if (p.sent) continue
      const r = await api.sendPhoto(p.id, p.url)
      if (!r.ok) return fail(r.error)
      p.sent = true
    }
    const r = await api.act({ act: 'save', id, base: prev?.version ?? 0, kind, asm, data: next, source, note })
    if (!r.ok) return fail(r.error, r.errors)
    if (!both) return onSaved(t.ui.proposed)
    const a = await api.act({ act: 'approve', id, base: r.rows[0].version })
    onSaved(a.ok ? t.ui.approvedToast : `${t.ui.proposed}. ${a.error}`)
  }

  const fields = t.fields[kind].filter((f) => f.id !== 'critical' || approver)
  const sided = asmItem && shown(asmItem).data.sided === 'yes'
  return (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault()
        void send(false)
      }}
    >
      {fields
        .filter((f) => f.id !== 'side' || sided)
        .map((f) => (
          <Input key={f.id} api={api} asm={asm} f={f} data={data} error={errors.find((e) => e.field === f.id)?.text} added={added} setAdded={setAdded} onChange={(v) => set(f.id, v)} />
        ))}
      {sourceNeeded && (
        <Input api={api} asm={asm} f={{ id: 'source', label: t.ui.source, hint: t.ui.sourceHint }} data={{ source }} error={errors.find((e) => e.field === 'source')?.text} added={[]} setAdded={setAdded} onChange={(v) => { setSource(v); setErrors((e) => e.filter((x) => x.field !== 'source')) }} />
      )}
      {prev && <Input api={api} asm={asm} f={{ id: 'note', label: t.ui.why }} data={{ note }} added={[]} setAdded={setAdded} onChange={setNote} />}
      {message && (
        <p className="cl-error cl-error--box" role="alert">
          {message}
        </p>
      )}
      <div className="cl-actions">
        {canBoth && (
          <button type="button" className="btn btn--green cl-submit" disabled={busy} onClick={() => void send(true)}>
            {busy ? t.ui.saving : t.ui.saveApprove}
          </button>
        )}
        <button type="submit" className={`btn ${canBoth ? 'btn--ghost' : 'btn--green'} cl-submit`} disabled={busy}>
          {busy ? t.ui.saving : t.ui.propose}
        </button>
        <button type="button" className="cl-link" onClick={onClose}>
          {t.ui.cancel}
        </button>
      </div>
    </form>
  )
}

type InputProps = { api: GuideApi; asm: string | null; f: GuideField; data: Data; error?: string; added: NewPhoto[]; setAdded: (f: (l: NewPhoto[]) => NewPhoto[]) => void; onChange: (v: string) => void }

function Input({ api, asm, f, data, error, added, setAdded, onChange }: InputProps) {
  const id = useId()
  const v = data[f.id] ?? ''
  const described = [f.hint && `${id}h`, error && `${id}e`].filter(Boolean).join(' ') || undefined
  const notes = (
    <>
      {f.hint && (
        <p id={`${id}h`} className="cl-hint">
          {f.hint}
        </p>
      )}
      {error && (
        <p id={`${id}e`} className="cl-error">
          {error}
        </p>
      )}
    </>
  )
  if (f.type === 'photo' || f.type === 'photos') {
    const saved = listOf(v)
    return (
      <>
        <PhotoPicker api={api} saved={f.type === 'photo' && added.length ? [] : saved} added={added} max={f.type === 'photo' ? 1 : MAX_STEP_PHOTOS} onDrop={(x) => onChange(saved.filter((y) => y !== x).join(','))} onAdded={setAdded} />
        {notes}
      </>
    )
  }
  if (f.type === 'points') return <PointEditor api={api} asm={asm!} photo={data.photo} added={added.at(-1)?.url} value={v} onChange={onChange} />
  if (f.type === 'choice' || f.type === 'bolts') {
    const many = f.type === 'bolts'
    const options = many ? partsIn(api.items, asm!, 'bolt').map((b) => ({ id: b.id, label: nameOf(api, b.id) })) : f.options!
    const on = listOf(v)
    if (many && !options.length) return null
    return (
      <fieldset className="cl-field" aria-describedby={described} data-invalid={error ? true : undefined}>
        <legend>{f.label}</legend>
        <div className={many ? 'gd-checks' : 'cl-choices'}>
          {options.map((o) => (
            <label key={o.id} className={many ? 'cl-check gd-check' : 'cl-choice'}>
              <input
                type={many ? 'checkbox' : 'radio'}
                name={id}
                checked={many ? on.includes(o.id) : v === o.id}
                onChange={(e) => onChange(many ? (e.target.checked ? [...on, o.id] : on.filter((x) => x !== o.id)).join(',') : o.id)}
              />
              <span>
                <strong>{o.label}</strong>
              </span>
            </label>
          ))}
        </div>
        {notes}
      </fieldset>
    )
  }
  const props = { id, value: v, 'aria-invalid': !!error, 'aria-describedby': described, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }
  return (
    <div className="cl-field">
      <label htmlFor={id}>{f.label}</label>
      {f.type === 'area' ? (
        <textarea rows={2} maxLength={1000} dir="auto" {...props} />
      ) : f.type === 'select' || f.type === 'parts' ? (
        <select {...props}>
          <option value="">{f.type === 'parts' ? t.ui.none : t.ui.choose}</option>
          {(f.type === 'parts' ? partsIn(api.items, asm!, 'part').map((p) => ({ id: p.id, label: nameOf(api, p.id) })) : f.options!).map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input type="text" maxLength={f.id === 'source' ? 300 : 1000} dir={f.type === 'number' || f.id === 'no' ? 'ltr' : 'auto'} inputMode={f.type === 'number' ? 'decimal' : undefined} {...props} />
      )}
      {notes}
    </div>
  )
}

/** טעינה של תמונה אחת מהמדריך */
export function GuideImage({ api, id, alt }: { api: GuideApi; id: string; alt: string }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let on = true
    setUrl('')
    setFailed(false)
    api.photo(id).then((u) => on && setUrl(u), () => on && setFailed(true))
    return () => void (on = false)
  }, [api.photo, id])
  return url ? <img src={url} alt={alt} /> : <span className="gd-noimg">{failed ? t.errors.noPhoto : t.ui.loading}</span>
}

const dot = (p: Point) => ({ left: `${p.x}%`, top: `${p.y}%` })

function PointEditor({ api, asm, photo, added, value, onChange }: { api: GuideApi; asm: string; photo?: string; added?: string; value: string; onChange: (v: string) => void }) {
  const parts = partsIn(api.items, asm, 'part')
  const [pick, setPick] = useState('')
  const points = pointsOf({ points: value })
  if (!photo && !added) return null
  const set = (list: Point[]) => onChange(pointsText(list))
  return (
    <div className="cl-field">
      <p>
        <strong>{t.ui.points}</strong>
      </p>
      {parts.length === 0 ? (
        <p className="cl-hint">{t.ui.noParts}</p>
      ) : (
        <>
          <p className="cl-hint">{t.ui.pointsHelp}</p>
          <select aria-label={t.ui.pointPart} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{t.ui.pointPart}</option>
            {parts.map((p) => (
              <option key={p.id} value={p.id}>
                {points.some((x) => x.part === p.id) ? '✓ ' : ''}
                {nameOf(api, p.id)}
              </option>
            ))}
          </select>
          <div
            className={`gd-view${pick ? ' gd-view--pick' : ''}`}
            onClick={(e) => {
              if (!pick || (e.target as Element).closest('button')) return
              const r = e.currentTarget.getBoundingClientRect()
              const at = (n: number, size: number) => Math.min(100, Math.max(0, (n / size) * 100))
              set([...points, { part: pick, x: at(e.clientX - r.left, r.width), y: at(e.clientY - r.top, r.height) }])
              setPick('')
            }}
          >
            {added ? <img src={added} alt="" /> : <GuideImage api={api} id={photo!} alt="" />}
            {points.map((p, n) => (
              <button key={n} type="button" className="gd-dot" style={dot(p)} aria-label={`${n + 1}: ${nameOf(api, p.part)}`} onClick={() => set(points.filter((_, x) => x !== n))}>
                {n + 1}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** השרטוט עם הנקודות. לחיצה על נקודה פותחת את החלק. */
export function View({ api, item, onPart }: { api: GuideApi; item: Item; onPart: (id: string) => void }) {
  const d = shown(item).data
  const points = pointsOf(d)
  return (
    <>
      <div className="gd-view">
        <GuideImage api={api} id={d.photo} alt={d.title} />
        {points.map((p, n) => (
          <button key={n} type="button" className="gd-dot" style={dot(p)} aria-label={`${n + 1}: ${nameOf(api, p.part)}`} onClick={() => onPart(p.part)}>
            {n + 1}
          </button>
        ))}
      </div>
      {points.length > 0 && (
        <ol className="gd-legend">
          {points.map((p, n) => (
            <li key={n}>
              <button type="button" className="cl-link" onClick={() => onPart(p.part)}>
                {n + 1}. {nameOf(api, p.part)}
              </button>
            </li>
          ))}
        </ol>
      )}
    </>
  )
}

/** חלון של פריט אחד: הערכים והמקורות, ההצעה שמחכה, אישור והיסטוריה */
export function ItemSheet({ api, item, onClose, onSaved, children }: { api: GuideApi; item: Item; onClose: () => void; onSaved: (text: string) => void; children?: ReactNode }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'return' | 'remove'>('view')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const asm = item.kind === 'asm' ? item : findItem(api, item.asm ?? '')
  if (!asm) return null
  const now = shown(item)
  const p = item.pending
  const lead = mayApprove(api.me, shown(asm).data.system)
  const no = whyNotApprove(item, asm, api.me)
  const undecided = item.kind === 'bolt' && !!p && !p.data.critical && !p.data.cancelled
  const last = item.rows.at(-1)!
  const fields = t.fields[item.kind]

  async function run(action: { act: string; [k: string]: unknown }, ok: string) {
    setBusy(true)
    setError('')
    const r = await api.act({ id: item.id, base: last.version, ...action })
    setBusy(false)
    if (!r.ok) return setError(r.errors?.[0].text ?? r.error)
    onSaved(r.rows[0]?.status === 'half' ? t.ui.approvedOne : ok)
  }
  const title = `${t.kinds[item.kind].one}: ${now.data.title}`
  if (mode === 'edit') {
    return (
      <Sheet title={t.ui.edit} onClose={onClose}>
        <ItemForm api={api} kind={item.kind} asm={item.asm} item={item} onClose={() => setMode('view')} onSaved={onSaved} />
      </Sheet>
    )
  }
  // כשלכל הערכים אותו מקור, כותבים אותו פעם אחת
  const from = [...new Set(Object.values(now.src).filter(Boolean))]
  const same = from.length === 1
  const diff = p && item.approved ? changedFields(item.approved.data, p.data) : []
  return (
    <Sheet title={title} onClose={onClose}>
      {!item.approved && <p className="gd-draft">{t.ui.draft}</p>}
      <dl className="gd-dl">
        {fields
          .filter((f) => f.show || now.data[f.id])
          .map((f) => (
            <div key={f.id}>
              <dt>{f.label}</dt>
              <dd>
                <FieldValue api={api} f={f} v={now.data[f.id]} />
                {!same && now.data[f.id] && now.src[f.id] && (
                  <small>
                    {t.ui.source}: <bdi>{now.src[f.id]}</bdi>
                  </small>
                )}
              </dd>
            </div>
          ))}
      </dl>
      {same && (
        <p className="cl-hint">
          {t.ui.source}: <bdi>{from[0]}</bdi>
        </p>
      )}
      {p && (
        <section className="gd-offer">
          <StatusTag i={item} />
          {p.status === 'returned' && p.note && <p className="cl-update">{p.note}</p>}
          {p.data.cancelled && (
            <p>
              {t.ui.removed}: <bdi>{p.data.cancelled}</bdi>
            </p>
          )}
          {diff
            .filter((x) => x !== 'cancelled')
            .map((x) => {
              const f = fields.find((y) => y.id === x)!
              return (
                <div key={x} className="gd-diff">
                  <strong>{f.label}</strong>
                  <p>
                    {t.ui.now}: <FieldValue api={api} f={f} v={item.approved?.data[x]} />
                  </p>
                  <p className="gd-diff__new">
                    {t.ui.offered}: <FieldValue api={api} f={f} v={p.data[x]} />
                  </p>
                  {p.src[x] && (
                    <small>
                      {t.ui.source}: <bdi>{p.src[x]}</bdi>
                    </small>
                  )}
                </div>
              )
            })}
          {p.status !== 'returned' && (
            <>
              {undecided && lead && <p className="cl-todo">{t.errors.decide}</p>}
              {no && lead && <p className="cl-todo">{no}</p>}
              {!no && !undecided && (
                <button type="button" className="btn btn--green cl-submit" disabled={busy} onClick={() => void run({ act: 'approve' }, t.ui.approvedToast)}>
                  {busy ? t.ui.saving : isDouble(asm) && p.status === 'draft' ? t.ui.approveFirst : t.ui.approve}
                </button>
              )}
              {lead && mode === 'view' && (
                <button type="button" className="btn btn--ghost" onClick={() => setMode('return')}>
                  {t.ui.return}
                </button>
              )}
            </>
          )}
        </section>
      )}
      {(mode === 'return' || mode === 'remove') && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void run(mode === 'return' ? { act: 'return', note: text } : { act: 'save', kind: item.kind, data: { ...last.data, cancelled: text } }, mode === 'return' ? t.ui.saved : t.ui.proposed)
          }}
        >
          <div className="cl-field">
            <label htmlFor="gd-why">{mode === 'return' ? t.ui.returnWhy : t.ui.removeWhy}</label>
            <textarea id="gd-why" rows={2} dir="auto" autoFocus maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <button type="submit" className="btn btn--green cl-submit" disabled={busy || !text.trim()}>
            {mode === 'return' ? t.ui.return : t.ui.propose}
          </button>
        </form>
      )}
      {error && (
        <p className="cl-error cl-error--box" role="alert">
          {error}
        </p>
      )}
      {children}
      {!isGone(item) && (
        <div className="cl-actions">
          <button type="button" className={`btn ${undecided && lead ? 'btn--green' : 'btn--ghost'}`} onClick={() => setMode('edit')}>
            {t.ui.edit}
          </button>
          {item.approved && mode === 'view' && (
            <button type="button" className="cl-link" onClick={() => setMode('remove')}>
              {t.ui.remove}
            </button>
          )}
        </div>
      )}
      <Versions api={api} item={item} />
    </Sheet>
  )
}

function Versions({ api, item }: { api: GuideApi; item: Item }) {
  return (
    <details className="cl-more">
      <summary>
        {t.ui.versions} ({item.rows.length})
      </summary>
      <ul className="cl-history">
        {[...item.rows].reverse().map((r) => {
          const n = item.rows.indexOf(r)
          const changed = r.status === 'draft' ? changedFields(item.rows[n - 1]?.data ?? {}, r.data) : []
          const before = itemOf(item.rows.slice(0, n + 1))
          const self = r.status === 'approved' && proposers({ ...before, approved: [...item.rows.slice(0, n)].reverse().find((x) => x.status === 'approved') ?? null }).some((x) => x.byId === r.byId)
          return (
            <li key={r.version}>
              <strong>
                <bdi>{r.by}</bdi> {t.ui.by[r.status]}
              </strong>{' '}
              · <Stamp iso={r.at} />
              {self && <p className="cl-todo">{t.ui.self}</p>}
              {r.note && <p dir="auto">{r.note}</p>}
              {changed.length > 0 && (
                <ul>
                  {changed.map((x) => {
                    const f = t.fields[item.kind].find((y) => y.id === x)
                    return (
                      <li key={x}>
                        {f?.label ?? t.ui.remove}: {f && f.type !== 'photo' && f.type !== 'photos' ? <FieldValue api={api} f={f} v={r.data[x]} /> : f ? '✓' : <bdi>{r.data[x]}</bdi>}
                        {r.src[x] && r.data[x] && (
                          <small>
                            {' '}
                            ({t.ui.source}: <bdi>{r.src[x]}</bdi>)
                          </small>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </details>
  )
}
