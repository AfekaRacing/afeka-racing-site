// קובץ האקסל: הערכים שנשמרים עם הנוסחאות חייבים להיות זהים למנוע.
// הנוסחאות עצמן נבדקות באקסל אמיתי: scripts/check-excel.ps1 (מריץ את הבדיקה הזו עם EXCEL_OUT ואז מחשב מחדש).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Workbook } from 'exceljs'
import { describe, expect, it } from 'vitest'
import { orna25Excel as t } from '../src/data/orna25Excel'
import { model, officialValues, presets, profiles } from '../src/orna25/data'
import { buildWorkbook } from '../src/orna25/excel'
import type { Values } from '../src/orna25/model'

const all: Values = { mod_physics: 1, mod_avail: 1, mod_solar: 1 }
const cases: Record<string, Values> = {
  official: {},
  ...Object.fromEntries(profiles.map((p) => [`profile-${p.id}`, { lap_time_s: p.lap_time_s, lap_energy_wh: p.lap_energy_wh }])),
  physics: { mod_physics: 1, mass_kg: 250, crr: 0.006 },
  'physics-loss': { mod_physics: 1, v_pack_v: 48, r_pack_ohm: 0.05, wheel_inertia_kgm2: 0.4, p_aux_w: 60, f_drag_const_n: 3 },
  avail: { mod_avail: 1, t_downtime_budget: 200, t_pit_lane: 3, t_charge_setup: 2, t_driver_change: 7 },
  solar: { mod_solar: 1, ...presets[0]?.values },
  rain: { mod_solar: 1, solar_rain: 1 },
  all: { ...all, mass_kg: 260, t_downtime_budget: 60, t_pit_lane: 2 },
  late: { start_elapsed_min: 600, start_soc_pct: 60 },
  battery: { battery_full_wh: 9000, min_soc_pct: 10, max_charge_soc_pct: 90, max_stop_min: 45 },
  stint: { stint_min: 75, driver_swap_min: 9, max_stops: 2 },
  align: { align_stops: 1 },
}
// קצבים עגולים ולא עגולים, כדי לתפוס עיגולים על הגבול
for (let i = 0; i < 24; i++) {
  const lap = 240 + i * 5
  cases[`pace-${lap}`] = { lap_time_s: lap, lap_energy_wh: 90 + ((i * 7) % 40), ...(i % 3 === 0 ? { ...all, t_downtime_budget: i * 10, mass_kg: 240 + i } : {}) }
}

const val = (wb: Workbook, sheet: string, cell: string) => {
  const x = wb.getWorksheet(sheet)!.getCell(cell).value as unknown
  return x !== null && typeof x === 'object' && 'result' in x ? (x as { result: unknown }).result : x
}

describe('קובץ האקסל', () => {
  for (const [name, change] of Object.entries(cases)) {
    it(name, async () => {
      const v = { ...officialValues, ...change }
      const r = model.compute(v, true)
      const wb = buildWorkbook(v, '2026-01-01')!
      const S = t.sheets
      expect(val(wb, S.summary, 'B5')).toBe(r.teamLaps)
      expect(val(wb, S.summary, 'B6')).toBe(r.laps)
      expect(val(wb, S.summary, 'C14')).toBe(t.summary.ok)
      expect(val(wb, S.summary, 'C15')).toBe(t.summary.ok)
      const plan = r.final._graph_data!
      expect(val(wb, S.summary, 'B10')).toBeCloseTo(plan.pit_min, 6)

      // כל עצירה: מתי נכנסים, עד כמה טוענים וכמה זמן
      const sheet = S.final
      plan.stops.forEach((s, i) => {
        const n = 13 + i
        expect(val(wb, sheet, `J${n}`)).toBeCloseTo(s.at_min, 6)
        expect(val(wb, sheet, `L${n}`)).toBeCloseTo(s.soc_before, 6)
        expect(val(wb, sheet, `O${n}`)).toBeCloseTo(s.soc_after, 6)
        expect(val(wb, sheet, `P${n}`)).toBeCloseTo(s.charge_min, 6)
        expect(val(wb, sheet, `Q${n}`)).toBeCloseTo(s.stop_min, 6)
      })
      // ההקפה האחרונה בגיליון ההקפות
      const last = r.laps + 2
      expect(val(wb, S.laps, `A${last}`)).toBe(r.laps)
      expect(val(wb, S.laps, `E${last}`)).toBeCloseTo(plan.time_used, 6)
      expect(val(wb, S.laps, `G${last}`)).toBeCloseTo(plan.final_wh, 6)
      expect(val(wb, S.laps, `I${last}`)).toBe(t.laps.end)

      const out = process.env.EXCEL_OUT
      if (out) {
        mkdirSync(out, { recursive: true })
        const cached: [string, string, unknown][] = []
        wb.eachSheet((ws) =>
          ws.eachRow((row) =>
            row.eachCell((c) => {
              const x = c.value as { formula?: string; result?: unknown } | null
              if (x && typeof x === 'object' && x.formula) cached.push([ws.name, c.address, x.result])
            }),
          ),
        )
        writeFileSync(join(out, `${name}.xlsx`), Buffer.from(await wb.xlsx.writeBuffer()))
        writeFileSync(join(out, `${name}.json`), JSON.stringify(cached))
      }
    }, 60_000)
  }
})
