import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/fira-code/latin-400.css'
import '@fontsource/fira-code/latin-700.css'
import 'katex/dist/katex.min.css'
import './index.css'
import { App } from './App'
import { lesson01 } from './lessons/lesson01'
import { neuronScene } from './scenes/lesson01/neuron/scene'
import { summaryScene } from './scenes/lesson01/summary/scene'
import { initTheme } from './theme'

initTheme()

// 回归基线：只含已完成的"一个神经元"和"小结"两节，步骤数与 scripts/check.mjs 的断言一致。
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App lesson={{ ...lesson01, scenes: [neuronScene, summaryScene] }} />
  </StrictMode>,
)
