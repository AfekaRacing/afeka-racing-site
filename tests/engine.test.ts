// מנוע ה-TypeScript מול הפייתון של הצוות (tests/golden_team_engine.json, נוצר ע"י make_golden.py).
// אם בדיקה כאן נכשלת: מתקנים את הקוד או מדווחים על הפער. לא משנים את הבדיקה ולא את ה-golden.
import { describe, expect, it } from 'vitest'
import { createEngine, type EngineConfig } from '../src/orna25/engine'
import golden from './golden_team_engine.json'

const K = golden.constants
const config = (floor = K.MIN_SOC_PCT): EngineConfig => ({ ...K, MIN_SOC_PCT: floor, STOP_EXTRA_MIN: 0 })

describe('מנוע הצוות: זהה לפייתון', () => {
  it('שעון הטעינה', () => {
    const e = createEngine(config())
    for (const c of golden.charging_time_min) {
      expect(e.charging_time_min(c.from, c.to)).toBe(c.min)
      expect(e.stop_duration_min(c.from, c.to)).toBe(c.stop)
    }
    for (const c of golden.charge_soc_after_min) expect(e.charge_soc_after_min(c.from, c.min)).toBe(c.soc)
  })

  for (const c of golden.cases) {
    it(c.name, () => {
      const table = c.pairs.map(([s, wh], i) => ({ label: c.rows[i].row.Label, lap_time_min: s / 60.0, energy_wh: wh }))
      const rows = createEngine(config(c.floor)).calculate_all_strategies(c.time_left, c.start_wh, 0, table, {
        stops_used: c.stops_used,
        align_stops: c.align,
      })
      rows.forEach((r, i) => {
        const want = c.rows[i] as { row: object; plan: object | null; trace_len?: number; trace_end?: unknown; trace?: unknown }
        const { _graph_data: plan, stop_limited: _, ...row } = r
        expect(row).toEqual(want.row)
        if (!want.plan) return expect(plan).toBeNull()
        expect(plan).toMatchObject(want.plan)
        expect(plan!.trace.length).toBe(want.trace_len)
        expect(plan!.trace.at(-1)).toEqual(want.trace_end)
        if (want.trace) expect(plan!.trace).toEqual(want.trace)
      })
    })
  }
})
