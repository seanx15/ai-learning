import { useMemo } from 'react'
import { DemoCard } from '../../../ui/DemoCards'
import { FONT, T } from './MathText'

const W = 240
const H = 160
const M = { l: 38, r: 12, t: 12, b: 30 }
const PW = W - M.l - M.r
const PH = H - M.t - M.b
/** 横轴按 1-based 快照编号显示：第 1、26、51、76、100 张。 */
const X_TICKS = [0, 25, 50, 75, 99]

interface CurveProps {
  /** 断言用的名字，写在 data-curve 上 */
  name: string
  label: string
  /** 100 张快照的值；损失已做滑动平均 */
  values: ArrayLike<number>
  /** 当前快照下标（0..99）：只画到这一步 */
  index: number
  yMax: number
  yTicks: number[]
  /** 纵轴刻度的写法 */
  format: (v: number) => string
  /** 当前位置读数的写法 */
  valueFormat: (v: number) => string
}

/**
 * 一条随快照推进的曲线：整条结果用淡色垫底，已看过的部分用强调色，圆点标出当前快照。
 */
function Curve({ name, label, values, index, yMax, yTicks, format, valueFormat }: CurveProps) {
  const n = values.length
  const px = (i: number) => M.l + (i / (n - 1)) * PW
  const py = (v: number) => M.t + (1 - Math.min(Math.max(v, 0), yMax) / yMax) * PH
  const line = (from: number, to: number) => {
    let s = ''
    for (let i = from; i <= to; i++) s += `${px(i).toFixed(1)},${py(values[i]).toFixed(1)} `
    return s
  }
  // 整条曲线只算一次；已回放的部分每推进一步重算一次。
  const whole = useMemo(() => line(0, n - 1), [values, yMax])
  const shown = useMemo(() => line(0, index), [values, yMax, index])
  const cx = px(index)
  const cy = py(values[index])
  const labelX = Math.min(Math.max(cx, M.l + 18), M.l + PW - 18)
  const labelY = cy - 8 < M.t + 8 ? cy + 15 : cy - 8
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="min-h-0 w-full flex-1" role="img" aria-label={label} data-curve={name} data-progress={index} data-points={n}>
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={M.l} x2={M.l + PW} y1={py(v)} y2={py(v)} stroke={T.line} strokeWidth={1} />
          <text x={M.l - 6} y={py(v) + 3.5} textAnchor="end" fontSize={10} fill={T.muted} fontFamily={FONT}>
            {format(v)}
          </text>
        </g>
      ))}
      <line x1={M.l} y1={M.t} x2={M.l} y2={M.t + PH} stroke={T.muted} strokeWidth={1} />
      <line x1={M.l} y1={M.t + PH} x2={M.l + PW} y2={M.t + PH} stroke={T.muted} strokeWidth={1} />
      {X_TICKS.map((i) => (
        <text key={i} data-x-tick={i + 1} x={px(i)} y={M.t + PH + 13} textAnchor="middle" fontSize={10} fill={T.muted} fontFamily={FONT}>
          {i + 1}
        </text>
      ))}
      <text data-axis-label="x" x={M.l + PW / 2} y={H - 3} textAnchor="middle" fontSize={11} fill={T.muted} fontFamily={FONT}>
        快照
      </text>
      <polyline points={whole} fill="none" stroke={T.muted} strokeOpacity={0.4} strokeWidth={1.2} strokeLinejoin="round" />
      <polyline points={shown} fill="none" stroke={T.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <line x1={cx} x2={cx} y1={M.t + PH} y2={cy} stroke={T.pos} strokeWidth={1} strokeDasharray="3 3" />
      <circle cx={cx} cy={cy} r={3.5} fill={T.pos} stroke={T.panel} strokeWidth={1.5} />
      <text x={labelX} y={labelY} textAnchor="middle" fontSize={11} fill={T.fg} fontFamily={FONT}>
        {valueFormat(values[index])}
      </text>
    </svg>
  )
}

/** 曲线卡片：等大正方形，头部给出当前读数；底部不再另加底栏，图表占满剩余区域。 */
export function CurveCard({ title, note, ...curve }: { title: string; note: string } & CurveProps) {
  return (
    <DemoCard
      cardKey={`curve-${curve.name}`}
      title={title}
      description={<span className="tabular-nums">{note}</span>}
    >
      <Curve {...curve} />
    </DemoCard>
  )
}
