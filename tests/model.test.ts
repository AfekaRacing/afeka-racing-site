// המודל של האתר: ברירות המחדל זהות למנוע הצוות, והמודולים ניטרליים כשלא משנים בהם כלום.
import { describe, expect, it } from 'vitest'
import file from '../content/orna25/params.json'
import speed from '../content/orna25/speed-profile.json'
import { createModel, MODULES, toggleId, type ModelParam, type Values } from '../src/orna25/model'
import golden from './golden_team_engine.json'

const params = file.params as unknown as (ModelParam & { code?: string })[]
const model = createModel(params, speed)
const official: Values = Object.fromEntries(params.map((p) => [p.id, p.value]))
const K = golden.constants as Record<string, unknown>
const main = golden.cases[0]
const pace = (i: number) => ({ lap_time_s: main.pairs[i][0], lap_energy_wh: main.pairs[i][1] })

describe('params.json מול הקוד של הצוות', () => {
  it('הקבועים הרשמיים זהים לקוד', () => {
    const team = file.teamEngine.constants as Record<string, unknown>
    for (const p of params.filter((x) => x.code)) {
      const want = p.code === 'RACE_DURATION_MIN' ? (K[p.code] as number) / 60 : K[p.code!]
      expect(team[p.id], p.id).toEqual(want)
      expect(p.value, p.id).toEqual(want)
    }
    expect(file.teamEngine.commit).toBe(golden.source.commit)
  })

  it('כל המודולים כבויים כברירת מחדל', () => {
    for (const m of MODULES) expect(official[toggleId(m)]).toBe(0)
    expect(official.align_stops).toBe(0)
  })

  it('כשהכול כבוי: אותן הקפות, עצירות ו-Charge To כמו בפייתון', () => {
    main.pairs.forEach((_, i) => {
      const r = model.compute({ ...official, ...pace(i) }, true)
      const { stop_limited: _s, _graph_data: plan, Label: _l, ...row } = r.team
      const { Label: _g, ...want } = main.rows[i].row
      expect(row).toEqual(want)
      expect(plan!.stops).toEqual(main.rows[i].plan!.stops)
      expect(r.laps).toBe(r.teamLaps)
      expect(r.steps).toEqual([])
    })
  })
})

describe('המודולים', () => {
  it('פיזיקה וזמינות דלוקות בלי שינוי: אותה תוצאה', () => {
    main.pairs.forEach((_, i) => {
      const r = model.compute({ ...official, ...pace(i), mod_physics: 1, mod_avail: 1 })
      expect(r.laps).toBe(main.rows[i].row['Total Laps'])
    })
  })

  it('פיזיקה: 34.4 Wh ו-293.3 שניות עם ערכי הבסיס', () => {
    expect(model.physics(official).base).toBeCloseTo(34.4, 1)
    const t = speed.v_ms.slice(1).reduce((s, v, i) => s + (2 * speed.ds_m) / (v + speed.v_ms[i]), 0)
    expect(t).toBeCloseTo(293.3, 1)
  })

  it('פיזיקה: שדה ריק = ערך הבסיס, ואפס הוא טענה פיזיקלית', () => {
    expect(model.physics({ ...official, crr: null }).delta).toBe(0)
    expect(model.physics({ ...official, crr: 0 }).delta).toBeLessThan(-5)
    expect(model.physics({ ...official, p_aux_w: 0 }).delta).toBe(0)
    expect(model.physics({ ...official, p_aux_w: 100 }).delta).toBeCloseTo((100 * 293.26) / 3600, 2)
    // מתח בלי התנגדות (ולהפך) לא נכנס לחישוב
    expect(model.physics({ ...official, v_pack_v: 50 }).delta).toBe(0)
  })

  it('זמינות: השבתה וזמן עצירה לא מוסיפים הקפות', () => {
    const on = { ...official, mod_avail: 1 }
    const base = model.lapsOf(on)
    expect(model.lapsOf({ ...on, t_downtime_budget: 200 })).toBeLessThan(base)
    expect(model.lapsOf({ ...on, t_pit_lane: 5, t_charge_setup: 10 })).toBeLessThanOrEqual(base)
    const r = model.compute({ ...on, t_pit_lane: 5 }, true).final._graph_data!
    expect(r.trace.filter((p) => p[2] === 'lap').length).toBe(r.laps)
  })

  it('זמינות: הכיול מחזיר את תוצאת 2026', () => {
    const { target: _t, note: _n, ...p } = file.calibration
    const c = model.calibrateDowntime(official, p, 197)!
    for (const m of [c.from, c.to]) expect(model.lapsOf({ ...official, ...p, mod_avail: 1, t_downtime_budget: m })).toBe(197)
    console.log('כיול 2026:', c)
  })

  it('סולארי: מוריד מה-Wh להקפה, וגשם מאפס', () => {
    const on = { ...official, mod_solar: 1 }
    const wh = (4401 * 2.64 * 0.3) / 24 * (280 / 3600)
    expect(model.solar(on).whPerLap).toBeCloseTo(wh, 6)
    expect(model.compute(on).laps).toBeGreaterThan(model.lapsOf(official))
    expect(model.compute({ ...on, solar_rain: 1 }).laps).toBe(model.lapsOf(official))
  })
})

describe('ביצועים', () => {
  it('החישוב הראשי מתחת ל-200 ms', () => {
    const all = { ...official, mod_physics: 1, mod_avail: 1, mod_solar: 1 }
    model.compute(all, true)
    for (const p of file.profiles) {
      // הטוב מבין שלושה, כמו בבדיקה של הצוות: עומס רגעי על המחשב הוא לא תקלה בקוד
      const runs = [0, 1, 2].map(() => {
        const t0 = performance.now()
        model.compute({ ...all, lap_time_s: p.lap_time_s, lap_energy_wh: p.lap_energy_wh }, true)
        model.table(official, file.profiles)
        return performance.now() - t0
      })
      console.log(p.id, runs.map((x) => x.toFixed(0)).join(' / '), 'ms')
      expect(Math.min(...runs)).toBeLessThan(200)
    }
  })
})
