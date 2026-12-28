import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { diffValues, emptyCriteria, fromLegacy, officialValues, setValue, withLocked, withOfficial, type Scenario } from './data'
import type { Value, Values } from './model.js'

// שמירה בדפדפן: עלולה להיכשל (גלישה פרטית, חסימה), ולכן הכול בתוך try/catch
const KEY = { calc: 'orna25-calc-v3', scenarios: 'orna25-scenarios-v3', compare: 'orna25-compare', rec: 'orna25-rec' }

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

/** תרחישים מהגרסה הקודמת של המחשבון עוברים המרה פעם אחת. המקור נשאר שמור. */
function loadScenarios(): Scenario[] {
  const saved = load<Scenario[] | null>(KEY.scenarios, null)
  const list = saved ?? load<Scenario[]>('orna25-scenarios', []).map((s) => ({ ...s, values: fromLegacy(s.values) }))
  return list.map((s) => ({ ...s, values: withLocked(withOfficial(s.values)) }))
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function storageWorks() {
  try {
    localStorage.setItem('orna25-test', '1')
    localStorage.removeItem('orna25-test')
    return true
  } catch {
    return false
  }
}

type Store = {
  calc: Values
  setCalc: (v: Values) => void
  setCalcValue: (id: string, value: Value) => void
  scenarios: Scenario[]
  addScenario: (s: Partial<Scenario> & { values: Values }) => Scenario
  updateScenario: (id: string, patch: Partial<Scenario>) => void
  removeScenario: (id: string) => void
  compare: string[]
  toggleCompare: (key: string) => void
  clearCompare: () => void
  recommendation: string
  setRecommendation: (t: string) => void
}

const Ctx = createContext<Store | null>(null)

export function Orna25Provider({ children }: { children: ReactNode }) {
  const [calc, setCalcState] = useState<Values>(() => withLocked(withOfficial(load<Values>(KEY.calc, {}))))
  const [scenarios, setScenarios] = useState<Scenario[]>(loadScenarios)
  const [compare, setCompare] = useState<string[]>(() => load<string[]>(KEY.compare, []))
  const [recommendation, setRecommendation] = useState(() => load<string>(KEY.rec, ''))

  useEffect(() => void save(KEY.calc, diffValues(calc)), [calc])
  useEffect(() => void save(KEY.scenarios, scenarios), [scenarios])
  useEffect(() => void save(KEY.compare, compare), [compare])
  useEffect(() => void save(KEY.rec, recommendation), [recommendation])

  const setCalcValue = useCallback((id: string, value: Value) => {
    setCalcState((c) => setValue(c, id, value))
  }, [])

  const addScenario = useCallback((s: Partial<Scenario> & { values: Values }) => {
    const scenario: Scenario = {
      id: `s${Date.now().toString(36)}`,
      name: s.name ?? '',
      explanation: s.explanation ?? '',
      created: new Date().toISOString().slice(0, 10),
      criteria: s.criteria ?? emptyCriteria(),
      values: { ...officialValues, ...s.values },
    }
    setScenarios((list) => [scenario, ...list])
    return scenario
  }, [])

  const updateScenario = useCallback((id: string, patch: Partial<Scenario>) => {
    setScenarios((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }, [])

  const removeScenario = useCallback((id: string) => {
    setScenarios((list) => list.filter((s) => s.id !== id))
    setCompare((c) => c.filter((k) => k !== `s:${id}`))
  }, [])

  const toggleCompare = useCallback((key: string) => {
    setCompare((c) => (c.includes(key) ? c.filter((k) => k !== key) : c.length >= 3 ? c : [...c, key]))
  }, [])

  const value = useMemo<Store>(
    () => ({
      calc,
      setCalc: setCalcState,
      setCalcValue,
      scenarios,
      addScenario,
      updateScenario,
      removeScenario,
      compare,
      toggleCompare,
      clearCompare: () => setCompare([]),
      recommendation,
      setRecommendation,
    }),
    [calc, setCalcValue, scenarios, addScenario, updateScenario, removeScenario, compare, toggleCompare, recommendation],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useOrna25() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useOrna25 outside provider')
  return s
}

// קישור שיתוף: הערכים שהשתנו מקודדים ב-URL (base64url של JSON)
export function encodeShare(s: Pick<Scenario, 'name' | 'explanation' | 'values' | 'criteria'>) {
  const bytes = new TextEncoder().encode(JSON.stringify(s))
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeShare(code: string): Pick<Scenario, 'name' | 'explanation' | 'values' | 'criteria'> | null {
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    const data = JSON.parse(new TextDecoder().decode(bytes))
    if (!data || typeof data !== 'object' || typeof data.values !== 'object') return null
    return {
      name: String(data.name ?? ''),
      explanation: String(data.explanation ?? ''),
      values: data.values,
      criteria: { ...emptyCriteria(), ...(data.criteria ?? {}) },
    }
  } catch {
    return null
  }
}
