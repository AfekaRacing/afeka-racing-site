// מודל ההקפות של אורנע 2.5, גרסה 3.
// הליבה היא מנוע הצוות (engine.ts). המודולים רק משנים את הקלטים שלו:
//   פיזיקה וסולארי: Wh להקפה. זמינות: הזמן שנשאר, זמן העצירה וזמן החלפת הנהג.
// כשכל המודולים כבויים, התוצאה זהה למנוע הצוות. כל המספרים מגיעים מ-content/orna25.
import { createEngine, type EngineConfig, type Row } from './engine.js'

/** null = השדה ריק, "לא בשימוש". זה לא אפס. */
export type Value = number | number[] | null
export type Values = Record<string, Value>

export type ModelParam = { id: string; value: Value; module: string; base?: number | null; kind?: string }
export type SpeedProfile = { ds_m: number; v_ms: number[]; measured_wh: number }

export const MODULES = ['physics', 'avail', 'solar'] as const
export type ModuleId = (typeof MODULES)[number]
export const toggleId = (m: string) => `mod_${m}`

type Inputs = {
  time_left_min: number
  lap_time_s: number
  wh: number
  stop_extra_min: number
  driver_change_min: number
}

export type Result = {
  /** התוצאה עם המודולים הדלוקים (שווה ל-teamLaps כשכולם כבויים) */
  laps: number
  teamLaps: number
  team: Row
  final: Row
  /** כמה הקפות כל מודול דלוק שינה, לפי הסדר */
  steps: { id: ModuleId; delta: number; laps: number }[]
  inputs: Inputs
  km: number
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
/** ערך של שדה שיכול להיות ריק */
const opt = (v: Values, id: string) => {
  const x = v[id]
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}

export const isOn = (v: Values, m: string) => v[toggleId(m)] === 1

const PHYS = [
  'mass_kg', 'crr', 'cda_m2', 'eta_drive', 'eta_regen', 'rho',
  'p_aux_w', 'f_drag_const_n', 'v_pack_v', 'r_pack_ohm', 'wheel_inertia_kgm2',
] as const

/** מודל האנרגיה של הצוות (energy_model.py: ladder_from_anchor): חלק קבוע לכל מטר, וגרר שגדל ב-1/t² */
export type PaceLaw = { lap_time_s: number; lap_energy_wh: number; aero_share: number }

/** האנרגיה להקפה כשעוברים מהקצב שב-v לזמן הקפה אחר. אם האנרגיה שונתה ידנית, היחס שלה למודל נשמר. */
export function energyAtPace(law: PaceLaw, v: Values, lap_time_s: number) {
  const at = (t: number) => law.lap_energy_wh * (1 - law.aero_share + law.aero_share * (law.lap_time_s / t) ** 2)
  // היחס מעוגל, כדי שהזזה חוזרת של הסליידר לא תצבור שגיאות עיגול
  const ratio = Math.round(((v.lap_energy_wh as number) / at(v.lap_time_s as number)) * 500) / 500
  return Math.round(ratio * at(lap_time_s) * 10) / 10
}

export function createModel(params: ModelParam[], profile: SpeedProfile, law?: PaceLaw) {
  const byId = Object.fromEntries(params.map((p) => [p.id, p]))
  const baseValues: Values = Object.fromEntries(PHYS.map((id) => [id, byId[id]?.base ?? null]))

  /** אנרגיה להקפה מפיזיקה [Wh], לאורך פרופיל המהירות של הקפה 93. שיפוע 0 עד שיהיה פרופיל גובה. */
  function ePhys(p: Values, v: Values) {
    const m = num(p, 'mass_kg')
    const inertia = opt(p, 'wheel_inertia_kgm2')
    const r = num(v, 'tire_diameter_m') / 2
    const mEff = inertia === null ? m : m + inertia / (r * r)
    const roll = num(p, 'crr') * m * num(v, 'gravity') + (opt(p, 'f_drag_const_n') ?? 0)
    const aero = 0.5 * num(p, 'rho') * num(p, 'cda_m2')
    const aux = opt(p, 'p_aux_w') ?? 0
    const volt = opt(p, 'v_pack_v')
    const res = opt(p, 'r_pack_ohm')
    const { ds_m: ds, v_ms: s } = profile
    let joule = 0
    for (let i = 1; i < s.length; i++) {
      const avg = (s[i] + s[i - 1]) / 2
      const dt = ds / avg
      const f = roll + aero * avg * avg + (mEff * (s[i] ** 2 - s[i - 1] ** 2)) / (2 * ds)
      const w = f * ds
      const e = (w > 0 ? w / num(p, 'eta_drive') : w * num(p, 'eta_regen')) + aux * dt
      joule += e
      if (volt !== null && res !== null) joule += (e / dt / volt) ** 2 * res * dt
    }
    return joule / 3600
  }

  /** ההפרש מערכי הבסיס. שדה ריק משתמש בערך הבסיס. */
  function physics(v: Values) {
    const now: Values = Object.fromEntries(PHYS.map((id) => [id, opt(v, id) ?? baseValues[id]]))
    const changed = PHYS.some((id) => now[id] !== baseValues[id])
    const base = ePhys(baseValues, v)
    const current = changed ? ePhys(now, v) : base
    return { base, current, delta: current - base, explainedPct: (current / profile.measured_wh) * 100 }
  }

  /** הספק סולארי בכל שעת מרוץ, והממוצע מהרגע שבו מתחילים ועד סוף המרוץ */
  function solar(v: Values, lap_time_s = num(v, 'lap_time_s')) {
    const gamma = opt(v, 'gamma_per_c')
    const cell = opt(v, 't_cell_c')
    const temp = gamma !== null && cell !== null ? 1 + gamma * (cell - 25) : 1
    const k =
      v.solar_rain === 1
        ? 0
        : num(v, 'panel_area_m2') * (num(v, 'panel_eff_pct') / 100) * (opt(v, 'eta_mppt') ?? 1) * temp * (opt(v, 'f_geom') ?? 1)
    const hourlyW = arr(v, 'irradiance_wh_m2').map((g) => g * k)
    const from = num(v, 'start_elapsed_min') / 60
    const to = num(v, 'race_hours')
    let wh = 0
    hourlyW.forEach((w, h) => (wh += w * Math.max(0, Math.min(to, h + 1) - Math.max(from, h))))
    const avgW = to > from ? wh / (to - from) : 0
    return { hourlyW, hourlyWhPerLap: hourlyW.map((w) => (w * lap_time_s) / 3600), avgW, whPerLap: (avgW * lap_time_s) / 3600 }
  }

  function config(v: Values, i: Inputs): EngineConfig {
    return {
      BATTERY_FULL_WH: num(v, 'battery_full_wh'),
      MAX_CHARGE_SOC_PCT: num(v, 'max_charge_soc_pct'),
      MIN_SOC_PCT: num(v, 'min_soc_pct'),
      MIN_STOP_DURATION_MIN: num(v, 'min_stop_min'),
      MAX_STOP_DURATION_MIN: Math.max(num(v, 'min_stop_min'), num(v, 'max_stop_min')),
      DRIVER_STINT_LIMIT_MIN: num(v, 'stint_min'),
      DRIVER_CHANGE_TIME_MIN: i.driver_change_min,
      MAX_STOPS: num(v, 'max_stops'),
      CHARGE_TARGETS_PCT: arr(v, 'charge_targets_pct'),
      CHARGING_CURVE: arr(v, 'charge_curve_kw'),
      STOP_EXTRA_MIN: i.stop_extra_min,
    }
  }

  function teamInputs(v: Values): Inputs {
    return {
      time_left_min: num(v, 'race_hours') * 60 - num(v, 'start_elapsed_min'),
      lap_time_s: num(v, 'lap_time_s'),
      wh: num(v, 'lap_energy_wh'),
      stop_extra_min: 0,
      driver_change_min: num(v, 'driver_swap_min'),
    }
  }

  function applyModule(m: ModuleId, v: Values, i: Inputs): Inputs {
    if (m === 'physics') return { ...i, wh: i.wh + physics(v).delta }
    if (m === 'solar') return { ...i, wh: i.wh - solar(v, i.lap_time_s).whPerLap }
    return {
      ...i,
      time_left_min: i.time_left_min - num(v, 't_downtime_budget'),
      stop_extra_min: num(v, 't_pit_lane') + num(v, 't_charge_setup'),
      driver_change_min: opt(v, 't_driver_change') ?? i.driver_change_min,
    }
  }

  function run(v: Values, i: Inputs, label = '', trace = false): Row {
    return createEngine(config(v, i)).calculate_all_strategies(
      i.time_left_min,
      (num(v, 'battery_full_wh') * num(v, 'start_soc_pct')) / 100,
      0,
      [{ label, lap_time_min: i.lap_time_s / 60.0, energy_wh: i.wh }],
      { track_length_km: num(v, 'lap_km'), stops_used: num(v, 'start_stops_used'), align_stops: v.align_stops === 1, trace },
    )[0]
  }

  function compute(v: Values, trace = false): Result {
    let i = teamInputs(v)
    const team = run(v, i, '', trace)
    let final = team
    const steps: Result['steps'] = []
    for (const m of MODULES) {
      if (!isOn(v, m)) continue
      const before = final['Total Laps']
      i = applyModule(m, v, i)
      final = run(v, i, '', trace)
      steps.push({ id: m, laps: final['Total Laps'], delta: final['Total Laps'] - before })
    }
    const laps = final['Total Laps']
    return {
      laps,
      teamLaps: team['Total Laps'],
      team,
      final,
      steps,
      inputs: i,
      km: laps * num(v, 'lap_km'),
      limit: final.stop_limited ? 'energy' : 'time',
    }
  }

  /** רק מספר ההקפות הסופי: ריצה אחת של המנוע במקום אחת לכל מודול */
  function lapsOf(v: Values) {
    let i = teamInputs(v)
    for (const m of MODULES) if (isOn(v, m)) i = applyModule(m, v, i)
    return run(v, i)['Total Laps']
  }

  /** הטבלה של הפיט: שורה לכל פרופיל, תמיד לפי מנוע הצוות בלי המודולים */
  function table(v: Values, profiles: { label: string; lap_time_s: number; lap_energy_wh: number }[]) {
    return profiles.map((p) => run({ ...v }, { ...teamInputs(v), lap_time_s: p.lap_time_s, wh: p.lap_energy_wh }, p.label))
  }

  /** גרף טורנדו: כמה הקפות מרוויחים או מפסידים בשינוי של ±pct% בכל פרמטר */
  function tornado(v: Values, items: { id: string; min: number; max: number; integer?: boolean }[], pct: number) {
    const now = lapsOf(v)
    const at = (it: (typeof items)[number], k: number) => {
      const fit = (y: number) => Math.min(it.max, Math.max(it.min, it.integer ? Math.round(y * k) : y * k))
      const x = v[it.id]
      const next = { ...v, [it.id]: Array.isArray(x) ? x.map(fit) : fit(x as number) }
      // קצב אחר עולה אנרגיה אחרת
      if (law && it.id === 'lap_time_s') next.lap_energy_wh = energyAtPace(law, v, next.lap_time_s as number)
      return lapsOf(next) - now
    }
    return items
      .filter((it) => v[it.id] !== null && v[it.id] !== 0)
      .map((it) => ({ id: it.id, down: at(it, 1 - pct / 100), up: at(it, 1 + pct / 100) }))
      .sort((a, b) => Math.max(Math.abs(b.down), Math.abs(b.up)) - Math.max(Math.abs(a.down), Math.abs(a.up)))
  }

  /** כמה דקות השבתה מביאות את המנוע ל-target הקפות, בקצב הנתון. שאר שדות הזמינות נשארים כמו ב-v. */
  function calibrateDowntime(v: Values, pace: { lap_time_s: number; lap_energy_wh: number }, target: number) {
    const at = (min: number) =>
      lapsOf({
        ...v, ...pace,
        start_elapsed_min: 0, start_soc_pct: 100, start_stops_used: 0,
        mod_physics: 0, mod_solar: 0, mod_avail: 1,
        t_downtime_budget: min,
      })
    let from: number | null = null
    let to: number | null = null
    // צעד של דקה. ההקפות יורדות עם ההשבתה, ולכן עוצרים כשיורדים מתחת ליעד.
    const limit = num(v, 'race_hours') * 60
    let lo = 0
    let hi = limit
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (at(mid) <= target) hi = mid
      else lo = mid + 1
    }
    for (let m = lo; m < limit && at(m) === target; m++) {
      from ??= m
      to = m
    }
    return from === null || to === null ? null : { from, to }
  }

  /** מדליק את המודולים ששייכים לפרמטרים ids, כדי ששינוי בהם ייכנס לחישוב */
  function enableFor(v: Values, ids: string[]): Values {
    const out = { ...v }
    for (const id of ids) {
      const p = byId[id]
      if (p && p.kind !== 'toggle' && (MODULES as readonly string[]).includes(p.module)) out[toggleId(p.module)] = 1
    }
    return out
  }

  return { compute, lapsOf, table, tornado, physics, solar, calibrateDowntime, enableFor, config, teamInputs }
}

export type Model = ReturnType<typeof createModel>
