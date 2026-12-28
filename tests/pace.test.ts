// הקצבים של הצוות והקשר בין זמן הקפה לאנרגיה. התוצאות נלקחו מהרצת strategy_engine.py ו-energy_model.py.
import { describe, expect, it } from 'vitest'
import file from '../content/orna25/params.json'
import { fromLegacy, model, officialValues, paceLaw, profiles, setValue, withLocked } from '../src/orna25/data'
import { energyAtPace } from '../src/orna25/model'
import { validate, type ParamsFile } from '../src/orna25/suggest'
import { sanitizeValues } from '../src/orna25/ui'

const laps = (t: number, wh: number) => model.lapsOf({ ...officialValues, lap_time_s: t, lap_energy_wh: wh })

describe('מול הפייתון של הצוות', () => {
  it('שלוש השורות של strategy_result.xlsx', () => {
    expect([laps(274, 95.7), laps(282, 99.7), laps(246, 128)]).toEqual([269, 260, 208])
  })

  it('מהיר, בסיס ואיטי', () => {
    const of = (id: string) => profiles.find((p) => p.id === id)!
    expect(['fast', 'base', 'slow'].map((id) => laps(of(id).lap_time_s, of(id).lap_energy_wh))).toEqual([247, 253, 253])
  })

  it('האנרגיה לפי זמן ההקפה זהה ל-ladder_from_anchor', () => {
    const want: [number, number, number][] = [
      [210, 132.2, 200], [230, 121.9, 217], [246, 115.3, 230], [260, 110.6, 240],
      [270, 107.6, 247], [280, 105, 253], [290, 102.6, 253], [300, 100.5, 248], [320, 96.8, 237],
    ]
    for (const [t, wh, n] of want) {
      expect(energyAtPace(paceLaw, officialValues, t), String(t)).toBe(wh)
      expect(laps(t, wh), String(t)).toBe(n)
    }
  })
})

describe('שינוי זמן ההקפה במחשבון', () => {
  it('קצב מהיר מהבסיס לא מוסיף הקפות', () => {
    const base = model.lapsOf(officialValues)
    for (let t = 200; t < 280; t += 10) expect(model.lapsOf(setValue(officialValues, 'lap_time_s', t))).toBeLessThanOrEqual(base)
  })

  it('הזזה של הסליידר הלוך וחזור מחזירה את אותה אנרגיה', () => {
    let v = officialValues
    for (let t = 280; t > 200; t -= 0.5) v = setValue(v, 'lap_time_s', t)
    for (let t = 200; t <= 280; t += 0.5) v = setValue(v, 'lap_time_s', t)
    expect(v.lap_energy_wh).toBe(105)
    // גם כשהאנרגיה שונתה ידנית
    let w = setValue(setValue(officialValues, 'lap_energy_wh', 95), 'lap_time_s', 270)
    const first = w.lap_energy_wh
    for (let t = 270; t > 200; t -= 0.5) w = setValue(w, 'lap_time_s', t)
    expect(setValue(w, 'lap_time_s', 270).lap_energy_wh).toBe(first)
  })

  it('הגרף "מה הכי משפיע" לוקח בחשבון את האנרגיה', () => {
    const [r] = model.tornado(officialValues, [{ id: 'lap_time_s', min: 150, max: 400 }], 5)
    expect(r.down).toBeLessThan(0)
  })
})

describe('שדות נעולים', () => {
  const locked = file.params.filter((p) => 'locked' in p && p.locked).map((p) => p.id)
  it('הרשימה', () => {
    expect(locked.sort()).toEqual(['battery_full_wh', 'charge_curve_kw', 'lap_km', 'max_stops', 'min_soc_pct', 'stint_min'])
  })
  it('לא משתנים מקישור, משמירה ישנה או מהצעה', () => {
    expect(sanitizeValues({ stint_min: 90, lap_time_s: 270 })).toEqual({ lap_time_s: 270 })
    expect(withLocked({ ...officialValues, stint_min: 90 }).stint_min).toBe(120)
    expect(withLocked(fromLegacy({ battery_full_wh: 10000 })).battery_full_wh).toBe(9000)
    expect(validate({ values: { stint_min: 90 } }, file as unknown as ParamsFile).errors).toContain('ערכים שנעולים לעריכה')
  })
})
