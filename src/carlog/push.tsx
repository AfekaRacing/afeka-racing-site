import { useEffect, useState } from 'react'
import { carLog as t } from '../data/carLog'
import type { CarLogApi } from './client'

/** אייפד מציג את עצמו כמק, ולכן בודקים גם מגע */
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1)
const isAndroid = /Android/.test(navigator.userAgent)
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

const bytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => {
  const x = a && new Uint8Array(a)
  return !!x && x.length === b.length && x.every((v, i) => v === b[i])
}

async function subscribe(api: CarLogApi) {
  const reg = await navigator.serviceWorker.register('/car-log-sw.js', { scope: '/car-log' })
  await navigator.serviceWorker.ready
  const key = bytes(await api.pushKey())
  const had = await reg.pushManager.getSubscription()
  if (had) {
    if (same(had.options.applicationServerKey, key)) return had
    // הקישור הסודי הוחלף, ולכן צריך הרשמה חדשה
    await had.unsubscribe()
  }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
}

export function Notifications({ api, by }: { api: CarLogApi; by: string }) {
  const [sub, setSub] = useState<PushSubscription | null>(null)
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')
  const [denied, setDenied] = useState(() => supported() && Notification.permission === 'denied')

  // מי שכבר הפעיל: מרעננים את ההרשמה בכל כניסה, כי הטלפון יכול להחליף אותה
  useEffect(() => {
    if (!supported() || Notification.permission !== 'granted') return
    let gone = false
    void (async () => {
      const reg = await navigator.serviceWorker.getRegistration('/car-log')
      if (!(await reg?.pushManager.getSubscription())) return
      const s = await subscribe(api)
      if (!(await api.push('on', s, by)) && !gone) setSub(s)
    })().catch(() => {})
    return () => {
      gone = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api.push, api.pushKey, by])

  async function enable() {
    setBusy(true)
    setText('')
    try {
      const p = await Notification.requestPermission()
      setDenied(p === 'denied')
      if (p === 'granted') {
        const s = await subscribe(api)
        const failed = await api.push('on', s, by)
        if (failed) setText(failed)
        else setSub(s)
      }
    } catch {
      setText(t.push.error)
    }
    setBusy(false)
  }
  async function disable() {
    if (!sub) return
    setBusy(true)
    const failed = await api.push('off', sub, by)
    if (failed) setText(failed)
    else {
      await sub.unsubscribe().catch(() => {})
      setSub(null)
      setText('')
    }
    setBusy(false)
  }
  async function test() {
    if (!sub) return
    setBusy(true)
    setText((await api.push('test', sub, by)) ?? t.push.testSent)
    setBusy(false)
  }

  if (sub) {
    return (
      <section className="cl-push cl-push--on" aria-label={t.push.on}>
        <strong>{t.push.on}</strong>
        <div>
          <button type="button" className="cl-link" disabled={busy} onClick={() => void test()}>
            {t.push.test}
          </button>
          <button type="button" className="cl-link" disabled={busy} onClick={() => void disable()}>
            {t.push.disable}
          </button>
        </div>
        <p role="status">{text}</p>
      </section>
    )
  }
  return (
    <section className="cl-card cl-push" aria-labelledby="cl-push">
      <h2 id="cl-push">{t.push.title}</h2>
      {supported() && !denied ? (
        <>
          <p>{t.push.lead}</p>
          <button type="button" className="btn btn--green cl-submit" disabled={busy} onClick={() => void enable()}>
            {busy ? t.push.enabling : t.push.enable}
          </button>
          {isAndroid && <p className="cl-hint">{t.push.androidTip}</p>}
        </>
      ) : supported() ? (
        <p>{t.push.denied}</p>
      ) : isIOS ? (
        <>
          <p>{t.push.iosLead}</p>
          <ol>
            {t.push.ios.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </>
      ) : (
        <p>{t.push.unsupported}</p>
      )}
      <p className="cl-error" role="alert">
        {text}
      </p>
    </section>
  )
}
