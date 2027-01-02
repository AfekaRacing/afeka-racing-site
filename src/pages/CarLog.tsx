import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AllParts, CarCard, EntryDetails, NewReport, PartRow, Stamp } from '../carlog/Sheet'
import { AllSpares, CarSpares, ShoppingList } from '../carlog/Spares'
import { deptLabel, Gate, LoginForm, Team, Welcome } from '../carlog/People'
import { AllTasks, CarTasks } from '../carlog/Tasks'
import { Files } from '../carlog/Files'
import { faceOf, kmText, when } from '../carlog/text'
import { keyFrom, linkEntry, linkKey, loadGuest, loadName, saveGuest, saveKey, saveName, saveWelcome, sawWelcome, useCarLog } from '../carlog/client'
import { guestActor } from '../carlog/team'
import { isIOS, Notifications } from '../carlog/push'
import { carState, isActive, isCommon, MAX_NAME, odometer, partsOf, photosOf, tripKm, WHEELS, type Data, type Entry, type Kind } from '../carlog/model'
import { carLog as t } from '../data/carLog'
import { guide as guideText } from '../data/guide'
import '../styles/carlog.css'

const clock = (d: Date) => d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })

export default function CarLog() {
  const [key, setKey] = useState(linkKey)
  const [name, setName] = useState(loadName)
  const [help, setHelp] = useState(() => !sawWelcome())
  const enter = (token: string) => {
    saveKey(token)
    setKey(token)
  }

  useEffect(() => {
    const title = document.title
    document.title = t.metaTitle
    // העמוד לא אמור להופיע בחיפוש
    const meta = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex, nofollow' })
    // רק העמוד הזה ניתן להתקנה כאפליקציה, ולא שאר האתר
    const app = Object.assign(document.createElement('link'), { rel: 'manifest', href: `/car-log-app/${isIOS ? 'ios' : 'app'}.webmanifest` })
    const short = Object.assign(document.createElement('meta'), { name: 'apple-mobile-web-app-title', content: t.title })
    document.head.append(meta, app, short)
    const onHash = () => setKey(linkKey())
    window.addEventListener('hashchange', onHash)
    return () => {
      document.title = title
      for (const x of [meta, app, short]) x.remove()
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  return (
    <div className="cl">
      <div className="container">
        <header className="cl-head">
          <h1>{t.title}</h1>
          <p>{t.car}</p>
        </header>
        <button type="button" className="cl-link cl-help" onClick={() => setHelp(true)}>
          {t.team.welcome.open}
        </button>
        {help && (
          <Welcome
            onClose={() => {
              saveWelcome()
              setHelp(false)
            }}
          />
        )}
        {!key ? <Closed text="" onKey={enter} /> : <Log key={key} linkKey={key} name={name} setName={setName} onKey={enter} />}
      </div>
    </div>
  )
}

function Closed({ text, onKey }: { text: string; onKey: (token: string) => void }) {
  return (
    <div className="cl-card">
      <h2>{t.team.login.title}</h2>
      <LoginForm onKey={onKey} />
      <details className="cl-info">
        <summary>{t.team.guest.title}</summary>
        <p>{t.team.guest.needLink}</p>
        {text && <p className="cl-todo">{text}</p>}
        <PasteLink />
      </details>
    </div>
  )
}

/** באייפון, האייקון במסך הבית לא מכיר את מה שנשמר ב-Safari. אם הקישור אבד, מדביקים אותו פעם אחת. */
function PasteLink() {
  const [v, setV] = useState('')
  const [bad, setBad] = useState(false)
  return (
    <form
      className="cl-paste"
      onSubmit={(e) => {
        e.preventDefault()
        const k = keyFrom(v)
        setBad(!k)
        if (k) window.location.hash = `k=${k}`
      }}
    >
      <div className="cl-field">
        <label htmlFor="cl-paste">{t.gate.paste}</label>
        <input id="cl-paste" type="text" dir="ltr" autoComplete="off" value={v} aria-invalid={bad} onChange={(e) => setV(e.target.value)} />
      </div>
      {bad && (
        <p className="cl-error" role="alert">
          {t.gate.pasteBad}
        </p>
      )}
      <button type="submit" className="btn btn--green cl-submit" disabled={!v.trim()}>
        {t.gate.pasteButton}
      </button>
    </form>
  )
}

function NameGate({ onName }: { onName: (n: string) => void }) {
  const [v, setV] = useState('')
  const ok = v.trim().length >= 2
  return (
    <form
      className="cl-card"
      onSubmit={(e) => {
        e.preventDefault()
        if (ok) onName(v.trim())
      }}
    >
      <h2>{t.gate.nameTitle}</h2>
      <p>{t.gate.name}</p>
      <div className="cl-field">
        <label htmlFor="cl-name">{t.gate.nameLabel}</label>
        <input id="cl-name" type="text" autoComplete="name" maxLength={MAX_NAME} value={v} onChange={(e) => setV(e.target.value)} />
      </div>
      <button type="submit" className="btn btn--green cl-submit" disabled={!ok}>
        {t.gate.enter}
      </button>
    </form>
  )
}

function Log({ linkKey, name: typed, setName, onKey }: { linkKey: string; name: string; setName: (n: string) => void; onKey: (token: string) => void }) {
  const log = useCarLog(linkKey)
  const { me } = log
  const [asGuest, setAsGuest] = useState(loadGuest)
  const guest = !me && log.guest ? guestActor(typed) : null
  // שאר המסכים שואלים רק מה מותר, ולכן גם אורח הוא מישהו עם הרשאות
  const api = { ...log, me: me ?? guest }
  const name = api.me?.name ?? typed
  const actAsGuest = (on: boolean) => {
    saveGuest(on)
    setAsGuest(on)
  }
  const [team, setTeam] = useState(false)
  const [allTasks, setAllTasks] = useState(false)
  const [adding, setAdding] = useState<{ kind: Kind; data?: Data } | 'any' | null>(null)
  const [allParts, setAllParts] = useState(false)
  const [card, setCard] = useState(false)
  const [stock, setStock] = useState<'all' | 'buy' | null>(null)
  const [openId, setOpenId] = useState(linkEntry)
  const [toast, setToast] = useState('')
  const [filter, setFilter] = useState<Kind | 'all'>('all')

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 4000)
    return () => clearTimeout(timer)
  }, [toast])

  // לחיצה על התראה כשהעמוד כבר פתוח
  useEffect(() => {
    const show = (id: string) => {
      if (!id) return
      void api.refresh()
      setOpenId(id)
    }
    const onMessage = (e: MessageEvent) => show(String(e.data?.entry ?? ''))
    const onHash = () => show(linkEntry())
    navigator.serviceWorker?.addEventListener('message', onMessage)
    window.addEventListener('hashchange', onHash)
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMessage)
      window.removeEventListener('hashchange', onHash)
    }
  }, [api.refresh])

  const pickName = (n: string) => {
    saveName(n)
    setName(n)
  }

  if (api.phase === 'denied') return <Closed text={t.gate.denied} onKey={onKey} />
  if (api.phase === 'loading') {
    return (
      <p className="cl-card" role="status">
        {t.loading}
      </p>
    )
  }
  if (api.phase === 'error') {
    return (
      <div className="cl-card" role="alert">
        <h2>{t.loadError}</h2>
        {api.error && <p>{api.error}</p>}
        <button type="button" className="btn btn--green" onClick={() => void api.refresh()}>
          {t.retry}
        </button>
      </div>
    )
  }
  if (guest && (!asGuest || !typed)) {
    return (
      <Gate
        onKey={onKey}
        onGuest={(n) => {
          pickName(n)
          actAsGuest(true)
        }}
      />
    )
  }
  if (!name) return <NameGate onName={pickName} />

  const open = api.entries.find((e) => e.id === openId)
  const list = api.entries.filter((e) => !isCommon(e.kind) && e.kind !== 'task' && (filter === 'all' || e.kind === filter)).sort((a, b) => b.at.localeCompare(a.at))

  return (
    <>
      {api.test && <p className="cl-banner">{t.testBanner}</p>}
      {api.live !== 'on' && api.syncedAt && (
        <p className="cl-banner cl-banner--warn" role="status">
          {api.live === 'offline' ? `${t.stale} ${clock(api.syncedAt)}.` : t.paused}
        </p>
      )}

      {(me || guest) && (
        <div className="cl-hello">
          <p>
            <strong>
              {t.team.hello} <bdi>{me?.name ?? typed}</bdi>
            </strong>
            {me ? [t.team.roles[me.role], ...me.depts.map(deptLabel)].join(' · ') : t.team.guest.note}
          </p>
          {me && me.role !== 'member' ? (
            <button type="button" className="btn btn--green" onClick={() => setTeam(true)}>
              {t.team.people.manage}
            </button>
          ) : (
            <button type="button" className="cl-link" onClick={() => (me ? setTeam(true) : actAsGuest(false))}>
              {me ? t.team.people.list : t.team.guest.toCode}
            </button>
          )}
        </div>
      )}
      <CarStatus entries={api.entries} onOpen={setOpenId} />
      {me && (
        <Link className="cl-card cl-guide" to="/guide">
          <span>
            <strong>{guideText.ui.toGuide}</strong>
            <small>{guideText.ui.toGuideLead}</small>
          </span>
          <span aria-hidden="true">←</span>
        </Link>
      )}
      {me && <CarTasks api={api} onOpen={setOpenId} onAdd={() => setAdding({ kind: 'task' })} onAll={() => setAllTasks(true)} />}
      <Notifications api={api} by={name} />
      <CarKm entries={api.entries} view={!!guest} onTrip={() => setAdding({ kind: 'trip' })} onCard={() => setCard(true)} />
      <CarParts
        entries={api.entries}
        view={!!guest}
        onOpen={setOpenId}
        onAdd={() => setAdding({ kind: 'part' })}
        onSwap={() => setAdding({ kind: 'change', data: { what: 'swap' } })}
        onAll={() => setAllParts(true)}
      />
      <CarSpares
        entries={api.entries}
        view={!!guest}
        onOpen={setOpenId}
        onAdd={() => setAdding({ kind: 'spare' })}
        onAll={() => setStock('all')}
        onBuy={() => setStock('buy')}
      />

      <section aria-labelledby="cl-timeline">
        <div className="cl-bar">
          <h2 id="cl-timeline">{t.ui.timeline}</h2>
          {api.syncedAt && (
            <span>
              {t.ui.updatedAt} {clock(api.syncedAt)}
            </span>
          )}
        </div>
        <div className="cl-filters">
          {(['all', 'fault', 'trip', 'change', 'note'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {k === 'all' ? t.ui.all : t.kinds[k].label}
            </button>
          ))}
        </div>
        {list.length === 0 && <p className="cl-card">{t.ui.none}</p>}
        <ul className="cl-list">
          {list.map((e) => (
            <li key={e.id}>
              <Row e={e} onOpen={() => setOpenId(e.id)} />
            </li>
          ))}
        </ul>
      </section>

      {!me && !guest && (
        <details className="cl-card cl-info">
          <summary>{t.team.login.title}</summary>
          <LoginForm onKey={onKey} />
        </details>
      )}
      <Files api={api} />
      <details className="cl-card cl-info">
        <summary>
          {t.missingTitle} ({t.missing.length})
        </summary>
        <p>{t.missingLead}</p>
        <ol>
          {t.missing.map((m) => (
            <li key={m.title}>
              <strong>{m.title}:</strong> {m.text}
            </li>
          ))}
        </ol>
      </details>
      <details className="cl-card cl-info">
        <summary>{t.howTitle}</summary>
        <ul>
          {t.how.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </details>
      {!me && !guest && <p className="cl-me">
        {t.gate.nameTitle} <strong>{name}</strong>{' '}
        <button type="button" className="cl-link" onClick={() => pickName('')}>
          {t.ui.changeName}
        </button>
      </p>}

      <div className="cl-fab">
        <button type="button" className="btn btn--primary" onClick={() => setAdding('any')}>
          <span aria-hidden="true">+</span> {t.ui.report}
        </button>
      </div>
      <p className="cl-toast" role="status">
        {toast && <span>{toast}</span>}
      </p>

      {adding && (
        <NewReport
          api={api}
          by={name}
          first={adding === 'any' ? undefined : adding}
          onClose={() => setAdding(null)}
          onChangeName={api.me ? undefined : () => {
            setAdding(null)
            pickName('')
          }}
          onSaved={(e) => {
            setAdding(null)
            setFilter('all')
            setToast(`✓ ${faceOf(e.kind, e.data).saved}`)
          }}
        />
      )}
      {card && <CarCard api={api} by={name} onClose={() => setCard(false)} />}
      {team && me && <Team api={api} onClose={() => setTeam(false)} onLogout={() => onKey('')} />}
      {allTasks && !open && !adding && <AllTasks api={api} onOpen={setOpenId} onClose={() => setAllTasks(false)} />}
      {allParts && !open && !adding && <AllParts entries={api.entries} onOpen={setOpenId} onClose={() => setAllParts(false)} />}
      {stock === 'all' && !open && !adding && <AllSpares entries={api.entries} onOpen={setOpenId} onClose={() => setStock(null)} />}
      {stock === 'buy' && <ShoppingList entries={api.entries} onClose={() => setStock(null)} />}
      {open && (
        <EntryDetails
          key={open.id}
          api={api}
          by={name}
          entry={open}
          onClose={() => setOpenId('')}
          onOpen={setOpenId}
          onReport={(data, kind = 'change') => {
            setOpenId('')
            setAdding({ kind, data })
          }}
          onSaved={(e) => {
            setOpenId('')
            setToast(e.data.progress === 'approved' && e.data.fault ? t.team.tasks.approvedNext : '✓ נשמר')
          }}
        />
      )}
    </>
  )
}

function CarStatus({ entries, onOpen }: { entries: Entry[]; onOpen: (id: string) => void }) {
  const { state, active } = carState(entries)
  const s = t.state[state]
  return (
    <section className={`cl-status cl-status--${state}`} aria-label={s.label}>
      <div className="cl-status__main" role="status">
        <span className="cl-status__icon" aria-hidden="true">
          {s.icon}
        </span>
        <div>
          <p className="cl-status__label">{s.label}</p>
          <p>{s.note}</p>
        </div>
      </div>
      {active.length > 0 && (
        <>
          <h2>
            {t.activeTitle} ({active.length})
          </h2>
          <ul>
            {active.map((e) => (
              <li key={e.id}>
                <button type="button" className={`cl-active cl-active--${e.data.severity}`} onClick={() => onOpen(e.id)}>
                  <span className={`cl-tag cl-tag--${e.data.severity}`}>{t.severity[e.data.severity].label}</span>
                  <strong dir="auto">{e.data.title}</strong>
                  {e.data.severity === 'S2' && <span dir="auto">{e.data.limit || t.limitMissing}</span>}
                  <small>
                    {t.status[e.data.status]} · {t.ui.reportedBy} <b><bdi>{e.createdBy}</bdi></b> · <Stamp iso={e.createdAt} />
                  </small>
                  <LastUpdate e={e} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function CarKm({ entries, view, onTrip, onCard }: { entries: Entry[]; view: boolean; onTrip: () => void; onCard: () => void }) {
  const { trips, total, before } = odometer(entries)
  const day = (e: Entry) => (e.data.date ? `${e.data.date}T12:00:00Z` : e.createdAt)
  const last = trips.map(day).sort().at(-1)
  return (
    <section className="cl-card cl-km" aria-labelledby="cl-km">
      <h2 id="cl-km">{t.card.total}</h2>
      <p className="cl-km__n">{kmText(total)}</p>
      <p>
        {trips.length ? t.card.trips(trips.length) : t.card.noTrips}
        {last && ` · ${t.card.last} ${when(last).split(',')[0]}`}
      </p>
      {!before && <p className="cl-todo">{t.card.partial}</p>}
      <div className="cl-km__go">
        {!view && (
          <button type="button" className="btn btn--green" onClick={onTrip}>
            {t.card.addTrip}
          </button>
        )}
        <button type="button" className="btn btn--ghost" onClick={onCard}>
          {t.card.open}
        </button>
      </div>
    </section>
  )
}

type CarPartsProps = { entries: Entry[]; view: boolean; onOpen: (id: string) => void; onAdd: () => void; onSwap: () => void; onAll: () => void }

function CarParts({ entries, view, onOpen, onAdd, onSwap, onAll }: CarPartsProps) {
  const parts = partsOf(entries)
  const on = parts.filter((p) => p.on)
  // סוג שיש ממנו רכיבים, אבל אף אחד לא ברכב
  const off = [...new Set(parts.map((p) => p.e.data.slot))].filter((s) => !on.some((p) => p.e.data.slot === s))
  return (
    <section className="cl-card cl-km" aria-labelledby="cl-parts">
      <h2 id="cl-parts">{t.parts.title}</h2>
      {parts.length === 0 && <p>{t.parts.empty}</p>}
      {on.map((p) => (
        <PartRow key={p.e.id} p={p} onOpen={onOpen} />
      ))}
      {on.some((p) => p.pos) &&
        WHEELS.filter((w) => !on.some((p) => p.pos === w)).map((w) => (
          <p key={w} className="cl-todo">
            {t.parts.wheel} {t.wheels[w]}: {t.parts.wheelEmpty}
          </p>
        ))}
      {off.map((s) => (
        <p key={s} className="cl-todo">
          {t.slots[s]}: {t.parts.noneOn}
        </p>
      ))}
      {!view && (
        <div className="cl-km__go">
          <button type="button" className="btn btn--green" onClick={onSwap}>
            {t.parts.swap}
          </button>
          <button type="button" className="btn btn--ghost" onClick={onAdd}>
            {t.parts.add}
          </button>
        </div>
      )}
      {parts.length > 0 && (
        <button type="button" className="cl-link" onClick={onAll}>
          {t.parts.all} ({parts.length})
        </button>
      )}
    </section>
  )
}

function LastUpdate({ e }: { e: Entry }) {
  if (e.version < 2) return null
  return (
    <small className="cl-row__update">
      {t.ui.updatedBy}{' '}
      <b>
        <bdi>{e.by}</bdi>
      </b>{' '}
      · <Stamp iso={e.at} />
      {e.data.update && <span dir="auto">{e.data.update}</span>}
    </small>
  )
}

function Row({ e, onOpen }: { e: Entry; onOpen: () => void }) {
  const { kind, data } = e
  const tag = data.cancelled
    ? { text: t.ui.cancelled, cls: 'off' }
    : kind !== 'fault'
      ? kind === 'trip'
        ? { text: kmText(tripKm(data) ?? 0), cls: 'done' }
        : t.whats[data.what]
          ? { text: t.whats[data.what].label, cls: 'done' }
          : null
      : isActive(kind, data)
        ? { text: `${t.severity[data.severity].label} · ${t.status[data.status]}`, cls: data.severity }
        : { text: t.status.closed, cls: 'done' }
  return (
    <button type="button" className={`cl-row${data.cancelled ? ' cl-row--off' : ''}`} onClick={onOpen}>
      <span className="cl-row__icon" aria-hidden="true">
        {faceOf(kind, data).icon}
      </span>
      <span className="cl-row__body">
        <strong dir="auto">{data.title}</strong>
        <small>
          {t.ui.reportedBy}{' '}
          <b>
            <bdi>{e.createdBy}</bdi>
          </b>{' '}
          · <Stamp iso={e.createdAt} />
        </small>
        <LastUpdate e={e} />
        {photosOf(data).length > 0 && (
          <small>
            <span aria-hidden="true">📷</span> {photosOf(data).length === 1 ? `${t.photos.one} אחת` : `${photosOf(data).length} ${t.photos.many}`}
          </small>
        )}
      </span>
      {tag && <span className={`cl-tag cl-tag--${tag.cls}`}>{tag.text}</span>}
    </button>
  )
}
