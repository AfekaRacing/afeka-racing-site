import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { batteryB, bestLap, moments, stints, stops, timelinePage, type Stop } from '../data/timeline'
import { battery, clock, duration, END, laps, layOut, range, START, type Mark, type Placed } from './timelineMath'

const t = timelinePage.chart
/** מקום לשמות השורות משמאל לציר */
const NAMES = 64
/** מקום לקו של סוף המרוץ, כדי שלא ייפתח פס גלילה בגללו */
const EDGE = 4
const MIN_WIDTH = 1240 - NAMES - EDGE
const pct = (h: number) => ((h - START) / (END - START)) * 100
const box = (from: number, to: number): CSSProperties => ({ left: `${pct(from)}%`, width: `${pct(Math.min(to, END)) - pct(from)}%` })
const hasMore = (el: HTMLElement) => el.scrollWidth - el.clientWidth - el.scrollLeft > 8
const isShort = (s: Stop) => s.to - s.from < 0.2

function Labels({ items, height, up }: { items: Placed[]; height: number; up?: boolean }) {
  return (
    <div className={`tl__labels${up ? '' : ' tl__labels--down'}`} style={{ height }}>
      {items.map((m) => (
        <div key={`${m.kind}${m.x}`}>
          <u style={up ? { left: m.x, top: m.top, bottom: 0 } : { left: m.x, bottom: height - m.top }} />
          <div
            className={`tl__label tl__label--${m.kind}${m.flip ? ' tl__label--flip' : ''}`}
            style={{ left: m.left, top: m.top, ...(m.flip ? { width: 'max-content', maxWidth: m.width } : { width: m.width }) }}
          >
            <b>
              <span className="ltr">{clock(m.at)}</span> {m.title}
            </b>
            <br />
            {m.text}
          </div>
        </div>
      ))}
    </div>
  )
}

// ציר הזמן של המרוץ. הזמן מתקדם משמאל לימין. הנתונים ב-src/data/timeline.ts
// off: שעות ההתחלה של תקלות שהורדו ב"מה אם"
export function RaceTimeline({ off }: { off: ReadonlySet<number> }) {
  const scroll = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(MIN_WIDTH)
  // יש עוד מרוץ מימין למה שרואים (בטלפון)
  const [more, setMore] = useState(false)
  const [hint, setHint] = useState<{ text: string; x: number; y: number } | null>(null)

  useLayoutEffect(() => {
    const el = scroll.current!
    const measure = () => {
      setWidth(Math.max(el.clientWidth - NAMES - EDGE, MIN_WIDTH))
      setMore(hasMore(el))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (!hint || !tip.current) return
    const { offsetWidth: w, offsetHeight: h } = tip.current
    tip.current.style.left = `${Math.max(8, Math.min(hint.x + 12, document.documentElement.clientWidth - w - 8))}px`
    tip.current.style.top = `${Math.max(8, hint.y - h - 12)}px`
  }, [hint])

  // במגע אין "יציאה" של העכבר: גלילה של העמוד סוגרת את הפרטים
  useEffect(() => {
    if (!hint) return
    const close = () => setHint(null)
    window.addEventListener('scroll', close, { passive: true })
    return () => window.removeEventListener('scroll', close)
  }, [hint])

  const show = (e: PointerEvent) => {
    const text = (e.target as Element).closest<HTMLElement>('[data-t]')?.dataset.t
    setHint(text ? { text, x: e.clientX, y: e.clientY } : null)
  }

  const { above, below, numbers } = useMemo(() => {
    const x = (h: number) => (pct(h) / 100) * width
    const mark = (s: Stop): Mark => ({ at: s.from, x: x(s.from), kind: s.kind, title: s.shortTitle ?? s.title, text: `${s.minutes} ${t.min}. ${s.short ?? s.detail}` })
    const step = width < 1500 ? 10 : 5
    const pad = (14 / width) * (END - START)
    return {
      above: layOut(stops.filter((s) => !isShort(s)).map(mark), 75, true),
      below: layOut([...stops.filter(isShort).map(mark), ...moments.map((m): Mark => ({ ...m, x: x(m.at), kind: 'moment' }))], 56, false),
      // מספר הקפה, כל כמה הקפות, ורק איפה שהוא לא נופל על עצירה
      numbers: laps.filter((l) => l.n % step === 0 && !stops.some((s) => s.from < l.mid + pad && s.to > l.mid - pad)),
    }
  }, [width])

  const px = (from: number, to: number) => ((to - from) / (END - START)) * width
  const hours = Array.from({ length: END - START + 1 }, (_, k) => k).filter((k) => width > 1500 || k % 2 === 0)

  return (
    <div className="tl__wrap">
      <div
        className="tl__scroll"
        ref={scroll}
        tabIndex={0}
        role="region"
        aria-label={t.label}
        onPointerMove={(e) => e.pointerType === 'mouse' && show(e)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHint(null)}
        onPointerUp={show}
        onScroll={(e) => {
          setHint(null)
          setMore(hasMore(e.currentTarget))
        }}
      >
        <div className="tl">
          <div className="tl__night" style={{ left: NAMES + px(START, 20), width: px(20, 31), top: above.height - 26 }}>
            <b>{t.night}</b>
          </div>
          <Labels {...above} up />
          <div className="tl__track">
            <span className="tl__name">{t.laps}</span>
            {laps.map((l) => (
              <em key={l.n} data-t={`${t.lap} ${l.n}: ${duration(l.s)}, ${t.ended}${clock(l.to)}`} style={box(l.from, l.to)} />
            ))}
            {stops.map((s) => (
              <i
                key={s.from}
                className={`tl__k--${s.kind}${off.has(s.from) ? ' is-off' : ''}`}
                data-t={`${range(s.from, s.to)} ${s.title}. ${t.stood} ${s.minutes} ${t.min}`}
                style={box(s.from, s.to)}
              />
            ))}
            {numbers.map((l) => (
              <span key={l.n} className="tl__num" style={{ left: `${pct(l.mid)}%` }}>
                {l.n}
              </span>
            ))}
          </div>
          <div className="tl__drivers">
            <span className="tl__name">{t.driver}</span>
            {stints.map((v) => {
              // קטע צר מדי לשם: השם עומד משמאלו
              const fits = px(v.from, v.to) > v.driver.length * 7 + 4
              return (
                <Fragment key={v.from}>
                  <div data-t={`${range(v.from, v.to)}: ${v.driver}`} style={box(v.from, v.to)}>
                    {fits && v.driver}
                  </div>
                  {!fits && <s style={{ right: `${100 - pct(v.from)}%` }}>{v.driver}</s>}
                </Fragment>
              )
            })}
          </div>
          <div className="tl__pace">
            <span className="tl__name">
              4:00
              <br />
              {t.pace}
              <br />
              5:30
            </span>
            {laps
              .filter((l) => l.s <= 330)
              .map((l) => (
                <i
                  key={l.n}
                  className={l.n === bestLap ? 'is-best' : undefined}
                  data-t={`${t.lap} ${l.n}: ${duration(l.s)}`}
                  style={{ left: `${pct(l.mid)}%`, top: `${8 + ((l.s - 240) / 90) * 84}%` }}
                />
              ))}
          </div>
          <div className="tl__battery">
            <span className="tl__name">
              100%
              <br />
              {t.battery}
              <br />
              0%
            </span>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <path d={battery(batteryB).area} className="tl__area" />
              <path d={battery(batteryB).line} className="tl__line" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
          <div className="tl__axis">
            {hours.map((k) => (
              <span key={k} style={{ left: `${(k / (END - START)) * 100}%` }}>
                {clock(START + k)}
              </span>
            ))}
          </div>
          <Labels {...below} />
        </div>
      </div>
      {more && (
        <button
          type="button"
          className="tl__more"
          style={{ top: above.height }}
          aria-label={t.more}
          onClick={() => scroll.current?.scrollBy({ left: scroll.current.clientWidth * 0.8, behavior: 'smooth' })}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      )}
      {hint && (
        <div className="tl__tip" ref={tip} role="status">
          {hint.text}
        </div>
      )}
    </div>
  )
}
