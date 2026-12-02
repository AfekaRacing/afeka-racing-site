// קורא את content/orna25/decision-process.md לחלקים: פס הקריטריונים, שלבים, סקירה תקופתית ומקור.
import { processMd } from './data'

export type Process = {
  title: string
  intro: string
  bar: string
  steps: { title: string; text: string }[]
  periodic: string
  source?: { label: string; href: string }
}

export function parseProcess(md: string = processMd): Process {
  const lines = md.replace(/\r/g, '').split('\n')
  const out: Process = { title: '', intro: '', bar: '', steps: [], periodic: '' }
  let section = ''
  const add = (prev: string, line: string) => (prev ? `${prev} ${line}` : line)

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('### ')) {
      out.steps.push({ title: line.slice(4).replace(/^\d+\.\s*/, ''), text: '' })
      continue
    }
    if (line.startsWith('## ')) {
      section = line.slice(3)
      continue
    }
    if (line.startsWith('# ')) {
      out.title = line.slice(2)
      continue
    }
    const link = line.match(/^\[(.+)\]\((.*)\)$/)
    if (section === 'מקור' && link) {
      out.source = { label: link[1], href: link[2] }
    } else if (section === 'פס הקריטריונים') {
      out.bar = add(out.bar, line)
    } else if (section === 'שלבים' && out.steps.length) {
      const s = out.steps[out.steps.length - 1]
      s.text = add(s.text, line)
    } else if (section === 'סקירה תקופתית') {
      out.periodic = add(out.periodic, line)
    } else if (!section) {
      out.intro = add(out.intro, line)
    }
  }
  return out
}
