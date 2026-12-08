// החישוב של המחשבון רץ כאן, כדי שהעמוד לא ייתקע בזמן החיפוש.
// התוצאה הראשית נשלחת מיד, והטורנדו אחריה. ערכים חדשים מבטלים חישוב ישן.
import { inputParams, model, profiles, tornadoPct } from './data'
import { isOn, MODULES, type Result, type Values } from './model.js'
import type { Row } from './engine.js'

export type TornadoRow = { id: string; down: number; up: number }
export type CalcMessage =
  | { id: number; kind: 'main'; result: Result; rows: Row[] }
  | { id: number; kind: 'tornado'; rows: TornadoRow[] }

export const tornadoParams = (v: Values) =>
  inputParams.filter(
    (p) =>
      p.kind !== 'toggle' &&
      p.tornado !== false &&
      (!(MODULES as readonly string[]).includes(p.module) || isOn(v, p.module)),
  )

const ctx = self as unknown as { onmessage: (e: MessageEvent) => void; postMessage: (m: CalcMessage) => void }
let latest = 0
const pause = () => new Promise((r) => setTimeout(r))

ctx.onmessage = async (e: MessageEvent<{ id: number; values: Values }>) => {
  const { id, values } = e.data
  latest = id
  await pause()
  if (id !== latest) return
  ctx.postMessage({ id, kind: 'main', result: model.compute(values, true), rows: model.table(values, profiles) })

  const rows: TornadoRow[] = []
  for (const p of tornadoParams(values)) {
    await pause()
    if (id !== latest) return
    rows.push(...model.tornado(values, [p], tornadoPct))
  }
  const size = (r: TornadoRow) => Math.max(Math.abs(r.down), Math.abs(r.up))
  ctx.postMessage({ id, kind: 'tornado', rows: rows.sort((a, b) => size(b) - size(a)) })
}
