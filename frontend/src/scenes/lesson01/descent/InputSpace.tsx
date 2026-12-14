import { useId } from 'react'
import { sigmoid } from '../../../engine/models'
import { MathText, T } from './MathText'
import { SAMPLES } from './trajectory'

const SIZE = 300
const M = { l: 40, r: 16, t: 16, b: 36 }
const PW = SIZE - M.l - M.r
const PH = SIZE - M.t - M.b
const LO = -0.5
const HI = 1.5

interface Props {
  w1: number
  w2: number
  b: number
}

/**
 * 输入空间：四个输入组合对应的点，加分界直线 w_1·x₁ + w_2·x₂ + w_0 = 0。
 * 点按目标值编码：目标 1 是实心目标色圆点，目标 0 是空心（目标色描边、暗底）圆点；
 * 橙色直线与浅底一侧表示当前输出 ≥ 0.5；红圈表示当前输出与目标不符。
 */
export function InputSpace({ w1, w2, b }: Props) {
  const clipId = useId()
  const sx = (v: number) => M.l + ((v - LO) / (HI - LO)) * PW
  const sy = (v: number) => M.t + PH - ((v - LO) / (HI - LO)) * PH

  const len = Math.hypot(w1, w2)
  let boundary = null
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
        <polygon points={[a, c, d, e].map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} fill={T.pos} fillOpacity={0.1} />
        <line x1={sx(a.x)} y1={sy(a.y)} x2={sx(c.x)} y2={sy(c.y)} stroke={T.pos} strokeWidth={2} />
      </>
    )
  }

  const cy = M.t + PH / 2
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full" role="img" aria-label="输入空间与分界直线：横轴 x₁，纵轴 x₂">
      <defs>
        <clipPath id={clipId}>
          <rect x={M.l} y={M.t} width={PW} height={PH} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>{boundary}</g>
      {[0, 1].map((v) => (
        <g key={v}>
          <line x1={sx(v)} y1={M.t} x2={sx(v)} y2={M.t + PH} stroke={T.line} strokeWidth={1} />
          <line x1={M.l} y1={sy(v)} x2={M.l + PW} y2={sy(v)} stroke={T.line} strokeWidth={1} />
          <text x={sx(v)} y={M.t + PH + 22} textAnchor="middle" fontSize={20} fill={T.muted}>
            {v}
          </text>
          <text x={M.l - 8} y={sy(v) + 7} textAnchor="end" fontSize={20} fill={T.muted}>
            {v}
          </text>
        </g>
      ))}
      <rect x={M.l} y={M.t} width={PW} height={PH} fill="none" stroke={T.muted} strokeWidth={1.2} opacity={0.6} />
      {/* 坐标轴标记：放大到在窄栏里也清晰可读。 */}
      <MathText x={M.l + PW / 2} y={SIZE - 4} size={26}>
        {'x_{1}'}
      </MathText>
      <g transform={`rotate(-90 14 ${cy})`}>
        <MathText x={14} y={cy + 2} size={26}>
          {'x_{2}'}
        </MathText>
      </g>
      {SAMPLES.map(([x1, x2, t], i) => {
        const out = sigmoid(w1 * x1 + w2 * x2 + b)
        const on = out >= 0.5
        return (
          <g key={`${x1}${x2}`}>
            {on !== (t === 1) && <circle cx={sx(x1)} cy={sy(x2)} r={14} fill="none" stroke="var(--destructive)" strokeWidth={2.5} data-mismatch="true" data-point-index={i} />}
            <circle
              cx={sx(x1)}
              cy={sy(x2)}
              r={9}
              strokeWidth={2}
              data-point-index={i}
              data-target={t}
              data-out={on ? 1 : 0}
              fill={t === 1 ? 'var(--target)' : 'var(--panel)'}
              stroke="var(--target)"
            />
          </g>
        )
      })}
    </svg>
  )
}
