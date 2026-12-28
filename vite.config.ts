import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** ספר הרכב בפיתוח מקומי: אותו שרת, עם מסד נתונים זמני בזיכרון. נמחק כשעוצרים את השרת. הקישור: /car-log#k=dev */
function carLogDev(): Plugin {
  return {
    name: 'car-log-dev',
    apply: 'serve',
    configureServer(server) {
      let handle: Promise<(req: unknown) => Promise<{ status: number; body: unknown }>> | null = null
      const start = async () => {
        const { PGlite } = await import('@electric-sql/pglite')
        const db = new PGlite()
        const { createCarLog } = await server.ssrLoadModule('/api/_carlog.ts')
        const { createPush } = await server.ssrLoadModule('/api/_push.ts')
        return createCarLog(async (text: string, params?: unknown[]) => (await db.query(text, params)).rows, {
          key: 'dev',
          test: true,
          push: createPush('dev'),
        })
      }
      server.middlewares.use('/api/car-log', async (req, res) => {
        let raw = ''
        for await (const chunk of req.setEncoding('utf8')) raw += chunk
        const url = new URL(req.url ?? '/', 'http://localhost')
        const r = await (handle ??= start())
          .then((h) =>
            h({
              method: req.method,
              key: String(req.headers['x-car-log-key'] ?? ''),
              params: Object.fromEntries(url.searchParams),
              body: raw ? JSON.parse(raw) : undefined,
            }),
          )
          .catch((e) => ({ status: 502, body: { error: String(e) } }))
        res.statusCode = r.status
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify(r.body))
      })
    },
  }
}

// BASE_PATH מוגדר רק בפריסה ל-GitHub Pages (למשל "/afeka-racing/"). ב-Vercel משאירים ריק.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react(), carLogDev()],
})
