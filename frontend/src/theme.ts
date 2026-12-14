export type Theme = 'dark' | 'light'

const KEY = 'ai-learning-theme'

function apply(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

/** 默认深色；只读取本地保存的选择。 */
export function initTheme(): Theme {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(KEY)
  } catch {
    // file:// 下本地存储可能不可用，按默认主题处理
  }
  const theme: Theme = saved === 'light' ? 'light' : 'dark'
  apply(theme)
  return theme
}

export function currentTheme(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

export function saveTheme(theme: Theme) {
  apply(theme)
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // 同上
  }
}
