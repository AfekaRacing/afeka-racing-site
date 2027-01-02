import { useState, type FormEvent, type ReactNode } from 'react'
import { carLog } from '../data/carLog'
import { MAX_NAME } from './model'
import { DEPTS, isFullName, type Dept, type Person, type Role } from './team'
import { loadName, login, saveName, type CarLogApi, type TeamAction } from './client'
import { isIOS } from './push'
import { Sheet } from './Sheet'

const t = carLog.team
export const deptLabel = (d: string) => carLog.forms.fault.main.find((f) => f.id === 'dept')!.options!.find((o) => o.id === d)?.label ?? d
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** שם מלא וקוד: אישי, או קוד המאסטר */
export function LoginForm({ onKey }: { onKey: (token: string) => void }) {
  const [name, setName] = useState(loadName)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const digits = code.replace(/\D/g, '').length
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!isFullName(name)) return setError(t.fullName)
    setBusy(true)
    const r = await login(code, name)
    setBusy(false)
    if (r.token) {
      saveName(name.trim())
      onKey(r.token)
    } else setError(r.error ?? t.error)
  }
  return (
    <form className="cl-paste" onSubmit={(e) => void submit(e)}>
      <p>{t.login.lead}</p>
      {isIOS && !standalone() && <p className="cl-todo">{t.login.ios}</p>}
      <div className="cl-field">
        <label htmlFor="cl-fullname">{t.login.name}</label>
        <p id="cl-fullname-h" className="cl-hint">
          {t.login.nameHint}
        </p>
        <input
          id="cl-fullname"
          type="text"
          autoComplete="name"
          maxLength={MAX_NAME}
          aria-describedby="cl-fullname-h"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
      </div>
      <div className="cl-field">
        <label htmlFor="cl-code">{t.login.label}</label>
        <input
          id="cl-code"
          className="cl-code"
          type="text"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={16}
          value={code}
          aria-invalid={!!error}
          onChange={(e) => {
            setCode(e.target.value)
            setError('')
          }}
        />
      </div>
      {error && (
        <p className="cl-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn--green cl-submit" disabled={busy || !name.trim() || (digits !== 8 && digits !== 12)}>
        {busy ? t.login.busy : t.login.button}
      </button>
    </form>
  )
}

/** ההסבר שנפתח בכניסה הראשונה מכל טלפון */
export function Welcome({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title={t.welcome.title} onClose={onClose}>
      <ul className="cl-steps">
        {t.welcome.steps.map((s) => (
          <li key={s.title}>
            <span aria-hidden="true">{s.icon}</span>
            <p>
              <strong>{s.title}</strong>
              {s.text}
            </p>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn--green cl-submit" onClick={onClose}>
        {t.welcome.button}
      </button>
    </Sheet>
  )
}

/** המסך הראשון של מי שהגיע בקישור הצוות: קוד אישי, או אורח */
export function Gate({ onKey, onGuest }: { onKey: (token: string) => void; onGuest: (name: string) => void }) {
  const [name, setName] = useState(loadName)
  const [error, setError] = useState('')
  return (
    <>
      <div className="cl-card">
        <h2>{t.login.title}</h2>
        <LoginForm onKey={onKey} />
      </div>
      <details className="cl-card cl-info">
        <summary>{t.guest.title}</summary>
        <form
          className="cl-paste"
          onSubmit={(e) => {
            e.preventDefault()
            if (isFullName(name)) onGuest(name.trim())
            else setError(t.fullName)
          }}
        >
          <p>{t.guest.lead}</p>
          <div className="cl-field">
            <label htmlFor="cl-guest">{t.login.name}</label>
            <input
              id="cl-guest"
              type="text"
              autoComplete="name"
              maxLength={MAX_NAME - 7}
              value={name}
              aria-invalid={!!error}
              onChange={(e) => {
                setName(e.target.value)
                setError('')
              }}
            />
          </div>
          {error && (
            <p className="cl-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn--ghost" disabled={!name.trim()}>
            {t.guest.button}
          </button>
        </form>
      </details>
    </>
  )
}

type Form = { role: Role; depts: Dept[] }

function RoleFields({ api, v, onChange }: { api: CarLogApi; v: Form; onChange: (v: Form) => void }) {
  const me = api.me!
  const depts = me.role === 'system' ? DEPTS : me.depts
  return (
    <>
      {me.role === 'system' && (
        <fieldset className="cl-field">
          <legend>{t.people.role}</legend>
          <div className="cl-choices">
            {(['member', 'lead', 'system'] as const).map((r) => (
              <label key={r} className="cl-choice">
                <input type="radio" name="cl-role" checked={v.role === r} onChange={() => onChange({ ...v, role: r })} />
                <span>
                  <strong>{t.roles[r]}</strong>
                  <small>{t.roleNotes[r]}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {v.role !== 'system' && (
        <fieldset className="cl-field">
          <legend>{t.people.depts}</legend>
          <div className="cl-choices">
            {depts.map((d) => (
              <label key={d} className="cl-choice">
                <input type="checkbox" checked={v.depts.includes(d)} onChange={() => onChange({ ...v, depts: v.depts.includes(d) ? v.depts.filter((x) => x !== d) : [...v.depts, d] })} />
                <span>
                  <strong>{deptLabel(d)}</strong>
                </span>
              </label>
            ))}
          </div>
          {depts.length > 1 && <p className="cl-hint">{t.people.deptsHint}</p>}
        </fieldset>
      )}
    </>
  )
}

/** שאלה לפני פעולה שקשה לחזור ממנה */
function Sure({ label, text, yes, busy, onYes }: { label: string; text: string; yes: string; busy: boolean; onYes: () => void }) {
  const [ask, setAsk] = useState(false)
  if (!ask) {
    return (
      <button type="button" className="cl-link" onClick={() => setAsk(true)}>
        {label}
      </button>
    )
  }
  return (
    <div className="cl-sure" role="alert">
      <p>{text}</p>
      <div className="cl-actions">
        <button type="button" className="btn btn--green" disabled={busy} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => setAsk(false)}>
          {t.people.no}
        </button>
      </div>
    </div>
  )
}

function CodeBox({ name, code }: { name: string; code: string }) {
  const [copied, setCopied] = useState(false)
  const text = t.people.message(`${window.location.origin}/car-log`, code)
  return (
    <div className="cl-codebox" role="status">
      <p>
        {t.people.codeFor} <strong>{name}</strong>
      </p>
      <p className="cl-codebox__n" dir="ltr">
        {code.slice(0, 4)} {code.slice(4)}
      </p>
      <p className="cl-hint">{t.people.codeNote}</p>
      <p className="cl-hint">{t.people.preview}</p>
      <p className="cl-msg" dir="rtl">
        {text}
      </p>
      <a className="btn btn--green" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
        {t.people.send}
      </a>
      <button type="button" className="cl-link" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>
        {copied ? t.people.copied : t.people.copy}
      </button>
    </div>
  )
}

export function Team({ api, onClose, onLogout }: { api: CarLogApi; onClose: () => void; onLogout: () => void }) {
  const me = api.me!
  const manager = me.role === 'lead' || me.role === 'system'
  const blank: Form = { role: 'member', depts: me.role === 'lead' && me.depts.length === 1 ? me.depts : [] }
  const [form, setForm] = useState<Form | null>(null)
  const [edit, setEdit] = useState<(Form & { id: string }) | null>(null)
  const [openId, setOpenId] = useState('')
  const [code, setCode] = useState<{ name: string; code: string } | null>(null)
  const [backupKey, setBackupKey] = useState('')
  const [master, setMaster] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(a: TeamAction, name = '') {
    setBusy(true)
    setError('')
    const r = await api.team(a)
    setBusy(false)
    if (r.error) return setError(r.error)
    if (r.code) setCode({ name: r.name ?? name, code: r.code })
    if (r.backupKey) setBackupKey(r.backupKey)
    if (r.master) setMaster(r.master)
    setForm(null)
    setEdit(null)
    if (a.act !== 'code') setOpenId('')
    return r
  }
  const mine = (p: Person) => me.role === 'system' || (me.role === 'lead' && p.role === 'member' && p.depts.every((d) => me.depts.includes(d)))
  const list = api.people.filter((p) => p.active)

  function saveFile() {
    const url = URL.createObjectURL(new Blob([`${window.location.origin}/car-log#k=${backupKey}\n`], { type: 'text/plain' }))
    Object.assign(document.createElement('a'), { href: url, download: 'car-log-secret-link.txt' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  const groups: [string, Person[]][] = [
    [t.roles.system, list.filter((p) => p.role === 'system')],
    ...DEPTS.map((d): [string, Person[]] => [deptLabel(d), list.filter((p) => p.role !== 'system' && p.depts.includes(d)).sort((a, b) => Number(b.role === 'lead') - Number(a.role === 'lead'))]),
  ]
  const row = (p: Person, group: string): ReactNode => {
    const key = p.id + group
    const open = openId === key
    return (
      <li key={key}>
        <button type="button" className="cl-row" aria-expanded={open} disabled={!mine(p)} onClick={() => (setOpenId(open ? '' : key), setEdit(null), setCode(null))}>
          <span className="cl-row__body">
            <strong>{p.name}</strong>
            <small>
              {t.roles[p.role]}
              {!p.joined && ` · ${t.people.waiting}`}
            </small>
          </span>
        </button>
        {open && (
          <div className="cl-person">
            <button type="button" className="btn btn--green" disabled={busy} onClick={() => void run({ act: 'code', id: p.id }, p.name)}>
              {t.people.newCode}
            </button>
            {code?.name === p.name && <CodeBox {...code} />}
            {edit?.id === p.id ? (
              <>
                <RoleFields api={api} v={edit} onChange={(v) => setEdit({ ...v, id: p.id })} />
                <button type="button" className="btn btn--green" disabled={busy} onClick={() => void run({ act: 'edit', ...edit })}>
                  {t.people.saveEdit}
                </button>
              </>
            ) : (
              (me.role === 'system' || me.depts.length > 1) && (
                <button type="button" className="cl-link" onClick={() => setEdit({ id: p.id, role: p.role, depts: p.depts })}>
                  {t.people.edit}
                </button>
              )
            )}
            {p.id !== me.id && <Sure label={t.people.leave} text={t.people.leaveSure} yes={t.people.leaveYes} busy={busy} onYes={() => void run({ act: 'leave', id: p.id })} />}
          </div>
        )}
      </li>
    )
  }

  return (
    <Sheet title={manager ? t.people.manage : t.people.list} onClose={onClose}>
      {error && (
        <p className="cl-error cl-error--box" role="alert">
          {error}
        </p>
      )}
      {code && !openId && <CodeBox {...code} />}
      {manager &&
        (form ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy) void run({ act: 'add', ...form })
            }}
          >
            <p>{t.people.addHint}</p>
            <RoleFields api={api} v={form} onChange={setForm} />
            <button type="submit" className="btn btn--green cl-submit" disabled={busy || (form.role !== 'system' && !form.depts.length)}>
              {t.people.save}
            </button>
          </form>
        ) : (
          <button type="button" className="btn btn--green cl-submit" onClick={() => (setForm(blank), setCode(null), setOpenId(''))}>
            + {t.people.add}
          </button>
        ))}
      {groups
        .filter(([, ps]) => ps.length)
        .map(([label, ps]) => (
          <section key={label}>
            <h3 className="cl-sub">{label}</h3>
            <ul className="cl-list">{ps.map((p) => row(p, label))}</ul>
          </section>
        ))}
      {me.role === 'system' && (
        <section className="cl-lockbox">
          <h3 className="cl-sub">{t.master.title}</h3>
          <p>{t.master.lead}</p>
          {master && (
            <div className="cl-codebox" role="status">
              <p>{t.master.fresh}</p>
              <p className="cl-codebox__n" dir="ltr">
                {master.replace(/(\d{4})(?=\d)/g, '$1 ')}
              </p>
            </div>
          )}
          <Sure key={master} label={t.master.change} text={t.master.sure} yes={t.master.yes} busy={busy} onYes={() => void run({ act: 'master' })} />
        </section>
      )}
      {me.role === 'system' && !api.locked && (
        <section className="cl-lockbox">
          <h3 className="cl-sub">{t.guideBackup.title}</h3>
          <p>{t.guideBackup.lead}</p>
          <Sure key={backupKey} label={t.guideBackup.make} text={t.guideBackup.sure} yes={t.guideBackup.yes} busy={busy} onYes={() => void run({ act: 'backupKey' })} />
        </section>
      )}
      {me.role === 'system' && (
        <section className="cl-lockbox">
          <h3 className="cl-sub">{t.lock.title}</h3>
          <p>{api.locked ? t.lock.closed : t.lock.open}</p>
          {backupKey && (
            <>
              <button type="button" className="btn btn--green" onClick={saveFile}>
                {t.lock.file}
              </button>
              <p className="cl-todo">{t.lock.fileNote}</p>
            </>
          )}
          {api.locked ? (
            <button type="button" className="cl-link" disabled={busy} onClick={() => void run({ act: 'unlock' }).then((r) => r && setBackupKey(''))}>
              {t.lock.unlock}
            </button>
          ) : (
            <Sure label={t.lock.lock} text={t.lock.sure} yes={t.lock.yes} busy={busy} onYes={() => void run({ act: 'lock' })} />
          )}
        </section>
      )}
      <button type="button" className="cl-link" disabled={busy} onClick={() => (setOpenId(''), void run({ act: 'code', id: me.id }, me.name))}>
        {t.people.myCode}
      </button>
      <Sure label={t.people.logout} text={t.people.logoutSure} yes={t.people.logoutYes} busy={busy} onYes={() => void run({ act: 'logout' }).then((r) => r && onLogout())} />
    </Sheet>
  )
}
