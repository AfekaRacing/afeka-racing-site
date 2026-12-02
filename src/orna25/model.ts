// מודל ההקפות של אורנע 2.5, גרסה 1: שקוף ופשוט.
// כל המספרים מגיעים מ-content/orna25/params.json. כאן רק החישוב.
// גרסה 2 (בעתיד): lapEnergy() יחושב מפיזיקה (מסה, Crr, CdA, נצילות הנעה ופרופיל מהירות)
// במקום לקרוא את lap_energy_wh ישירות. זו הנקודה היחידה שצריך להחליף.

export type Values = Record<string, number | number[]>

export type LapCheck = {
  laps: number
  energyNeedWh: number
  deficitWh: number
  stops: number
  pitS: number
  driveS: number
  swaps: number
  swapS: number
  totalS: number
  ok: boolean
  /** למה הבדיקה נכשלה: אנרגיה (יותר עצירות ממה שמותר) או זמן */
  fail?: 'energy' | 'time'
}

export type Result = LapCheck & {
  km: number
  solarWh: number
  usableWh: number
  availWh: number
  raceS: number
  /** מה עוצר אותנו מלעשות עוד הקפה */
  limit: 'energy' | 'time'
}

const num = (v: Values, id: string) => {
  const x = v[id]
  return typeof x === 'number' ? x : NaN
}

const arr = (v: Values, id: string) => {
  const x = v[id]
  return Array.isArray(x) ? x : []
}

/** אנרגיה להקפה. בגרסה 2 יוחלף בחישוב פיזיקלי. */
export function lapEnergy(v: Values) {
  return num(v, 'lap_energy_wh')
}

/** אנרגיה סולארית במרוץ: סכום הקרינה בשעות המרוץ × שטח × נצילות */
export function solarEnergy(v: Values) {
  const hours = num(v, 'race_hours')
  const irr = arr(v, 'irradiance_wh_m2')
  let sum = 0
  for (let h = 0; h < irr.length && h < hours; h++) {
    sum += irr[h] * Math.min(1, hours - h)
  }
  return sum * num(v, 'panel_area_m2') * (num(v, 'panel_eff_pct') / 100)
}

function check(v: Values, laps: number, availWh: number, usableWh: number): LapCheck {
  const raceS = num(v, 'race_hours') * 3600
  const energyNeedWh = laps * lapEnergy(v)
  const deficitWh = Math.max(0, energyNeedWh - availWh)
  let stops = 0
  let pitS = 0
  let fail: LapCheck['fail']
  if (deficitWh > 0) {
    stops = usableWh > 0 ? Math.ceil(deficitWh / usableWh) : Infinity
    if (stops > num(v, 'max_stops')) fail = 'energy'
    const rate = num(v, 'charge_rate_wh_min')
    const chargeS = rate > 0 ? (deficitWh / rate) * 60 : Infinity
    pitS = Math.max(stops * num(v, 'min_stop_min') * 60, chargeS)
  }
  const driveS = laps * num(v, 'lap_time_s')
  const stintS = num(v, 'stint_min') * 60
  const swaps = stintS > 0 ? Math.max(0, Math.ceil(driveS / stintS) - 1) : 0
  const swapS = swaps * num(v, 'driver_swap_min') * 60
  const totalS = driveS + pitS + swapS
  if (!fail && totalS > raceS) fail = 'time'
  return { laps, energyNeedWh, deficitWh, stops, pitS, driveS, swaps, swapS, totalS, ok: !fail, fail }
}

export function compute(v: Values): Result {
  const raceS = num(v, 'race_hours') * 3600
  const usableWh = num(v, 'battery_full_wh') - num(v, 'battery_floor_wh')
  const solarWh = solarEnergy(v)
  const availWh = usableWh + solarWh
  const lapS = num(v, 'lap_time_s')
  const maxLaps = lapS > 0 ? Math.floor(raceS / lapS) : 0

  let best = check(v, 0, availWh, usableWh)
  for (let n = maxLaps; n > 0; n--) {
    const c = check(v, n, availWh, usableWh)
    if (c.ok) {
      best = c
      break
    }
  }
  const next = check(v, best.laps + 1, availWh, usableWh)
  return {
    ...best,
    km: best.laps * num(v, 'lap_km'),
    solarWh,
    usableWh,
    availWh,
    raceS,
    limit: next.fail === 'energy' ? 'energy' : 'time',
  }
}

/** שינוי באחוזים בפרמטר (כולל מערך, כמו הקרינה), מעוגל לצעד של הפרמטר */
export function scale(v: Values, id: string, factor: number, step = 0): Values {
  const x = v[id]
  if (Array.isArray(x)) return { ...v, [id]: x.map((y) => y * factor) }
  const y = (x as number) * factor
  return { ...v, [id]: step > 0 ? Math.round(y / step) * step : y }
}

/** גרף טורנדו: כמה הקפות מרוויחים או מפסידים בשינוי של ±pct% בכל פרמטר */
export function tornado(v: Values, items: { id: string; step: number }[], pct: number) {
  const base = compute(v).laps
  return items
    .map(({ id, step }) => ({
      id,
      down: compute(scale(v, id, 1 - pct / 100, step)).laps - base,
      up: compute(scale(v, id, 1 + pct / 100, step)).laps - base,
    }))
    .sort((a, b) => Math.max(Math.abs(b.down), Math.abs(b.up)) - Math.max(Math.abs(a.down), Math.abs(a.up)))
}
