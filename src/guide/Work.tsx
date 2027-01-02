import { useEffect, useMemo, useState } from 'react'
import { shrink } from '../carlog/photos'
import { when } from '../carlog/text'
import { guide as t } from '../data/guide'
import type { GuideApi } from './client'
import { GuideImage, Val } from './Items'
import { boltsOf, listOf, planOf, runSummary, runView, snapText, type Row, type RunView } from './model'

const hour = (iso: string) => new Date(iso).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' })

/** העבודה כמו שהיא כרגע, כולל מה שעוד לא נשלח מהטלפון הזה */
export function liveRun(api: GuideApi, run: Row): RunView {
  const sent = new Set(api.rows.map((r) => r.id))
  const waiting = api.queue
    .filter((w) => w.run === run.id && !sent.has(w.id))
    .map(({ act: _, id: __, said, ...data }) => ({ data: { ...data, said } as Row['data'], by: api.me?.name ?? '', at: said, waiting: true }))
  return runView(run, api.rows, waiting)
}

export function Unsent({ api }: { api: GuideApi }) {
  return (
    <>
      {api.queue.length > 0 && (
        <p className="gd-unsent" role="status">
          <strong>↻ {t.work.unsent(api.queue.length)}.</strong> {t.work.unsentNote}
        </p>
      )}
      {api.refused.length > 0 && (
        <div className="cl-error cl-error--box" role="alert">
          <p>
            {t.work.refused} {api.refused.join(' ')}
          </p>
          <button type="button" className="cl-link" onClick={api.clearRefused}>
            {t.work.clear}
          </button>
        </div>
      )}
    </>
  )
}

export type Trouble = { step?: Row; label: string }
type Props = { api: GuideApi; run: Row; onExit: () => void; onTrouble: (x: Trouble) => void }

export function Work({ api, run, onExit, onTrouble }: Props) {
  const v = useMemo(() => liveRun(api, run), [api, run])
  const first = v.steps.findIndex((s) => !v.done.has(s.id))
  const [at, setAt] = useState(first < 0 ? v.steps.length : first)
  const [photoError, setPhotoError] = useState('')
  const [busy, setBusy] = useState(false)
  const now = snapText(planOf(api.items, run.asm!, run.data.mode))
  const changed = now !== run.data.snap && !v.finished
  const ending = api.queue.some((w) => w.run === run.id && w.type === 'finish')

  // כל התמונות נטענות מראש, כדי שיופיעו גם אם הקליטה נופלת באמצע
  useEffect(() => {
    for (const s of v.steps) for (const p of listOf(s.data.photos)) api.photo(p).catch(() => {})
  }, [api.photo, run.id])
  // בסוגריים מסולסלים: בדפדפנים חדשים scrollTo מחזיר ערך, ו-React היה מנסה להפעיל אותו
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [at])

  const event = (e: Omit<Parameters<GuideApi['enqueue']>[0], 'run'>) => api.enqueue({ run: run.id, ...e })
  const name = `${run.data.title}${run.data.side ? ` ${t.sides[run.data.side]}` : ''}`
  const head = (
    <header className="gd-work__head">
      <p>
        <strong>
          {t.modes[run.data.mode]}: {name}
        </strong>
      </p>
      <progress max={v.steps.length} value={v.done.size} aria-label={`${v.done.size} ${t.work.of} ${v.steps.length}`} />
      <Unsent api={api} />
      {changed && <p className="gd-changed">{t.work.changed}</p>}
    </header>
  )

  if (v.finished || ending) {
    return (
      <section className="gd-work">
        {head}
        <div className="cl-card">
          <h2>{v.finished ? t.work.finished : t.work.finishing}</h2>
          <p>{v.finished ? t.work.notFit : t.work.finishWait}</p>
          <button type="button" className="btn btn--green cl-submit" onClick={onExit}>
            {name}
          </button>
        </div>
      </section>
    )
  }

  if (at >= v.steps.length) {
    const s = runSummary(v)
    const left = v.steps.filter((x) => !v.done.has(x.id))
    const loose = [...v.bolts.values()].filter((b) => b.data.critical === 'yes' && !v.tight.has(b.id))
    return (
      <section className="gd-work">
        {head}
        <div className="cl-card">
          <h2>{t.work.last}</h2>
          <p>
            {s.done} {t.work.of} {s.steps} {t.kinds.step.one}ים
          </p>
          {left.length > 0 && (
            <div className="gd-red">
              <strong>{t.work.notDone}:</strong>
              {left.map((x) => (
                <button key={x.id} type="button" className="cl-link" onClick={() => setAt(v.steps.indexOf(x))}>
                  {v.steps.indexOf(x) + 1}. {x.data.title}
                </button>
              ))}
            </div>
          )}
          {loose.length > 0 && (
            <div className="gd-red">
              <strong>{t.work.notTight}:</strong>
              {loose.map((b) => (
                <p key={b.id}>
                  {b.data.title}
                  {!b.data.torque && ` (${t.work.noTorque})`}
                </p>
              ))}
            </div>
          )}
          <p>{t.work.notFit}</p>
          <button type="button" className="btn btn--green gd-big" onClick={() => event({ type: 'finish' })}>
            {t.work.finish}
          </button>
          <button type="button" className="btn btn--ghost gd-big" onClick={() => setAt(v.steps.length - 1)}>
            {t.work.prev}
          </button>
          <button type="button" className="cl-link" onClick={onExit}>
            {t.work.exit}
          </button>
        </div>
      </section>
    )
  }

  const step = v.steps[at]
  const d = step.data
  const mark = v.done.get(step.id)
  const mine = v.photos.filter((p) => p.step === step.id)

  async function take(file: File | undefined) {
    if (!file) return
    setPhotoError('')
    setBusy(true)
    try {
      const url = await shrink(file)
      const photo = crypto.randomUUID()
      await api.keepPhoto(photo, url)
      event({ type: 'photo', step: step.id, photo })
    } catch {
      setPhotoError(t.errors.badPhoto)
    }
    setBusy(false)
  }

  return (
    <section className="gd-work" aria-label={`${t.work.step} ${at + 1}`}>
      {head}
      <article className="gd-step">
        <p className="gd-step__n">
          {t.work.step} {at + 1} {t.work.of} {v.steps.length}
        </p>
        <h2 dir="auto">{d.title}</h2>
        {d.warning && (
          <p className="gd-warning">
            <strong>⚠ {t.work.warning}:</strong> <span dir="auto">{d.warning}</span>
          </p>
        )}
        {listOf(d.photos).map((p) => (
          <div key={p} className="gd-step__img">
            <GuideImage api={api} id={p} alt={d.title} />
          </div>
        ))}
        {d.details && (
          <p className="cl-update" dir="auto">
            {d.details}
          </p>
        )}
        <p className="gd-tool">
          <strong>{t.work.tool}:</strong> {d.tool ? <Val>{d.tool}</Val> : <span className="gd-missing">{t.missing}</span>}
        </p>
        {boltsOf(v, step).map((b) => (
          <BoltBox key={b.id} b={b} mark={v.tight.get(b.id)} onTight={(off) => event({ type: 'tight', bolt: b.id, ...(off && { off: 'yes' as const }) })} />
        ))}
        {d.video && (
          <a className="cl-link" href={d.video} target="_blank" rel="noreferrer">
            {t.ui.video}
          </a>
        )}
        {mine.length > 0 && (
          <div>
            <p className="cl-hint">{t.work.photoSaved}</p>
            <div className="gd-shots">
              {mine.map((p) => (
                <GuideImage key={p.photo} api={api} id={p.photo} alt={`${p.by}, ${when(p.at)}`} />
              ))}
            </div>
          </div>
        )}
        {photoError && <p className="cl-error">{photoError}</p>}
      </article>
      <div className="gd-go">
        {mark ? (
          <>
            <p className="gd-done" role="status">
              ✓ <bdi>{mark.by}</bdi>, {hour(mark.said ?? mark.at)}
              {mark.waiting && ' ↻'}
            </p>
            <button type="button" className="btn btn--green gd-big" onClick={() => setAt(at + 1)}>
              {t.work.next}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn--green gd-big"
            onClick={() => {
              event({ type: 'done', step: step.id })
              setAt(at + 1)
            }}
          >
            {t.work.done}
          </button>
        )}
        <div className="gd-go__row">
          <label className="gd-shoot">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                void take(f)
                e.target.value = ''
              }}
            />
            <span>📷 {t.work.photo}</span>
          </label>
          <button type="button" className="gd-wrong" onClick={() => onTrouble({ step, label: `${t.work.step} ${at + 1}, ${d.title}` })}>
            ⚠ {t.work.wrong}
          </button>
        </div>
        <div className="gd-go__row">
          <button type="button" className="btn btn--ghost" disabled={at === 0} onClick={() => setAt(at - 1)}>
            {t.work.prev}
          </button>
          {mark ? (
            <button type="button" className="btn btn--ghost" onClick={() => event({ type: 'done', step: step.id, off: 'yes' })}>
              {t.work.undo}
            </button>
          ) : (
            <button type="button" className="btn btn--ghost" onClick={() => setAt(at + 1)}>
              {t.work.next}
            </button>
          )}
        </div>
        <button type="button" className="cl-link" onClick={onExit}>
          {t.work.exit}
        </button>
      </div>
    </section>
  )
}

function BoltBox({ b, mark, onTight }: { b: Row; mark?: { by: string; at: string; said?: string; waiting?: boolean }; onTight: (off: boolean) => void }) {
  const d = b.data
  const critical = d.critical === 'yes'
  return (
    <div className={`gd-bolt${critical ? ' gd-bolt--critical' : ''}`}>
      <p>
        {critical && <span className="gd-tag gd-tag--critical">{t.work.critical}</span>} <strong dir="auto">{d.title}</strong>
      </p>
      <p className="gd-bolt__torque">{d.torque ? <Val>{`${d.torque} N·m`}</Val> : <span className="gd-missing">{t.work.noTorque}</span>}</p>
      <p className="gd-facts">
        {(['size', 'grade', 'lock', 'order'] as const).map((f) => (
          <span key={f}>
            {t.fields.bolt.find((x) => x.id === f)!.label}: {d[f] ? <Val>{d[f]}</Val> : <span className="gd-missing">{t.missing}</span>}
          </span>
        ))}
      </p>
      {d.hint && <p dir="auto">{d.hint}</p>}
      {critical && !d.torque && <p className="cl-error">{t.work.noTorqueNote}</p>}
      {critical &&
        d.torque &&
        (mark ? (
          <p className="gd-done">
            ✓ {t.work.tightBy} <bdi>{mark.by}</bdi>, {hour(mark.said ?? mark.at)}
            {mark.waiting && ' ↻'}{' '}
            <button type="button" className="cl-link" onClick={() => onTight(true)}>
              {t.work.undo}
            </button>
          </p>
        ) : (
          <button type="button" className="btn btn--primary gd-big" onClick={() => onTight(false)}>
            {t.work.tight}
          </button>
        ))}
    </div>
  )
}
