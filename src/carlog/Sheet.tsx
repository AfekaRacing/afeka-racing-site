import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { carLog as t, type FieldDef } from '../data/carLog'
import { Gallery, photoBody, PhotoPicker, type NewPhoto } from './photos'
import { loadDraft, saveDraft, type CarLogApi, type Draft } from './client'
import { CARD, CARD_ID, carState, changedFields, check, core, mergeMine, needsApproval, normalize, photosOf, sameName, tripKm, type CardGroup, type Data, type Entry, type FieldError, type Kind, type Version } from './model'

export const when = (iso: string) =>
  new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' })

function ago(iso: string) {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  if (min < 1) return t.ui.now
  if (min < 60) return t.ui.minutesAgo(min)
  if (min < 24 * 60) return t.ui.hoursAgo(Math.floor(min / 60))
  return ''
}
/** תאריך ושעה מדויקים, ולידם "לפני כמה זמן" ביממה הראשונה */
export function Stamp({ iso }: { iso: string }) {
  const near = ago(iso)
  return (
    <time dateTime={iso} className="cl-time">
      {when(iso)}
      {near && ` (${near})`}
    </time>
  )
}

export const kmText = (n: number) => `${n.toLocaleString('he-IL', { maximumFractionDigits: 1 })} ${t.card.km}`

/** חלון שעולה מלמטה בטלפון ובאמצע המסך במחשב */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    document.documentElement.classList.add('cl-lock')
    return () => document.documentElement.classList.remove('cl-lock')
  }, [])
  return (
    <dialog
      ref={ref}
      className="cl-sheet"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="cl-sheet__head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="cl-x" onClick={onClose} aria-label={t.ui.close}>
          ✕
        </button>
      </div>
      <div className="cl-sheet__body">{children}</div>
    </dialog>
  )
}

function Field({ f, value, error, onChange }: { f: FieldDef; value: string; error?: string; onChange: (v: string) => void }) {
  const id = useId()
  const described = [f.hint && `${id}h`, error && `${id}e`].filter(Boolean).join(' ') || undefined
  const messages = (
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
  if (f.type === 'choice') {
    return (
      <fieldset className="cl-field" aria-describedby={described} data-invalid={error ? true : undefined}>
        <legend>{f.label}</legend>
        <div className="cl-choices">
          {f.options!.map((o) => (
            <label key={o.id} className={`cl-choice cl-choice--${o.id}`}>
              <input
                type="radio"
                name={id}
                checked={value === o.id}
                onChange={() => onChange(o.id)}
                // לחיצה שנייה מבטלת בחירה בשדה שהוא לא חובה
                onClick={() => value === o.id && f.optional && onChange('')}
              />
              <span>
                <strong>{o.label}</strong>
                {o.note && <small>{o.note}</small>}
              </span>
            </label>
          ))}
        </div>
        {messages}
      </fieldset>
    )
  }
  const props = {
    id,
    value,
    dir: 'auto' as const,
    maxLength: 1000,
    'aria-invalid': !!error,
    'aria-describedby': described,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  }
  return (
    <div className="cl-field">
      <label htmlFor={id}>{f.label}</label>
      {f.type === 'area' ? (
        <textarea rows={3} {...props} />
      ) : f.type === 'date' ? (
        <input {...props} type="date" />
      ) : (
        <input type="text" inputMode={f.type === 'number' ? 'decimal' : undefined} {...props} />
      )}
      {messages}
    </div>
  )
}

const labelOf = (kind: Kind, f: string) =>
  [...t.forms[kind].main, ...t.forms[kind].more, ...t.closeForm, t.approvedBy, t.beforeForm].find((x) => x.id === f)?.label ??
  (f === 'photos' ? t.photos.many : f === 'cancelled' ? t.ui.cancelReason : f === 'status' ? t.ui.statusField : f)

const showValue = (kind: Kind, f: string, v: string | undefined) => {
  if (!v) return t.ui.empty
  if (f === 'status') return t.status[v] ?? v
  if (f === 'photos') return String(v.split(',').length)
  if (f === 'date') return v.split('-').reverse().join('.')
  return [...t.forms[kind].main, ...t.forms[kind].more, t.beforeForm].find((x) => x.id === f)?.options?.find((o) => o.id === v)?.label ?? v
}

/** איזה שדה שייך לאיזו דרך מדידה */
const DISTANCE_FIELDS: Record<string, string> = { km: 'km', odoStart: 'odo', odoEnd: 'odo', laps: 'laps', lapKm: 'laps' }

type EditorProps = {
  api: CarLogApi
  by: string
  id: string
  kind: Kind
  /** הגרסה שממנה התחילה העריכה. null בדיווח חדש. */
  base: Entry | null
  start: Data
  main: FieldDef[]
  more?: FieldDef[]
  submit?: string
  photos?: boolean
  /** עדכון: רק מוסיף, ולכן התנגשות נפתרת לבד */
  append?: boolean
  onDraft?: (d: Data) => void
  onChangeName?: () => void
  onDone: (e: Entry | null) => void
}

function Editor({ api, by, id, kind, base: base0, start, main, more = [], submit = t.ui.save, photos = false, append = false, onDraft, onChangeName, onDone }: EditorProps) {
  const [base, setBase] = useState(base0)
  const [data, setData] = useState(start)
  const [errors, setErrors] = useState<FieldError[]>([])
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState('')
  const [added, setAdded] = useState<NewPhoto[]>([])
  const own = !base0 || kind === 'card' || sameName(base0.createdBy, by)
  const [conflict, setConflict] = useState<Entry | null>(null)
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (errors.length) form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid] input')?.focus()
  }, [errors])

  const set = (f: string, v: string) => {
    const next = { ...data, [f]: v }
    setData(next)
    setErrors((e) => e.filter((x) => x.field !== f))
    onDraft?.(next)
  }

  const withPhotos = (d: Data) => normalize(kind, { ...d, photos: [...photosOf(d), ...added.map((p) => p.id)].join(',') })

  async function send(from: Entry | null, raw: Data, tries = 3) {
    const next = withPhotos(raw)
    const bad = check(kind, from?.data ?? null, next, own)
    if (append && !next.update && !added.length) bad.push({ field: 'update', text: t.ui.updateEmpty })
    setErrors(bad)
    setMessage('')
    if (bad.length) return
    for (const p of added.filter((x) => !x.sent)) {
      setSaving(t.photos.sending)
      const failed = await api.sendPhoto({ photo: p.id, entry: id, jpeg: photoBody(p), by })
      if (failed) {
        setSaving('')
        return setMessage(failed)
      }
      // נשמר על האובייקט עצמו, כדי שניסיון נוסף לא יעלה אותה שוב
      p.sent = true
    }
    setSaving(t.ui.saving)
    const r = await api.save({ id, base: from?.version ?? 0, kind, data: next, by })
    setSaving('')
    if (r.ok) return onDone(r.entry)
    if (r.current && append && tries > 0 && !r.current.data.cancelled) {
      const merged = mergeMine(core(from?.data ?? {}), core(r.current.data), next)
      setBase(r.current)
      return send(r.current, merged, tries - 1)
    }
    if (r.current) return setConflict(r.current)
    if (r.errors) setErrors(r.errors)
    setMessage(r.offline ? (base0 ? t.ui.offlineEdit : t.ui.offline) : (r.error ?? t.loadError))
  }

  if (conflict) {
    const baseData = core(base?.data ?? {})
    const mine = withPhotos(data)
    const theirs = changedFields(baseData, core(conflict.data))
    const rows = [...new Set([...theirs, ...changedFields(baseData, mine)])]
    return (
      <div className="cl-conflict" role="alert">
        <h3>{t.conflict.title}</h3>
        <p>
          {t.conflict.who} <bdi>{conflict.by}</bdi>, <Stamp iso={conflict.at} />
        </p>
        <dl>
          {rows.map((f) => (
            <div key={f}>
              <dt>{labelOf(kind, f)}</dt>
              <dd>
                {t.conflict.theirs}: <strong dir="auto">{showValue(kind, f, conflict.data[f])}</strong>
              </dd>
              {(mine[f] ?? '') !== (baseData[f] ?? '') && (
                <dd>
                  {t.conflict.mine}: <strong dir="auto">{showValue(kind, f, mine[f])}</strong>
                </dd>
              )}
            </div>
          ))}
        </dl>
        <div className="cl-actions">
          {!conflict.data.cancelled && (
            <button
              type="button"
              className="btn btn--green"
              onClick={() => {
                const merged = mergeMine(baseData, core(conflict.data), mine)
                setBase(conflict)
                setData(merged)
                setConflict(null)
                void send(conflict, merged)
              }}
            >
              {t.conflict.keepMine}
            </button>
          )}
          <button type="button" className="btn btn--ghost" onClick={() => onDone(null)}>
            {t.conflict.drop}
          </button>
        </div>
      </div>
    )
  }

  const shown = (f: FieldDef) =>
    f.id === 'limit'
      ? data.severity === 'S2'
      : kind !== 'trip' || !DISTANCE_FIELDS[f.id] || DISTANCE_FIELDS[f.id] === data.by
  const km = kind === 'trip' && data.by !== 'km' ? tripKm(normalize(kind, data)) : null
  const field = (f: FieldDef) => (
    <Field key={f.id} f={f} value={data[f.id] ?? ''} error={errors.find((e) => e.field === f.id)?.text} onChange={(v) => set(f.id, v)} />
  )
  const known = new Set([...main, ...more].map((f) => f.id))
  const approval = needsApproval(kind, base?.data ?? null, normalize(kind, data))
  // שגיאה בשדה שלא מוצג בטופס הזה חייבת להופיע בכל זאת
  const loose = errors.filter((e) => !known.has(e.field) && !(approval && e.field === 'approvedBy'))
  return (
    <form
      ref={form}
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (!saving) void send(base, data)
      }}
    >
      {main.filter(shown).map(field)}
      {km !== null && (
        <p className="cl-sum" role="status">
          {kmText(km)}
        </p>
      )}
      {more.length > 0 && (
        <details className="cl-more" open={more.some((f) => start[f.id]) || undefined}>
          <summary>{t.ui.more}</summary>
          {more.map(field)}
        </details>
      )}
      {approval && field(t.approvedBy)}
      {photos && (
        <PhotoPicker
          api={api}
          saved={photosOf(data).filter((p) => !added.some((a) => a.id === p))}
          added={added}
          onDrop={own ? (p) => set('photos', photosOf(data).filter((x) => x !== p).join(',')) : undefined}
          onAdded={setAdded}
        />
      )}
      <div role="alert">
        {loose.map((e) => (
          <p key={e.field} className="cl-error">
            {e.text}
          </p>
        ))}
        {message && <p className="cl-error cl-error--box">{message}</p>}
      </div>
      <p className="cl-signed">
        {t.ui.signedAs}{' '}
        <strong>
          <bdi>{by}</bdi>
        </strong>
        {onChangeName && (
          <button type="button" className="cl-link" onClick={onChangeName}>
            {t.ui.changeName}
          </button>
        )}
      </p>
      <button type="submit" className="btn btn--green cl-submit" disabled={!!saving}>
        {saving || submit}
      </button>
    </form>
  )
}

/** דיווח חדש: בוחרים סוג, כותבים משפט, שומרים */
type NewReportProps = { api: CarLogApi; by: string; first?: Kind; onClose: () => void; onChangeName: () => void; onSaved: (e: Entry) => void }

const blank = (kind: Kind): Draft => ({ id: crypto.randomUUID(), kind, data: kind === 'trip' ? { by: 'km' } : {} })
const REPORTS: Kind[] = ['fault', 'trip', 'change', 'note']

export function NewReport({ api, by, first, onClose, onChangeName, onSaved }: NewReportProps) {
  // first: נפתח מכפתור של סוג מסוים. טיוטה מסוג אחר נשארת שמורה עד שכותבים משהו חדש.
  const [draft, setDraft] = useState<Draft | null>(() => {
    const d = loadDraft()
    return first && d?.kind !== first ? blank(first) : d
  })
  const [resumed, setResumed] = useState(() => !!draft && draft.id === loadDraft()?.id)
  const pick = (kind: Kind) => setDraft(blank(kind))
  const reset = () => {
    saveDraft(null)
    setDraft(null)
    setResumed(false)
  }
  if (!draft) {
    return (
      <Sheet title={t.ui.reportTitle} onClose={onClose}>
        <div className="cl-kinds">
          {REPORTS.map((k) => (
            <button key={k} type="button" className={`cl-kind cl-kind--${k}`} onClick={() => pick(k)}>
              <span aria-hidden="true">{t.kinds[k].icon}</span>
              <strong>{t.kinds[k].add}</strong>
              <small>{t.kinds[k].hint}</small>
            </button>
          ))}
        </div>
      </Sheet>
    )
  }
  const { more } = t.forms[draft.kind]
  const blocked = draft.kind === 'trip' && carState(api.entries).state === 'blocked'
  const main = blocked ? [...t.forms.trip.main, t.beforeForm] : t.forms[draft.kind].main
  return (
    <Sheet title={`${t.kinds[draft.kind].icon} ${t.kinds[draft.kind].label}`} onClose={onClose}>
      <button type="button" className="cl-link" onClick={reset}>
        {resumed ? `${t.ui.draft} ${t.ui.clearDraft}` : t.ui.back}
      </button>
      <Editor
        key={draft.id}
        api={api}
        by={by}
        id={draft.id}
        kind={draft.kind}
        base={null}
        start={draft.data}
        main={main}
        more={more}
        photos
        onChangeName={onChangeName}
        onDraft={(data) => saveDraft(Object.values(data).some((v) => v.trim()) ? { ...draft, data } : null)}
        onDone={(e) => {
          saveDraft(null)
          if (e) onSaved(e)
          else onClose()
        }}
      />
    </Sheet>
  )
}

type Mode = 'view' | 'update' | 'edit' | 'close' | 'cancel' | 'start' | 'reopen'

export function EntryDetails({ api, by, entry, onClose, onSaved }: { api: CarLogApi; by: string; entry: Entry; onClose: () => void; onSaved: (e: Entry) => void }) {
  const [mode, setMode] = useState<Mode>('view')
  // העריכה נצמדת לגרסה שהייתה על המסך כשהתחילו, כדי לזהות אם מישהו עדכן בינתיים
  const [base, setBase] = useState(entry)
  const { kind, data } = entry
  const go = (m: Mode) => {
    setBase(entry)
    setMode(m)
  }
  const active = kind === 'fault' && !data.cancelled && data.status !== 'closed'
  const own = sameName(entry.createdBy, by)

  if (mode !== 'view') {
    const now = core(base.data)
    const forms = {
      update: { title: t.ui.addUpdate, main: t.updateForm, more: [], start: now },
      edit: { title: t.ui.edit, ...t.forms[kind], start: now },
      close: { title: t.ui.closeFault, main: t.closeForm, more: [], start: { ...now, status: 'closed' } },
      cancel: { title: t.ui.cancel, main: t.cancelForm, more: [], start: now },
      start: { title: t.ui.start, main: [{ id: 'owner', label: 'מי מטפל?' }], more: [], start: { ...now, status: 'working', owner: now.owner ?? by } },
      reopen: {
        title: t.ui.reopen,
        main: own ? [...t.reopenForm, ...t.forms.fault.main] : t.reopenForm,
        more: own ? t.forms.fault.more : [],
        start: { ...now, status: 'open' },
      },
    }[mode]
    return (
      <Sheet title={forms.title} onClose={onClose}>
        <button type="button" className="cl-link" onClick={() => setMode('view')}>
          {t.ui.back}
        </button>
        <Editor
          key={mode}
          api={api}
          by={by}
          id={base.id}
          kind={kind}
          base={base}
          start={forms.start as Data}
          main={mode === 'cancel' ? [{ ...t.cancelForm[0] }] : forms.main}
          more={forms.more}
          photos={mode !== 'cancel' && mode !== 'start'}
          append={mode === 'update'}
          onDone={(e) => (e ? onSaved(e) : setMode('view'))}
        />
      </Sheet>
    )
  }

  const rows = Object.keys(data).filter((f) => !['title', 'cancelled', 'update', 'photos'].includes(f))
  return (
    <Sheet title={`${t.kinds[kind].icon} ${t.kinds[kind].label}`} onClose={onClose}>
      <p className="cl-detail__title" dir="auto">
        {data.title}
      </p>
      {data.cancelled && (
        <p className="cl-cancelled">
          {t.ui.cancelled}: <bdi>{data.cancelled}</bdi>
        </p>
      )}
      {kind === 'trip' && <p className="cl-sum">{kmText(tripKm(data) ?? 0)}</p>}
      <Gallery api={api} ids={photosOf(data)} />
      <dl className="cl-dl">
        {rows.map((f) => (
          <div key={f}>
            <dt>{labelOf(kind, f)}</dt>
            <dd dir="auto">{showValue(kind, f, data[f])}</dd>
          </div>
        ))}
        <div>
          <dt>{t.ui.reported}</dt>
          <dd>
            <bdi>{entry.createdBy}</bdi>, <Stamp iso={entry.createdAt} />
          </dd>
        </div>
        {entry.version > 1 && (
          <div>
            <dt>{t.ui.updated}</dt>
            <dd>
              <bdi>{entry.by}</bdi>, <Stamp iso={entry.at} />
            </dd>
          </div>
        )}
      </dl>
      {!data.cancelled && (
        <div className="cl-actions">
          {active && (
            <button type="button" className="btn btn--green" onClick={() => go('close')}>
              {t.ui.closeFault}
            </button>
          )}
          {active && data.status === 'open' && (
            <button type="button" className="btn btn--ghost" onClick={() => go('start')}>
              {t.ui.start}
            </button>
          )}
          <button type="button" className="btn btn--ghost" onClick={() => go('update')}>
            {t.ui.addUpdate}
          </button>
          {kind === 'fault' && data.status === 'closed' ? (
            <button type="button" className="btn btn--ghost" onClick={() => go('reopen')}>
              {t.ui.reopen}
            </button>
          ) : (
            own && (
              <button type="button" className="btn btn--ghost" onClick={() => go('edit')}>
                {t.ui.edit}
              </button>
            )
          )}
          {own ? (
            <button type="button" className="cl-link" onClick={() => go('cancel')}>
              {t.ui.cancel}
            </button>
          ) : (
            <p className="cl-hint">
              {t.ui.ownOnly} <bdi>{entry.createdBy}</bdi>
            </p>
          )}
        </div>
      )}
      {entry.version > 1 && <History key={entry.version} api={api} entry={entry} />}
    </Sheet>
  )
}

function History({ api, entry }: { api: CarLogApi; entry: Entry }) {
  const [list, setList] = useState<Version[] | 'error' | null>(null)
  // נפתח לבד, כדי שהעדכונים יבלטו. הטעינה קורית כשהחלק נפתח.
  const load = () => {
    if (list && list !== 'error') return
    api.history(entry.id).then(setList, () => setList('error'))
  }
  return (
    <details className="cl-more" open onToggle={(e) => e.currentTarget.open && load()}>
      <summary>
        {t.ui.history} ({entry.version})
      </summary>
      {list === 'error' && <p className="cl-error">{t.ui.historyError}</p>}
      {Array.isArray(list) && (
        <ol className="cl-history">
          {list.map((v, i) => {
            const prev = list[i + 1]
            return (
              <li key={v.version}>
                <p>
                  <strong>
                    <bdi>{v.by}</bdi>
                  </strong>
                  , <Stamp iso={v.at} />
                </p>
                {v.data.update && (
                  <p className="cl-update" dir="auto">
                    {v.data.update}
                  </p>
                )}
                {prev ? (
                  <ul>
                    {changedFields(core(prev.data), core(v.data)).map((f) => (
                      <li key={f}>
                        {labelOf(entry.kind, f)} <del dir="auto">{showValue(entry.kind, f, prev.data[f])}</del>{' '}
                        <ins dir="auto">{showValue(entry.kind, f, v.data[f])}</ins>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {t.ui.historyFirst}: <bdi>{v.data.title}</bdi>
                  </p>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </details>
  )
}

/** כרטיס הרכב: כל הפרטים לפי קבוצה, ומי עדכן כל אחד */
export function CarCard({ api, by, onClose }: { api: CarLogApi; by: string; onClose: () => void }) {
  const card = api.entries.find((e) => e.id === CARD_ID)
  const [editing, setEditing] = useState<{ group: CardGroup; base: Entry | null } | null>(null)
  const [versions, setVersions] = useState<Version[] | 'error'>([])
  const version = card?.version
  useEffect(() => {
    if (version) api.history(CARD_ID).then(setVersions, () => setVersions('error'))
  }, [api.history, version])

  if (editing) {
    const g = t.cardGroups[editing.group]
    return (
      <Sheet title={`${t.card.title}: ${g.label}`} onClose={onClose}>
        <button type="button" className="cl-link" onClick={() => setEditing(null)}>
          {t.ui.back}
        </button>
        <Editor
          key={editing.group}
          api={api}
          by={by}
          id={CARD_ID}
          kind="card"
          base={editing.base}
          start={editing.base?.data ?? {}}
          main={g.fields}
          onDone={() => setEditing(null)}
        />
      </Sheet>
    )
  }
  const data = card?.data ?? {}
  // הגרסה האחרונה שבה הערך השתנה. הרשימה מגיעה מהחדש לישן.
  const last = (f: string) => (Array.isArray(versions) ? versions.find((v, i) => (versions[i + 1]?.data[f] ?? '') !== (v.data[f] ?? '')) : undefined)
  return (
    <Sheet title={`${t.kinds.card.icon} ${t.card.title}`} onClose={onClose}>
      <p className="cl-hint">{t.card.lead}</p>
      {versions === 'error' && <p className="cl-error">{t.card.loadError}</p>}
      {(Object.keys(CARD) as CardGroup[]).map((id, i) => {
        const g = t.cardGroups[id]
        const n = g.fields.filter((f) => data[f.id]).length
        return (
          <details key={id} className="cl-group" open={i === 0}>
            <summary>
              <strong>{g.label}</strong> <small>{t.card.filled(n, g.fields.length)}</small>
            </summary>
            <dl className="cl-dl">
              {g.fields.map((f) => {
                const v = data[f.id] ? last(f.id) : undefined
                return (
                  <div key={f.id}>
                    <dt>{f.label}</dt>
                    <dd dir="auto" className={data[f.id] ? undefined : 'cl-todo'}>
                      {data[f.id] ?? t.card.missing}
                    </dd>
                    {v && (
                      <dd className="cl-by">
                        <bdi>{v.by}</bdi>, <Stamp iso={v.at} />
                      </dd>
                    )}
                  </div>
                )
              })}
            </dl>
            <button type="button" className="btn btn--ghost" onClick={() => setEditing({ group: id, base: card ?? null })}>
              {t.card.edit}: {g.label}
            </button>
          </details>
        )
      })}
    </Sheet>
  )
}
