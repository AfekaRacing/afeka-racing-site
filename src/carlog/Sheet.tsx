import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { carLog as t, type FieldDef } from '../data/carLog'
import { Link } from 'react-router-dom'
import { readRef } from './guideRef'
import { Gallery, photoBody, PhotoPicker, type NewPhoto } from './photos'
import { loadDraft, saveDraft, type CarLogApi, type Draft } from './client'
import { FaultTasks, TaskPanel } from './Tasks'
import { allowed, mayCard, rightsOf, signed as withApproval, type Dept, type Person } from './team'
import { SparePicker, SpareStock, UsedPicker } from './Spares'
import { faceOf, formOf, kmText, labelOf, names, partTag, showValue, slotName, when } from './text'
import { CARD, CARD_ID, carState, changedFields, check, checkParts, core, happened, isCommon, mergeMine, needsApproval, normalize, partsOf, photosOf, sameName, SLOTS, WHEELS, type PartView, tripKm, type CardGroup, type Data, type Entry, type FieldError, type Kind, type Version } from './model'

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

/** חלון שעולה מלמטה בטלפון ובאמצע המסך במחשב */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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
      ) : f.type === 'select' ? (
        <select {...props}>
          <option value="">{t.ui.choose}</option>
          {f.options!.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      ) : f.type === 'date' ? (
        <input {...props} type="date" />
      ) : (
        <input type="text" inputMode={f.type === 'number' ? 'decimal' : undefined} {...props} />
      )}
      {messages}
    </div>
  )
}

const partNote = (p: PartView) => [slotName(p), p.version, kmText(p.km)].filter(Boolean).join(' · ')

type PickerProps = { api: CarLogApi; by: string; f: FieldDef; slot?: string; now?: PartView; value: string; error?: string; onChange: (v: string) => void }

/** בחירת רכיבים מהרשימה. בהחלפה אפשר גם לרשום במקום רכיב שעוד לא ברשימה. */
function PartPicker({ api, by, f, slot, now, value, error, onChange }: PickerProps) {
  const id = useId()
  const [adding, setAdding] = useState('')
  const [name, setName] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const chosen = value ? value.split(',') : []
  // בגלגל נכנס רק צמיג אחד
  const wheel = !!t.wheels[f.id]
  const swap = f.id === 'partOut' || f.id === 'partIn' || wheel
  const pick = (x: string, on: boolean) => onChange((on ? [...(wheel ? [] : chosen), x] : chosen.filter((y) => y !== x)).join(','))
  const list = partsOf(api.entries).filter(
    (p) =>
      chosen.includes(p.e.id) ||
      (wheel ? p.e.data.slot === 'tires' && p.e.id !== now?.e.id && (p.on || p.e.data.state !== 'retired') : swap ? p.e.data.slot === slot && p.on === (f.id === 'partOut') && (p.on || p.e.data.state !== 'retired') : p.on || p.e.data.state !== 'retired'),
  )
  async function add() {
    if (busy || !name.trim()) return
    setBusy(true)
    // מה שיצא היה מותקן עד עכשיו
    const data: Data = { title: name.trim(), slot: slot!, ...(f.id === 'partOut' ? { onCar: 'yes' } : {}) }
    const r = await api.save({ id: adding, base: 0, kind: 'part', data, by })
    setBusy(false)
    if (!r.ok) return setProblem(r.offline ? t.ui.offlineEdit : (r.errors?.[0].text ?? r.error ?? t.loadError))
    pick(r.entry.id, true)
    setAdding('')
    setName('')
    setProblem('')
  }
  const body = (
    <fieldset className="cl-field" data-invalid={error ? true : undefined} aria-describedby={error && `${id}e`}>
      <legend>{f.label}</legend>
      {wheel && (
        <p className="cl-hint">
          {t.parts.wheelNow} <b dir="auto">{now?.e.data.title ?? t.parts.wheelEmpty}</b>
        </p>
      )}
      {wheel && (
        <select aria-label={f.label} aria-invalid={!!error} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t.parts.wheelKeep}</option>
          {list.map((p) => (
            <option key={p.e.id} value={p.e.id}>
              {p.e.data.title} · {p.on && p.pos ? t.wheels[p.pos] : partTag(p).text} · {kmText(p.km)}
            </option>
          ))}
        </select>
      )}
      {!wheel && list.length === 0 && <p className="cl-hint">{t.parts.none}</p>}
      {!wheel && list.map((p) => (
        <label key={p.e.id} className="cl-check">
          <input
            type="checkbox"
            checked={chosen.includes(p.e.id)}
            onChange={(e) => pick(p.e.id, e.target.checked)}
          />
          <span>
            <strong dir="auto">{p.e.data.title}</strong>
            <small>{partNote(p)}</small>
          </span>
        </label>
      ))}
      {swap && !adding && (
        <button type="button" className="cl-link" onClick={() => setAdding(crypto.randomUUID())}>
          {t.parts.notListed}
        </button>
      )}
      {adding && (
        <div className="cl-newpart">
          <label htmlFor={`${id}n`}>{t.parts.newName}</label>
          <input
            id={`${id}n`}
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
            {busy ? t.ui.saving : t.parts.newSave}
          </button>
        </div>
      )}
      {problem && (
        <p className="cl-error" role="alert">
          {problem}
        </p>
      )}
      {error && (
        <p id={`${id}e`} className="cl-error">
          {error}
        </p>
      )}
    </fieldset>
  )
  if (f.id !== 'parts') return body
  return (
    <details className="cl-with" open={!!error || undefined}>
      <summary>
        <strong>{f.label}:</strong> <span dir="auto">{names(api.entries, value) || t.parts.nothing}</span> <u>{t.parts.change}</u>
      </summary>
      {body}
    </details>
  )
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

/** מי שאפשר לתת לו משימה: כל מי שפעיל בצוות, וקודם מי שבתחום */
function assignees(api: CarLogApi, dept: string | undefined) {
  const { me, people } = api
  const inDept = (p: Person) => !!dept && p.depts.includes(dept as Dept)
  return people
    .filter((p) => p.active && p.joined && (me?.role === 'system' || p.id === me?.id || p.depts.some((d) => me?.depts.includes(d))))
    .sort((a, b) => Number(inDept(b)) - Number(inDept(a)) || a.name.localeCompare(b.name, 'he'))
}

function Editor({ api, by, id, kind, base: base0, start, main, more = [], submit = t.ui.save, photos = false, append = false, onDraft, onChangeName, onDone }: EditorProps) {
  const [base, setBase] = useState(base0)
  const [data, setData] = useState(start)
  const [errors, setErrors] = useState<FieldError[]>([])
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState('')
  const [added, setAdded] = useState<NewPhoto[]>([])
  const { me } = api
  const own = !base0 || !!me || isCommon(kind) || sameName(base0.createdBy, by)
  const mayDrop = !base0 || rightsOf(me, base0, api.entries, by).details
  const [conflict, setConflict] = useState<Entry | null>(null)
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (errors.length) form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid] input')?.focus()
  }, [errors])

  const installed = (until?: string) => partsOf(api.entries, until).filter((p) => p.on)
  /** מי היה בגלגל לפני הרשומה הזאת */
  const inWheel = (d: Data, w: string) =>
    partsOf(api.entries.filter((e) => e.id !== id), d.date ? happened(d, '') : undefined).find((p) => p.on && p.pos === w)
  /** מה שהטופס ממלא לבד: הרכיבים של נסיעה חדשה, והכותרת של החלפה */
  const fill = (d: Data): Data => {
    if (kind === 'trip' && !base0 && d.parts === undefined) {
      return { ...d, parts: installed(d.date && happened(d, '')).map((p) => p.e.id).join(',') }
    }
    if (kind !== 'change' || d.what !== 'swap') return d
    if (d.slot === 'tires') {
      const ids = WHEELS.map((w) => d[w])
      const rows = WHEELS.filter((w) => d[w]).map((w) => {
        const old = inWheel(d, w)
        return `${t.wheels[w]}: ${old && !ids.includes(old.e.id) ? `${t.parts.out} ${old.e.data.title}, ` : ''}${t.parts.in} ${names(api.entries, d[w])}`
      })
      return { ...d, title: `${t.slots.tires} ${rows.join('; ')}` }
    }
    const moved = [d.partOut && `${t.parts.out} ${names(api.entries, d.partOut)}`, d.partIn && `${t.parts.in} ${names(api.entries, d.partIn)}`]
    return { ...d, title: `${t.slots[d.slot] ?? t.whats.swap.label}: ${moved.filter(Boolean).join(', ')}` }
  }

  const set = (f: string, v: string) => {
    const next = { ...data, [f]: v }
    // בחרו סוג: מה שמותקן ממנו עכשיו מסומן כיוצא, ואפשר לשנות
    if (kind === 'change' && f === 'slot') {
      next.partOut = installed().filter((p) => p.e.data.slot === v).map((p) => p.e.id).join(',')
      for (const x of ['partIn', ...WHEELS]) next[x] = ''
    }
    setData(next)
    setErrors((e) => e.filter((x) => x.field !== f))
    onDraft?.(next)
  }

  const withPhotos = (d: Data) => normalize(kind, { ...fill(d), photos: [...photosOf(d), ...added.map((p) => p.id)].join(',') })

  async function send(from: Entry | null, raw: Data, tries = 3) {
    const next = withApproval(kind, from?.data ?? null, withPhotos(raw), me)
    // השרת כותב את השם לפי הרשימה. כאן הוא רק כדי שההשוואה לא תראה הבדל.
    if (kind === 'task' && next.to) next.toName = api.people.find((p) => p.id === next.to)?.name ?? next.toName ?? ''
    const bad = allowed(kind, from, next, me, api.entries)
    if (!bad.length) bad.push(...check(kind, from?.data ?? null, next, own))
    if (!bad.length) bad.push(...checkParts(kind, id, from?.data ?? null, next, api.entries))
    if (append && !next.update && !added.length && (next.used ?? '') === (from?.data.used ?? '')) bad.push({ field: 'update', text: t.ui.updateEmpty })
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
                {t.conflict.theirs}: <strong dir="auto">{showValue(api.entries, kind, f, conflict.data[f])}</strong>
              </dd>
              {(mine[f] ?? '') !== (baseData[f] ?? '') && (
                <dd>
                  {t.conflict.mine}: <strong dir="auto">{showValue(api.entries, kind, f, mine[f])}</strong>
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
    kind === 'task' && f.id === 'dept'
      ? !me || me.role === 'system' || me.depts.length > 1
      : f.id === 'limit'
      ? data.severity === 'S2'
      : f.id === 'partOut' || f.id === 'partIn'
        ? !!data.slot && data.slot !== 'tires'
        : t.wheels[f.id]
          ? data.slot === 'tires'
          : f.id === 'pos'
            ? data.slot === 'tires' && !!data.onCar
        : f.id === 'used'
          ? !!data.used || api.entries.some((e) => e.kind === 'spare' && !e.data.cancelled)
        : f.id === 'parts'
          ? api.entries.some((e) => e.kind === 'part' && !e.data.cancelled)
          : kind !== 'trip' || !DISTANCE_FIELDS[f.id] || DISTANCE_FIELDS[f.id] === data.by
  const km = kind === 'trip' && data.by !== 'km' ? tripKm(normalize(kind, data)) : null
  const field = (f: FieldDef) =>
    f.type === 'person' ? (
      <Field
        key={f.id}
        f={{ ...f, type: 'select', options: assignees(api, data.dept).map((p) => ({ id: p.id, label: p.name })) }}
        value={data[f.id] ?? ''}
        error={errors.find((e) => e.field === f.id)?.text}
        onChange={(v) => set(f.id, v)}
      />
    ) : f.type === 'used' || f.type === 'waitFor' ? (
      f.type === 'used' ? (
        <UsedPicker key={f.id} entries={api.entries} f={f} value={data.used ?? ''} error={errors.find((e) => e.field === f.id)?.text} onChange={(v) => set(f.id, v)} />
      ) : (
        <SparePicker key={f.id} api={api} by={by} f={f} value={data.waitFor ?? ''} error={errors.find((e) => e.field === f.id)?.text} onChange={(v) => set(f.id, v)} />
      )
    ) : f.type === 'parts' ? (
      <PartPicker
        key={f.id + (data.slot ?? '')}
        api={api}
        by={by}
        f={f}
        slot={data.slot}
        now={t.wheels[f.id] ? inWheel(data, f.id) : undefined}
        value={fill(data)[f.id] ?? ''}
        error={errors.find((e) => e.field === f.id)?.text}
        onChange={(v) => set(f.id, v)}
      />
    ) : (
    <Field key={f.id} f={f} value={data[f.id] ?? ''} error={errors.find((e) => e.field === f.id)?.text} onChange={(v) => set(f.id, v)} />
  )
  const known = new Set([...main, ...more].map((f) => f.id))
  // מי שמחובר בשמו מאשר בעצמו, ולכן לא שואלים מי אישר
  const approval = !me && needsApproval(kind, base?.data ?? null, normalize(kind, data))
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
          {more.filter(shown).map(field)}
        </details>
      )}
      {approval && field(t.approvedBy)}
      {photos && (
        <PhotoPicker
          api={api}
          saved={photosOf(data).filter((p) => !added.some((a) => a.id === p))}
          added={added}
          onDrop={mayDrop ? (p) => set('photos', photosOf(data).filter((x) => x !== p).join(',')) : undefined}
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
type NewReportProps = { api: CarLogApi; by: string; first?: { kind: Kind; data?: Data }; onClose: () => void; onChangeName?: () => void; onSaved: (e: Entry) => void }

const blank = (kind: Kind, data?: Data): Draft => ({ id: crypto.randomUUID(), kind, data: data ?? (kind === 'trip' ? { by: 'km' } : {}) })
const REPORTS: { kind: Kind; data?: Data; add: string; hint: string; icon: string }[] = [
  { kind: 'fault', ...t.kinds.fault },
  { kind: 'trip', ...t.kinds.trip },
  ...['swap', 'improve'].map((what) => ({ kind: 'change' as const, data: { what }, add: t.whats[what].label, ...t.whats[what] })),
  { kind: 'change', ...t.kinds.change },
  { kind: 'note', ...t.kinds.note },
]

export function NewReport({ api, by, first, onClose, onChangeName, onSaved }: NewReportProps) {
  // first: נפתח מכפתור של סוג מסוים. טיוטה מסוג אחר נשארת שמורה עד שכותבים משהו חדש.
  const { me } = api
  /** מי ששייך לתחום אחד לא צריך לבחור אותו */
  const fresh = (kind: Kind, data?: Data) =>
    blank(kind, me?.depts.length === 1 && (kind === 'task' || kind === 'spare' || (kind === 'change' && !data?.what)) ? { dept: me.depts[0], ...data } : data)
  const [draft, setDraft] = useState<Draft | null>(() => {
    const d = loadDraft()
    const same = d && first && d.kind === first.kind && d.data.what === first.data?.what && !first.data?.part && !first.data?.slot && !first.data?.fault && !first.data?.guide
    return first && !same ? fresh(first.kind, first.data) : d
  })
  const [resumed, setResumed] = useState(() => !!draft && draft.id === loadDraft()?.id)
  const reset = () => {
    saveDraft(null)
    setDraft(null)
    setResumed(false)
  }
  if (!draft) {
    return (
      <Sheet title={t.ui.reportTitle} onClose={onClose}>
        <div className="cl-kinds">
          {REPORTS.filter((k) => me?.role !== 'guest' || k.kind === 'fault' || k.kind === 'note').map((k) => (
            <button key={k.add} type="button" className={`cl-kind cl-kind--${k.kind}`} onClick={() => setDraft(fresh(k.kind, k.data))}>
              <span aria-hidden="true">{k.icon}</span>
              <strong>{k.add}</strong>
              <small>{k.hint}</small>
            </button>
          ))}
        </div>
      </Sheet>
    )
  }
  const form = formOf(draft.kind, draft.data)
  // שאר השדות של משימה מתמלאים לבד
  const more = draft.kind === 'task' ? form.more.filter((f) => f.id === 'details') : form.more
  const blocked = draft.kind === 'trip' && carState(api.entries).state === 'blocked'
  const main = blocked ? [...t.forms.trip.main, t.beforeForm] : form.main
  return (
    <Sheet title={`${faceOf(draft.kind, draft.data).icon} ${faceOf(draft.kind, draft.data).label}`} onClose={onClose}>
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

type Mode = 'view' | 'wait' | 'update' | 'edit' | 'close' | 'cancel' | 'start' | 'reopen'

type DetailsProps = {
  api: CarLogApi
  by: string
  entry: Entry
  onClose: () => void
  onSaved: (e: Entry) => void
  onOpen: (id: string) => void
  onReport: (data: Data, kind?: Kind) => void
}

export function EntryDetails({ api, by, entry, onClose, onSaved, onOpen, onReport }: DetailsProps) {
  const [mode, setMode] = useState<Mode>('view')
  // העריכה נצמדת לגרסה שהייתה על המסך כשהתחילו, כדי לזהות אם מישהו עדכן בינתיים
  const [base, setBase] = useState(entry)
  const { kind, data } = entry
  const go = (m: Mode) => {
    setBase(entry)
    setMode(m)
  }
  const ref = readRef(data.guide)
  const active = kind === 'fault' && !data.cancelled && data.status !== 'closed'
  const r = rightsOf(api.me, entry, api.entries, by)
  const back = r.treat || sameName(entry.createdBy, by)

  if (mode !== 'view') {
    const now = core(base.data)
    const forms = {
      update: { title: t.ui.addUpdate, main: r.treat && (kind === 'fault' || kind === 'change') ? [...t.updateForm, t.used] : t.updateForm, more: [], start: now },
      edit: {
        title: t.ui.edit,
        ...formOf(kind, data),
        // את הכמות משנים רק במונה של המלאי, כי כאן שמור המספר לפני מה שירד בתקלות
        ...(kind === 'task' && { more: t.forms.task.more.filter((f) => f.id === 'details') }),
        ...(kind === 'spare' && { main: t.forms.spare.main.filter((f) => f.id !== 'qty') }),
        start: now,
      },
      wait: { title: t.ui.wait, main: t.waitForm, more: [], start: { ...now, status: 'waiting' } },
      close: { title: t.ui.closeFault, main: t.closeForm, more: [], start: { ...now, status: 'closed' } },
      cancel: { title: t.ui.cancel, main: t.cancelForm, more: [], start: now },
      start: { title: t.ui.start, main: [{ id: 'owner', label: 'מי מטפל?' }], more: [], start: { ...now, status: 'working', owner: now.owner ?? by } },
      reopen: {
        title: t.ui.reopen,
        main: r.details ? [...t.reopenForm, ...t.forms.fault.main] : t.reopenForm,
        more: r.details ? t.forms.fault.more : [],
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

  const rows = Object.keys(data).filter((f) => !['title', 'cancelled', 'update', 'photos', 'what', 'to', ...(kind === 'task' ? ['progress', 'fault'] : []), ...(kind === 'spare' ? ['qty'] : [])].includes(f))
  return (
    <Sheet title={`${faceOf(kind, data).icon} ${faceOf(kind, data).label}`} onClose={onClose}>
      <p className="cl-detail__title" dir="auto">
        {data.title}
      </p>
      {data.cancelled && (
        <p className="cl-cancelled">
          {t.ui.cancelled}: <bdi>{data.cancelled}</bdi>
        </p>
      )}
      {kind === 'trip' && <p className="cl-sum">{kmText(tripKm(data) ?? 0)}</p>}
      {kind === 'part' && <PartLog entries={api.entries} id={entry.id} onOpen={onOpen} onReport={onReport} />}
      {kind === 'spare' && !data.cancelled && <SpareStock api={api} by={by} id={entry.id} onOpen={onOpen} may={r.details} />}
      {kind === 'task' && <TaskPanel key={`task${entry.version}`} api={api} entry={entry} onOpen={onOpen} onSaved={onSaved} />}
      {kind === 'fault' && <FaultTasks api={api} fault={entry} onOpen={onOpen} onAdd={(d) => onReport(d, 'task')} />}
      <Gallery api={api} ids={photosOf(data)} />
      {ref && api.me && api.me.role !== 'guest' && (
        <Link className="cl-link" to={`/guide/${ref.no}${ref.side && `/${ref.side}`}`}>
          {t.guideRef.open}: {showValue(api.entries, kind, 'guide', data.guide)}
        </Link>
      )}
      <dl className="cl-dl">
        {rows.map((f) => (
          <div key={f}>
            <dt>{labelOf(kind, f)}</dt>
            <dd dir="auto">
              {f === 'link' && /^https?:\/\//i.test(data[f]) ? (
                <a href={data[f]} target="_blank" rel="noopener noreferrer">
                  {data[f]}
                </a>
              ) : (
                showValue(api.entries, kind, f, data[f])
              )}
            </dd>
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
          {active && r.close && (
            <button type="button" className="btn btn--green" onClick={() => go('close')}>
              {t.ui.closeFault}
            </button>
          )}
          {active && r.treat && data.status !== 'working' && (
            <button type="button" className="btn btn--ghost" onClick={() => go('start')}>
              {data.status === 'waiting' ? t.ui.arrived : t.ui.start}
            </button>
          )}
          {active && r.treat && data.status !== 'waiting' && (
            <button type="button" className="btn btn--ghost" onClick={() => go('wait')}>
              📦 {t.ui.wait}
            </button>
          )}
          <button type="button" className="btn btn--ghost" onClick={() => go('update')}>
            {t.ui.addUpdate}
          </button>
          {kind === 'fault' && data.status === 'closed' ? (
            back && (
              <button type="button" className="btn btn--ghost" onClick={() => go('reopen')}>
                {t.ui.reopen}
              </button>
            )
          ) : (
            r.details && (
              <button type="button" className="btn btn--ghost" onClick={() => go('edit')}>
                {t.ui.edit}
              </button>
            )
          )}
          {r.cancel ? (
            <button type="button" className="cl-link" onClick={() => go('cancel')}>
              {t.ui.cancel}
            </button>
          ) : (
            <p className="cl-hint">
              {api.me ? (r.details || r.treat ? t.ui.closeOnly : t.ui.deptOnly) : <>{t.ui.ownOnly} <bdi>{entry.createdBy}</bdi></>}
            </p>
          )}
        </div>
      )}
      {entry.version > 1 && <History key={entry.version} api={api} entry={entry} />}
    </Sheet>
  )
}

/** כמה נסע הרכיב, האם הוא ברכב, וכל ההחלפות והשיפורים שלו */
function PartLog({ entries, id, onOpen, onReport }: { entries: Entry[]; id: string; onOpen: (id: string) => void; onReport: (d: Data) => void }) {
  const p = partsOf(entries).find((x) => x.e.id === id)
  if (!p) return null
  const tag = partTag(p)
  return (
    <>
      <p className="cl-sum">{kmText(p.km)}</p>
      <p>
        <span className={`cl-tag cl-tag--${tag.cls}`}>{tag.text}</span> {t.card.trips(p.trips)}
        {p.minutes > 0 && ` · ${t.parts.hours(p.minutes)}`}
      </p>
      {!p.e.data.kmBefore && <p className="cl-todo">{t.parts.kmUnknown}</p>}
      {p.version && (
        <p>
          {t.parts.now} <strong dir="auto">{p.version}</strong>
        </p>
      )}
      <div className="cl-km__go">
        <button type="button" className="btn btn--green" onClick={() => onReport({ what: 'improve', part: id })}>
          {t.parts.improve}
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => {
            const slot = p.e.data.slot
            const on = partsOf(entries).filter((x) => x.on && x.e.data.slot === slot)
            onReport({ what: 'swap', slot, partOut: on.map((x) => x.e.id).join(','), partIn: p.on ? '' : id })
          }}
        >
          {t.parts.swap}
        </button>
      </div>
      <h3 className="cl-sub">{t.parts.log}</h3>
      {p.log.length === 0 && <p className="cl-hint">{t.parts.noLog}</p>}
      <ol className="cl-history">
        {p.log.map(({ c: e, what }) => (
          <li key={e.id}>
            <button type="button" className="cl-link" onClick={() => onOpen(e.id)}>
              {what === 'in' ? t.parts.installed : what === 'out' ? t.parts.uninstalled : t.parts.improved}
              {e.data.ver && `: ${e.data.ver}`}
            </button>
            <p dir="auto">{e.data.title}</p>
            {e.data.why && <p dir="auto">{e.data.why}</p>}
            {e.data.date && (
              <p>
                {t.parts.happened}
                {e.data.date.split('-').reverse().join('.')}
              </p>
            )}
            <p className="cl-by">
              <bdi>{e.createdBy}</bdi>, <Stamp iso={e.createdAt} />
            </p>
          </li>
        ))}
      </ol>
    </>
  )
}

export function PartRow({ p, onOpen }: { p: PartView; onOpen: (id: string) => void }) {
  const tag = partTag(p)
  return (
    <button type="button" className="cl-part" onClick={() => onOpen(p.e.id)}>
      <span>
        <small>{slotName(p)}</small>
        <strong dir="auto">{p.e.data.title}</strong>
        {p.version && <small dir="auto">{p.version}</small>}
        {p.since && (
          <small>
            {p.on ? t.parts.since : t.parts.removed} {p.since.data.date ? p.since.data.date.split('-').reverse().join('.') : when(p.since.createdAt)} · <bdi>{p.since.createdBy}</bdi>
          </small>
        )}
      </span>
      <span className="cl-part__km">
        <strong>{kmText(p.km)}</strong>
        <span className={`cl-tag cl-tag--${tag.cls}`}>{tag.text}</span>
      </span>
    </button>
  )
}

export function AllParts({ entries, onOpen, onClose }: { entries: Entry[]; onOpen: (id: string) => void; onClose: () => void }) {
  const parts = partsOf(entries)
  const rest = SLOTS.filter((s) => s !== 'other' && !parts.some((p) => p.e.data.slot === s))
  const lost = entries.filter((e) => e.kind === 'trip' && !e.data.cancelled && !e.data.parts).reduce((n, e) => n + (tripKm(e.data) ?? 0), 0)
  return (
    <Sheet title={`${t.kinds.part.icon} ${t.parts.all}`} onClose={onClose}>
      <p className="cl-hint">{t.parts.allLead}</p>
      {parts.map((p) => (
        <PartRow key={p.e.id} p={p} onOpen={onOpen} />
      ))}
      {lost > 0 && <p className="cl-todo">{t.parts.unassigned(kmText(lost))}</p>}
      {rest.length > 0 && (
        <p className="cl-hint">
          <b>{t.parts.notRegistered}</b> {rest.map((s) => t.slots[s]).join(', ')}
        </p>
      )}
    </Sheet>
  )
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n * 1000) / 1000}`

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
                    {changedFields(core(prev.data), core(v.data)).map((f) => f === 'qty' && prev.data.qty !== undefined ? (
                      <li key={f}>
                        {t.spares.qty}: <ins dir="ltr">{signed(Number(v.data.qty ?? 0) - Number(prev.data.qty))}</ins>
                      </li>
                    ) : (
                      <li key={f}>
                        {labelOf(entry.kind, f)} <del dir="auto">{showValue(api.entries, entry.kind, f, prev.data[f])}</del>{' '}
                        <ins dir="auto">{showValue(api.entries, entry.kind, f, v.data[f])}</ins>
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
            {mayCard(api.me, id) && (
              <button type="button" className="btn btn--ghost" onClick={() => setEditing({ group: id, base: card ?? null })}>
                {t.card.edit}: {g.label}
              </button>
            )}
          </details>
        )
      })}
    </Sheet>
  )
}
