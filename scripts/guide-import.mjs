// מכניס טיוטות למדריך אורנע מקובץ JSON שנמצא מחוץ ל-Git.
// הכל נכנס כהצעה שמחכה לאישור. הרצה חוזרת מדלגת על מה שכבר קיים.
// node scripts/guide-import.mjs <file.json> <site> <file with the personal key>
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import sharp from 'sharp'

const [file, site, keyFile] = process.argv.slice(2)
if (!keyFile) throw new Error('usage: guide-import.mjs <file.json> <site> <key file>')
const key = readFileSync(keyFile, 'utf8').trim()
const { photos, items, measures = [] } = JSON.parse(readFileSync(file, 'utf8'))

// מזהה קבוע לכל פריט, כדי שהרצה חוזרת לא תיצור כפולים
const idOf = (name) => {
  const h = createHash('sha256').update(`orna-guide/${name}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
async function call(query, body) {
  const r = await fetch(`${site}/api/car-log${query}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-car-log-key': key, 'Content-Type': 'application/json' },
    body: body && JSON.stringify({ guide: body }),
  })
  const json = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${r.status} ${json.error ?? ''} ${JSON.stringify(json.errors ?? '')}`)
  return json
}

const have = new Set()
for (let after = 0; after !== null; ) {
  const page = await call(`?guide=${after}`)
  for (const r of page.rows) have.add(r.id)
  after = page.next
}
const sent = new Map()
async function photo(name) {
  if (sent.has(name)) return sent.get(name)
  // מתחת למגבלת הגודל של השרת
  let jpeg
  for (const [width, quality] of [[1600, 80], [1400, 72], [1200, 65], [1000, 60]]) {
    jpeg = await sharp(join(dirname(file), photos, name)).resize({ width, withoutEnlargement: true }).jpeg({ quality }).toBuffer()
    if (jpeg.length < 350_000) break
  }
  const id = idOf(`photo/${name}/${createHash('sha256').update(jpeg).digest('hex')}`)
  await call('', { act: 'photo', id, jpeg: jpeg.toString('base64') })
  sent.set(name, id)
  return id
}

let added = 0
for (const { key: name, kind, asm, source, data, also, points, stepPhotos } of items) {
  const id = idOf(name)
  if (have.has(id)) continue
  const d = { ...data }
  if (d.part) d.part = idOf(d.part.replace('@', ''))
  if (d.photo) d.photo = await photo(d.photo)
  if (stepPhotos) d.photos = (await Promise.all(stepPhotos.map(photo))).join(',')
  if (points) d.points = Object.entries(points).map(([p, [x, y]]) => `${idOf(p)}:${x.toFixed(1)}:${y.toFixed(1)}`).join(',')
  const base = { act: 'save', id, kind, asm: asm && idOf(asm), note: '' }
  const first = await call('', { ...base, base: 0, data: d, source }).catch((e) => {
    throw new Error(`${name}: ${e.message}`)
  })
  // ערך שמגיע ממקור אחר נשמר בגרסה נוספת, כדי שלכל ערך יהיה המקור שלו
  if (also) await call('', { ...base, base: first.rows[0].version, data: { ...first.rows[0].data, ...also.data }, source: also.source })
  added++
}
let measured = 0
for (const { key: name, dim, ...m } of measures) {
  const id = idOf(name)
  if (have.has(id)) continue
  await call('', { act: 'measure', id, dim: idOf(dim), ...m })
  measured++
}
console.log(`added ${added} of ${items.length} items, ${measured} of ${measures.length} measurements`)
