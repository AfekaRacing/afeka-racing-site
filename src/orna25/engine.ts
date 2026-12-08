// מנוע האסטרטגיה של הצוות, מתורגם אחד לאחד מפייתון:
// https://github.com/orna2afeka/THE-RACE  Pit_Dashboard/strategy_engine.py
// אותם שמות, אותה רשת של 0.1% ואותו סדר פעולות חשבון, כדי שהתוצאה תהיה זהה ולא רק קרובה.
// הבדיקה מול הפייתון: tests/engine.test.ts. אין כאן מספרים של הרכב: הקבועים מגיעים מ-params.json.
//
// תוספת אחת שאין במקור: STOP_EXTRA_MIN (מודול הזמינות). כשהיא 0 החישוב זהה למקור.

export type EngineConfig = {
  BATTERY_FULL_WH: number
  MAX_CHARGE_SOC_PCT: number
  MIN_SOC_PCT: number
  MIN_STOP_DURATION_MIN: number
  MAX_STOP_DURATION_MIN: number
  DRIVER_STINT_LIMIT_MIN: number
  DRIVER_CHANGE_TIME_MIN: number
  MAX_STOPS: number
  CHARGE_TARGETS_PCT: number[]
  /** kW ב-5%, 10%, ... 100% */
  CHARGING_CURVE: number[]
  /** דקות שנוספות לכל עצירת טעינה (0 = כמו המקור) */
  STOP_EXTRA_MIN: number
}

export type Stop = {
  number: number
  after_lap: number
  at_min: number
  soc_before: number
  soc_after: number
  charge_min: number
  stop_min: number
}

export type TracePoint = [minute: number, wh: number, kind: 'start' | 'lap' | 'swap' | 'stop' | 'charge' | 'hold']

export type Plan = {
  label: string
  laps: number
  stops: Stop[]
  pit_min: number
  charge_stop_min: number
  swap_min: number
  swaps: number
  final_wh: number
  time_used: number
  lap_time_min: number
  energy_per_lap_wh: number
  speed_kmh: number
  total_time_min: number
  start_wh: number
  capacity_wh: number
  stops_used: number
  stops_left: number
  trace: TracePoint[]
}

export type StrategyOption = { label: string; lap_time_min: number; energy_wh: number }

export type Row = {
  Label: string
  'Lap Time': string
  'Speed (km/h)': string
  'Total Laps': number
  'Energy/Lap (Wh)': number
  'Pit Strategy': string
  'Charge To': string
  'Charge Time': string
  'Pit Time': string
  'Driver Swaps': string
  'Final SoC': string
  stop_limited: boolean
  _graph_data: Plan | null
}

// ---- עיגול כמו בפייתון: חצי מתעגל לזוגי (ב-JavaScript חצי מתעגל למעלה) ----
const int = Math.trunc

function round0(x: number) {
  const f = Math.floor(x)
  const r = x - f
  if (r !== 0.5) return Math.round(x)
  return f % 2 === 0 ? f : f + 1
}

/** round(x, 1). תיקו אמיתי אפשרי רק ב-x.25 ו-x.75, שמיוצגים בדיוק. */
function round1(x: number) {
  const q = x * 4
  return Number.isInteger(q) && q % 2 !== 0 ? round0(x * 10) / 10 : Number(x.toFixed(1))
}

/** round(x, -1) */
function roundTens(x: number) {
  const f = Math.floor(x / 10) * 10
  const r = x - f
  if (r === 5) return (f / 10) % 2 === 0 ? f : f + 10
  return r > 5 ? f + 10 : f
}

const f0 = (x: number) => String(round0(x))

export function createEngine(C: EngineConfig) {
  const BATTERY_FLOOR_WH = (C.BATTERY_FULL_WH * C.MIN_SOC_PCT) / 100.0
  const curve = (soc: number) => C.CHARGING_CURVE[soc / 5 - 1]

  function stops_remaining(stops_used = 0) {
    return Math.max(0, C.MAX_STOPS - int(stops_used || 0))
  }

  /** הספק הטעינה ב-kW, ליניארי בין הנקודות */
  function get_charging_power(soc_pct: number) {
    if (soc_pct <= 5) return curve(5)
    if (soc_pct >= 100) return curve(100)
    const lower = Math.floor(soc_pct / 5) * 5
    const upper = lower + 5
    const lo = curve(lower)
    const hi = curve(upper)
    return lo + ((soc_pct - lower) / (upper - lower)) * (hi - lo)
  }

  /** דקות מצטברות של טעינה על רשת של 0.1% */
  function _build_charge_clock(capacity_wh: number, step = 0.1) {
    const n = int(round0(100.0 / step)) + 1
    const clock = new Array<number>(n).fill(0)
    let total = 0.0
    for (let i = 1; i < n; i++) {
      const lo = i * step
      const kw = get_charging_power(lo + step / 2.0)
      total += ((capacity_wh * step) / 100.0 / (kw * 1000.0)) * 60.0
      clock[i] = total
    }
    return clock
  }

  const clock = _build_charge_clock(C.BATTERY_FULL_WH)
  const last = clock.length - 1

  function charging_time_min(start_soc: number, target_soc: number) {
    if (target_soc <= start_soc) return 0.0
    const at = (soc: number) => {
      const x = Math.min(Math.max(soc, 0.0), 100.0) * 10.0
      const i = int(x)
      if (i >= last) return clock[last]
      return clock[i] + (x - i) * (clock[i + 1] - clock[i])
    }
    return Math.max(0.0, at(target_soc) - at(Math.max(start_soc, C.MIN_SOC_PCT)))
  }

  /** ההיפוך של charging_time_min: לאן מגיעים אחרי כך וכך דקות */
  function charge_soc_after_min(start_soc: number, minutes: number) {
    const start = Math.min(Math.max(start_soc, 0.0), 100.0)
    if (minutes <= 0) return start
    const ceiling = Math.max(start, C.MAX_CHARGE_SOC_PCT)
    const x0 = Math.max(start, C.MIN_SOC_PCT) * 10.0
    const i0 = Math.min(int(x0), last)
    const base = clock[i0] + (x0 - i0) * (clock[Math.min(i0 + 1, last)] - clock[i0])
    const goal = base + minutes
    if (goal >= clock[last]) return ceiling
    // bisect_right
    let a = 0
    let b = clock.length
    while (a < b) {
      const mid = (a + b) >> 1
      if (goal < clock[mid]) b = mid
      else a = mid + 1
    }
    const i = a - 1
    if (i >= last) return ceiling
    const span = clock[i + 1] - clock[i]
    const x = i + (span > 0 ? (goal - clock[i]) / span : 0.0)
    return Math.min(ceiling, Math.max(start, x / 10.0))
  }

  function stop_duration_min(start_soc: number, target_soc: number) {
    return (
      Math.min(C.MAX_STOP_DURATION_MIN, Math.max(C.MIN_STOP_DURATION_MIN, charging_time_min(start_soc, target_soc))) +
      C.STOP_EXTRA_MIN
    )
  }

  /** התוכנית הטובה ביותר לפרופיל נסיעה אחד. דירוג: הקפות, אחר כך זמן פיט, אחר כך מספר עצירות. */
  function _plan_one_strategy(
    label: string,
    lap_time_min: number,
    energy_per_lap_wh: number,
    speed_kmh: number,
    time_left_min: number,
    start_wh: number,
    current_lap: number,
    stops_used = 0,
    align_stops = false,
  ): Plan | null {
    if (!(lap_time_min > 0) || !(energy_per_lap_wh > 0)) return null

    const capacity_wh = C.BATTERY_FULL_WH
    start_wh = Math.min(start_wh, capacity_wh)
    if (start_wh <= 0) start_wh = capacity_wh

    const floor = BATTERY_FLOOR_WH
    const stint_limit = C.DRIVER_STINT_LIMIT_MIN
    const swap_min = C.DRIVER_CHANGE_TIME_MIN
    stops_used = Math.max(0, int(stops_used || 0))
    const stops_left = stops_remaining(stops_used)

    type Point = { t: number; e: number; n: number; d: number; swaps: number; aligned: boolean }

    /** מקדם את p בגוש הקפות עד סוף הסטינט, הזמן או האנרגיה. מחזיר true אם הגיע זמן להחליף נהג. */
    function drive_to_change(p: Point) {
      const in_stint = int((stint_limit - p.d) / lap_time_min)
      if (in_stint <= 0) return true
      const by_time = int((time_left_min - p.t) / lap_time_min)
      const by_energy = int((p.e - floor) / energy_per_lap_wh)
      const k = Math.min(in_stint, by_time, by_energy)
      if (k <= 0) return false
      p.t += k * lap_time_min
      p.e -= k * energy_per_lap_wh
      p.n += k
      p.d += k * lap_time_min
      return k === in_stint
    }

    /** כל הנקודות שבהן אפשר לעצור: כל החלפת נהג בדרך, וסוף הדרך */
    function stop_points(t: number, e: number, n: number, d: number, swaps: number) {
      const out: Point[] = []
      const p: Point = { t, e, n, d, swaps, aligned: false }
      for (;;) {
        // הקפה ארוכה מהסטינט המותר: במקור זו לולאה עם החלפות בלי נסיעה. כאן עוצרים.
        if (lap_time_min > stint_limit) {
          out.push({ ...p, aligned: false })
          return out
        }
        const change = drive_to_change(p)
        if (!change) {
          out.push({ ...p, aligned: false })
          return out
        }
        out.push({ ...p, aligned: true })
        if (p.t + swap_min + lap_time_min > time_left_min || p.e - energy_per_lap_wh < floor) return out
        p.t += swap_min
        p.d = 0.0
        p.swaps += 1
      }
    }

    const max_gain_wh =
      (capacity_wh * (charge_soc_after_min(C.MIN_SOC_PCT, C.MAX_STOP_DURATION_MIN) - C.MIN_SOC_PCT)) / 100.0

    type Best = Pick<Plan, 'laps' | 'stops' | 'pit_min' | 'charge_stop_min' | 'swap_min' | 'swaps' | 'final_wh' | 'time_used'>
    let best: Best | null = null
    const memo = new Map<string, number>()

    function search(t0: number, e0: number, n0: number, d0: number, stops: Stop[], charge_stop_min: number, swaps0: number) {
      // גיזום: אם גם במקרה הטוב ביותר אי אפשר לעקוף את התוכנית הטובה שנמצאה, אין טעם להמשיך מכאן
      if (best) {
        let ceiling = 0
        for (let k = 0; k <= stops_left - stops.length; k++) {
          const by_time = (time_left_min - t0 - k * C.MIN_STOP_DURATION_MIN) / lap_time_min
          const by_energy = (e0 - floor + k * max_gain_wh) / energy_per_lap_wh
          ceiling = Math.max(ceiling, int(Math.min(by_time, by_energy)))
        }
        if (n0 + ceiling < best.laps) return
      }

      const points = stop_points(t0, e0, n0, d0, swaps0)
      const end = points[points.length - 1]

      const swap_total = end.swaps * swap_min
      const pit_min = charge_stop_min + swap_total
      const better =
        !best ||
        (end.n !== best.laps
          ? end.n > best.laps
          : pit_min !== best.pit_min
            ? pit_min < best.pit_min
            : stops.length < best.stops.length)
      if (better) {
        best = {
          laps: end.n,
          stops: [...stops],
          pit_min,
          charge_stop_min,
          swap_min: swap_total,
          swaps: end.swaps,
          final_wh: end.e,
          time_used: end.t,
        }
      }

      if (stops.length >= stops_left) return

      // יישור: טוענים רק בהחלפת נהג. אם הסוללה נגמרת לפני ההחלפה, סוף הדרך עדיין אפשרי.
      let usable = align_stops ? points.filter((p) => p.aligned) : points
      if (!usable.length) usable = points
      for (const p of usable) {
        if (p.t >= time_left_min) continue
        _try_stops_at(p.t, p.e, p.n, p.swaps, stops, charge_stop_min)
      }
    }

    function _try_stops_at(t: number, e: number, n: number, swaps: number, stops: Stop[], charge_stop_min: number) {
      const soc_now = (e / capacity_wh) * 100.0
      const soc_cap = charge_soc_after_min(soc_now, C.MAX_STOP_DURATION_MIN)
      const tried: number[] = []
      for (const want of C.CHARGE_TARGETS_PCT) {
        const target = Math.min(want, soc_cap)
        if (target <= soc_now + 1.0) continue
        if (tried.some((x) => Math.abs(target - x) < 1e-9)) continue
        tried.push(target)
        const target_wh = (capacity_wh * target) / 100.0
        if (target_wh - energy_per_lap_wh < floor) continue
        const charge = Math.min(charging_time_min(soc_now, target), C.MAX_STOP_DURATION_MIN)
        const dur = Math.max(C.MIN_STOP_DURATION_MIN, charge) + C.STOP_EXTRA_MIN
        if (t + dur >= time_left_min) continue

        const mkey = `${round1(t + dur)}|${roundTens(target_wh)}|${stops.length + 1}`
        const seen = memo.get(mkey)
        if (seen !== undefined && seen >= n) continue
        memo.set(mkey, n)

        search(
          t + dur,
          target_wh,
          n,
          0.0,
          [
            ...stops,
            {
              number: stops_used + stops.length + 1,
              after_lap: current_lap + n,
              at_min: t,
              soc_before: soc_now,
              soc_after: target,
              charge_min: charge,
              stop_min: dur,
            },
          ],
          charge_stop_min + dur,
          swaps,
        )
      }
    }

    search(0.0, start_wh, 0, 0.0, [], 0.0, 0)

    const found = best as Best | null
    if (!found) return null
    const plan: Plan = {
      ...found,
      label,
      lap_time_min,
      energy_per_lap_wh,
      speed_kmh,
      total_time_min: time_left_min,
      start_wh,
      capacity_wh,
      stops_used,
      stops_left,
      trace: [],
    }
    return plan
  }

  /** בונה מחדש את עקומת הדקות וה-Wh של תוכנית גמורה, לגרף. החלפות הנהג מפוזרות שווה בשווה. */
  function _replay(plan: Plan): TracePoint[] {
    const lap_time = plan.lap_time_min
    const per_lap = plan.energy_per_lap_wh
    const cap = plan.capacity_wh
    const limit = plan.total_time_min

    const segment = (t: number, e: number, stop: Stop | undefined) => {
      let laps = 0
      let swaps = 0
      let d = 0.0
      for (;;) {
        if (stop && t >= stop.at_min - 1e-9) break
        const change = d + lap_time > C.DRIVER_STINT_LIMIT_MIN
        const swap = change ? C.DRIVER_CHANGE_TIME_MIN : 0.0
        if (change && d === 0) break // הקפה ארוכה מהסטינט המותר
        if (t + swap + lap_time > limit) break
        if (e - per_lap < BATTERY_FLOOR_WH) break
        if (change) {
          t += swap
          d = 0.0
          swaps += 1
        }
        t += lap_time
        e -= per_lap
        d += lap_time
        laps += 1
      }
      return [laps, swaps]
    }

    let t = 0.0
    let e = plan.start_wh
    const pts: TracePoint[] = [[0.0, e, 'start']]
    const stops = [...plan.stops]

    for (;;) {
      const stop = stops.shift()
      const [laps, swaps] = segment(t, e, stop)
      const blocks = laps ? Math.floor(laps / (swaps + 1)) : 0
      const rem = laps ? laps % (swaps + 1) : 0
      for (let i = 0; i <= swaps; i++) {
        if (i) {
          t += C.DRIVER_CHANGE_TIME_MIN
          pts.push([t, e, 'swap'])
        }
        for (let j = 0; j < blocks + (i < rem ? 1 : 0); j++) {
          t += lap_time
          e -= per_lap
          pts.push([t, e, 'lap'])
        }
      }

      if (!stop) break

      const soc_before = (e / cap) * 100.0
      const target = stop.soc_after
      pts.push([t, e, 'stop'])
      const steps = 10
      for (let i = 1; i <= steps; i++) {
        const soc_i = soc_before + ((target - soc_before) * i) / steps
        pts.push([t + charging_time_min(soc_before, soc_i), (cap * soc_i) / 100.0, 'charge'])
      }
      t += stop.stop_min
      e = (cap * target) / 100.0
      if (pts[pts.length - 1][0] < t - 1e-9) pts.push([t, e, 'hold'])
    }
    return pts
  }

  function format_lap_time(minutes: number) {
    const total_s = round0(minutes * 60.0)
    return `${Math.floor(total_s / 60)}:${String(total_s % 60).padStart(2, '0')}`
  }

  /** שורה לכל פרופיל נסיעה, עם אותן עמודות כמו בפיט. trace=false חוסך את בניית הגרף. */
  function calculate_all_strategies(
    time_left_min: number,
    current_available_wh: number,
    current_lap: number,
    consumption_table: StrategyOption[],
    { track_length_km = 4.0, stops_used = 0, align_stops = false, trace = true } = {},
  ): Row[] {
    stops_used = Math.max(0, int(stops_used || 0))
    const stops_left = stops_remaining(stops_used)
    return consumption_table.map((option) => {
      const { label, lap_time_min, energy_wh } = option
      const speed_kmh = lap_time_min ? track_length_km / (lap_time_min / 60.0) : 0.0
      const plan = _plan_one_strategy(
        label,
        lap_time_min,
        energy_wh,
        speed_kmh,
        time_left_min,
        current_available_wh,
        current_lap,
        stops_used,
        align_stops,
      )
      if (!plan || plan.laps === 0) {
        return {
          Label: label,
          'Lap Time': format_lap_time(lap_time_min),
          'Speed (km/h)': '-',
          'Total Laps': 0,
          'Energy/Lap (Wh)': round1(energy_wh),
          'Pit Strategy': '-',
          'Charge To': '-',
          'Charge Time': '-',
          'Pit Time': '-',
          'Driver Swaps': '-',
          'Final SoC': '-',
          stop_limited: false,
          _graph_data: null,
        }
      }
      if (trace) plan.trace = _replay(plan)

      const stops = plan.stops
      const final_soc = (plan.final_wh / plan.capacity_wh) * 100.0
      const idle_min = time_left_min - plan.time_used
      const stop_limited = stops_used + stops.length >= C.MAX_STOPS && idle_min > C.MIN_STOP_DURATION_MIN
      let pit_label: string
      if (stops.length) {
        pit_label = `${stops.length} Stop${stops.length === 1 ? '' : 's'}`
        if (stops_used) {
          const first = stops[0].number
          const lastN = stops[stops.length - 1].number
          pit_label += ` (charge ${first === lastN ? first : `${first}-${lastN}`} of ${C.MAX_STOPS})`
        }
      } else if (stops_left === 0) pit_label = `No charges left (${stops_used} of ${C.MAX_STOPS} used)`
      else pit_label = 'No Stops'
      if (stop_limited) pit_label += ` (limit, ${f0(idle_min)}m idle)`

      return {
        Label: label,
        'Lap Time': format_lap_time(lap_time_min),
        'Speed (km/h)': round1(speed_kmh).toFixed(1),
        'Total Laps': plan.laps,
        'Energy/Lap (Wh)': round1(energy_wh),
        'Pit Strategy': pit_label,
        'Charge To': stops.length ? stops.map((s) => `${f0(s.soc_after)}%`).join(' / ') : '-',
        'Charge Time': stops.length ? stops.map((s) => `${f0(s.charge_min)} m`).join(' / ') : '-',
        'Pit Time': stops.length || plan.swaps ? `${f0(plan.pit_min)} m` : '-',
        'Driver Swaps': plan.swaps ? `${plan.swaps} Swaps (${f0(plan.swap_min)} m)` : '0 Swaps',
        'Final SoC': `${f0(final_soc)}%`,
        stop_limited,
        _graph_data: plan,
      }
    })
  }

  return {
    get_charging_power,
    charging_time_min,
    charge_soc_after_min,
    stop_duration_min,
    stops_remaining,
    calculate_all_strategies,
    BATTERY_FLOOR_WH,
  }
}

export type Engine = ReturnType<typeof createEngine>
