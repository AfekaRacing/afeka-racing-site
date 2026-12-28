// הצעה לעדכון: בדיקה ובניית ה-Pull Request. משותף לטופס באתר ולפונקציית השרת (api/suggest.ts).
// אין כאן מספרים של הרכב: הכול מגיע מ-params.json שמועבר פנימה.
import { createModel, type ModelParam, type SpeedProfile, type Value, type Values } from './model.js'

export type ParamDef = ModelParam & {
  label: string
  unit: string
  min: number
  max: number
  input: boolean
  locked?: boolean
  nullable?: boolean
}

export type ParamsFile = {
  params: ParamDef[]
  teams: string[]
  [key: string]: unknown
}

export type SuggestCriteria = {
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

export type SuggestInput = {
  name: string
  explanation: string
  team: string
  source: string
  updateOfficial: boolean
  values: Values
  criteria: SuggestCriteria
}

export const LIMITS = { short: 120, long: 1500 }
export const RISKS = ['נמוך', 'בינוני', 'גבוה']
export const MILESTONE = ['', 'כן', 'לא']
export const SAFETY = ['עומד', 'לא עומד', 'לא נבדק']

const str = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '')

/** בודק הצעה שהגיעה מבחוץ. מחזיר רשימת שדות חסרים או ההצעה הנקייה. */
export function validate(raw: unknown, file: ParamsFile): { errors: string[]; input?: SuggestInput } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const c = (b.criteria && typeof b.criteria === 'object' ? b.criteria : {}) as Record<string, unknown>
  const errors: string[] = []

  const criteria: SuggestCriteria = {
    question: str(c.question, LIMITS.long),
    cost: str(c.cost, LIMITS.short),
    readyDate: str(c.readyDate, LIMITS.short),
    meetsMilestone: str(c.meetsMilestone, 10),
    risk: str(c.risk, 10),
    riskNote: str(c.riskNote, LIMITS.long),
    resources: str(c.resources, LIMITS.long),
    safety: str(c.safety, 20),
    safetyRef: str(c.safetyRef, LIMITS.short),
    assumptions: str(c.assumptions, LIMITS.long),
  }
  const input: SuggestInput = {
    name: str(b.name, LIMITS.short),
    explanation: str(b.explanation, LIMITS.long),
    team: str(b.team, 40),
    source: str(b.source, 500),
    updateOfficial: b.updateOfficial === true,
    values: {},
    criteria,
  }

  if (!input.name) errors.push('שם התרחיש')
  if (!input.explanation) errors.push('הסבר')
  if (!file.teams.includes(input.team)) errors.push('צוות')
  if (!/^https:\/\/\S+$/.test(input.source)) errors.push('מקור (קישור שמתחיל ב-https)')
  if (!criteria.question) errors.push('שאלת ההחלטה')
  if (!criteria.cost) errors.push('עלות')
  if (!criteria.readyDate) errors.push('תאריך מוכנות צפוי')
  if (!MILESTONE.includes(criteria.meetsMilestone)) errors.push('אבן דרך')
  if (!RISKS.includes(criteria.risk)) errors.push('סיכון פיתוח')
  if (!criteria.resources) errors.push('משאבים נדרשים')
  if (!SAFETY.includes(criteria.safety) || criteria.safety === 'לא נבדק') errors.push('בדיקת תנאי הסף')
  if (!criteria.assumptions) errors.push('הנחות ואי-ודאות')

  // רק פרמטרים מוכרים, בתוך min/max, ושונים מהרשמי
  const rawValues = (b.values && typeof b.values === 'object' ? b.values : {}) as Record<string, unknown>
  let bad = false
  let locked = false
  for (const p of file.params) {
    if (!p.input || !(p.id in rawValues)) continue
    const v = rawValues[p.id]
    const inRange = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= p.min && n <= p.max
    if (Array.isArray(p.value)) {
      if (!Array.isArray(v) || v.length !== p.value.length || !v.every(inRange)) bad = true
      else if (JSON.stringify(v) !== JSON.stringify(p.value)) input.values[p.id] = v as number[]
    } else if (v === null && p.nullable) {
      if (p.value !== null) input.values[p.id] = null
    } else if (!inRange(v)) bad = true
    else if (v !== p.value) input.values[p.id] = v as number
  }
  if (bad) errors.push('ערכים מחוץ לטווח')
  // ערך נעול משנים רק בקובץ עצמו
  for (const p of file.params) if (p.locked && p.id in input.values) locked = true
  if (locked) errors.push('ערכים שנעולים לעריכה')
  if (!Object.keys(input.values).length) errors.push('השינויים (לא שונה אף ערך מהרשמי)')

  return errors.length ? { errors } : { errors, input }
}

const fmt = (p: ParamDef, v: Value) => {
  if (v === null) return 'לא בשימוש'
  if (p.kind === 'toggle') return v ? 'דלוק' : 'כבוי'
  const one = (x: number) => x.toLocaleString('he-IL', { maximumFractionDigits: 5 })
  return Array.isArray(v) ? v.map(one).join(', ') : one(v)
}
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
const cell = (s: string) => (s || '—').replace(/\|/g, '/').replace(/\r?\n/g, ' ')

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'scenario'

/** בונה את ה-Pull Request: כותרת, תיאור, קובץ התרחיש, ואם ביקשו: params.json ו-updates.json חדשים */
export function build(input: SuggestInput, file: ParamsFile, profile: SpeedProfile, today: string, id: string) {
  const model = createModel(file.params, profile)
  const official: Values = Object.fromEntries(file.params.map((p) => [p.id, p.value]))
  const base = model.lapsOf(official)
  const after = model.lapsOf({ ...official, ...input.values })
  const byId = Object.fromEntries(file.params.map((p) => [p.id, p]))
  const c = input.criteria

  const changeRows = Object.keys(input.values).map((pid) => {
    const p = byId[pid]
    const one = model.lapsOf(model.enableFor({ ...official, [pid]: input.values[pid] }, [pid])) - model.lapsOf(model.enableFor(official, [pid]))
    return `| ${p.label}${p.unit ? ` (${p.unit})` : ''} | ${fmt(p, p.value)} | ${fmt(p, input.values[pid])} | ${signed(one)} |`
  })

  const body = [
    `**נשלח מהאתר** · צוות: ${cell(input.team)} · ${today}`,
    '',
    cell(input.explanation),
    '',
    `**מקור:** ${input.source}`,
    `**לעדכן גם את הערכים הרשמיים:** ${input.updateOfficial ? 'כן (השינוי כבר כלול ב-params.json וב-updates.json)' : 'לא (רק תרחיש)'}`,
    '',
    '### השינויים',
    '| פרמטר | רשמי | מוצע | השפעה על ההקפות |',
    '|---|---|---|---|',
    ...changeRows,
    `| **כל השינויים יחד** | ${base} הקפות | ${after} הקפות | **${signed(after - base)}** |`,
    '',
    '### קריטריונים',
    `**שאלת ההחלטה:** ${cell(c.question)}`,
    '',
    '| קריטריון | ערך | הערה |',
    '|---|---|---|',
    `| מספר הקפות | ${signed(after - base)} | מחושב אוטומטית מול הרשמי |`,
    `| עלות (₪) | ${cell(c.cost)} | |`,
    `| לוח זמנים | ${cell(c.readyDate)} | עומד באבן הדרך הקרובה: ${cell(c.meetsMilestone)} |`,
    `| סיכון פיתוח | ${cell(c.risk)} | ${cell(c.riskNote)} |`,
    `| משאבים נדרשים | ${cell(c.resources)} | |`,
    `| בטיחות ותקנון (תנאי סף) | ${cell(c.safety)} | סעיף בתקנון: ${cell(c.safetyRef)} |`,
    `| הנחות ואי-ודאות | ${cell(c.assumptions)} | |`,
    '',
    '---',
    'אישור = Merge. בלי Merge שום דבר באתר לא משתנה.',
  ].join('\n')

  const scenario = {
    id,
    name: input.name,
    explanation: input.explanation,
    created: today,
    team: input.team,
    source: input.source,
    values: input.values,
    criteria: c,
  }

  let params: ParamsFile | undefined
  let updates: unknown[] | undefined
  // המתגים של המודולים נשארים כבויים ברשמי: ברירת המחדל היא תמיד מנוע הצוות
  const ids = Object.keys(input.values).filter((pid) => byId[pid].kind !== 'toggle')
  if (input.updateOfficial && ids.length) {
    params = {
      ...file,
      params: file.params.map((p) =>
        ids.includes(p.id) ? { ...p, value: input.values[p.id], source: input.source, updated: today } : p,
      ),
    }
    updates = ids.map((pid) => ({
      date: today,
      title: `${input.name}: ${byId[pid].label}`,
      param: pid,
      old: Array.isArray(byId[pid].value) ? null : byId[pid].value,
      new: Array.isArray(input.values[pid]) ? null : input.values[pid],
      by: input.team,
      source: input.name,
      link: input.source,
    }))
  }

  return { title: `הצעה לעדכון: ${input.name}`, body, scenario, params, updates, lapsBefore: base, lapsAfter: after }
}
