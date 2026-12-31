import { describe, expect, it } from 'vitest'
import { classResults } from '../src/data/belgium'
import { lapSeconds, stops } from '../src/data/timeline'
import { cleanLaps, faultCosts, normalLap, without } from '../src/components/timelineMath'

const rivals = classResults.rows.filter((r) => !r.us).map((r) => r.laps)
const ids = faultCosts.map((f) => f.stop.from)

describe('ציר הזמן של זולדר: "מה אם"', () => {
  it('ההקפות והעצירות כמו בגיליון', () => {
    expect(lapSeconds).toHaveLength(197)
    expect(stops).toHaveLength(16)
    expect(cleanLaps).toHaveLength(180)
    expect(normalLap).toBeCloseTo(286.6, 5)
  })
  it('כל התקלות יחד: 297 דקות, כמו בסיכום של הצוות, ו-62 הקפות', () => {
    const r = without(new Set(ids), rivals)
    expect(Math.round(r.lost / 60)).toBe(297)
    expect(r).toMatchObject({ gained: 62, total: 259, place: 6 })
  })
  it('בלי להוריד כלום מקבלים את התוצאה האמיתית', () => {
    expect(without(new Set(), rivals)).toEqual({ lost: 0, gained: 0, total: 197, place: 13 })
  })
  it('החלפת הנהג שהייתה עם רצועת המנוע לא נספרת כתקלה', () => {
    expect(faultCosts.map((f) => f.swap)).toEqual([0, 0, 0, 0, 0, 0, 0, 5.2 * 60])
    expect(faultCosts.at(-1)!.lost).toBeCloseTo(1066.6 + 1802.6 - 2 * 286.6 - 312, 5)
  })
})
