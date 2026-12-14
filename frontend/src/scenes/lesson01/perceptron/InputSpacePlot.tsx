import { useId, type ReactNode } from 'react'

export interface PlotPoint {
  x1: number
  x2: number
  /** 当前输出（0 或 1）；背景区域按它划分，点的颜色不随它变化。 */
  out: number
  /** 目标输出（0 或 1）：实心 = 目标 1，空心 = 目标 0。 */
  target: number
  /** 这一点的输出与目标不符 */
  mismatch: boolean
}

interface Props {
  w1: number
  w2: number
  b: number
  points: PlotPoint[]
  current: [number, number]
}

const SIZE = 300
// 坐标轴名放大后仍留在 viewBox 内（最大化时按整行宽等比放大，不裁切）：
// 左边距放下 y 轴名和刻度，下边距放下 x 轴刻度与轴名。
const M = { l: 48, r: 16, t: 16, b: 45 }
const LO = -0.5
const HI = 1.5

/**
 * 输入空间：四个输入组合对应的点，加分界直线 w₁·x₁ + w₂·x₂ + w₀ = 0。
 * 点按目标值编码：目标 1 是实心目标色圆点，目标 0 是空心（目标色描边、暗底）圆点；
 * 橙色的分界直线与浅底一侧表示当前输出 ≥ 0.5；红圈表示当前输出与目标不符；前景色虚线圈表示当前样本。
 */
export function InputSpacePlot({ w1, w2, b, points, current }: Props) {
  const clipId = useId()
  const pw = SIZE - M.l - M.r
  const ph = SIZE - M.t - M.b
  const sx = (v: number) => M.l + ((v - LO) / (HI - LO)) * pw
  const sy = (v: number) => M.t + ph - ((v - LO) / (HI - LO)) * ph

  const len = Math.hypot(w1, w2)
  let boundary: ReactNode = null
  if (len > 1e-9) {
    const p0 = Math.abs(w2) > 1e-9 ? { x: 0, y: -b / w2 } : { x: -b / w1, y: 0 }
    const dx = w2 / len
    const dy = -w1 / len
    const nx = w1 / len
    const ny = w2 / len
    const L = 1000
    const a = { x: p0.x - dx * L, y: p0.y - dy * L }
    const c = { x: p0.x + dx * L, y: p0.y + dy * L }
    const d = { x: c.x + nx * L, y: c.y + ny * L }
    const e = { x: a.x + nx * L, y: a.y + ny * L }
    boundary = (
      <>
        <polygon points={[a, c, d, e].map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} className="fill-pos/10" />
        <line x1={sx(a.x)} y1={sy(a.y)} x2={sx(c.x)} y2={sy(c.y)} className="stroke-pos" strokeWidth={2} />
      </>
    )
  }

  const cy = M.t + ph / 2
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full" role="img" aria-label="输入空间与分界直线">
      <defs>
        <clipPath id={clipId}>
          <rect x={M.l} y={M.t} width={pw} height={ph} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>{boundary}</g>
      {[0, 1].map((v) => (
        <g key={v}>
          <line x1={sx(v)} y1={M.t} x2={sx(v)} y2={M.t + ph} className="stroke-line" />
          <line x1={M.l} y1={sy(v)} x2={M.l + pw} y2={sy(v)} className="stroke-line" />
          <text x={sx(v)} y={M.t + ph + 18} textAnchor="middle" className="fill-muted-foreground text-[22px]">
            {v}
          </text>
          <text x={M.l - 8} y={sy(v) + 7} textAnchor="end" className="fill-muted-foreground text-[22px]">
            {v}
          </text>
        </g>
      ))}
      <rect x={M.l} y={M.t} width={pw} height={ph} className="fill-none stroke-muted-foreground/60" />
      {/* 坐标轴标记：放大到在窄栏里也清晰可读。 */}
      <text x={M.l + pw / 2} y={SIZE - 10} textAnchor="middle" className="fill-fg text-[44px] font-medium">
        x₁
      </text>
      <text x={35} y={cy} textAnchor="middle" className="fill-fg text-[44px] font-medium" transform={`rotate(-90 35 ${cy})`}>
        x₂
      </text>
      {points.map((p, i) =>
        p.mismatch ? (
          <circle key={`bad-${i}`} cx={sx(p.x1)} cy={sy(p.x2)} r={12} data-mismatch="true" data-point-index={i} className="fill-none stroke-destructive" strokeWidth={2.5} />
        ) : null,
      )}
      {points.map((p, i) => (
        <circle
          key={i}
          cx={sx(p.x1)}
          cy={sy(p.x2)}
          r={7}
          strokeWidth={2}
          data-point-index={i}
          data-target={p.target}
          data-out={p.out}
          className={p.target >= 0.5 ? 'fill-target stroke-target' : 'fill-panel stroke-target'}
        />
      ))}
      {points.map((p, i) =>
        p.x1 === current[0] && p.x2 === current[1] ? (
          <circle
            key={`cur-${i}`}
            cx={sx(p.x1)}
            cy={sy(p.x2)}
            r={17}
            fill="none"
            strokeWidth={1.5}
            strokeDasharray="3 3"
            data-current="true"
            data-point-index={i}
            className="stroke-fg"
          />
        ) : null,
      )}
    </svg>
  )
}
