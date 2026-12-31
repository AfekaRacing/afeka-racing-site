import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/heebo'
import './styles/global.css'
import './styles/layout.css'
import './styles/pages.css'
import './styles/story.css'
import './styles/orna.css'
import './styles/join.css'
import App from './App'

// האתר התעדכן בזמן שהדף היה פתוח, וקובץ של הגרסה הקודמת כבר לא קיים: טוענים מחדש, פעם בדקה לכל היותר
window.addEventListener('vite:preloadError', (e) => {
  try {
    if (Date.now() - Number(sessionStorage.getItem('reloaded') ?? 0) < 60_000) return
    sessionStorage.setItem('reloaded', String(Date.now()))
  } catch {
    return
  }
  e.preventDefault()
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
