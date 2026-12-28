// טוען את קבצי התוכן של אורנע 2.5 (content/orna25). אין כאן מספרים, רק טיפוסים ועזרים.
import paramsFile from '../../content/orna25/params.json'
import projectsFile from '../../content/orna25/projects.json'
import updatesFile from '../../content/orna25/updates.json'
import decisionsFile from '../../content/orna25/decisions.json'
import processMd from '../../content/orna25/decision-process.md?raw'
import speedProfileFile from '../../content/orna25/speed-profile.json'
import { createModel, energyAtPace, isOn, MODULES, toggleId, type Value, type Values } from './model.js'

export type Param = {
  id: string
  label: string
  /** null = ריק, לא בשימוש */
  value: Value
  display?: string
  unit: string
  min: number
  max: number
  step: number
  group: string
  /** core = מנוע הצוות, physics / avail / solar = מודולים, info = נתון רקע */
  module: string
  input: boolean
  /** קבוע: מוצג במחשבון, אבל לא ניתן לעריכה */
  locked?: boolean
  /** לא להציג את כל הרשימה בעמוד המספרים */
  hideSeries?: boolean
  /** השם של הקבוע בקוד של הצוות */
  code?: string
  kind?: string
  /** ערך הבסיס של מודול הפיזיקה. לא משתנה גם כשהערך הרשמי מתעדכן. */
  base?: number | null
  nullable?: boolean
  integer?: boolean
  tornado?: boolean
  /** התוויות של ערך שהוא רשימה (שעה, אחוז טעינה) */
  axis?: { start: number; step: number; unit: string; mod?: number }
  measuredPct?: [number, number]
  source: string
  status: string
  owner: string
  updated: string
  note: string
}

export type Criteria = {
  question: string
  cost: string
  readyDate: string
  meetsMilestone: string
  risk: string
  riskNote: string
  resources: string
  safety: string
  safetyRef: string
  assumptions: string
}

export type Change = { param: string; low: number | null; high: number | null }

export type Project = {
  id: string
  name: string
  team: string
  owner: string
  status: string
  decisionStatus: string
  description: string
  changes: Change[]
  confidence: string
  criteria: Criteria
}

export type Update = {
  date: string
  title: string
  param: string | null
  old: number | null
  new: number | null
  by: string
  source: string
  link: string
}

export type Decision = {
  date: string
  question: string
  alternatives: string
  decided: string
  reasons: string
  by: string
  actions: string
  project?: string
  update?: string
}

export type Scenario = {
  id: string
  name: string
  explanation: string
  created: string
  values: Values
  criteria: Criteria
  approved?: boolean
}

export const groups: { id: string; label: string }[] = paramsFile.groups
export const statuses: string[] = paramsFile.statuses
export const params = paramsFile.params as unknown as Param[]
export const presets = paramsFile.presets as unknown as { id: string; label: string; source: string; values: Values }[]
export const sanityChecks = paramsFile.sanityChecks as unknown as {
  id: string
  label: string
  values: Values
  compareTo: string
  note?: string
}[]
export type Profile = { id: string; label: string; lap_time_s: number; lap_energy_wh: number; source: string; status: string; note: string }
export const profiles = paramsFile.profiles as Profile[]
export const paceLaw = paramsFile.paceLaw
export const teamEngine = paramsFile.teamEngine as unknown as { repo: string; file: string; commit: string; note: string; constants: Values }
export const calibration = paramsFile.calibration
export const speedProfile = speedProfileFile
export const tornadoPct: number = paramsFile.tornadoPct
export const baseline = paramsFile.baseline as unknown as { label: string; note: string; values: Values }
export const teams: string[] = paramsFile.teams

export const decisionStatuses: { id: string; who: string; when: string }[] = projectsFile.decisionStatuses
export const projects = projectsFile.projects as Project[]
export const updates = [...(updatesFile.updates as Update[])].sort((a, b) => b.date.localeCompare(a.date))
export const decisions = [...(decisionsFile.decisions as Decision[])].sort((a, b) => b.date.localeCompare(a.date))
export { processMd }

const approvedFiles = import.meta.glob('../../content/orna25/scenarios/*.json', { eager: true, import: 'default' })
export const approvedScenarios: Scenario[] = Object.values(approvedFiles).map((s) => ({
  ...(s as Scenario),
  approved: true,
}))

export const paramById = Object.fromEntries(params.map((p) => [p.id, p])) as Record<string, Param>
export const inputParams = params.filter((p) => p.input)

export const officialValues: Values = Object.fromEntries(params.map((p) => [p.id, p.value]))

export const model = createModel(params, speedProfile, paceLaw)

// כל חישוב הוא חיפוש שלם, ולכן שומרים תוצאות שכבר חושבו
const cache = new Map<string, number>()
export function lapsOf(v: Values) {
  const key = JSON.stringify(v)
  let n = cache.get(key)
  if (n === undefined) {
    if (cache.size > 300) cache.clear()
    n = model.lapsOf(v)
    cache.set(key, n)
  }
  return n
}

/** האם קבועי המנוע זהים לקוד של הצוות */
export const sameConstants = (v: Values) =>
  Object.entries(teamEngine.constants).every(([id, x]) => JSON.stringify(v[id]) === JSON.stringify(x))

export const modulesOn = (v: Values) => MODULES.filter((m) => isOn(v, m))

export const pv = (id: string) => paramById[id]?.value as number

export const TBD = '[להשלים]'

export const emptyCriteria = (): Criteria => ({
  question: '',
  cost: '',
  readyDate: '',
  meetsMilestone: '',
  risk: '',
  riskNote: '',
  resources: '',
  safety: 'לא נבדק',
  safetyRef: '',
  assumptions: '',
})

const nf = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 })
const nfSmall = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 5 })
export const fmt = (n: number) => (Number.isFinite(n) ? (Math.abs(n) < 1 ? nfSmall : nf).format(n) : '—')
export const fmtInt = (n: number) => (Number.isFinite(n) ? nf.format(Math.round(n)) : '—')
export const signed = (n: number) => (n > 0 ? `+${fmtInt(n)}` : n < 0 ? `−${fmtInt(-n)}` : '0')

export const fmtDuration = (s: number) => {
  if (!Number.isFinite(s)) return '—'
  const m = Math.round(s / 60)
  const h = Math.floor(m / 60)
  return h ? `${h}:${String(m % 60).padStart(2, '0')} שע׳` : `${m} דק׳`
}

/** רק הערכים ששונים מהרשמיים. שינוי בתוך מודול כבוי לא משפיע, ולכן לא נספר. */
export function diffValues(v: Values): Values {
  const out: Values = {}
  for (const p of inputParams) {
    if ((MODULES as readonly string[]).includes(p.module) && p.id !== toggleId(p.module) && !isOn(v, p.module)) continue
    if (JSON.stringify(v[p.id]) !== JSON.stringify(p.value)) out[p.id] = v[p.id]
  }
  return out
}

export const withOfficial = (diff: Values): Values => ({ ...officialValues, ...diff })

/** שדות נעולים חוזרים לערך הרשמי, גם אם נשמר בדפדפן ערך אחר לפני הנעילה */
export const withLocked = (v: Values): Values => ({
  ...v,
  ...Object.fromEntries(params.filter((p) => p.locked).map((p) => [p.id, p.value])),
})

/** שינוי של שדה אחד. זמן הקפה אחר משנה גם את האנרגיה להקפה. */
export function setValue(v: Values, id: string, value: Value): Values {
  const next = { ...v, [id]: value }
  if (id === 'lap_time_s') {
    const { min, max } = paramById.lap_energy_wh
    next.lap_energy_wh = Math.min(max, Math.max(min, energyAtPace(paceLaw, v, value as number)))
  }
  return next
}

const legacy = paramsFile.legacyValues as unknown as Values

/** תרחיש שנשמר במחשבון הקודם: לוקחים רק את מה ששונה בו, ורק פרמטרים שעדיין קיימים */
export function fromLegacy(values: Values): Values {
  const diff: Values = {}
  for (const [id, x] of Object.entries(values)) {
    if (id in legacy && paramById[id]?.input && JSON.stringify(x) !== JSON.stringify(legacy[id])) diff[id] = x
  }
  return model.enableFor(withOfficial(diff), Object.keys(diff))
}
