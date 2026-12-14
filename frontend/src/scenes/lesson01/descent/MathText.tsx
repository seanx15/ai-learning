import { MAIN_FONT, MATH_FONT, tokenize } from '../../../engine/mathtext'

/** 图示与演示配色：全部走主题变量，深浅主题自动切换。 */
export const T = {
  fg: 'var(--fg)',
  muted: 'var(--muted-foreground)',
  line: 'var(--line)',
  soft: 'var(--soft)',
  panel: 'var(--panel)',
  pos: 'var(--pos)',
  neg: 'var(--neg)',
  accent: 'var(--neg)',
}

/** 中文说明文字的字体。 */
export const FONT = 'var(--font-sans)'

/**
 * SVG 里的数学文本：与页面公式、演示画布用同一套排版规则——
 * 变量斜体（KaTeX_Math），数字和标点正体（KaTeX_Main），下标 0.7 倍字号并下移。
 * figures.tsx 里的同名组件没有导出，这里按同样的写法实现一份。
 */
export function MathText({
  x,
  y,
  children,
  size = 21,
  color = T.fg,
  weight = 600,
  anchor = 'middle',
  halo = false,
}: {
  x: number
  y: number
  children: string
  size?: number
  color?: string
  weight?: number
  anchor?: 'start' | 'middle' | 'end'
  /** 文字下垫一层底色描边，避免线条从字上穿过。 */
  halo?: boolean
}) {
  const runs = tokenize(children)
  const offset = (r: (typeof runs)[number]) => (r.script === -1 ? size * 0.2 : r.script === 1 ? -size * 0.36 : 0)
  let prev = 0
  let gap = 0
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontSize={size}
      fontWeight={weight}
      fill={color}
      stroke={halo ? T.panel : undefined}
      strokeWidth={halo ? 5 : undefined}
      strokeLinejoin={halo ? 'round' : undefined}
      paintOrder={halo ? 'stroke' : undefined}
    >
      {runs.map((r, i) => {
        gap += r.gap * size
        if (!r.text) return null
        const dy = offset(r) - prev
        prev = offset(r)
        const dx = gap
        gap = 0
        return (
          <tspan key={i} dx={dx} dy={dy} fontSize={r.script ? size * 0.7 : size} fontFamily={r.italic ? MATH_FONT : MAIN_FONT}>
            {r.text}
          </tspan>
        )
      })}
    </text>
  )
}

/** 固定字号的中文说明。 */
export function Label({
  x,
  y,
  children,
  size = 15,
  color = T.muted,
  anchor = 'start',
  halo = false,
}: {
  x: number
  y: number
  children: string
  size?: number
  color?: string
  anchor?: 'start' | 'middle' | 'end'
  halo?: boolean
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontSize={size}
      fill={color}
      fontFamily={FONT}
      stroke={halo ? T.panel : undefined}
      strokeWidth={halo ? 5 : undefined}
      strokeLinejoin={halo ? 'round' : undefined}
      paintOrder={halo ? 'stroke' : undefined}
    >
      {children}
    </text>
  )
}

/** 带箭头的线段：从 from 指向 to。 */
export function Arrow({
  from,
  to,
  color,
  width = 2.4,
  head = 12,
}: {
  from: { x: number; y: number }
  to: { x: number; y: number }
  color: string
  width?: number
  head?: number
}) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return null
  const ux = dx / len
  const uy = dy / len
  const h = Math.min(head, len)
  const bx = to.x - ux * h
  const by = to.y - uy * h
  const half = h * 0.45
  return (
    <g>
      <line x1={from.x} y1={from.y} x2={bx + ux * 1.5} y2={by + uy * 1.5} stroke={color} strokeWidth={width} strokeLinecap="round" />
      <polygon
        points={`${to.x},${to.y} ${bx - uy * half},${by + ux * half} ${bx + uy * half},${by - ux * half}`}
        fill={color}
      />
    </g>
  )
}
