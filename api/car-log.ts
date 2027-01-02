/// <reference types="node" />
// פונקציית השרת של ספר הרכב. הסודות נמצאים רק במשתני הסביבה ב-Vercel:
// AFEKA_RACING_NEON_DATABASE_URL או DATABASE_URL (מגיע מ-Neon), GUIDE_TRIAL_DATABASE_URL (מסד הניסיון) ו-CAR_LOG_KEY (המפתח שבקישור). הוראות: docs/car-log-setup.md
import { neon } from '@neondatabase/serverless'
import { createCarLog } from './_carlog.js'
import { createPush } from './_push.js'

type Req = {
  method?: string
  headers: Record<string, string | string[] | undefined>
  query?: Record<string, string | string[] | undefined>
  body?: unknown
}
type Res = {
  status: (code: number) => Res
  json: (data: unknown) => void
  setHeader: (k: string, v: string) => void
}

let handle: ReturnType<typeof createCarLog> | null = null
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  const { CAR_LOG_KEY, VERCEL_ENV } = process.env
  // גרסת ניסיון עובדת רק מול מסד הניסיון הנפרד. אם הוא חסר היא נעצרת, ולא נופלת למסד האמיתי.
  // החיבור ב-Vercel הוגדר עם הקידומות AFEKA_RACING_NEON ו-GUIDE_TRIAL
  const DATABASE_URL =
    VERCEL_ENV === 'production'
      ? process.env.AFEKA_RACING_NEON_DATABASE_URL || process.env.DATABASE_URL
      : process.env.GUIDE_TRIAL_DATABASE_URL
  if (!DATABASE_URL || !CAR_LOG_KEY) return res.status(503).json({ error: 'ספר הרכב עוד לא הוגדר' })
  try {
    if (!handle) {
      const sql = neon(DATABASE_URL)
      handle = createCarLog((text, params) => sql.query(text, params), {
        key: CAR_LOG_KEY.trim(),
        test: VERCEL_ENV !== 'production',
        push: createPush(CAR_LOG_KEY.trim()),
      })
    }
    const r = await handle({
      method: req.method ?? 'GET',
      key: one(req.headers['x-car-log-key']) ?? '',
      params: { since: one(req.query?.since), entry: one(req.query?.entry), photo: one(req.query?.photo), push: one(req.query?.push), all: one(req.query?.all), xlsx: one(req.query?.xlsx), remind: one(req.query?.remind), guide: one(req.query?.guide), gphoto: one(req.query?.gphoto), gphotos: one(req.query?.gphotos) },
      body: typeof req.body === 'string' ? JSON.parse(req.body) : req.body,
    })
    return res.status(r.status).json(r.body)
  } catch (e) {
    console.error('car-log failed', e instanceof Error ? e.message : 'unknown')
    return res.status(502).json({ error: 'השרת לא הצליח לבצע את הפעולה' })
  }
}
