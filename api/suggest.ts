/// <reference types="node" />
// פונקציית שרת ב-Vercel: מקבלת הצעה לעדכון מהאתר ופותחת Pull Request בריפו.
// הטוקן נמצא רק במשתנה הסביבה GITHUB_TOKEN ב-Vercel. בלי Merge שום דבר באתר לא משתנה.
// הוראות הקמה: docs/orna25-suggest-setup.md
import type { SpeedProfile } from '../src/orna25/model.js'
import { build, slugify, validate, type ParamsFile } from '../src/orna25/suggest.js'

const REPO = process.env.GITHUB_REPO || 'AfekaRacing/afeka-racing-site'
const BASE = process.env.GITHUB_BASE_BRANCH || 'main'
const MAX_OPEN = Number(process.env.SUGGEST_MAX_OPEN || 20) // מקסימום הצעות פתוחות בבת אחת
const PER_HOUR = 5 // מקסימום הצעות לשעה מאותה כתובת (לכל מופע של הפונקציה)
const MAX_BODY = 20_000

const hits = new Map<string, number[]>()

type Req = {
  method?: string
  headers: Record<string, string | string[] | undefined>
  body?: unknown
  socket?: { remoteAddress?: string }
}
type Res = {
  status: (code: number) => Res
  json: (data: unknown) => void
  setHeader: (k: string, v: string) => void
}

async function gh(path: string, init: { method?: string; body?: unknown } = {}) {
  const r = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'afeka-racing-site-suggest',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${r.status}`)
  return r.status === 204 ? null : r.json()
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')
const unb64 = (s: string) => Buffer.from(s, 'base64').toString('utf8')
const asJson = (x: unknown) => `${JSON.stringify(x, null, 2)}\n`

async function readFile(path: string) {
  const f = (await gh(`/contents/${path}?ref=${BASE}`)) as { content: string; sha: string }
  return { data: JSON.parse(unb64(f.content)), sha: f.sha }
}

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'רק POST' })
  if (!process.env.GITHUB_TOKEN) return res.status(503).json({ error: 'השליחה עוד לא הוגדרה' })

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body
  if (!body || typeof body !== 'object' || JSON.stringify(body).length > MAX_BODY) {
    return res.status(400).json({ error: 'בקשה לא תקינה' })
  }
  // שדה מלכודת לרובוטים: אנשים לא רואים אותו ולא ממלאים אותו
  if ((body as Record<string, unknown>).website) return res.status(400).json({ error: 'בקשה לא תקינה' })

  const fwd = req.headers['x-forwarded-for']
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0].trim() || req.socket?.remoteAddress || 'unknown'
  const now = Date.now()
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000)
  if (recent.length >= PER_HOUR) return res.status(429).json({ error: 'יותר מדי הצעות. נסו שוב בעוד שעה.' })

  try {
    const open = (await gh('/pulls?state=open&per_page=100')) as { head: { ref: string } }[]
    if (open.filter((p) => p.head.ref.startsWith('suggest/')).length >= MAX_OPEN) {
      return res.status(429).json({ error: 'יש כרגע יותר מדי הצעות שממתינות לאישור. נסו שוב בעוד כמה ימים.' })
    }

    const params = await readFile('content/orna25/params.json')
    const { errors, input } = validate(body, params.data as ParamsFile)
    if (!input) return res.status(400).json({ error: 'חסר או לא תקין:', fields: errors })

    recent.push(now)
    hits.set(ip, recent)

    const today = new Date().toISOString().slice(0, 10)
    const id = `${slugify(input.name)}-${now.toString(36)}`
    const branch = `suggest/${id}`
    const speed = await readFile('content/orna25/speed-profile.json')
    const pr = build(input, params.data as ParamsFile, speed.data as SpeedProfile, today, id)

    const ref = (await gh(`/git/ref/heads/${BASE}`)) as { object: { sha: string } }
    await gh('/git/refs', { method: 'POST', body: { ref: `refs/heads/${branch}`, sha: ref.object.sha } })

    try {
      await gh(`/contents/content/orna25/scenarios/${id}.json`, {
        method: 'PUT',
        body: { message: `תרחיש מוצע: ${input.name}`, content: b64(asJson(pr.scenario)), branch },
      })
      if (pr.params && pr.updates) {
        await gh('/contents/content/orna25/params.json', {
          method: 'PUT',
          body: { message: `עדכון ערכים רשמיים: ${input.name}`, content: b64(asJson(pr.params)), sha: params.sha, branch },
        })
        const upd = await readFile('content/orna25/updates.json')
        const data = upd.data as { updates: unknown[] }
        await gh('/contents/content/orna25/updates.json', {
          method: 'PUT',
          body: {
            message: `רשומה ביומן העדכונים: ${input.name}`,
            content: b64(asJson({ ...data, updates: [...pr.updates, ...data.updates] })),
            sha: upd.sha,
            branch,
          },
        })
      }
      const created = (await gh('/pulls', {
        method: 'POST',
        body: { title: pr.title, head: branch, base: BASE, body: pr.body },
      })) as { html_url: string; number: number }
      return res.status(200).json({ url: created.html_url, number: created.number, lapsBefore: pr.lapsBefore, lapsAfter: pr.lapsAfter })
    } catch (e) {
      // מנקים את ה-branch אם משהו נכשל באמצע
      await gh(`/git/refs/heads/${branch}`, { method: 'DELETE' }).catch(() => {})
      throw e
    }
  } catch (e) {
    const detail = e instanceof Error ? e.message.replace(/[?].*?:/, ':') : 'unknown'
    console.error('suggest failed', detail)
    // הפרט הטכני (איזה שלב מול GitHub נכשל וקוד השגיאה) עוזר לאבחן. אין בו סודות.
    return res.status(502).json({ error: 'השליחה נכשלה. נסו שוב מאוחר יותר.', detail })
  }
}

function safeParse(s: string) {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}
