import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { linkKey, saveKey, useCarLog, type CarLogApi } from '../carlog/client'
import { deptLabel, LoginForm } from '../carlog/People'
import { EntryDetails, NewReport, Sheet, Stamp } from '../carlog/Sheet'
import { DEPTS, rightsOf } from '../carlog/team'
import { core, partsOf, type Data, type Entry, type Kind } from '../carlog/model'
import { faceOf } from '../carlog/text'
import { carLog } from '../data/carLog'
import { guide as t } from '../data/guide'
import { useGuide, type GuideApi } from '../guide/client'
import { FieldValue, ItemForm, ItemSheet, StatusTag, Val, View } from '../guide/Items'
import { LastMeasures, Limits, MeasureForm, MeasureHistory } from '../guide/Measures'
import { Work, liveRun, Unsent } from '../guide/Work'
import { isGone, onSide, partsIn, planOf, readRef, refOf, shown, SYSTEMS, type Item, type ItemKind, type Row, type System } from '../guide/model'
import '../styles/carlog.css'
import '../styles/guide.css'

export default function Guide() {
  const [key, setKey] = useState(linkKey)
  const enter = (token: string) => {
    saveKey(token)
    setKey(token)
  }
  useEffect(() => {
    const title = document.title
    document.title = t.metaTitle
    const meta = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex, nofollow' })
    document.head.append(meta)
    return () => {
      document.title = title
      meta.remove()
    }
  }, [])
  return (
    <div className="cl gd">
      <div className="container">{key ? <Inside key={key} linkKey={key} onKey={enter} /> : <Closed onKey={enter} />}</div>
    </div>
  )
}

function Closed({ onKey }: { onKey: (token: string) => void }) {
  return (
    <>
      <h1>{t.title}</h1>
      <div className="cl-card">
        <h2>{t.ui.closedTitle}</h2>
        <p>{t.ui.closed}</p>
        <LoginForm onKey={onKey} />
      </div>
    </>
  )
}

function Inside({ linkKey, onKey }: { linkKey: string; onKey: (token: string) => void }) {
  const log = useCarLog(linkKey)
  if (log.phase === 'loading') return <p className="cl-card" role="status">{t.ui.loading}</p>
  if (log.phase === 'error') return <LoadError onRetry={() => void log.refresh()} />
  // אורח, או קישור שפג: רק טופס הכניסה
  if (log.phase === 'denied' || !log.me) return <Closed onKey={onKey} />
  return <Open linkKey={linkKey} log={log} />
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="cl-card" role="alert">
      <h2>{t.ui.loadError}</h2>
      <button type="button" className="btn btn--green" onClick={onRetry}>
        {t.ui.retry}
      </button>
    </div>
  )
}

type Report = { kind: Kind; data: Data }

function Open({ linkKey, log }: { linkKey: string; log: CarLogApi }) {
  const me = log.me!
  const api = useGuide(linkKey, me)
  const { no, side: urlSide } = useParams()
  const [params, setParams] = useSearchParams()
  const [toast, setToast] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [openEntry, setOpenEntry] = useState('')
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  if (api.phase === 'loading') return <p className="cl-card" role="status">{t.ui.loading}</p>
  if (api.phase === 'error') return <LoadError onRetry={() => void api.refresh()} />

  const asm = no ? api.items.find((i) => i.kind === 'asm' && !isGone(i) && shown(i).data.no.toUpperCase() === no.toUpperCase()) : undefined
  const runId = params.get('work')
  const run = runId ? api.rows.find((r) => r.id === runId && r.kind === 'run') : undefined
  const entry = log.entries.find((e) => e.id === openEntry)
  const side = urlSide === 'L' ? 'L' : 'R'

  return (
    <>
      {log.test && !run && <p className="cl-banner">{t.ui.test}</p>}
      {api.offline && !run && (
        <p className="cl-banner cl-banner--warn" role="status">
          {t.ui.stale}
        </p>
      )}
      {!run && <Unsent api={api} />}
      {run ? (
        <Work
          key={run.id}
          api={api}
          run={run}
          onExit={() => setParams({})}
          onTrouble={({ label }) =>
            setReport({ kind: 'fault', data: { dept: SYSTEMS[asm ? (shown(asm).data.system as System) : 'frontSuspension'], guide: refOf(run.data.no, run.data.side), details: `${t.title}: ${t.modes[run.data.mode]} ${run.data.title}${run.data.side ? ` ${t.sides[run.data.side]}` : ''}, ${label}` } })
          }
        />
      ) : runId ? (
        <div className="cl-card">
          <p>{t.work.gone}</p>
          <button type="button" className="btn btn--green" onClick={() => void api.refresh()}>
            {t.ui.retry}
          </button>
        </div>
      ) : asm ? (
        <Assembly key={asm.id} api={api} log={log} asm={asm} side={side} onToast={setToast} onReport={setReport} onEntry={setOpenEntry} />
      ) : (
        <Home api={api} missing={no} onToast={setToast} />
      )}
      <p className="cl-toast" role="status">
        {toast && <span>{toast}</span>}
      </p>
      {report && (
        <NewReport
          api={log}
          by={me.name}
          first={report}
          onClose={() => setReport(null)}
          onSaved={(e) => {
            setReport(null)
            setToast(`✓ ${faceOf(e.kind, e.data).saved}`)
          }}
        />
      )}
      {entry && (
        <EntryDetails
          key={entry.id}
          api={log}
          by={me.name}
          entry={entry}
          onClose={() => setOpenEntry('')}
          onOpen={setOpenEntry}
          onReport={(data, kind = 'change') => {
            setOpenEntry('')
            setReport({ kind, data })
          }}
          onSaved={() => {
            setOpenEntry('')
            setToast(t.ui.saved)
          }}
        />
      )}
    </>
  )
}

/** כמה ערכים חסרים וכמה הצעות מחכות במכלול */
function counts(api: GuideApi, asm: Item) {
  const all = [asm, ...api.items.filter((i) => i.asm === asm.id && !isGone(i))]
  return {
    missing: all.reduce((n, i) => n + t.fields[i.kind].filter((f) => f.show && !shown(i).data[f.id]).length, 0),
    waiting: all.filter((i) => i.pending && i.pending.status !== 'returned').length,
  }
}
const openRuns = (api: GuideApi, asm?: string) => api.rows.filter((r) => r.kind === 'run' && (!asm || r.asm === asm) && !liveRun(api, r).finished).reverse()

function RunLinks({ api, asm }: { api: GuideApi; asm?: string }) {
  const runs = openRuns(api, asm)
  if (!runs.length) return null
  return (
    <section className="cl-card">
      <h2>{t.work.open}</h2>
      {runs.map((r) => {
        const v = liveRun(api, r)
        return (
          <Link key={r.id} className="gd-row" to={`/guide/${r.data.no}/${r.data.side ?? ''}?work=${r.id}`}>
            <span>
              <strong>
                {t.modes[r.data.mode]}: {r.data.title} {t.sides[r.data.side]}
              </strong>
              <small>
                {v.done.size} {t.work.of} {v.steps.length} · {t.work.started} <bdi>{r.by}</bdi>, <Stamp iso={r.at} />
              </small>
            </span>
            <b>{t.work.resume}</b>
          </Link>
        )
      })}
    </section>
  )
}

function Home({ api, missing, onToast }: { api: GuideApi; missing?: string; onToast: (s: string) => void }) {
  const [adding, setAdding] = useState(false)
  const list = api.items.filter((i) => i.kind === 'asm' && !isGone(i)).sort((a, b) => shown(a).data.no.localeCompare(shown(b).data.no, 'en', { numeric: true }))
  const systems = Object.keys(SYSTEMS).filter((s) => list.some((i) => shown(i).data.system === s)) as System[]
  return (
    <>
      <header className="cl-head">
        <h1>{t.title}</h1>
        <Link className="cl-link" to="/car-log">
          {t.ui.toLog}
        </Link>
      </header>
      <p>{t.lead}</p>
      {missing && <p className="cl-card cl-todo">{t.ui.noAsm}</p>}
      <RunLinks api={api} />
      {!list.length && <p className="cl-card">{t.ui.empty}</p>}
      {DEPTS.map((d) =>
        systems
          .filter((s) => SYSTEMS[s] === d)
          .map((s) => (
            <section key={s} className="cl-card" aria-labelledby={`gd-${s}`}>
              <p className="cl-hint">{deptLabel(d)}</p>
              <h2 id={`gd-${s}`}>{t.systems[s]}</h2>
              {list
                .filter((i) => shown(i).data.system === s)
                .map((i) => {
                  const c = counts(api, i)
                  return (
                    <Link key={i.id} className="gd-row" to={`/guide/${shown(i).data.no}${shown(i).data.sided ? '/R' : ''}`}>
                      <span>
                        <strong>{shown(i).data.title}</strong>
                        <small>
                          <Val>{shown(i).data.no}</Val>
                          {c.missing > 0 && ` · ${t.ui.missing(c.missing)}`}
                          {c.waiting > 0 && ` · ${t.ui.waiting(c.waiting)}`}
                        </small>
                        {!i.approved && <StatusTag i={i} />}
                      </span>
                      <span aria-hidden="true">←</span>
                    </Link>
                  )
                })}
            </section>
          )),
      )}
      <button type="button" className="btn btn--ghost" onClick={() => setAdding(true)}>
        + {t.kinds.asm.add}
      </button>
      {adding && (
        <Sheet title={t.kinds.asm.add} onClose={() => setAdding(false)}>
          <ItemForm
            api={api}
            kind="asm"
            asm={null}
            onClose={() => setAdding(false)}
            onSaved={(x) => {
              setAdding(false)
              onToast(x)
            }}
          />
        </Sheet>
      )}
    </>
  )
}

const TABS = ['view', 'bolt', 'dim', 'step', 'history'] as const
type Tab = (typeof TABS)[number]
const tabName = (x: Tab) => (x === 'view' ? `${t.ui.drawing} ו${t.kinds.part.many}` : x === 'history' ? t.ui.history : t.kinds[x].many)

type AsmProps = { api: GuideApi; log: CarLogApi; asm: Item; side: string; onToast: (s: string) => void; onReport: (r: Report) => void; onEntry: (id: string) => void }

function Assembly({ api, log, asm, side: urlSide, onToast, onReport, onEntry }: AsmProps) {
  const go = useNavigate()
  const [tab, setTab] = useState<Tab>('view')
  const [openId, setOpenId] = useState('')
  const [adding, setAdding] = useState<ItemKind | null>(null)
  const d = shown(asm).data
  const sided = d.sided === 'yes'
  const side = sided ? urlSide : ''
  const open = api.items.find((i) => i.id === openId)
  const c = counts(api, asm)
  const list = (kind: ItemKind) => partsIn(api.items, asm.id, kind).filter((i) => onSide(shown(i).data, side))
  const saved = (x: string) => {
    setOpenId('')
    setAdding(null)
    onToast(x)
  }
  const fault = (dim: Item) => (r: Row) => {
    setOpenId('')
    const value = `${r.data.value} ${r.data.unit ?? ''}`.trim()
    onReport({ kind: 'fault', data: { dept: SYSTEMS[d.system as System], guide: refOf(d.no, r.data.side), title: t.measure.faultTitle(shown(dim).data.title, value, t.sides[r.data.side] ?? ''), details: `${d.title} (${d.no}). ${t.measure.limits}: ${[r.data.lo, r.data.hi].filter(Boolean).join(' – ')} ${r.data.unit ?? ''}` } })
  }
  const add = (kind: ItemKind) => (
    <button type="button" className="btn btn--ghost" onClick={() => setAdding(kind)}>
      + {t.kinds[kind].add}
    </button>
  )
  return (
    <>
      <Link className="cl-link gd-back" to="/guide">
        → {t.ui.allAsm}
      </Link>
      <header className="gd-head">
        <p>
          {t.systems[d.system as System]} · <Val>{d.no}</Val>
        </p>
        <h1>
          {d.title} {t.sides[side]}
        </h1>
        {sided && (
          <div className="cl-filters">
            {['R', 'L'].map((s) => (
              <button key={s} type="button" aria-pressed={side === s} onClick={() => go(`/guide/${d.no}/${s}`, { replace: true })}>
                {t.sides[s]}
              </button>
            ))}
          </div>
        )}
        <p className="gd-counts">
          {c.missing > 0 && <span className="gd-missing">{t.ui.missing(c.missing)}</span>}
          {c.waiting > 0 && <span className="gd-tag gd-tag--draft">{t.ui.waiting(c.waiting)}</span>}
          <StatusTag i={asm} />
        </p>
        <button type="button" className="cl-link" onClick={() => setOpenId(asm.id)}>
          {t.fields.asm[5].label}, {t.ui.versions}
        </button>
      </header>
      <RunLinks api={api} asm={asm.id} />
      <StartWork api={api} asm={asm} side={side} />
      <nav className="cl-filters" aria-label={d.title}>
        {TABS.map((x) => (
          <button key={x} type="button" aria-pressed={tab === x} onClick={() => setTab(x)}>
            {tabName(x)}
          </button>
        ))}
      </nav>

      {tab === 'view' && (
        <>
          {list('view').map((v) => (
            <section key={v.id} className="cl-card">
              <button type="button" className="gd-row" onClick={() => setOpenId(v.id)}>
                <span>
                  <strong>{shown(v).data.title}</strong>
                  <StatusTag i={v} />
                </span>
                <b>{t.ui.edit}</b>
              </button>
              <View api={api} item={v} onPart={setOpenId} />
            </section>
          ))}
          {add('view')}
          <section className="cl-card">
            <h2>{t.kinds.part.many}</h2>
            {list('part').sort((a, b) => (shown(a).data.no ?? '~').localeCompare(shown(b).data.no ?? '~', 'en', { numeric: true })).map((i) => (
              <ItemRow key={i.id} api={api} i={i} show={['qty', 'material', 'match']} onOpen={setOpenId} />
            ))}
            {!list('part').length && <p>{t.ui.empty}</p>}
          </section>
          {add('part')}
        </>
      )}
      {tab === 'bolt' && (
        <>
          <section className="cl-card">
            {list('bolt').map((i) => (
              <ItemRow key={i.id} api={api} i={i} show={['size', 'qty', 'grade', 'torque', 'lock', 'order', 'critical']} onOpen={setOpenId} />
            ))}
            {!list('bolt').length && <p>{t.ui.empty}</p>}
          </section>
          {add('bolt')}
        </>
      )}
      {tab === 'dim' && (
        <>
          {list('dim').map((i) => (
            <section key={i.id} className="cl-card gd-dim">
              <button type="button" className="gd-row" onClick={() => setOpenId(i.id)}>
                <span>
                  <strong>{shown(i).data.title}</strong>
                  <small>
                    <Limits i={i} />
                  </small>
                  <StatusTag i={i} />
                </span>
                <b>{t.measure.title}</b>
              </button>
              <LastMeasures api={api} dim={i} sides={sided ? ['R', 'L'] : ['']} />
            </section>
          ))}
          {!list('dim').length && <p className="cl-card">{t.ui.empty}</p>}
          {add('dim')}
        </>
      )}
      {tab === 'step' && (
        <>
          {(['off', 'on'] as const).map((m) => {
            const steps = list('step').filter((i) => shown(i).data.mode === m)
            return (
              <section key={m} className="cl-card">
                <h2>{t.modes[m]}</h2>
                {steps.map((i) => (
                  <ItemRow key={i.id} api={api} i={i} lead={`${shown(i).data.order}. `} show={['tool', 'warning']} onOpen={setOpenId} />
                ))}
                {!steps.length && <p className="gd-missing">{t.missing}</p>}
              </section>
            )
          })}
          {add('step')}
        </>
      )}
      {tab === 'history' && <History log={log} no={d.no} side={side} onEntry={onEntry} onReport={() => onReport({ kind: 'fault', data: { dept: SYSTEMS[d.system as System], guide: refOf(d.no, side) } })} />}

      {adding && (
        <Sheet title={t.kinds[adding].add} onClose={() => setAdding(null)}>
          <ItemForm api={api} kind={adding} asm={asm.id} onClose={() => setAdding(null)} onSaved={saved} />
        </Sheet>
      )}
      {open && (
        <ItemSheet key={`${open.id}.${open.rows.length}`} api={api} item={open} onClose={() => setOpenId('')} onSaved={saved}>
          {open.kind === 'dim' && (
            <>
              <MeasureForm api={api} dim={open} sides={sided ? ['R', 'L'] : ['']} onFault={fault(open)} onSaved={onToast} />
              <MeasureHistory api={api} dim={open} onFault={fault(open)} />
            </>
          )}
          {open.kind === 'part' && <Installed log={log} no={d.no} part={shown(open).data.no} side={side} />}
        </ItemSheet>
      )}
    </>
  )
}

function ItemRow({ api, i, show, lead = '', onOpen }: { api: GuideApi; i: Item; show: string[]; lead?: string; onOpen: (id: string) => void }) {
  const d = shown(i).data
  return (
    <button type="button" className={`gd-row${i.approved ? '' : ' gd-row--draft'}`} onClick={() => onOpen(i.id)}>
      <span>
        <strong>
          {lead}
          {d.title}
        </strong>
        {d.no && (
          <small>
            <Val>{d.no}</Val>
          </small>
        )}
        <span className="gd-facts">
          {show
            .map((id) => t.fields[i.kind].find((f) => f.id === id)!)
            .filter((f) => f.show || d[f.id])
            .map((f) => (
              <span key={f.id}>
                {f.label}: <FieldValue api={api} f={f} v={d[f.id]} />
              </span>
            ))}
        </span>
        <StatusTag i={i} />
      </span>
      <span aria-hidden="true">←</span>
    </button>
  )
}

function StartWork({ api, asm, side }: { api: GuideApi; asm: Item; side: string }) {
  const go = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // המזהה נקבע פעם אחת, כדי ששתי לחיצות לא יפתחו שתי עבודות
  const [id, setId] = useState(() => crypto.randomUUID())
  const no = shown(asm).data.no
  async function start(mode: string) {
    if (busy) return
    setBusy(true)
    setError('')
    const r = await api.act({ act: 'start', id, asm: asm.id, side, mode })
    setBusy(false)
    if (!r.ok) return setError(r.error === t.errors.offline ? t.work.noStart : r.error)
    setId(crypto.randomUUID())
    go(`/guide/${no}/${side}?work=${id}`)
  }
  return (
    <div className="gd-start">
      {(['off', 'on'] as const).map((m) => {
        const ready = planOf(api.items, asm.id, m).some((r) => r.kind === 'step')
        return (
          <button key={m} type="button" className="btn btn--green gd-big" disabled={busy || !ready} onClick={() => void start(m)}>
            {t.work.start} {t.modes[m]}
            {!ready && <small>{t.work.nothing}</small>}
          </button>
        )
      })}
      {error && (
        <p className="cl-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** רשומות שמצביעות על המכלול הזה. רשומה בלי צד מופיעה בשני הצדדים. */
function History({ log, no, side, onEntry, onReport }: { log: CarLogApi; no: string; side: string; onEntry: (id: string) => void; onReport: () => void }) {
  const list = log.entries
    .filter((e) => {
      const r = readRef(e.data.guide)
      return r?.no === no && (!r.side || !side || r.side === side) && e.kind !== 'part'
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return (
    <section className="cl-card">
      <h2>{t.ui.logHistory}</h2>
      {!list.length && <p>{t.ui.noHistory}</p>}
      {list.map((e) => (
        <button key={e.id} type="button" className="gd-row" onClick={() => onEntry(e.id)}>
          <span>
            <strong dir="auto">
              {faceOf(e.kind, e.data).icon} {e.data.title}
            </strong>
            <small>
              <bdi>{e.createdBy}</bdi>, <Stamp iso={e.createdAt} />
            </small>
          </span>
          <span aria-hidden="true">←</span>
        </button>
      ))}
      <button type="button" className="btn btn--ghost" onClick={onReport}>
        {t.ui.report}
      </button>
    </section>
  )
}

/** הפריט הפיזי שמותקן ברכב, מתוך ספר הרכב. המספר במדריך נשאר גם כשמחליפים אותו. */
function Installed({ log, no, part, side }: { log: CarLogApi; no: string; part?: string; side: string }) {
  const [pick, setPick] = useState('')
  const [error, setError] = useState('')
  if (!part) return null
  const all = partsOf(log.entries)
  const mine = all.filter((p) => {
    const r = readRef(p.e.data.guide)
    return r?.no === no && r.part === part && (!r.side || r.side === side)
  })
  const free = all.filter((p) => !p.e.data.guide && rightsOf(log.me, p.e, log.entries).details)
  async function link(e: Entry | undefined) {
    if (!e || !log.me) return
    const r = await log.save({ id: e.id, base: e.version, kind: 'part', data: { ...core(e.data), guide: refOf(no, side, part) }, by: log.me.name })
    setPick('')
    setError(r.ok ? '' : (r.errors?.[0].text ?? r.error ?? t.errors.offline))
  }
  return (
    <section className="gd-offer">
      <strong>{t.ui.installed}</strong>
      <p className="cl-hint">{t.ui.fromBook}</p>
      {mine.length ? mine.map((p) => <p key={p.e.id}>{p.e.data.title}{p.e.data.serial && ` · ${p.e.data.serial}`} · {p.on ? carLog.parts.on : carLog.parts.off}</p>) : <p className="gd-missing">{t.ui.noInstalled}</p>}
      {free.length > 0 && (
        <div className="cl-field">
          <label htmlFor="gd-link">{t.ui.link}</label>
          <select id="gd-link" value={pick} onChange={(e) => { setPick(e.target.value); void link(free.find((p) => p.e.id === e.target.value)?.e) }}>
            <option value="">{t.ui.linkPick}</option>
            {free.map((p) => (
              <option key={p.e.id} value={p.e.id}>
                {p.e.data.title}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && <p className="cl-error">{error}</p>}
    </section>
  )
}
