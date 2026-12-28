import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { carLog as t, type FieldDef } from '../data/carLog'
import { loadDraft, saveDraft, type CarLogApi } from './client'
import { changedFields, check, mergeMine, needsApproval, normalize, type Data, type Entry, type FieldError, type Kind, type Version } from './model'

export const when = (iso: string) =>
  new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' })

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
                onClick={() => value === o.id && f.id === 'dept' && onChange('')}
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
      {f.type === 'area' ? <textarea rows={3} {...props} /> : <input type="text" {...props} />}
      {messages}
    </div>
  )
}

const labelOf = (kind: Kind, f: string) =>
  [...t.forms[kind].main, ...t.forms[kind].more, ...t.closeForm, t.approvedBy].find((x) => x.id === f)?.label ??
  (f === 'cancelled' ? t.ui.cancelReason : f === 'status' ? t.ui.statusField : f)

const showValue = (kind: Kind, f: string, v: string | undefined) => {
  if (!v) return t.ui.empty
  if (f === 'status') return t.status[v] ?? v
  return [...t.forms[kind].main, ...t.forms[kind].more].find((x) => x.id === f)?.options?.find((o) => o.id === v)?.label ?? v
}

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
  onDraft?: (d: Data) => void
  onChangeName?: () => void
  onDone: (e: Entry | null) => void
}

function Editor({ api, by, id, kind, base: base0, start, main, more = [], submit = t.ui.save, onDraft, onChangeName, onDone }: EditorProps) {
  const [base, setBase] = useState(base0)
  const [data, setData] = useState(start)
  const [errors, setErrors] = useState<FieldError[]>([])
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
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

  async function send(from: Entry | null, raw: Data) {
    const next = normalize(kind, raw)
    const bad = check(kind, from?.data ?? null, next)
    setErrors(bad)
    setMessage('')
    if (bad.length) return
    setSaving(true)
    const r = await api.save({ id, base: from?.version ?? 0, kind, data: next, by })
    setSaving(false)
    if (r.ok) return onDone(r.entry)
    if (r.current) return setConflict(r.current)
    if (r.errors) setErrors(r.errors)
    setMessage(r.offline ? (base0 ? t.ui.offlineEdit : t.ui.offline) : (r.error ?? t.loadError))
  }

  if (conflict) {
    const baseData = base?.data ?? {}
    const mine = normalize(kind, data)
    const theirs = changedFields(baseData, conflict.data)
    const rows = [...new Set([...theirs, ...changedFields(baseData, mine)])]
    return (
      <div className="cl-conflict" role="alert">
        <h3>{t.conflict.title}</h3>
        <p>
          {t.conflict.who} <bdi>{conflict.by}</bdi>, {when(conflict.at)}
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
                const merged = mergeMine(baseData, conflict.data, mine)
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

  const shown = (f: FieldDef) => f.id !== 'limit' || data.severity === 'S2'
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
      {more.length > 0 && (
        <details className="cl-more" open={more.some((f) => start[f.id]) || undefined}>
          <summary>{t.ui.more}</summary>
          {more.map(field)}
        </details>
      )}
      {approval && field(t.approvedBy)}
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
      <button type="submit" className="btn btn--green cl-submit" disabled={saving}>
        {saving ? t.ui.saving : submit}
      </button>
    </form>
  )
}

/** דיווח חדש: בוחרים סוג, כותבים משפט, שומרים */
type NewReportProps = { api: CarLogApi; by: string; onClose: () => void; onChangeName: () => void; onSaved: (e: Entry) => void }

export function NewReport({ api, by, onClose, onChangeName, onSaved }: NewReportProps) {
  const [draft, setDraft] = useState(loadDraft)
  const [resumed, setResumed] = useState(!!draft)
  const pick = (kind: Kind) => setDraft({ id: crypto.randomUUID(), kind, data: {} })
  const reset = () => {
    saveDraft(null)
    setDraft(null)
    setResumed(false)
  }
  if (!draft) {
    return (
      <Sheet title={t.ui.reportTitle} onClose={onClose}>
        <div className="cl-kinds">
          {(Object.keys(t.kinds) as Kind[]).map((k) => (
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
  const { main, more } = t.forms[draft.kind]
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

type Mode = 'view' | 'edit' | 'close' | 'cancel' | 'start' | 'reopen'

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

  if (mode !== 'view') {
    const forms = {
      edit: { title: t.ui.edit, ...t.forms[kind], start: base.data },
      close: { title: t.ui.closeFault, main: t.closeForm, more: [], start: { ...base.data, status: 'closed' } },
      cancel: { title: t.ui.cancel, main: t.cancelForm, more: [], start: base.data },
      start: { title: t.ui.start, main: [{ id: 'owner', label: 'מי מטפל?' }], more: [], start: { ...base.data, status: 'working', owner: base.data.owner ?? by } },
      reopen: { title: t.ui.reopen, main: t.forms.fault.main, more: t.forms.fault.more, start: { ...base.data, status: 'open' } },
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
          onDone={(e) => (e ? onSaved(e) : setMode('view'))}
        />
      </Sheet>
    )
  }

  const rows = Object.keys(data).filter((f) => f !== 'title' && f !== 'cancelled')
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
            <bdi>{entry.createdBy}</bdi>, {when(entry.createdAt)}
          </dd>
        </div>
        {entry.version > 1 && (
          <div>
            <dt>{t.ui.updated}</dt>
            <dd>
              <bdi>{entry.by}</bdi>, {when(entry.at)}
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
          {kind === 'fault' && data.status === 'closed' ? (
            <button type="button" className="btn btn--ghost" onClick={() => go('reopen')}>
              {t.ui.reopen}
            </button>
          ) : (
            <button type="button" className="btn btn--ghost" onClick={() => go('edit')}>
              {t.ui.edit}
            </button>
          )}
          <button type="button" className="cl-link" onClick={() => go('cancel')}>
            {t.ui.cancel}
          </button>
        </div>
      )}
      {entry.version > 1 && <History key={entry.version} api={api} entry={entry} />}
    </Sheet>
  )
}

function History({ api, entry }: { api: CarLogApi; entry: Entry }) {
  const [list, setList] = useState<Version[] | 'error' | null>(null)
  const load = () => {
    if (list && list !== 'error') return
    api.history(entry.id).then(setList, () => setList('error'))
  }
  return (
    <details className="cl-more" onToggle={(e) => e.currentTarget.open && load()}>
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
                  , {when(v.at)}
                </p>
                {prev ? (
                  <ul>
                    {changedFields(prev.data, v.data).map((f) => (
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
