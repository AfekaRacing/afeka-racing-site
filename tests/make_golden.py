"""מייצר את tests/golden_team_engine.json מהקוד המקורי של הצוות. לא רץ ב-CI.

שימוש (פייתון עם pandas, numpy, matplotlib):
    git clone https://github.com/orna2afeka/THE-RACE <תיקייה זמנית>
    py -3.10 tests/make_golden.py <תיקייה זמנית>

התוצאה של הפייתון קובעת. אם הבדיקות נכשלות אחרי הרצה מחדש, מתקנים את התרגום ל-TypeScript ולא את הקובץ הזה.
"""
import json, os, random, subprocess, sys

os.environ.setdefault("MPLBACKEND", "Agg")
repo = os.path.abspath(sys.argv[1])
sys.path.insert(0, os.path.join(repo, "Pit_Dashboard"))
import strategy_engine as E  # noqa: E402

BASE_FLOOR = E.MIN_SOC_PCT


def set_floor(pct):
    E.MIN_SOC_PCT = float(pct)
    E.BATTERY_FLOOR_WH = E.BATTERY_FULL_WH * E.MIN_SOC_PCT / 100.0


def case(name, pairs, time_left=1440.0, start_wh=9000.0, stops_used=0, align=False, floor=BASE_FLOOR, trace=False):
    table = [{"label": "%g s / %g Wh" % p, "lap_time_min": p[0] / 60.0, "energy_wh": p[1]} for p in pairs]
    set_floor(floor)
    rows = []
    for r in E.calculate_all_strategies(time_left, start_wh, 0, table, stops_used=stops_used, align_stops=align):
        p = r.pop("_graph_data")
        out = {"row": r, "plan": None}
        if p:
            tr = p["trace"]
            out["plan"] = {k: p[k] for k in ("laps", "stops", "pit_min", "charge_stop_min", "swap_min", "swaps",
                                             "final_wh", "time_used", "stops_used", "stops_left")}
            out["trace_len"] = len(tr)
            out["trace_end"] = tr[-1]
            if trace:
                out["trace"] = tr
        rows.append(out)
    set_floor(BASE_FLOOR)
    return {"name": name, "pairs": pairs, "time_left": time_left, "start_wh": start_wh, "stops_used": stops_used,
            "align": align, "floor": floor, "rows": rows}


MAIN = [(210, 80), (280, 105), (293, 112), (289.6, 100.6), (293.3, 100.6)]
rnd = random.Random(93)
wide = [(round(rnd.uniform(150, 400), 1), round(rnd.uniform(40, 200), 1)) for _ in range(60)]
cases = [case("main", MAIN, trace=True)]
cases += [case("floor %g%%" % f, MAIN, floor=f) for f in (5, 10, 15)]
cases += [case("align", MAIN, align=True)]
cases += [case("stops used %d" % n, MAIN, 720.0, 3600.0, stops_used=n) for n in (0, 1, 2, 3, 4)]
cases += [case("6 h left", MAIN, 360.0, 3000.0), case("45 min", MAIN, 45.0), case("20 min", MAIN, 20.0, 600.0),
          case("from the floor", MAIN, 1440.0, 1080.0), case("under the floor", MAIN, 1440.0, 500.0)]
cases += [case("random pace", wide), case("random pace, align", wide[:25], align=True)]
for i in range(25):
    cases.append(case("random state %d" % i, [wide[i]], round(rnd.uniform(30, 1440), 1), round(rnd.uniform(400, 9000), 1),
                      stops_used=rnd.randint(0, 3), align=rnd.random() < 0.4))

clock = [{"from": a, "to": b, "min": E.charging_time_min(a, b), "stop": E.stop_duration_min(a, b)}
         for a in (5, 12, 16, 33.37, 60, 80) for b in (20, 55, 81, 95, 100)]
after = [{"from": a, "min": m, "soc": E.charge_soc_after_min(a, m)} for a in (5, 12, 33.37, 60, 80, 97) for m in (0, 10, 37.5, 60, 1440)]

commit = subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip()
out = {
    "source": {"repo": "https://github.com/orna2afeka/THE-RACE", "file": "Pit_Dashboard/strategy_engine.py", "commit": commit},
    "constants": {
        "BATTERY_FULL_WH": E.BATTERY_FULL_WH, "MAX_CHARGE_SOC_PCT": E.MAX_CHARGE_SOC_PCT, "MIN_SOC_PCT": E.MIN_SOC_PCT,
        "RACE_DURATION_MIN": E.RACE_DURATION_MIN, "MIN_STOP_DURATION_MIN": E.MIN_STOP_DURATION_MIN,
        "MAX_STOP_DURATION_MIN": E.MAX_STOP_DURATION_MIN, "MAX_STOPS": E.MAX_STOPS,
        "DRIVER_STINT_LIMIT_MIN": E.DRIVER_STINT_LIMIT_MIN, "DRIVER_CHANGE_TIME_MIN": E.DRIVER_CHANGE_TIME_MIN,
        "CHARGE_TARGETS_PCT": list(E.CHARGE_TARGETS_PCT),
        "CHARGING_CURVE": [E.CHARGING_CURVE[k] for k in range(5, 101, 5)],
        "CHARGING_CURVE_MEASURED_PCT": list(E.CHARGING_CURVE_MEASURED_PCT),
    },
    "charging_time_min": clock, "charge_soc_after_min": after, "cases": cases,
}
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "golden_team_engine.json")
with open(path, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
for c in cases[:5]:
    print(c["name"], [(r["row"]["Label"], r["row"]["Total Laps"], r["row"]["Pit Strategy"], r["row"]["Charge To"]) for r in c["rows"]])
