import { FONT, MathText, T } from './MathText'
import { TOTAL_STEPS } from './trajectory'

const SIZE = 300
// 上边留出轴名 E 的位置，避免和最高一条刻度的数字叠在一起。
const M = { l: 46, r: 14, t: 26, b: 40 }
const PW = SIZE - M.l - M.r
const PH = SIZE - M.t - M.b
const X_TICKS = [0, TOTAL_STEPS / 3, (2 * TOTAL_STEPS) / 3, TOTAL_STEPS]

interface Props {
  /** 已完成的每一步的损失，含起点 */
  losses: number[]
  /** 动画进行中的点：横坐标是步数（可带小数），纵坐标是损失 */
  live: { t: number; E: number } | null
}

/** 损失随步数下降的曲线。纵轴上限跟着数据走，学习率过大时也画得下。 */
export function LossCurve({ losses, live }: Props) {
  const top = Math.max(1, Math.ceil(Math.max(...losses, live?.E ?? 0) * 4) / 4)
  const sx = (t: number) => M.l + (t / TOTAL_STEPS) * PW
  const sy = (e: number) => M.t + PH - (Math.min(e, top) / top) * PH
  const yTicks: number[] = []
  for (let v = 0; v <= top + 1e-9; v += 0.25) yTicks.push(v)

  const points = losses.map((e, i) => [sx(i), sy(e)] as const)
  if (live) points.push([sx(live.t), sy(live.E)])
  const last = points.at(-1) ?? [sx(0), sy(0)]
  const line = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')

  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="h-full w-full"
      role="img"
      aria-label="损失随步数变化的曲线"
      data-descent-curve
      data-steps={losses.length - 1}
      data-losses={losses.map((e) => e.toFixed(4)).join(',')}
    >
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={M.l} y1={sy(v)} x2={M.l + PW} y2={sy(v)} stroke={T.line} strokeWidth={1} />
          <text x={M.l - 7} y={sy(v) + 5} textAnchor="end" fontSize={14} fill={T.muted} fontFamily={FONT}>
            {v.toFixed(2)}
          </text>
        </g>
      ))}
      {X_TICKS.map((v) => (
        <g key={v}>
          <line x1={sx(v)} y1={M.t} x2={sx(v)} y2={M.t + PH} stroke={T.line} strokeWidth={1} />
          <text x={sx(v)} y={M.t + PH + 18} textAnchor="middle" fontSize={14} fill={T.muted} fontFamily={FONT}>
            {v}
          </text>
        </g>
      ))}
      <rect x={M.l} y={M.t} width={PW} height={PH} fill="none" stroke={T.muted} strokeWidth={1.2} opacity={0.7} />
      <polyline points={line} fill="none" stroke={T.accent} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={9} fill={T.pos} opacity={0.16} />
      <circle cx={last[0]} cy={last[1]} r={5} fill={T.pos} stroke={T.panel} strokeWidth={1.6} />
      <MathText x={M.l - 30} y={M.t - 10} size={19}>
        {'E'}
      </MathText>
      <text x={M.l + PW / 2} y={SIZE - 5} textAnchor="middle" fontSize={16} fill={T.fg} fontFamily={FONT}>
        步数
      </text>
    </svg>
  )
}
