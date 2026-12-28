import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { orna25Page as t } from '../data/orna25'
import {
  approvedScenarios,
  baseline,
  decisions,
  decisionStatuses,
  diffValues,
  emptyCriteria,
  fmt,
  fmtInt,
  inputParams,
  lapsOf,
  model,
  officialValues,
  paramById,
  params,
  projects,
  setValue,
  speedProfile,
  TBD,
  teams,
  updates,
  withOfficial,
  type Criteria,
  type Project,
  type Scenario,
} from './data'
import { ExcelButton } from './ExcelButton'
import { isOn, MODULES, toggleId, type Values } from './model.js'
import type { Process } from './process'
import { decodeShare, encodeShare, storageWorks, useOrna25 } from './store'
import { build, validate, type ParamsFile } from './suggest.js'
import { CriteriaCard, Delta, Num, ParamField, ParamValue, safetyOk, sanitizeValues, StatusBadge, Tbd } from './ui'

const officialLaps = () => lapsOf(officialValues)
/** משנה ערכים ביחס לרשמי, ומדליק את המודול שלהם אם צריך */
const withChange = (diff: Values) => model.enableFor(withOfficial(diff), Object.keys(diff))
const editable = (v: Values) =>
  inputParams.filter((p) => !p.locked).filter((p) => !(MODULES as readonly string[]).includes(p.module) || p.id === toggleId(p.module) || isOn(v, p.module))

/** טווח ההשפעה של פרויקט: הקפות בקצה הנמוך ובקצה הגבוה של הטווח הצפוי */
function projectImpact(p: Project) {
  if (!p.changes.length || p.changes.some((c) => c.low === null || c.high === null)) return null
  const base = officialLaps()
  const at = (end: 'low' | 'high') => lapsOf(withChange(Object.fromEntries(p.changes.map((c) => [c.param, c[end] as number])))) - base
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
              ? lapsOf(withChange({ [prm.id]: x.new })) - lapsOf(withChange({ [prm.id]: x.old }))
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
  const canEdit = !s.approved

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
        {canEdit ? (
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
      {canEdit ? (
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
      {canEdit && (
        <details className="o25-scn__edit">
          <summary>{sc.editValues}</summary>
          <div className="o25-fields">
            {editable(s.values).map((p) => (
              <ParamField
                key={p.id}
                p={p}
                value={s.values[p.id]}
                onChange={(v) => updateScenario(s.id, { values: setValue(s.values, p.id, v) })}
              />
            ))}
          </div>
        </details>
      )}
      <CriteriaCard
        criteria={s.criteria}
        laps={<Delta n={delta} />}
        onChange={canEdit ? (criteria) => updateScenario(s.id, { criteria }) : undefined}
      />
      <div className="o25-scn__actions">
        {canEdit && (
          <button type="button" className="btn btn--dark" onClick={() => setSuggest((x) => !x)} aria-expanded={suggest}>
            {sc.suggest}
          </button>
        )}
        <ExcelButton values={s.values} name={s.name} disabled={!lapsOf(s.values)} />
        {canEdit && (
          <>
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
          </>
        )}
      </div>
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
    if (!d) return null
    const diff = sanitizeValues(d.values)
    // קישור מהמחשבון הקודם לא כולל מתגים, ולכן מדליקים את המודול של מה ששונה בו
    return { ...d, values: withChange(diff) }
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

      <CompareTable always />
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
type Item = { key: string; name: string; laps: React.ReactNode; criteria?: Criteria; fixed?: boolean }

function CompareTable({ always = false }: { always?: boolean }) {
  const c = t.compare
  const cr = t.criteria
  const { compare, scenarios, clearCompare, recommendation, setRecommendation } = useOrna25()
  if (!compare.length && !always) return null

  const base = officialLaps()
  const baseLaps = lapsOf(withOfficial(baseline.values))
  // שתי עמודות קבועות: הרשמי ונקודת ההתחלה, כדי שתמיד יהיה מול מה להשוות
  const fixed: Item[] = [
    { key: 'official', name: c.official, laps: <><Num>{fmtInt(base)}</Num> ({c.reference})</>, fixed: true },
    { key: 'baseline', name: baseline.label, laps: <><Num>{fmtInt(baseLaps)}</Num> · <Delta n={baseLaps - base} /></>, fixed: true },
  ]
  const picked: Item[] = compare
    .map((key): Item | null => {
      const [kind, id] = [key.slice(0, 1), key.slice(2)]
      if (kind === 'p') {
        const p = projects.find((x) => x.id === id)
        return p ? { key, name: p.name, laps: <ImpactText p={p} />, criteria: p.criteria } : null
      }
      const s = kind === 'a' ? approvedScenarios.find((x) => x.id === id) : scenarios.find((x) => x.id === id)
      if (!s) return null
      const v = kind === 'a' ? withOfficial(s.values) : s.values
      return {
        key,
        name: s.name || t.scenarios.defaultName,
        laps: <><Num>{fmtInt(lapsOf(v))}</Num> · <Delta n={lapsOf(v) - base} /></>,
        criteria: s.criteria,
      }
    })
    .filter((x): x is Item => !!x)
  const items = [...fixed, ...picked]
  const crit = (get: (c: Criteria) => React.ReactNode) => (i: Item) => (i.criteria ? get(i.criteria) : '—')

  const rows: [string, (i: Item) => React.ReactNode][] = [
    [cr.laps, (i) => i.laps],
    [cr.cost, crit((x) => <Tbd text={x.cost} />)],
    [cr.readyDate, crit((x) => <Tbd text={x.readyDate} />)],
    [cr.milestone, crit((x) => <Tbd text={x.meetsMilestone} />)],
    [cr.risk, crit((x) => <Tbd text={x.risk} />)],
    [cr.resources, crit((x) => <Tbd text={x.resources} />)],
    [cr.safety, crit((x) => <span className={safetyOk(x) ? '' : 'o25-bad'}>{x.safety}</span>)],
    [cr.assumptions, crit((x) => <Tbd text={x.assumptions} />)],
  ]

  return (
    <div className="o25-card o25-compare">
      <div className="o25-card__head">
        <h2>{c.title}</h2>
        {compare.length > 0 && (
          <button type="button" className="o25-link" onClick={clearCompare}>
            {c.clear}
          </button>
        )}
      </div>
      <p className="o25-muted">
        {c.lead} {c.max} {c.fixedNote}
      </p>
      <div className="o25-table-wrap">
        <table className="o25-table">
          <thead>
            <tr>
              <th scope="col">{cr.criterion}</th>
              {items.map((i) => (
                <th key={i.key} scope="col" className={i.fixed ? 'o25-fixed' : ''}>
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
                  <td key={i.key} className={i.fixed ? 'o25-fixed' : ''}>
                    {get(i)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="o25-muted">{baseline.note}</p>
      {picked.length > 0 && (
        <label className="o25-label">
          {c.recommendation}
          <textarea rows={3} value={recommendation} onChange={(e) => setRecommendation(e.target.value)} />
        </label>
      )}
    </div>
  )
}

/* ===== הצעה לעדכון ===== */
type SendState = { kind: 'idle' | 'sending' } | { kind: 'done'; url: string } | { kind: 'error'; message: string }

function SuggestForm({ s, onClose }: { s: Scenario; onClose: () => void }) {
  const f = t.suggest
  const [who, setWho] = useState({ team: '', source: '', updateOfficial: false, website: '' })
  const [send, setSend] = useState<SendState>({ kind: 'idle' })
  const [copied, setCopied] = useState(false)

  const payload = {
    name: s.name,
    explanation: s.explanation,
    team: who.team,
    source: who.source,
    updateOfficial: who.updateOfficial,
    values: diffValues(s.values),
    criteria: s.criteria ?? emptyCriteria(),
  }
  const file = { params, teams } as unknown as ParamsFile
  const { errors, input } = validate(payload, file)
  const preview = input ? build(input, file, speedProfile, new Date().toISOString().slice(0, 10), 'preview') : null

  const submit = async () => {
    setSend({ kind: 'sending' })
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}api/suggest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, website: who.website }),
      })
      const data = await r.json().catch(() => ({}))
      if (r.ok && data.url) setSend({ kind: 'done', url: data.url })
      else setSend({ kind: 'error', message: [data.error, ...(data.fields ?? [])].filter(Boolean).join(' ') || f.failed })
    } catch {
      setSend({ kind: 'error', message: f.failed })
    }
  }

  const copy = async () => {
    if (!preview) return
    const text = `## ${preview.title}\n\n${preview.body}`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt(f.copy, text)
    }
  }

  if (send.kind === 'done') {
    return (
      <div className="o25-suggest o25-suggest--done" role="status">
        <h4>{f.sentTitle}</h4>
        <p>{f.sentText}</p>
        <a className="btn btn--outline" href={send.url} target="_blank" rel="noopener noreferrer">
          {f.sentLink}
        </a>
        <button type="button" className="o25-link" onClick={onClose}>
          {f.close}
        </button>
      </div>
    )
  }

  return (
    <div className="o25-suggest">
      <h4>{f.title}</h4>
      <p className="o25-muted">{f.lead}</p>
      <div className="o25-form">
        <label className="o25-label">
          {f.team}
          <select value={who.team} onChange={(e) => setWho({ ...who, team: e.target.value })}>
            <option value="">—</option>
            {teams.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label className="o25-label">
          {f.source}
          <input
            type="url"
            dir="ltr"
            placeholder="https://"
            value={who.source}
            onChange={(e) => setWho({ ...who, source: e.target.value })}
          />
        </label>
        <label className="o25-check">
          <input type="checkbox" checked={who.updateOfficial} onChange={(e) => setWho({ ...who, updateOfficial: e.target.checked })} />
          {f.updateOfficial}
        </label>
        {/* מלכודת לרובוטים: מוסתר מאנשים */}
        <input
          className="o25-hp"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          value={who.website}
          onChange={(e) => setWho({ ...who, website: e.target.value })}
        />
      </div>
      <p className="o25-muted">{f.privacy}</p>
      {errors.length > 0 ? (
        <p className="o25-warn">
          {f.missing} {errors.join(' · ')}
        </p>
      ) : (
        preview && (
          <details>
            <summary>{f.preview}</summary>
            <pre className="o25-pre" dir="rtl">
              {`${preview.title}\n\n${preview.body}`}
            </pre>
          </details>
        )
      )}
      {send.kind === 'error' && (
        <p className="o25-warn" role="alert">
          {send.message}
        </p>
      )}
      <div className="o25-scn__actions">
        <button type="button" className="btn btn--dark" disabled={!input || send.kind === 'sending'} onClick={submit}>
          {send.kind === 'sending' ? f.sending : f.send}
        </button>
        {preview && (
          <button type="button" className="btn btn--outline" onClick={copy}>
            {copied ? f.copied : f.copy}
          </button>
        )}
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
