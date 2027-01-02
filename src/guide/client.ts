import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FieldError } from '../carlog/model'
import type { Actor } from '../carlog/team'
import { guide as t } from '../data/guide'
import { itemsOf, type Item, type Row } from './model'

/** הזמנים של שליחה חוזרת ושל בדיקת עדכונים. מסך שנשכח פתוח מפסיק לבדוק, כדי לשמור על המכסה החינמית. */
const RETRY = 8_000
const POLL = 30_000
const IDLE = 30 * 60_000
/** קוראים שוב גם כמה שורות אחרונות, למקרה ששתי שמירות הסתיימו בסדר הפוך */
const OVERLAP = 20

type Json = { rows?: Row[]; next?: number | null; error?: string; errors?: FieldError[]; jpeg?: string }
async function request(key: string, query: string, body?: unknown, timeout = 20_000): Promise<{ status: number; json: Json }> {
  const r = await fetch(`/api/car-log${query}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-car-log-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify({ guide: body }) : undefined,
    signal: AbortSignal.timeout(timeout),
  })
  return { status: r.status, json: await r.json() }
}

export type Action = { act: string; [k: string]: unknown }
export type Answer = { ok: true; rows: Row[] } | { ok: false; error: string; errors?: FieldError[] }

/* ---------- מה שעוד לא נשלח ---------- */

export type Waiting = { act: 'event'; id: string; run: string; type: 'done' | 'tight' | 'photo' | 'finish'; step?: string; bolt?: string; photo?: string; off?: 'yes'; said: string }

const queueName = (person: string) => `guide.queue.${person}`
function readQueue(person: string): Waiting[] {
  try {
    const list = JSON.parse(localStorage.getItem(queueName(person)) ?? '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
/** false: אין מקום או גלישה פרטית. אז זה נשאר רק בזיכרון של הדף. */
function writeQueue(person: string, list: Waiting[]) {
  try {
    if (list.length) localStorage.setItem(queueName(person), JSON.stringify(list))
    else localStorage.removeItem(queueName(person))
  } catch {
    /* נשאר בזיכרון */
  }
}

/** צילומים שמחכים לשליחה גדולים מדי ל-localStorage, ולכן נשמרים ב-IndexedDB */
const memory = new Map<string, string>()
function store<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, no) => {
    const open = indexedDB.open('guide', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('photos')
    open.onerror = () => no(open.error)
    open.onsuccess = () => {
      const r = f(open.result.transaction('photos', mode).objectStore('photos'))
      r.onsuccess = () => ok(r.result)
      r.onerror = () => no(r.error)
    }
  })
}
async function keepPhoto(id: string, url: string) {
  memory.set(id, url)
  await store('readwrite', (s) => s.put(url, id)).catch(() => {})
}
const waitingPhoto = async (id: string) => memory.get(id) ?? (await store<string | undefined>('readonly', (s) => s.get(id)).catch(() => undefined))
const dropPhoto = (id: string) => void store('readwrite', (s) => s.delete(id)).catch(() => {})
const base64 = (url: string) => url.slice(url.indexOf(',') + 1)

export function useGuide(key: string, me: Actor | null) {
  const [rows, setRows] = useState<Row[]>([])
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [offline, setOffline] = useState(false)
  const [queue, setQueue] = useState<Waiting[]>([])
  const [refused, setRefused] = useState<string[]>([])
  const last = useRef(0)
  const loading = useRef(false)
  const sending = useRef(false)
  const touched = useRef(Date.now())
  const person = me?.id ?? ''

  const merge = useCallback((fresh: Row[]) => {
    if (!fresh.length) return
    setRows((list) => {
      const had = new Set(list.map((r) => r.seq))
      const add = fresh.filter((r) => !had.has(r.seq))
      return add.length ? [...list, ...add].sort((a, b) => a.seq - b.seq) : list
    })
  }, [])

  const refresh = useCallback(async () => {
    if (loading.current || !person) return
    loading.current = true
    try {
      for (let after: number | null = Math.max(0, last.current - OVERLAP); after !== null; ) {
        const { status, json }: Awaited<ReturnType<typeof request>> = await request(key, `?guide=${after}`)
        if (status !== 200 || !json.rows) throw new Error('load')
        merge(json.rows)
        last.current = Math.max(last.current, json.rows.at(-1)?.seq ?? 0)
        after = json.next ?? null
      }
      setOffline(false)
      setPhase('ready')
    } catch {
      setOffline(true)
      setPhase((p) => (p === 'ready' ? p : 'error'))
    } finally {
      loading.current = false
    }
  }, [key, person, merge])

  const photoCache = useRef(new Map<string, Promise<string>>())
  const photo = useCallback(
    (id: string): Promise<string> => {
      const had = photoCache.current.get(id)
      if (had) return had
      const load = (async () => {
        const mine = await waitingPhoto(id)
        if (mine) return mine
        const { status, json } = await request(key, `?gphoto=${id}`)
        if (status !== 200 || !json.jpeg) throw new Error('photo')
        return `data:image/jpeg;base64,${json.jpeg}`
      })()
      photoCache.current.set(id, load)
      load.catch(() => photoCache.current.delete(id))
      return load
    },
    [key],
  )

  const act = useCallback(
    async (action: Action): Promise<Answer> => {
      try {
        const { status, json } = await request(key, '', action, action.act === 'photo' ? 60_000 : 20_000)
        if (json.rows) merge(json.rows)
        return status === 200 ? { ok: true, rows: json.rows ?? [] } : { ok: false, error: json.error ?? t.errors.bad, errors: json.errors }
      } catch {
        return { ok: false, error: t.errors.offline }
      }
    },
    [key, merge],
  )
  const sendPhoto = useCallback((id: string, url: string) => act({ act: 'photo', id, jpeg: base64(url) }), [act])

  /** שולח לפי הסדר. ניתוק עוצר, ותשובה שלילית מוצגת ולא חוסמת את הבאים בתור. */
  const flush = useCallback(async () => {
    if (sending.current || !person) return
    sending.current = true
    try {
      for (let list = readQueue(person); list.length; list = readQueue(person)) {
        const w = list[0]
        let error = ''
        if (w.type === 'photo' && w.photo) {
          const url = await waitingPhoto(w.photo)
          const { status, json } = url ? await request(key, '', { act: 'photo', id: w.photo, jpeg: base64(url) }, 60_000) : { status: 400, json: { error: t.errors.photoFirst } }
          if (status === 401 || status >= 500 && status !== 507) break
          if (status !== 200) error = json.error ?? t.errors.bad
        }
        if (!error) {
          const { status, json } = await request(key, '', w)
          if (status === 401 || status >= 500) break
          if (status === 200) {
            merge(json.rows ?? [])
            if (w.photo) dropPhoto(w.photo)
          } else error = json.error ?? t.errors.bad
        }
        if (error) setRefused((r) => [...new Set([...r, error])])
        writeQueue(person, readQueue(person).filter((x) => x.id !== w.id))
        setQueue(readQueue(person))
        setOffline(false)
      }
    } catch {
      setOffline(true)
    } finally {
      sending.current = false
    }
  }, [key, person, merge])

  const enqueue = useCallback(
    (e: Omit<Waiting, 'act' | 'id' | 'said'>) => {
      const list = [...readQueue(person), { act: 'event' as const, id: crypto.randomUUID(), said: new Date().toISOString(), ...e }]
      writeQueue(person, list)
      setQueue(list)
      void flush()
    },
    [person, flush],
  )

  useEffect(() => {
    if (!person) return
    setQueue(readQueue(person))
    void refresh()
    void flush()
    const touch = () => void (touched.current = Date.now())
    const wake = () => {
      touch()
      void flush()
      void refresh()
    }
    const awake = () => document.visibilityState === 'visible' && Date.now() - touched.current < IDLE
    const timers = [
      setInterval(() => readQueue(person).length && void flush(), RETRY),
      setInterval(() => awake() && void refresh(), POLL),
    ]
    window.addEventListener('online', wake)
    window.addEventListener('focus', wake)
    window.addEventListener('pointerdown', touch)
    return () => {
      timers.forEach(clearInterval)
      window.removeEventListener('online', wake)
      window.removeEventListener('focus', wake)
      window.removeEventListener('pointerdown', touch)
    }
  }, [person, refresh, flush])

  const items = useMemo(() => itemsOf(rows), [rows])
  return { me, rows, items, phase, offline, queue, refused, clearRefused: () => setRefused([]), refresh, act, photo, sendPhoto, keepPhoto, enqueue }
}
export type GuideApi = ReturnType<typeof useGuide>
export const findItem = (api: GuideApi, id: string | undefined): Item | undefined => api.items.find((i) => i.id === id)
