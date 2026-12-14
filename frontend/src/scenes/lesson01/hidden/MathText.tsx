import { MAIN_FONT, MATH_FONT, tokenize } from '../../../engine/mathtext'

/**
 * SVG 里的数学文本：与页面公式、演示画布用同一套排版规则——
 * 变量斜体（KaTeX_Math），数字和标点正体（KaTeX_Main），下标 0.7 倍字号并下移。
 * 结构图和两张坐标图里的符号都用它排版。
 */
export function MathText({
  x,
  y,
  children,
  size = 20,
  color = 'var(--fg)',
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
  /** 文字下垫一层底色描边，避免连线从字上穿过。 */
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
      stroke={halo ? 'var(--panel)' : undefined}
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
