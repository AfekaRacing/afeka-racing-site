import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { orna25Page as t } from '../data/orna25'
import {
  approvedScenarios,
  decisions,
  decisionStatuses,
  diffValues,
  emptyCriteria,
  fmt,
  fmtInt,
  inputParams,
  officialValues,
  paramById,
  projects,
  TBD,
  updates,
  withOfficial,
  type Criteria,
  type Project,
  type Scenario,
} from './data'
import { compute, type Values } from './model'
import type { Process } from './process'
import { decodeShare, encodeShare, storageWorks, useOrna25 } from './store'
import { CriteriaCard, Delta, Num, ParamField, ParamValue, safetyOk, sanitizeValues, StatusBadge, Tbd } from './ui'

const officialLaps = () => compute(officialValues).laps
const lapsOf = (v: Values) => compute(v).laps

/** טווח ההשפעה של פרויקט: הקפות בקצה הנמוך ובקצה הגבוה של הטווח הצפוי */
function projectImpact(p: Project) {
  if (!p.changes.length || p.changes.some((c) => c.low === null || c.high === null)) return null
  const base = officialLaps()
  const at = (end: 'low' | 'high') => lapsOf(withOfficial(Object.fromEntries(p.changes.map((c) => [c.param, c[end] as number])))) - base
  const a = at('low')
  const b = at('high')
  return { min: Math.min(a, b), max: Math.max(a, b) }
}

function ImpactText({ p }: { p: Project }) {
  const i = projectImpact(p)
  if (!i) return <span className="o25-tbd">{t.projects.impactMissing}</span>
  return i.min === i.max ? (
    <Delta n={i.min} />
  ) : (
    <>
      <Delta n={i.min} /> עד <Delta n={i.max} />
    </>
  )
}

function CompareToggle({ id }: { id: string }) {
  const { compare, toggleCompare } = useOrna25()
  const on = compare.includes(id)
  return (
    <label className="o25-check">
      <input type="checkbox" checked={on} disabled={!on && compare.length >= 3} onChange={() => toggleCompare(id)} />
      {t.projects.compare}
    </label>
  )
}

/* ===== פרויקטים ===== */
export function Projects() {
  const p = t.projects
  return (
    <div className="o25-stack">
      <p className="o25-muted">{p.lead}</p>
      {projects.map((pr) => {
        const ds = decisionStatuses.find((d) => d.id === pr.decisionStatus)
        return (
          <article key={pr.id} className="o25-card" id={pr.id}>
            <div className="o25-card__head">
              <h2>{pr.name}</h2>
              <CompareToggle id={`p:${pr.id}`} />
            </div>
            <p>{pr.description}</p>
            <dl className="o25-meta">
              <div>
                <dt>{p.team}</dt>
                <dd>{pr.team}</dd>
              </div>
              <div>
                <dt>{p.owner}</dt>
                <dd>
                  <Tbd text={pr.owner} />
                </dd>
              </div>
              <div>
                <dt>{p.status}</dt>
                <dd>
                  <StatusBadge status={pr.status} />
                </dd>
              </div>
              <div>
                <dt>{p.decision}</dt>
                <dd>
                  {pr.decisionStatus}
                  {ds && (
                    <span className="o25-muted">
                      {' '}
                      · {p.decider}: <Tbd text={ds.who} /> · {p.when}: <Tbd text={ds.when} />
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt>{p.confidence}</dt>
                <dd>
                  <Tbd text={pr.confidence} />
                </dd>
              </div>
              <div>
                <dt>{p.impact}</dt>
                <dd className="o25-impact">
                  <ImpactText p={pr} />
                </dd>
              </div>
            </dl>
            <h3>{p.changes}</h3>
            <ul className="o25-changes">
              {pr.changes.map((c) => {
                const prm = paramById[c.param]
                return (
                  <li key={c.param}>
                    <strong>{prm.label}</strong>: {t.calc.official} <ParamValue p={prm} /> · {p.range}:{' '}
                    {c.low === null || c.high === null ? (
                      <span className="o25-tbd">{TBD}</span>
                    ) : (
                      <>
                        <Num>
                          {fmt(c.low)}–{fmt(c.high)}
                        </Num>{' '}
                        {prm.unit}
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
            <CriteriaCard criteria={pr.criteria} laps={<ImpactText p={pr} />} />
          </article>
        )
      })}
      <CompareTable />
    </div>
  )
}

/* ===== עדכונים ===== */
export function Updates() {
  const u = t.updates
  if (!updates.length) return <p>{u.empty}</p>
  return (
    <div className="o25-stack">
      <p className="o25-muted">{u.lead}</p>
      <ol className="o25-log">
        {updates.map((x, i) => {
          const prm = x.param ? paramById[x.param] : undefined
          const impact =
            prm && x.old !== null && x.new !== null
              ? lapsOf(withOfficial({ [prm.id]: x.new })) - lapsOf(withOfficial({ [prm.id]: x.old }))
              : null
          return (
            <li key={i} className="o25-card o25-log__item">
              <span className="o25-log__date ltr">{x.date}</span>
              <h2>{x.title}</h2>
              <dl className="o25-meta">
                {prm && (
                  <div>
                    <dt>{u.param}</dt>
                    <dd>{prm.label}</dd>
                  </div>
                )}
                {prm && x.old !== null && x.new !== null && (
                  <div>
                    <dt>{u.change}</dt>
                    <dd>
                      <Num>{fmt(x.old)}</Num> ← <Num>{fmt(x.new)}</Num> {prm.unit}
                    </dd>
                  </div>
                )}
                {impact !== null && (
                  <div>
                    <dt>{u.impact}</dt>
                    <dd>
                      <Delta n={impact} />
                    </dd>
                  </div>
                )}
                <div>
                  <dt>{u.by}</dt>
                  <dd>
                    <Tbd text={x.by} />
                  </dd>
                </div>
                <div>
                  <dt>{u.source}</dt>
                  <dd>
                    {x.link ? (
                      <a href={x.link} target="_blank" rel="noopener noreferrer">
                        {x.source}
                      </a>
                    ) : (
                      x.source
                    )}
                  </dd>
                </div>
              </dl>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/* ===== תרחישים ===== */
function Changes({ values }: { values: Values }) {
  const d = diffValues(values)
  const ids = Object.keys(d)
  if (!ids.length) return <p className="o25-muted">{t.scenarios.noChanges}</p>
  return (
    <ul className="o25-changes">
      {ids.map((id) => {
        const p = paramById[id]
        return (
          <li key={id}>
            <strong>{p.label}</strong>: <ParamValue p={p} /> ← <ParamValue p={p} value={values[id]} />
          </li>
        )
      })}
    </ul>
  )
}

function ScenarioCard({ s }: { s: Scenario }) {
  const sc = t.scenarios
  const { updateScenario, removeScenario } = useOrna25()
  const [copied, setCopied] = useState(false)
  const [suggest, setSuggest] = useState(false)
  const delta = lapsOf(s.values) - officialLaps()
  const editable = !s.approved

  const share = async () => {
    const code = encodeShare({ name: s.name, explanation: s.explanation, values: diffValues(s.values), criteria: s.criteria })
    const url = `${location.origin}${import.meta.env.BASE_URL}orna-2-5/scenarios?s=${code}`
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      window.prompt(sc.share, url)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  return (
    <article className="o25-card o25-scn">
      <div className="o25-card__head">
        {editable ? (
          <input
            className="o25-scn__name"
            aria-label={sc.name}
            placeholder={sc.name}
            value={s.name}
            onChange={(e) => updateScenario(s.id, { name: e.target.value })}
          />
        ) : (
          <h3>{s.name}</h3>
        )}
        <CompareToggle id={`${s.approved ? 'a' : 's'}:${s.id}`} />
      </div>
      <p className="o25-scn__laps">
        <span className="ltr">{fmtInt(lapsOf(s.values))}</span> {t.calc.laps} · {t.calc.vsOfficial}: <Delta n={delta} />
      </p>
      {editable ? (
        <textarea
          aria-label={sc.explanation}
          placeholder={sc.explanation}
          rows={2}
          value={s.explanation}
          onChange={(e) => updateScenario(s.id, { explanation: e.target.value })}
        />
      ) : (
        s.explanation && <p>{s.explanation}</p>
      )}
      <h4>{sc.changes}</h4>
      <Changes values={s.values} />
      {editable && (
        <details className="o25-scn__edit">
          <summary>{sc.editValues}</summary>
          <div className="o25-fields">
            {inputParams.map((p) => (
              <ParamField
                key={p.id}
                p={p}
                value={s.values[p.id]}
                onChange={(v) => updateScenario(s.id, { values: { ...s.values, [p.id]: v } })}
              />
            ))}
          </div>
        </details>
      )}
      <CriteriaCard
        criteria={s.criteria}
        laps={<Delta n={delta} />}
        onChange={editable ? (criteria) => updateScenario(s.id, { criteria }) : undefined}
      />
      {editable && (
        <div className="o25-scn__actions">
          <button type="button" className="btn btn--dark" onClick={() => setSuggest((x) => !x)} aria-expanded={suggest}>
            {sc.suggest}
          </button>
          <button type="button" className="btn btn--outline" onClick={share}>
            {copied ? sc.copied : sc.share}
          </button>
          <button
            type="button"
            className="o25-link o25-link--danger"
            onClick={() => window.confirm(sc.removeConfirm) && removeScenario(s.id)}
          >
            {sc.remove}
          </button>
        </div>
      )}
      {suggest && <SuggestForm s={s} onClose={() => setSuggest(false)} />}
    </article>
  )
}

export function Scenarios() {
  const sc = t.scenarios
  const { scenarios, addScenario, calc } = useOrna25()
  const [search, setSearch] = useSearchParams()
  const shared = useMemo(() => {
    const code = search.get('s')
    const d = code ? decodeShare(code) : null
    return d ? { ...d, values: withOfficial(sanitizeValues(d.values)) } : null
  }, [search])
  const storage = useMemo(storageWorks, [])
  const dropShared = () => {
    search.delete('s')
    setSearch(search, { replace: true })
  }

  return (
    <div className="o25-stack">
      <p className="o25-muted">{sc.lead}</p>
      {!storage && <p className="o25-warn">{sc.storageOff}</p>}

      {shared && (
        <div className="o25-card o25-shared">
          <h2>{sc.shared}</h2>
          <ScenarioPreview s={{ ...shared, id: 'shared', created: '', approved: true }} />
          <div className="o25-scn__actions">
            <button
              type="button"
              className="btn btn--dark"
              onClick={() => {
                addScenario(shared)
                dropShared()
              }}
            >
              {sc.saveShared}
            </button>
            <button type="button" className="o25-link" onClick={dropShared}>
              {t.suggest.close}
            </button>
          </div>
        </div>
      )}

      <div className="o25-scn__new">
        <button type="button" className="btn btn--dark" onClick={() => addScenario({ name: sc.defaultName, values: officialValues })}>
          {sc.newFromOfficial}
        </button>
        <button type="button" className="btn btn--outline" onClick={() => addScenario({ name: sc.defaultName, values: calc })}>
          {sc.newFromCalc}
        </button>
      </div>

      <h2>{sc.mine}</h2>
      {scenarios.length ? scenarios.map((s) => <ScenarioCard key={s.id} s={s} />) : <p>{sc.none}</p>}

      {approvedScenarios.length > 0 && (
        <>
          <h2>{sc.approved}</h2>
          {approvedScenarios.map((s) => (
            <ScenarioCard key={s.id} s={{ ...s, values: withOfficial(s.values) }} />
          ))}
        </>
      )}

      <CompareTable />
    </div>
  )
}

function ScenarioPreview({ s }: { s: Scenario }) {
  return (
    <>
      <h3>{s.name}</h3>
      {s.explanation && <p>{s.explanation}</p>}
      <p className="o25-scn__laps">
        <span className="ltr">{fmtInt(lapsOf(s.values))}</span> {t.calc.laps} · {t.calc.vsOfficial}:{' '}
        <Delta n={lapsOf(s.values) - officialLaps()} />
      </p>
      <Changes values={s.values} />
    </>
  )
}

/* ===== השוואה ===== */
type Item = { key: string; name: string; laps: React.ReactNode; criteria: Criteria }

function CompareTable() {
  const c = t.compare
  const cr = t.criteria
  const { compare, scenarios, clearCompare, recommendation, setRecommendation } = useOrna25()
  if (!compare.length) return null

  const base = officialLaps()
  const items: Item[] = compare
    .map((key): Item | null => {
      const [kind, id] = [key.slice(0, 1), key.slice(2)]
      if (kind === 'p') {
        const p = projects.find((x) => x.id === id)
        return p ? { key, name: p.name, laps: <ImpactText p={p} />, criteria: p.criteria } : null
      }
      const s = kind === 'a' ? approvedScenarios.find((x) => x.id === id) : scenarios.find((x) => x.id === id)
      if (!s) return null
      const v = kind === 'a' ? withOfficial(s.values) : s.values
      return { key, name: s.name || t.scenarios.defaultName, laps: <Delta n={lapsOf(v) - base} />, criteria: s.criteria }
    })
    .filter((x): x is Item => !!x)

  const rows: [string, (i: Item) => React.ReactNode][] = [
    [cr.laps, (i) => i.laps],
    [cr.cost, (i) => <Tbd text={i.criteria.cost} />],
    [cr.readyDate, (i) => <Tbd text={i.criteria.readyDate} />],
    [cr.milestone, (i) => <Tbd text={i.criteria.meetsMilestone} />],
    [cr.risk, (i) => <Tbd text={i.criteria.risk} />],
    [cr.resources, (i) => <Tbd text={i.criteria.resources} />],
    [cr.safety, (i) => <span className={safetyOk(i.criteria) ? '' : 'o25-bad'}>{i.criteria.safety}</span>],
    [cr.assumptions, (i) => <Tbd text={i.criteria.assumptions} />],
  ]

  return (
    <div className="o25-card o25-compare">
      <div className="o25-card__head">
        <h2>{c.title}</h2>
        <button type="button" className="o25-link" onClick={clearCompare}>
          {c.clear}
        </button>
      </div>
      <p className="o25-muted">
        {c.lead} {c.max}
      </p>
      <div className="o25-table-wrap">
        <table className="o25-table">
          <thead>
            <tr>
              <th scope="col">{cr.criterion}</th>
              {items.map((i) => (
                <th key={i.key} scope="col">
                  {i.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, get]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {items.map((i) => (
                  <td key={i.key}>{get(i)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="o25-label">
        {c.recommendation}
        <textarea rows={3} value={recommendation} onChange={(e) => setRecommendation(e.target.value)} />
      </label>
    </div>
  )
}

/* ===== הצעה לעדכון ===== */
function SuggestForm({ s, onClose }: { s: Scenario; onClose: () => void }) {
  const f = t.suggest
  const cr = t.criteria
  const [who, setWho] = useState({ name: '', email: '', source: '', updateOfficial: false })
  const [copied, setCopied] = useState(false)
  const c = s.criteria ?? emptyCriteria()
  const base = officialLaps()
  const delta = lapsOf(s.values) - base
  const diff = diffValues(s.values)

  const missing = [
    !who.name.trim() && f.name,
    !/^[^@\s]+@([a-z0-9-]+\.)*afeka\.ac\.il$/i.test(who.email.trim()) && f.email,
    !s.name.trim() && t.scenarios.name,
    !s.explanation.trim() && t.scenarios.explanation,
    !who.source.trim() && f.source,
    !Object.keys(diff).length && f.changes,
    !c.question.trim() && cr.question,
    !c.cost.trim() && cr.cost,
    !c.readyDate.trim() && cr.readyDate,
    !c.risk && cr.risk,
    !c.resources.trim() && cr.resources,
    c.safety === 'לא נבדק' && cr.safety,
    !c.assumptions.trim() && cr.assumptions,
  ].filter(Boolean) as string[]

  const val = (v: Values[string]) => (Array.isArray(v) ? `סה״כ ${fmt(v.reduce((a, b) => a + b, 0))}` : fmt(v))
  const text = [
    `## הצעה לעדכון: ${s.name}`,
    '',
    s.explanation,
    '',
    `**מקור:** ${who.source}`,
    `**לעדכן גם את הערכים הרשמיים:** ${who.updateOfficial ? 'כן' : 'לא'}`,
    '',
    '### השינויים',
    '| פרמטר | רשמי | מוצע | השפעה על ההקפות |',
    '|---|---|---|---|',
    ...Object.keys(diff).map((id) => {
      const p = paramById[id]
      const one = lapsOf(withOfficial({ [id]: diff[id] })) - base
      return `| ${p.label} (${p.unit}) | ${val(p.value)} | ${val(diff[id])} | ${one > 0 ? '+' : ''}${one} |`
    }),
    `| **כל השינויים יחד** | ${base} הקפות | ${lapsOf(s.values)} הקפות | ${delta > 0 ? '+' : ''}${delta} |`,
    '',
    '### קריטריונים',
    `**שאלת ההחלטה:** ${c.question}`,
    '',
    '| קריטריון | ערך | הערה |',
    '|---|---|---|',
    `| ${cr.laps} | ${delta > 0 ? '+' : ''}${delta} | ${cr.lapsNote} |`,
    `| ${cr.cost} | ${c.cost} | |`,
    `| ${cr.schedule} | ${c.readyDate} | ${cr.milestone} ${c.meetsMilestone} |`,
    `| ${cr.risk} | ${c.risk} | ${c.riskNote} |`,
    `| ${cr.resources} | ${c.resources} | |`,
    `| ${cr.safety} | ${c.safety} | ${cr.safetyRef}: ${c.safetyRef} |`,
    `| ${cr.assumptions} | ${c.assumptions} | |`,
  ].join('\n')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt(f.copy, text)
    }
  }

  return (
    <div className="o25-suggest">
      <h4>{f.title}</h4>
      <p className="o25-muted">{f.lead}</p>
      <div className="o25-form">
        <label className="o25-label">
          {f.name}
          <input type="text" autoComplete="name" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} />
        </label>
        <label className="o25-label">
          {f.email}
          <input
            type="email"
            dir="ltr"
            autoComplete="email"
            value={who.email}
            onChange={(e) => setWho({ ...who, email: e.target.value })}
          />
        </label>
        <label className="o25-label">
          {f.source}
          <input type="url" dir="ltr" value={who.source} onChange={(e) => setWho({ ...who, source: e.target.value })} />
        </label>
        <label className="o25-check">
          <input type="checkbox" checked={who.updateOfficial} onChange={(e) => setWho({ ...who, updateOfficial: e.target.checked })} />
          {f.updateOfficial}
        </label>
      </div>
      {missing.length > 0 ? (
        <p className="o25-warn">
          {f.missing} {missing.join(' · ')}
        </p>
      ) : (
        <>
          <p className="o25-muted">{f.pending}</p>
          <details>
            <summary>{f.preview}</summary>
            <pre className="o25-pre" dir="rtl">
              {text}
            </pre>
          </details>
        </>
      )}
      <div className="o25-scn__actions">
        <button type="button" className="btn btn--dark" disabled={missing.length > 0} onClick={copy}>
          {copied ? f.copied : f.copy}
        </button>
        <button type="button" className="o25-link" onClick={onClose}>
          {f.close}
        </button>
      </div>
    </div>
  )
}

/* ===== איך מחליטים ===== */
export function Decisions({ process }: { process: Process }) {
  const d = t.decisions
  return (
    <div className="o25-stack">
      <div className="o25-card">
        <h2>{process.title}</h2>
        {process.intro && <p className="o25-muted">{process.intro}</p>}
        <p className="o25-bar-inline">{process.bar}</p>
        <h3>{d.stepsTitle}</h3>
        <ol className="o25-path">
          {process.steps.map((s, i) => (
            <li key={s.title} className="o25-path__step">
              <span className="o25-path__num ltr">{i + 1}</span>
              <div>
                <h4>{s.title}</h4>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        {process.periodic && <p className="o25-periodic">{process.periodic}</p>}
        {process.source &&
          (process.source.href && process.source.href !== TBD ? (
            <a className="btn btn--outline" href={process.source.href} target="_blank" rel="noopener noreferrer">
              {process.source.label}
            </a>
          ) : (
            <p className="o25-muted">
              {process.source.label}: <span className="o25-tbd">{TBD}</span>
            </p>
          ))}
      </div>

      <div className="o25-card">
        <h2>{d.statusesTitle}</h2>
        <div className="o25-table-wrap">
          <table className="o25-table">
            <thead>
              <tr>
                <th scope="col">{d.status}</th>
                <th scope="col">{d.who}</th>
                <th scope="col">{d.when}</th>
              </tr>
            </thead>
            <tbody>
              {decisionStatuses.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{s.id}</th>
                  <td>
                    <Tbd text={s.who} />
                  </td>
                  <td>
                    <Tbd text={s.when} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="o25-card">
        <h2>{d.logTitle}</h2>
        {decisions.length ? (
          <div className="o25-table-wrap">
            <table className="o25-table">
              <thead>
                <tr>
                  {d.cols.map((col) => (
                    <th key={col} scope="col">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {decisions.map((x, i) => (
                  <tr key={i}>
                    <td className="ltr">{x.date}</td>
                    <td>{x.question}</td>
                    <td>{x.alternatives}</td>
                    <td>{x.decided}</td>
                    <td>{x.reasons}</td>
                    <td>{x.by}</td>
                    <td>{x.actions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{d.empty}</p>
        )}
      </div>
    </div>
  )
}
