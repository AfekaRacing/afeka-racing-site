import { motion, useScroll, useSpring } from 'motion/react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClassResults } from '../components/ClassResults'
import { Photo, PhotoPlaceholder } from '../components/Photo'
import { RaceDebrief } from '../components/RaceDebrief'
import { Results } from '../components/Results'
import { Reveal } from '../components/Reveal'
import { StatGrid } from '../components/StatGrid'
import { TimelineSection } from '../components/TimelineSection'
import { WhatIf } from '../components/WhatIf'
import { chapters, intro, type Chapter } from '../data/belgium'
import { raceStats } from '../data/race'

function ChapterBlock({ c, index }: { c: Chapter; index: number }) {
  return (
    <section className={`chapter ${c.tone === 'hard' ? 'chapter--hard' : ''}`} id={c.id} aria-labelledby={`${c.id}-title`}>
      <div className="chapter__grid">
      <div className="chapter__media">
        {c.images.length === 0 ? (
          <PhotoPlaceholder className="chapter__img" label={`תמונה: ${c.title}`} />
        ) : (
          c.images.map((img, i) => (
            <Reveal key={img.src} delay={i * 0.1}>
              <Photo className="chapter__img" src={img.src} alt={img.alt} sizes="(min-width: 900px) 55vw, 100vw" />
            </Reveal>
          ))
        )}
      </div>
      <div className="chapter__text">
        <Reveal>
          <span className="chapter__index ltr">{String(index + 1).padStart(2, '0')}</span>
          <span className="chapter__date ltr">{c.date}</span>
          <h2 id={`${c.id}-title`}>{c.title}</h2>
          <p className="lead">{c.text}</p>
          {c.todo && (
            <p>
              <span className="todo">[להשלים: {c.todo}]</span>
            </p>
          )}
          {c.quote !== undefined && (
            <blockquote className="quote">
              {c.quote || <span className="todo">[להשלים: ציטוט מחבר צוות]</span>}
            </blockquote>
          )}
        </Reveal>
      </div>
      </div>
      {c.stats && (
        <div className="chapter__stats" aria-label="המספרים של המרוץ">
          <span className="eyebrow">24 שעות במספרים</span>
          <StatGrid stats={raceStats} />
          <Results />
        </div>
      )}
    </section>
  )
}

export default function Belgium() {
  const ref = useRef<HTMLDivElement>(null)
  // התקלות שהורדו ב"מה אם", מסומנות גם על ציר הזמן
  const [off, setOff] = useState<ReadonlySet<number>>(new Set())
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30 })
  const hardIndex = chapters.findIndex((c) => c.id === 'hard')

  return (
    <>
      <TimelineSection off={off} />

      <section className="section section--dark belgium-header" id="story">
        <div className="container">
          <span className="eyebrow">{intro.eyebrow}</span>
          <h2 className="section-title">{intro.title}</h2>
          <p className="lead">{intro.lead}</p>
          <ol className="belgium-toc">
            {chapters.map((c) => (
              <li key={c.id}>
                <a href={`#${c.id}`}>
                  <span className="ltr">{c.date}</span> {c.title}
                </a>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="story" ref={ref}>
        <motion.div className="story__progress" style={{ scaleY: progress }} aria-hidden />
        <div className="container">
          {chapters.slice(0, hardIndex + 1).map((c, i) => (
            <ChapterBlock key={c.id} c={c} index={i} />
          ))}
        </div>

        <RaceDebrief />
        <WhatIf off={off} onChange={setOff} />

        <div className="container">
          {chapters.slice(hardIndex + 1).map((c, i) => (
            <ChapterBlock key={c.id} c={c} index={hardIndex + 1 + i} />
          ))}
        </div>

        <ClassResults />
      </div>

      <section className="section section--dark next-band">
        <div className="container">
          <Reveal>
            <span className="eyebrow">הפרק הבא</span>
            <h2 className="section-title">אורנע 2.5: יעד 300 הקפות</h2>
            <p className="lead">רוצים להיות בצוות שייסע לבלגיה בפעם הבאה?</p>
            <Link to="/join" className="btn btn--primary">
              הצטרפו אלינו
            </Link>
          </Reveal>
        </div>
      </section>
    </>
  )
}
