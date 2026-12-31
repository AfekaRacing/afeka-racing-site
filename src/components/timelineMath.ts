// החישובים של ציר הזמן, בלי תצוגה. שעות: מחצות של יום הזינוק.
import { lapSeconds, stops, type Stop } from '../data/timeline'

export const START = 12
export const END = 36

const two = (n: number) => String(n).padStart(2, '0')
export const clock = (h: number) => {
  const m = Math.floor(h * 60 + 0.01)
  return `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`
}
/** טווח שעות שנקרא משמאל לימין גם בתוך עברית */
export const range = (a: number, b: number) => `\u2066${clock(a)}–${clock(b)}\u2069`
export const duration = (s: number) => {
  const r = Math.round(s)
  const h = Math.floor(r / 3600)
  const m = Math.floor((r % 3600) / 60)
  return h ? `${h}:${two(m)}:${two(r % 60)}` : `${m}:${two(r % 60)}`
}

let at = START
export const laps = lapSeconds.map((s, i) => {
  const from = at
  at += s / 3600
  return { n: i + 1, from, to: at, mid: (from + at) / 2, s }
})

export type Mark = { at: number; x: number; kind: 'fault' | 'charge' | 'driver' | 'moment'; title: string; text: string }
export type Placed = Mark & { left: number; top: number; width: number; flip: boolean }

/** תווית נתלית משמאל לקו שלה. תווית שנוגעת בקודמת יוצאת קומה החוצה, כדי ששום קו לא יחצה טקסט. */
export function layOut(marks: Mark[], row: number, up: boolean): { height: number; items: Placed[] } {
  const done: (Placed & { level: number })[] = []
  for (const m of [...marks].sort((a, b) => a.x - b.x)) {
    const width = m.kind !== 'moment' ? 166 : m.x < 60 ? 100 : 130
    const flip = m.x < (m.kind === 'moment' ? 60 : width - 62)
    const left = flip ? m.x : m.x - width
    const level = Math.max(0, ...done.filter((p) => p.left + p.width > left - 5).map((p) => p.level + 1))
    done.push({ ...m, width, flip, left, level, top: 0 })
  }
  const height = (Math.max(0, ...done.map((d) => d.level)) + 1) * row + (up ? 0 : 28) // מתחת לציר: מקום לשורה הרביעית של התווית האחרונה
  return { height, items: done.map(({ level, ...d }) => ({ ...d, top: up ? height - (level + 1) * row : level * row + 8 })) }
}

/** הקו והשטח של הסוללה, בתיבה של 100 על 100. מקום בלי נתונים נשאר ריק. */
export function battery(values: (number | null)[]) {
  const runs: [number, number][][] = [[]]
  values.forEach((v, i) => (v === null ? runs.push([]) : runs.at(-1)!.push([((i + 0.5) / values.length) * 100, 100 - v])))
  const drawn = runs.filter((r) => r.length > 1)
  const path = (r: [number, number][]) => r.map((p) => p.join(' ')).join('L')
  return {
    line: drawn.map((r) => `M${path(r)}`).join(''),
    area: drawn.map((r) => `M${r[0][0]} 100L${path(r)}L${r.at(-1)![0]} 100Z`).join(''),
  }
}

/** '182–183' ל-[182, 183] */
const lapsOf = (s: Stop) => {
  const [a, b = a] = s.lap.split('–').map(Number)
  return Array.from({ length: b - a + 1 }, (_, i) => a + i)
}
const median = (list: number[]) => {
  const a = [...list].sort((x, y) => x - y)
  const m = a.length >> 1
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

/** הקפות בלי עצירה, ובלי הקפת הזינוק */
export const cleanLaps = laps.filter((l) => l.n > 1 && !stops.some((s) => lapsOf(s).includes(l.n)))
/** הקפה רגילה, בשניות */
export const normalLap = median(cleanLaps.map((l) => l.s))

/** כמה עלתה כל תקלה, בשניות: זמן ההקפות שלה, פחות הקפות רגילות, פחות החלפת נהג נפרדת שהייתה באותן הקפות */
export const faultCosts = stops
  .filter((s) => s.kind === 'fault')
  .map((stop) => {
    const own = lapsOf(stop)
    const actual = own.reduce((sum, n) => sum + lapSeconds[n - 1], 0)
    const normal = own.length * normalLap
    const swap = stops.filter((s) => s.kind === 'driver' && lapsOf(s).some((n) => own.includes(n))).reduce((sum, s) => sum + Number(s.minutes) * 60, 0)
    const lost = actual - normal - swap
    return { stop, actual, normal, swap, lost, laps: lost / normalLap }
  })

/** התוצאה בלי התקלות שנבחרו (לפי שעת ההתחלה שלהן). rivals: ההקפות של שאר הקבוצות בקטגוריה */
export function without(off: ReadonlySet<number>, rivals: number[]) {
  const lost = faultCosts.filter((f) => off.has(f.stop.from)).reduce((sum, f) => sum + f.lost, 0)
  const gained = Math.floor(lost / normalLap)
  const total = laps.length + gained
  return { lost, gained, total, place: rivals.filter((r) => r > total).length + 1 }
}
