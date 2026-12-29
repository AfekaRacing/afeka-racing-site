import { useState } from 'react'
import { carLog } from '../data/carLog'
import { core, type Data, type Entry } from './model'
import { dayIn, DEPTS, mayAssign, rightsOf, tasksOf, type TaskView } from './team'
import type { CarLogApi } from './client'
import { deptLabel } from './People'
import { Sheet } from './Sheet'

const t = carLog.team
const dayText = (d: string) => d.split('-').reverse().slice(0, 2).map(Number).join('.')

export function TaskRow({ v, onOpen }: { v: TaskView; onOpen: (id: string) => void }) {
  const { data: d } = v.e
  const p = t.progress[d.progress]
  return (
    <button type="button" className="cl-row" onClick={() => onOpen(v.e.id)}>
      <span className="cl-row__icon" aria-hidden="true">
        {p.icon}
      </span>
      <span className="cl-row__body">
        <strong dir="auto">{d.title}</strong>
        <small>
          {t.tasks.for} <b>{d.toName}</b> · {deptLabel(d.dept)}
          {d.due && (
            <>
              {' · '}
              <span className={v.late ? 'cl-late' : undefined}>
                {t.tasks.due} {dayText(d.due)}
                {v.late && `, ${t.tasks.late}`}
              </span>
            </>
          )}
        </small>
        {d.needs && (
          <small className="cl-row__update">
            <span dir="auto">{d.needs}</span>
          </small>
        )}
      </span>
      <span className={`cl-tag cl-tag--${p.cls}`}>{p.state}</span>
    </button>
  )
}

const List = ({ list, onOpen }: { list: TaskView[]; onOpen: (id: string) => void }) => (
  <ul className="cl-list">
    {list.map((v) => (
      <li key={v.e.id}>
        <TaskRow v={v} onOpen={onOpen} />
      </li>
    ))}
  </ul>
)

type Props = { api: CarLogApi; onOpen: (id: string) => void; onAdd: () => void }

export function CarTasks({ api, onOpen, onAdd, onAll }: Props & { onAll: () => void }) {
  const me = api.me!
  const all = tasksOf(api.entries, dayIn(new Date()))
  const mine = all.filter((v) => v.e.data.to === me.id && v.e.data.progress !== 'done')
  // לראש צוות: מה שתקוע או מחכה לאישור שלו
  const waiting = all.filter((v) => !mine.includes(v) && ['stuck', 'done'].includes(v.e.data.progress) && rightsOf(me, v.e, api.entries).close)
  return (
    <section className="cl-card cl-km" aria-labelledby="cl-tasks">
      <h2 id="cl-tasks">{t.tasks.title}</h2>
      {waiting.length > 0 && (
        <>
          <h3 className="cl-sub">
            {t.tasks.needYou} ({waiting.length})
          </h3>
          <List list={waiting} onOpen={onOpen} />
        </>
      )}
      {(me.role === 'member' || mine.length > 0) && (
        <h3 className="cl-sub">
          {t.tasks.mine} ({mine.length})
        </h3>
      )}
      {mine.length > 0 ? <List list={mine} onOpen={onOpen} /> : me.role === 'member' && <p>{t.tasks.noMine}</p>}
      <div className="cl-km__go">
        {mayAssign(me) && (
          <button type="button" className="btn btn--green" onClick={onAdd}>
            {t.tasks.add}
          </button>
        )}
        <button type="button" className="btn btn--ghost" onClick={onAll}>
          {t.tasks.all} ({all.length})
        </button>
      </div>
    </section>
  )
}

export function AllTasks({ api, onOpen, onClose }: { api: CarLogApi; onOpen: (id: string) => void; onClose: () => void }) {
  const [dept, setDept] = useState('')
  const list = tasksOf(api.entries, dayIn(new Date())).filter((v) => !dept || v.e.data.dept === dept)
  return (
    <Sheet title={t.tasks.all} onClose={onClose}>
      <div className="cl-filters">
        {['', ...DEPTS].map((d) => (
          <button key={d} type="button" aria-pressed={dept === d} onClick={() => setDept(d)}>
            {d ? deptLabel(d) : t.tasks.every}
          </button>
        ))}
      </div>
      {list.length ? (
        <>
          <p className="cl-hint">{t.tasks.counts(list.length)}</p>
          <List list={list} onOpen={onOpen} />
        </>
      ) : (
        <p>{t.tasks.none}</p>
      )}
    </Sheet>
  )
}

/** השאלון המהיר: לחיצה אחת שומרת. רק "תקוע" שואל מה חסר. */
export function TaskPanel({ api, entry, onOpen, onSaved }: { api: CarLogApi; entry: Entry; onOpen: (id: string) => void; onSaved: (e: Entry) => void }) {
  const [note, setNote] = useState('')
  const [ask, setAsk] = useState<'stuck' | 'back' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { data } = entry
  const r = rightsOf(api.me, entry, api.entries)
  const p = t.progress[data.progress]
  const fault = api.entries.find((e) => e.id === data.fault)

  async function save(change: Data) {
    if (busy) return
    setBusy(true)
    setError('')
    const next: Data = { ...core(data), ...change }
    const res = await api.save({ id: entry.id, base: entry.version, kind: 'task', data: next, by: api.me!.name })
    setBusy(false)
    if (res.ok) {
      onSaved(res.entry)
      // המשימה לא סוגרת את התקלה. ראש הצוות מחליט, ולכן מביאים אותו ישר אליה.
      if (change.progress === 'approved' && fault && fault.data.status !== 'closed' && !fault.data.cancelled) onOpen(fault.id)
      return
    }
    setError(res.current ? carLog.conflict.title : res.offline ? carLog.ui.offlineEdit : (res.errors?.[0].text ?? res.error ?? t.error))
  }
  const text = note.trim()
  const answering = r.treat && !['done', 'approved'].includes(data.progress)
  const approving = r.close && data.progress === 'done'

  return (
    <div className="cl-stock">
      <p>
        <span className={`cl-tag cl-tag--${p.cls}`}>
          {p.icon} {p.state}
        </span>
      </p>
      {fault && (
        <button type="button" className="cl-link" onClick={() => onOpen(fault.id)}>
          ⚠️ {t.tasks.fault}: {fault.data.title}
        </button>
      )}
      {!data.cancelled && (answering || approving) && (
        <>
          {answering && (
            <p>
              <strong>{t.tasks.ask}</strong>
            </p>
          )}
          <div className="cl-field">
            <label htmlFor="cl-tnote">{ask === 'stuck' ? t.tasks.needs : ask === 'back' ? t.tasks.backWhy : t.tasks.note}</label>
            <textarea id="cl-tnote" rows={2} dir="auto" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {ask ? (
            <div className="cl-actions">
              <button type="button" className="btn btn--green" disabled={busy || !text} onClick={() => void save(ask === 'stuck' ? { progress: 'stuck', needs: text } : { progress: 'moving', update: text })}>
                {ask === 'stuck' ? t.tasks.needsSend : t.tasks.back}
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setAsk(null)}>
                {carLog.ui.back}
              </button>
            </div>
          ) : answering ? (
            <div className="cl-answers">
              {(['todo', 'moving', 'stuck', 'done'] as const).map((id) => (
                <button key={id} type="button" className={`cl-answer cl-answer--${id}`} aria-pressed={data.progress === id} disabled={busy} onClick={() => (id === 'stuck' && !text ? setAsk('stuck') : void save(id === 'stuck' ? { progress: id, needs: text } : { progress: id, ...(text && { update: text }) }))}>
                  <span aria-hidden="true">{t.progress[id].icon}</span>
                  {t.progress[id].label}
                </button>
              ))}
            </div>
          ) : (
            <div className="cl-actions">
              <button type="button" className="btn btn--green" disabled={busy} onClick={() => void save({ progress: 'approved', ...(text && { update: text }) })}>
                {t.tasks.approve}
              </button>
              <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => (text ? void save({ progress: 'moving', update: text }) : setAsk('back'))}>
                {t.tasks.back}
              </button>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="cl-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** בתוך תקלה: מי עובד עליה, ופתיחת משימה חדשה */
export function FaultTasks({ api, fault, onOpen, onAdd }: { api: CarLogApi; fault: Entry; onOpen: (id: string) => void; onAdd: (d: Data) => void }) {
  const list = tasksOf(api.entries, dayIn(new Date())).filter((v) => v.e.data.fault === fault.id)
  const may = mayAssign(api.me) && rightsOf(api.me, fault, api.entries).close && !fault.data.cancelled && fault.data.status !== 'closed'
  if (!list.length && !may) return null
  return (
    <div className="cl-stock">
      {list.length > 0 && <h3 className="cl-sub">{t.tasks.linked}</h3>}
      <List list={list} onOpen={onOpen} />
      {may && (
        <button type="button" className="btn btn--ghost" onClick={() => onAdd({ title: fault.data.title, fault: fault.id, ...(fault.data.dept && { dept: fault.data.dept }) })}>
          📋 {t.tasks.openFor}
        </button>
      )}
    </div>
  )
}
