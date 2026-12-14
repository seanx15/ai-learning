import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

const KEY = 'ai-learning-content-width'
const MIN_WIDTH = 560
const MAX_WIDTH = 1400
const DEFAULT_WIDTH = 900
const KEYBOARD_STEP = 40
const RESIZING_CLASS = 'is-resizing-content'

type Side = 'left' | 'right'

const clampWidth = (width: number) => Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width)))

function storedWidth(): number {
  try {
    const saved = localStorage.getItem(KEY)
    if (!saved?.trim()) return DEFAULT_WIDTH
    const value = Number(saved)
    return Number.isFinite(value) ? clampWidth(value) : DEFAULT_WIDTH
  } catch {
    // file:// 的存储可能不可用，调宽仍在本次页面中生效。
    return DEFAULT_WIDTH
  }
}

function saveWidth(width: number) {
  try {
    localStorage.setItem(KEY, String(width))
  } catch {
    // 本地存储受限不应妨碍拖动或键盘操作。
  }
}

interface Drag {
  pointerId: number
  startX: number
  startWidth: number
  handle: HTMLDivElement
  hadResizingClass: boolean
  side: Side
}

type WidthStyle = CSSProperties & {
  '--preferred-content-width'?: string
  '--content-width'?: string
}

/**
 * 高光指示条：2px 宽，中心 16px 实心，向两端各 28px 渐隐到透明，
 * 中心位置跟随指针（--line-y）。默认不可见，指针进入边缘、键盘聚焦或拖动时出现。
 */
const glowStyle: CSSProperties = {
  background:
    'linear-gradient(to bottom, transparent calc(var(--line-y, 50%) - 36px), var(--primary) calc(var(--line-y, 50%) - 8px), var(--primary) calc(var(--line-y, 50%) + 8px), transparent calc(var(--line-y, 50%) + 36px))',
}

/** 可调的是正文的目标宽度；可用空间不足时，布局始终自动收缩。左右两条边缘都可以拖。 */
export function ResizableContent({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(storedWidth)
  const [dragging, setDragging] = useState(false)
  const widthRef = useRef(width)
  const columnRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const columnId = useId()
  const helpId = useId()

  const applyWidth = useCallback((next: number, persist: boolean) => {
    const value = clampWidth(next)
    widthRef.current = value
    setWidth(value)
    if (persist) saveWidth(value)
  }, [])

  const finishDrag = useCallback((updateState = true) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    if (!drag.hadResizingClass) document.body.classList.remove(RESIZING_CLASS)
    if (drag.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId)
    // 不在每一帧同步写 localStorage，结束拖动时才保存。
    saveWidth(widthRef.current)
    if (updateState) setDragging(false)
  }, [])

  useEffect(() => {
    const finish = () => finishDrag()
    window.addEventListener('blur', finish)
    window.addEventListener('resize', finish)
    return () => {
      window.removeEventListener('blur', finish)
      window.removeEventListener('resize', finish)
      finishDrag(false)
    }
  }, [finishDrag])

  const onPointerDown = (side: Side) => (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current) return
    const handle = event.currentTarget
    event.preventDefault()
    handle.focus({ preventScroll: true })
    try {
      handle.setPointerCapture(event.pointerId)
    } catch {
      return
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      // 已被视口收缩时，从真实宽度开始，避免向内拖动出现“空行程”。
      startWidth: columnRef.current?.getBoundingClientRect().width ?? widthRef.current,
      handle,
      hadResizingClass: document.body.classList.contains(RESIZING_CLASS),
      side,
    }
    document.body.classList.add(RESIZING_CLASS)
    setDragging(true)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    // 指示条的亮点跟着指针走：把指针在感应区里的纵向位置写进 CSS 变量。
    const rect = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--line-y', `${event.clientY - rect.top}px`)
    const drag = dragRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    event.preventDefault()
    // 正文居中：单侧边缘移动 1px，整列宽度变化 2px；左侧手柄向左拖是加宽。
    const delta = (event.clientX - drag.startX) * (drag.side === 'right' ? 2 : -2)
    applyWidth(drag.startWidth + delta, false)
  }

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) finishDrag()
  }

  const reset = () => {
    finishDrag()
    applyWidth(DEFAULT_WIDTH, true)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = widthRef.current - KEYBOARD_STEP; break
      case 'ArrowRight': next = widthRef.current + KEYBOARD_STEP; break
      case 'Home': next = MIN_WIDTH; break
      case 'End': next = MAX_WIDTH; break
      case 'Enter': next = DEFAULT_WIDTH; break
      default: return
    }
    event.preventDefault()
    finishDrag()
    applyWidth(next, true)
  }

  const frameStyle: WidthStyle = { '--preferred-content-width': `${width}px` }
  const columnStyle: WidthStyle = { '--content-width': `${width}px` }

  const renderHandle = (side: Side) => (
    <div
      key={side}
      role="separator"
      aria-label={side === 'right' ? '调整正文宽度（右侧）' : '调整正文宽度（左侧）'}
      aria-orientation="vertical"
      aria-controls={columnId}
      aria-describedby={helpId}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      aria-valuenow={width}
      aria-valuetext={`${width} 像素目标宽度`}
      tabIndex={0}
      data-side={side}
      data-resizing={dragging}
      title="拖动调整正文宽度；双击恢复 900px"
      onPointerDown={onPointerDown(side)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
      className={`group relative row-start-1 hidden w-12 shrink-0 cursor-ew-resize touch-none select-none self-stretch md:flex ${
        side === 'right' ? 'col-start-3 -ml-3 justify-self-start' : 'col-start-1 -mr-3 justify-self-end'
      }`}
    >
      <span
        data-resize-glow
        aria-hidden
        style={glowStyle}
        className={`pointer-events-none absolute inset-y-0 w-0.5 rounded-full opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 group-data-[resizing=true]:opacity-100 ${
          side === 'right' ? 'left-3' : 'right-3'
        }`}
      />
    </div>
  )

  return (
    <div className="resizable-content-frame overflow-x-clip" style={frameStyle}>
      {renderHandle('left')}
      <div id={columnId} ref={columnRef} className="resizable-content-column px-4 py-8 sm:px-8 sm:py-12" style={columnStyle}>
        {children}
      </div>
      {renderHandle('right')}
      <span id={helpId} className="sr-only">
        正文左右两条边缘都可以拖动，或使用左右方向键每次调整 40 像素。Home 设为 560，End 设为 1400，Enter 或双击恢复默认 900。
        可用空间较小时正文会自动收缩；窄屏占满可用宽度。
      </span>
    </div>
  )
}
