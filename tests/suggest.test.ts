// הצעות לעדכון: ולידציה ובניית ה-Pull Request עם המודל החדש
import { expect, it } from 'vitest'
import file from '../content/orna25/params.json'
import speed from '../content/orna25/speed-profile.json'
import { build, validate, type ParamsFile } from '../src/orna25/suggest'

const params = file as unknown as ParamsFile
const base = {
  name: 'בדיקה',
  explanation: 'בדיקה',
  team: 'מכנית',
  source: 'https://example.com/x',
  updateOfficial: true,
  criteria: { question: 'q', cost: '1', readyDate: 'd', meetsMilestone: 'כן', risk: 'נמוך', resources: 'r', safety: 'עומד', assumptions: 'a' },
}

it('שדה ריק מותר רק בפרמטר שיכול להיות ריק', () => {
  expect(validate({ ...base, values: { crr: null } }, params).input?.values).toEqual({ crr: null })
  expect(validate({ ...base, values: { lap_time_s: null } }, params).errors).toContain('ערכים מחוץ לטווח')
  expect(validate({ ...base, values: { max_stops: 9 } }, params).errors).toContain('ערכים מחוץ לטווח')
})

it('ההשפעה של פרמטר במודול מחושבת, והמתג לא נכנס לרשמי', () => {
  const { input } = validate({ ...base, values: { mod_physics: 1, crr: 0.003 } }, params)
  const pr = build(input!, params, speed, '2026-12-08', 'x')
  expect(pr.lapsBefore).toBe(253)
  expect(pr.lapsAfter).toBeGreaterThan(253)
  expect(pr.body).toMatch(/Crr.*0\.0045 \| 0\.003 \| \+\d+ \|/)
  const value = (id: string) => pr.params!.params.find((p) => p.id === id)
  expect(value('crr')).toMatchObject({ value: 0.003, base: 0.0045 })
  expect(value('mod_physics')!.value).toBe(0)
  expect(pr.updates).toHaveLength(1)
})
