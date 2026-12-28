/// <reference types="node" />
// שליחת התראות לטלפונים (Web Push). המפתח לחתימה נגזר מ-CAR_LOG_KEY, ולכן אין עוד סוד להגדיר,
// וכשמחליפים את הקישור הסודי, מי שנשאר עם הקישור הישן מפסיק לקבל התראות.
import { createECDH, hkdfSync } from 'node:crypto'
import { sendNotification } from 'web-push'
import type { PushSub } from './_carlog.js'

export function vapidFrom(secret: string) {
  for (let i = 0; i < 100; i++) {
    const d = Buffer.from(hkdfSync('sha256', secret, 'afeka-car-log', `vapid-${i}`, 32))
    const ec = createECDH('prime256v1')
    try {
      ec.setPrivateKey(d)
    } catch {
      continue // מחוץ לטווח של העקומה. כמעט לא קורה.
    }
    return { publicKey: ec.getPublicKey('base64url'), privateKey: d.toString('base64url') }
  }
  throw new Error('vapid')
}

export function createPush(secret: string) {
  const keys = vapidFrom(secret)
  return {
    publicKey: keys.publicKey,
    /** מחזיר את קוד התשובה של שירות ההתראות */
    async send(sub: PushSub, payload: string): Promise<number> {
      try {
        const r = await sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
          vapidDetails: { subject: 'https://afeka-racing-site.vercel.app', ...keys },
          TTL: 24 * 3600,
          urgency: 'high',
          timeout: 4000,
        })
        return r.statusCode
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode
        // בלי הכתובת של הטלפון: היא סוד של מי שנרשם
        if (!code) console.error('car-log push error', e instanceof Error ? e.name : 'unknown')
        return code ?? 0
      }
    },
  }
}
