import { useId, type ReactNode } from 'react'
import { MAIN_FONT } from '../../../engine/mathtext'
import { MathText } from './MathText'

export interface HiddenPoint {
  x1: number
  x2: number
  h1: number
  h2: number
  /** 当前输出（0 或 1）；点落在输出分界线的哪一侧由它决定，点的颜色不随它变化。 */
  out: number
  /** 目标输出（0 或 1）：实心 = 目标 1，空心 = 目标 0。 */
  target: number
}

interface Props {
  /** 输出神经元的三个权重：w_{j=1,k}、w_{j=2,k}、w_{i=0,k} */
  w1: number
  w2: number
  b: number
  points: HiddenPoint[]
  current: [number, number]
}

const SIZE = 300
const M = { l: 44, r: 16, t: 16, b: 40 }
const LO = -0.15
const HI = 1.15
const TICKS = [0, 0.5, 1]
/** 圆点半径，以及输入组合标注的半宽、半高（viewBox 单位）。 */
const POINT_R = 9
const LABEL_HALF_W = 20
const LABEL_HALF_H = 10

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * 隐藏表示：横轴 a_{j=1}、纵轴 a_{j=2}，四种输入组合按隐藏层的输出落点，
 * 再画出输出神经元在新表示上的分界直线 w_{j=1,k} a_{j=1} + w_{j=2,k} a_{j=2} + w_{i=0,k} = 0。
 * 直线一侧当前输出为 1，另一侧为 0。点按目标值编码：目标 1 是实心目标色圆点，
 * 目标 0 是空心（目标色描边、暗底）圆点；前景色虚线圈表示当前样本。
 */
export function HiddenSpacePlot({ w1, w2, b, points, current }: Props) {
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

  // 输入组合的标注：先放在远离各点重心的方向（屏幕坐标，纵轴向下），
  // 离别的圆点或已放好的标注太近时，再从八个方向里挑一个最空的。
  const cx = points.reduce((s, p) => s + p.h1, 0) / points.length
  const cy = points.reduce((s, p) => s + p.h2, 0) / points.length
  const clearance = (i: number, at: { x: number; y: number }, placed: { x: number; y: number }[]) => {
    let m = Infinity
    const px = sx(points[i].h1)
    const py = sy(points[i].h2)
    points.forEach((p, j) => {
      if (j === i) return
      const qx = sx(p.h1)
      const qy = sy(p.h2)
      // 落在同一点上的输入组合：标注离自己的圆点已经留了空隙，不必再让。
      if (Math.hypot(qx - px, qy - py) < 12) return
      const nx = clamp(qx, at.x - LABEL_HALF_W, at.x + LABEL_HALF_W)
      const ny = clamp(qy, at.y - LABEL_HALF_H, at.y + LABEL_HALF_H)
      m = Math.min(m, Math.hypot(nx - qx, ny - qy) - POINT_R)
    })
    for (const q of placed) {
      m = Math.min(m, Math.max(Math.abs(q.x - at.x) - LABEL_HALF_W * 2, Math.abs(q.y - at.y) - LABEL_HALF_H * 2))
    }
    return m
  }
  const labels: { x: number; y: number }[] = []
  points.forEach((p, i) => {
    const dx = p.h1 - cx
    const dy = p.h2 - cy
    const d = Math.hypot(dx, dy)
    const base = d < 1e-6 ? { x: 0.7071, y: -0.7071 } : { x: dx / d, y: -dy / d }
    let best: { x: number; y: number } | null = null
    let bestScore = -Infinity
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      const ux = base.x * Math.cos(a) - base.y * Math.sin(a)
      const uy = base.x * Math.sin(a) + base.y * Math.cos(a)
      // 沿这个方向，标注框要离圆点留出空隙：圆点半径 + 空隙 + 标注框在该方向上的半宽与半高。
      const off = POINT_R + 4 + LABEL_HALF_W * Math.abs(ux) + LABEL_HALF_H * Math.abs(uy)
      const at = {
        x: clamp(sx(p.h1) + ux * off, M.l + LABEL_HALF_W + 2, M.l + pw - LABEL_HALF_W - 2),
        y: clamp(sy(p.h2) + uy * off, M.t + LABEL_HALF_H + 2, M.t + ph - LABEL_HALF_H - 2),
      }
      // 首选方向有一点优先：只有别的方向明显更空时才换。
      const score = clearance(i, at, labels) + (k === 0 ? 10 : 0)
      if (score > bestScore + 1e-9) {
        best = at
        bestScore = score
      }
    }
    labels.push(best!)
  })

  const midY = M.t + ph / 2
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full" role="img" aria-label="隐藏表示与输出神经元的分界直线">
      <defs>
        <clipPath id={clipId}>
          <rect x={M.l} y={M.t} width={pw} height={ph} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>{boundary}</g>
      {TICKS.map((v) => (
        <g key={v}>
          <line x1={sx(v)} y1={M.t} x2={sx(v)} y2={M.t + ph} className="stroke-line" />
          <line x1={M.l} y1={sy(v)} x2={M.l + pw} y2={sy(v)} className="stroke-line" />
          {/* 只标 0 和 1：0.5 的刻度文字会压住居中的坐标轴标记，中间那条网格线照常保留。 */}
          {v !== 0.5 && (
            <>
              <text x={sx(v)} y={M.t + ph + 21} textAnchor="middle" className="fill-muted-foreground text-[18px]">
                {v}
              </text>
              <text x={M.l - 7} y={sy(v) + 6} textAnchor="end" className="fill-muted-foreground text-[18px]">
                {v}
              </text>
            </>
          )}
        </g>
      ))}
      <rect x={M.l} y={M.t} width={pw} height={ph} className="fill-none stroke-muted-foreground/60" />
      {/* 坐标轴标记：放大到在窄栏里也清晰可读。 */}
      <MathText x={M.l + pw / 2} y={SIZE - 4} size={26}>
        {'a_{j=1}'}
      </MathText>
      <g transform={`rotate(-90 14 ${midY})`}>
        <MathText x={14} y={midY + 9} size={26}>
          {'a_{j=2}'}
        </MathText>
      </g>
      {points.map((p, i) => (
        <circle
          key={i}
          cx={sx(p.h1)}
          cy={sy(p.h2)}
          r={POINT_R}
          strokeWidth={2}
          data-point-index={i}
          data-target={p.target}
          data-out={p.out}
          className={p.target >= 0.5 ? 'fill-target stroke-target' : 'fill-panel stroke-target'}
        />
      ))}
      {points.map((p, i) => {
        const at = labels[i]
        return (
          <text
            key={`label-${i}`}
            x={at.x}
            y={at.y + 5}
            textAnchor="middle"
            fontSize={19}
            fontFamily={MAIN_FONT}
            fill="var(--muted-foreground)"
            stroke="var(--panel)"
            strokeWidth={4}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            ({p.x1},{p.x2})
          </text>
        )
      })}
      {points.map((p, i) =>
        p.x1 === current[0] && p.x2 === current[1] ? (
          <circle
            key={`cur-${i}`}
            cx={sx(p.h1)}
            cy={sy(p.h2)}
            r={15}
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
