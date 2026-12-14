import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/fira-code/latin-400.css'
import '@fontsource/fira-code/latin-700.css'
import 'katex/dist/katex.min.css'
import './index.css'
import { App } from './App'
import { lesson01 } from './lessons/lesson01'
import { initTheme } from './theme'

initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App lesson={lesson01} />
  </StrictMode>,
)
