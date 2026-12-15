import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/fira-code/latin-400.css'
import '@fontsource/fira-code/latin-700.css'
import 'katex/dist/katex.min.css'
import './index.css'
import { App } from './App'
import { perceptronScene } from './scenes/lesson01/perceptron/scene'
import { initTheme } from './theme'

initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App lesson={{ id: '01', series: '从神经元到大模型', title: '单场景预览', scenes: [perceptronScene] }} />
  </StrictMode>,
)
