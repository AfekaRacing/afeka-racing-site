import { MotionConfig } from 'motion/react'
import { lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import Home from './pages/Home'
import { NotFound } from './pages/stubs'

const About = lazy(() => import('./pages/About'))
const Projects = lazy(() => import('./pages/Projects'))
const Belgium = lazy(() => import('./pages/Belgium'))
const Orna = lazy(() => import('./pages/Orna'))
const Join = lazy(() => import('./pages/Join'))
const Gallery = lazy(() => import('./pages/Gallery'))
const Tasks = lazy(() => import('./pages/Tasks'))
const Docs = lazy(() => import('./pages/Docs'))
const CarLog = lazy(() => import('./pages/CarLog'))
const Guide = lazy(() => import('./pages/Guide'))
const Orna25 = lazy(() => import('./pages/Orna25'))

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="about" element={<About />} />
            <Route path="orna" element={<Orna />} />
            <Route path="projects" element={<Projects />} />
            <Route path="belgium" element={<Belgium />} />
            {/* ציר הזמן עבר לראש עמוד בלגיה */}
            <Route path="belgium/24h" element={<Navigate to="/belgium" replace />} />
            <Route path="gallery" element={<Gallery />} />
            <Route path="join" element={<Join />} />
            <Route path="tasks" element={<Tasks />} />
            <Route path="docs" element={<Docs />} />
            {/* עמוד פנימי לצוות: נכנסים רק עם קישור, ואין אליו קישור מהאתר */}
            <Route path="car-log" element={<CarLog />} />
            {/* מדריך אורנע: לכל מכלול כתובת קבועה, והתוכן נפתח רק אחרי כניסה עם קוד */}
            <Route path="guide" element={<Guide />} />
            <Route path="guide/:no" element={<Guide />} />
            <Route path="guide/:no/:side" element={<Guide />} />
            <Route path="orna-2-5" element={<Orna25 />} />
            <Route path="orna-2-5/:tab" element={<Orna25 />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  )
}
