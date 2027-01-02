import { useCallback, useEffect, useRef, useState } from 'react'
import { carLog as t } from '../data/carLog'
import type { Row as GuideRow } from '../guide/model'
import type { Actor, Dept, Person, Role } from './team'
import type { Data, Entry, FieldError, Kind, LogRow, PhotoRow, Version } from './model'

const POLL = 15_000
/** מסך שנשכח פתוח מפסיק לבדוק אחרי חצי שעה, כדי לא לגמור את המכסה החינמית של מסד הנתונים */
const IDLE = 30 * 60_000
const KEY = 'carlog.key'
const NAME = 'carlog.name'
const DRAFT = 'carlog.draft'
const AS_GUEST = 'carlog.guest'
const WELCOME = 'carlog.welcome'

const read = (k: string) => {
  try {
    return localStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
const store = (k: string, v: string) => {
  try {
    if (v) localStorage.setItem(k, v)
    else localStorage.removeItem(k)
  } catch {
    /* גלישה פרטית: פשוט לא נשמר */
  }
}

/** המפתח נמצא אחרי ה-#, ולכן הדפדפן לא שולח אותו בכתובת לשום שרת */
export function linkKey() {
  const k = new URLSearchParams(window.location.hash.slice(1)).get('k')
  // מפתח תקין הוא אותיות באנגלית, ספרות, מקף וקו תחתון. כל דבר אחר הוא קישור שהשתבש.
  // מי שכבר נכנס עם קוד אישי לא חוזר לקישור המשותף בטעות
  if (!k || !/^[\w-]+$/.test(k) || (read(KEY).startsWith('p_') && !k.startsWith('p_'))) return read(KEY)
  store(KEY, k)
  return k
}

/** מקבל קישור מלא או רק את המפתח */
export function keyFrom(text: string) {
  const s = text.trim()
  return /#k=([\w-]+)/.exec(s)?.[1] ?? (/^[\w-]{20,}$/.test(s) ? s : '')
}
/** הדיווח שהתראה פתחה */
export const linkEntry = () => new URLSearchParams(window.location.hash.slice(1)).get('e') ?? ''

export const saveKey = (k: string) => store(KEY, k)
export const loadName = () => read(NAME)
export const saveName = (n: string) => store(NAME, n)
/** האם בחרו בטלפון הזה להיכנס כאורח */
export const loadGuest = () => !!read(AS_GUEST)
export const saveGuest = (on: boolean) => store(AS_GUEST, on ? '1' : '')
export const sawWelcome = () => !!read(WELCOME)
export const saveWelcome = () => store(WELCOME, '1')

export type Draft = { id: string; kind: Kind; data: Data }
export const saveDraft = (d: Draft | null) => store(DRAFT, d ? JSON.stringify(d) : '')
export function loadDraft(): Draft | null {
  try {
    const d = JSON.parse(read(DRAFT) || 'null')
    return d?.id && d.kind && d.data ? d : null
  } catch {
    return null
  }
}

type Json = {
  rev?: string
  test?: boolean
  entries?: Entry[]
  versions?: Version[]
  entry?: Entry
  current?: Entry
  errors?: FieldError[]
  error?: string
  jpeg?: string
  publicKey?: string
  backup?: string | null
  rows?: LogRow[]
  photos?: PhotoRow[]
  next?: number | null
  me?: Actor | null
  people?: Person[]
  guest?: boolean
  master?: string
  locked?: boolean
  token?: string
  code?: string
  name?: string
  backupKey?: string
}
async function request(key: string, query = '', body?: unknown, timeout = 20_000): Promise<{ status: number; json: Json }> {
  const r = await fetch(`/api/car-log${query}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-car-log-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  })
  return { status: r.status, json: await r.json() }
}

export type TeamAction =
  | { act: 'add'; depts: Dept[]; role: Role }
  | { act: 'edit'; id: string; depts: Dept[]; role: Role }
  | { act: 'code' | 'leave'; id: string }
  | { act: 'lock' | 'unlock' | 'logout' | 'master' | 'backupKey' }

/** כניסה עם קוד: לא צריך קישור */
export async function login(code: string, name: string): Promise<{ token?: string; error?: string }> {
  try {
    const { json } = await request('', '', { login: code, name })
    return { token: json.token, error: json.error }
  } catch {
    return { error: t.team.error }
  }
}

export type SaveInput = { id: string; base: number; kind: Kind; data: Data; by: string }
export type SaveResult =
  | { ok: true; entry: Entry }
  | { ok: false; offline?: boolean; current?: Entry; errors?: FieldError[]; error?: string }

export type Phase = 'loading' | 'ready' | 'denied' | 'error'

export function useCarLog(key: string) {
  const [phase, setPhase] = useState<Phase>('loading')
  const [entries, setEntries] = useState<Entry[]>([])
  const [test, setTest] = useState(false)
  const [error, setError] = useState('')
  const [backup, setBackup] = useState<string | null>(null)
  const [me, setMe] = useState<Actor | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [guest, setGuest] = useState(false)
  const [locked, setLocked] = useState(false)
  const [syncedAt, setSyncedAt] = useState<Date | null>(null)
  const [live, setLive] = useState<'on' | 'offline' | 'paused'>('on')
  const rev = useRef('')
  const touched = useRef(Date.now())
  const busy = useRef(false)

  const refresh = useCallback(async () => {
    if (busy.current || !key) return
    busy.current = true
    try {
      const { status, json } = await request(key, rev.current ? `?since=${rev.current}` : '')
      if (status === 401) return setPhase('denied')
      if (status !== 200) throw new Error(json.error)
      if (json.entries) setEntries(json.entries)
      rev.current = json.rev ?? ''
      setTest(!!json.test)
      setBackup(json.backup ?? null)
      setMe(json.me ?? null)
      setPeople(json.people ?? [])
      setGuest(!!json.guest)
      setLocked(!!json.locked)
      setSyncedAt(new Date())
      setLive('on')
      setPhase('ready')
    } catch (e) {
      setLive('offline')
      setError(e instanceof Error && !(e instanceof TypeError) && e.name === 'Error' ? e.message : '')
      setPhase((p) => (p === 'ready' ? p : 'error'))
    } finally {
      busy.current = false
    }
  }, [key])

  useEffect(() => {
    void refresh()
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - touched.current > IDLE) setLive('paused')
      else void refresh()
    }
    const wake = () => {
      const slept = Date.now() - touched.current > POLL
      touched.current = Date.now()
      if (slept && document.visibilityState === 'visible') void refresh()
    }
    const timer = setInterval(tick, POLL)
    const events = ['pointerdown', 'keydown', 'online', 'focus'] as const
    events.forEach((e) => window.addEventListener(e, wake))
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearInterval(timer)
      events.forEach((e) => window.removeEventListener(e, wake))
      document.removeEventListener('visibilitychange', wake)
    }
  }, [refresh])

  const save = useCallback(
    async (input: SaveInput): Promise<SaveResult> => {
      try {
        const { status, json } = await request(key, '', input)
        const entry = json.entry ?? json.current
        // rev לא מתעדכן כאן, אז הבדיקה הבאה תביא גם מה שאחרים שמרו בינתיים
        if (entry) setEntries((list) => [entry, ...list.filter((e) => e.id !== entry.id)])
        if (status === 200 && json.entry) return { ok: true, entry: json.entry }
        if (status === 401) setPhase('denied')
        return { ok: false, current: json.current, errors: json.errors, error: json.error }
      } catch {
        return { ok: false, offline: true }
      }
    },
    [key],
  )

  const history = useCallback(
    async (id: string) => {
      const { status, json } = await request(key, `?entry=${id}`)
      if (status !== 200 || !json.versions) throw new Error('history')
      return json.versions
    },
    [key],
  )

  const team = useCallback(
    async (action: TeamAction): Promise<Json> => {
      try {
        const { status, json } = await request(key, '', { team: action })
        if (status !== 200) return { error: json.error ?? t.team.error }
        if (json.people) setPeople(json.people)
        if (json.locked !== undefined) setLocked(json.locked)
        return json
      } catch {
        return { error: t.team.error }
      }
    },
    [key],
  )

  /** null: נשמרה. אחרת, הטקסט שמציגים. */
  const sendPhoto = useCallback(
    async (p: { photo: string; entry: string; jpeg: string; by: string }): Promise<string | null> => {
      try {
        const { status, json } = await request(key, '', p, 60_000)
        if (status === 401) setPhase('denied')
        return status === 200 ? null : (json.error ?? t.photos.sendError)
      } catch {
        return t.photos.sendError
      }
    },
    [key],
  )

  /** הפעלה, כיבוי וניסיון של התראות. null: הצליח. אחרת, הטקסט שמציגים. */
  const push = useCallback(
    async (action: 'on' | 'off' | 'test', sub: PushSubscription, by: string): Promise<string | null> => {
      try {
        const { status, json } = await request(key, '', { push: action, sub: sub.toJSON(), by })
        return status === 200 ? null : (json.error ?? t.push.error)
      } catch {
        return t.push.error
      }
    },
    [key],
  )
  const pushKey = useCallback(async () => {
    const { status, json } = await request(key, '?push=key')
    if (status !== 200 || !json.publicKey) throw new Error('push')
    return json.publicKey
  }, [key])

  /** כל השורות של מדריך אורנע. רק למי שנכנס עם קוד. */
  const guideRows = useCallback(async () => {
    const rows: GuideRow[] = []
    for (let after: number | null = 0; after !== null; ) {
      const { status, json }: Awaited<ReturnType<typeof request>> = await request(key, `?guide=${after}`, undefined, 60_000)
      if (status !== 200 || !json.rows) throw new Error('guide')
      rows.push(...(json.rows as unknown as GuideRow[]))
      after = json.next ?? null
    }
    return rows
  }, [key])

  /** כל הגרסאות של כל הרשומות, בחלקים */
  const everything = useCallback(async () => {
    const rows: LogRow[] = []
    let photos: PhotoRow[] = []
    for (let after: number | null = 0; after !== null; ) {
      const { status, json }: Awaited<ReturnType<typeof request>> = await request(key, `?all=${after}`, undefined, 60_000)
      if (status !== 200 || !json.rows) throw new Error('export')
      rows.push(...json.rows)
      if (json.photos) photos = json.photos
      after = json.next ?? null
    }
    return { rows, photos }
  }, [key])

  const seen = useRef(new Map<string, string>())
  const photo = useCallback(
    async (id: string) => {
      const had = seen.current.get(id)
      if (had) return had
      const { status, json } = await request(key, `?photo=${id}`)
      if (status !== 200 || !json.jpeg) throw new Error('photo')
      const url = `data:image/jpeg;base64,${json.jpeg}`
      seen.current.set(id, url)
      return url
    },
    [key],
  )

  return { me, people, guest, locked, team, phase, entries, backup, everything, guideRows, test, error, syncedAt, live, refresh, save, history, sendPhoto, photo, push, pushKey }
}
export type CarLogApi = ReturnType<typeof useCarLog>
