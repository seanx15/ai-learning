import * as React from 'react'

const MOBILE_BREAKPOINT = 768
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

/** 与 screen 的 md 断点一致：小于 768px 时 sidebar 走移动端抽屉。 */
export function useIsMobile() {
  // 首帧就从当前视口判断，避免移动端先渲染一帧桌面结构再切换。
  const [isMobile, setIsMobile] = React.useState<boolean>(() => typeof window !== 'undefined' && window.matchMedia(QUERY).matches)

  React.useEffect(() => {
    const mql = window.matchMedia(QUERY)
    const onChange = () => setIsMobile(mql.matches)
    mql.addEventListener('change', onChange)
    onChange()
    return () => mql.removeEventListener('change', onChange)
  }, [])

  return isMobile
}
