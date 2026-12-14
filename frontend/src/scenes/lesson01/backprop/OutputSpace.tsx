import { useId } from 'react'
import { MathText } from '../hidden/MathText'

export interface SpaceSample {
  a1: number
  a2: number
  /** 这个输出神经元的目标值 */
  target: number
}

interface Props {
  /** 这个输出神经元的输出，输入是 a_{i=1}、a_{i=2} */
  value: (a1: number, a2: number) => number
  samples: SpaceSample[]
  /** 当前样本的输入组合 */
  current: [number, number]
  /** 这个卡片画的是哪个输出神经元，如 a_{k=1} */
  label: string
}

const SIZE = 300
const M = { l: 40, r: 16, t: 16, b: 36 }
const LO = -0.5
const HI = 1.5
/** 采样格数：每格约 2 个 viewBox 单位，分界处的台阶在卡片尺寸下看不出来。 */
const N = 120

/**
 * 输入空间：四种输入组合的落点，输出不小于 0.5 的区域按网格采样涂色。
 * 隐藏层让输出区域不再是半平面：训练过程中能直接看到区域朝目标形状变化。
 * 点按这个输出神经元的目标值 t_k 编码（实心 = 目标 1，空心 = 目标 0）；
 * 涂色区域表示当前输出 ≥ 0.5；红圈表示当前输出与目标不符；前景色虚线圈表示当前样本。
 */
export function OutputSpace({ value, samples, current, label }: Props) {
  const clipId = useId()
  const pw = SIZE - M.l - M.r
  const ph = SIZE - M.t - M.b
  const sx = (v: number) => M.l + ((v - LO) / (HI - LO)) * pw
  const sy = (v: number) => M.t + ph - ((v - LO) / (HI - LO)) * ph

  // 同一行里连续的涂色格合并成一段，整张图合成一条路径：相邻两行略微重叠，
  // 填出来既没有缝，重叠处也不会因为半透明而变深。
  const step = (HI - LO) / N
  const cellW = pw / N
  const cellH = ph / N
  let region = ''
  for (let r = 0; r < N; r++) {
    const a2 = HI - (r + 0.5) * step
    let start = -1
    for (let c = 0; c <= N; c++) {
      const on = c < N && value(LO + (c + 0.5) * step, a2) >= 0.5
      if (on && start < 0) start = c
      if (!on && start >= 0) {
        const x = M.l + start * cellW
        const y = M.t + r * cellH - 0.2
        const w = (c - start) * cellW
        region += `M${x.toFixed(2)} ${y.toFixed(2)}h${w.toFixed(2)}v${(cellH + 0.4).toFixed(2)}h${(-w).toFixed(2)}z`
        start = -1
      }
    }
  }

  const cy = M.t + ph / 2
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full" role="img" aria-label={`输入空间与 ${label} 的输出区域`} data-output-space-region={label}>
      <defs>
        <clipPath id={clipId}>
          <rect x={M.l} y={M.t} width={pw} height={ph} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <path d={region} className="fill-pos/25" />
      </g>
      {[0, 1].map((v) => (
        <g key={v}>
          <line x1={sx(v)} y1={M.t} x2={sx(v)} y2={M.t + ph} className="stroke-line" />
          <line x1={M.l} y1={sy(v)} x2={M.l + pw} y2={sy(v)} className="stroke-line" />
          <text x={sx(v)} y={M.t + ph + 22} textAnchor="middle" className="fill-muted-foreground text-[20px]">
            {v}
          </text>
          <text x={M.l - 8} y={sy(v) + 7} textAnchor="end" className="fill-muted-foreground text-[20px]">
            {v}
          </text>
        </g>
      ))}
      <rect x={M.l} y={M.t} width={pw} height={ph} className="fill-none stroke-muted-foreground/60" />
      {/* 坐标轴标记：放大到在窄栏里也清晰可读。 */}
      <MathText x={M.l + pw / 2} y={SIZE - 4} size={26}>
        {'a_{i=1}'}
      </MathText>
      <g transform={`rotate(-90 14 ${cy})`}>
        <MathText x={14} y={cy + 9} size={26}>
          {'a_{i=2}'}
        </MathText>
      </g>
      {/* 点按目标值 t_k 编码：实心 = 目标 1，空心 = 目标 0；区域表示当前输出 ≥ 0.5；红圈表示不符；虚线圈表示当前样本。 */}
      {samples.map((p, i) => {
        const on = value(p.a1, p.a2) >= 0.5
        const targetOn = p.target >= 0.5
        const mismatch = on !== targetOn
        return (
          <g key={i}>
            {mismatch && <circle cx={sx(p.a1)} cy={sy(p.a2)} r={14} fill="none" stroke="var(--destructive)" strokeWidth={2.5} data-mismatch="true" data-point-index={i} />}
            <circle
              cx={sx(p.a1)}
              cy={sy(p.a2)}
              r={9}
              strokeWidth={2}
              data-point-index={i}
              data-target={p.target}
              data-out={on ? 1 : 0}
              fill={targetOn ? 'var(--target)' : 'var(--panel)'}
              stroke="var(--target)"
            />
          </g>
        )
      })}
      {samples.map((p, i) =>
        p.a1 === current[0] && p.a2 === current[1] ? (
          <circle
            key={`cur-${i}`}
            cx={sx(p.a1)}
            cy={sy(p.a2)}
            r={19}
            fill="none"
            strokeWidth={1.5}
            strokeDasharray="3 3"
            stroke="var(--fg)"
            data-current="true"
            data-point-index={i}
          />
        ) : null,
      )}
    </svg>
  )
}
