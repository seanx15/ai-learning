import katex from 'katex'
import { DemoCard } from '../../../ui/DemoCards'

const W = 200
const H = 130
const LEFT = 34
const RIGHT = 10
const TOP = 14
const BOTTOM = 26
const PLOT_W = W - LEFT - RIGHT
const PLOT_H = H - TOP - BOTTOM
const FONT = 'var(--font-sans)'
const E_TEX = katex.renderToString('E', { throwOnError: false })
const fmt = (v: number, digits: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(digits)

/** 坐标轴上取整的上限：损失的最大值落在 0.05、0.1、0.2、0.5 的整数倍上。 */
function niceMax(v: number): number {
  const step = v <= 0.1 ? 0.05 : v <= 0.3 ? 0.1 : v <= 0.6 ? 0.2 : 0.5
  return Math.max(0.05, Math.ceil(v / step - 1e-9) * step)
}

interface Props {
  /** 当前权重下当前样本的损失 E */
  loss: number
  /** 损失读数是否已算出 */
  known: boolean
  /** 第 0 项是开始训练前当前样本的损失，其后每完成一步记一项：该步所用样本更新后的 E */
  history: number[]
}

/**
 * 损失读数与训练曲线：E 是当前样本的损失，与代码面板的 E 和画布损失表一致；
 * 每完成一次训练步，记下这一步所用样本更新后的 E。逐样本更新时曲线会随样本和步数起伏，整体向下。
 */
export function LossPanel({ loss, known, history }: Props) {
  const steps = Math.max(history.length - 1, 0)
  const xMax = Math.max(steps, 4)
  const yMax = niceMax(Math.max(...history, 0))
  const px = (i: number) => LEFT + (i / xMax) * PLOT_W
  const py = (v: number) => TOP + (1 - v / yMax) * PLOT_H
  const last = history.length - 1
  const lastX = last >= 0 ? px(last) : 0
  const lastY = last >= 0 ? py(history[last]) : 0
  const labelAbove = lastY - 7 > TOP + 6
  // 贴着左端或右端的读数向内排，不压住坐标轴和刻度。
  const nearLeft = lastX < LEFT + 20
  const nearRight = lastX > W - RIGHT - 20
  return (
    <DemoCard
      cardKey="loss"
      data-loss-steps={steps}
      title="损失"
      description={
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span>
            <span className="text-muted-foreground">当前样本 </span>
            <span className="tabular-nums" data-loss-readout>
              <span dangerouslySetInnerHTML={{ __html: E_TEX }} /> = {known ? fmt(loss, 4) : '?'}
            </span>
          </span>
          <span className="text-[0.72em] text-muted-foreground" data-loss-curve-label>曲线：每步更新后当前样本的损失</span>
        </span>
      }
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" role="img" aria-label={`每步更新后当前样本的损失，共 ${steps} 步`}>
        {/* 坐标轴用次级文字色（深色下浅灰、浅色下深灰）；只用 --line 的边框色在暗色下几乎看不见。 */}
        <line x1={LEFT} y1={TOP} x2={LEFT} y2={H - BOTTOM} stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.7} />
        <line x1={LEFT} y1={H - BOTTOM} x2={W - RIGHT} y2={H - BOTTOM} stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.7} />
        <text x={LEFT - 5} y={TOP + 4} textAnchor="end" fontSize={9} fill="var(--muted-foreground)" fontFamily={FONT}>
          {fmt(yMax, 2)}
        </text>
        <text x={W - RIGHT} y={H - 8} textAnchor="end" fontSize={9} fill="var(--muted-foreground)" fontFamily={FONT}>
          {xMax}
        </text>
        <text x={LEFT + PLOT_W / 2} y={H - 8} textAnchor="middle" fontSize={9} fill="var(--muted-foreground)" fontFamily={FONT}>
          训练步
        </text>
        {steps === 0 ? (
          <text x={LEFT + PLOT_W / 2} y={TOP + PLOT_H / 2} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)" fontFamily={FONT}>
            完成一步后记录当前样本的损失
          </text>
        ) : (
          <polyline
            points={history.map((v, i) => `${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="var(--primary)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        {history.map((v, i) => (
          <circle key={i} cx={px(i)} cy={py(v)} r={i === last ? 3.2 : 2} fill="var(--primary)" />
        ))}
        {last >= 0 && (
          <text
            x={nearLeft ? lastX + 6 : nearRight ? lastX - 6 : lastX}
            y={labelAbove ? lastY - 7 : lastY + 14}
            textAnchor={nearLeft ? 'start' : nearRight ? 'end' : 'middle'}
            fontSize={10}
            fill="var(--fg)"
            fontFamily={FONT}
          >
            {fmt(history[last], 3)}
          </text>
        )}
      </svg>
    </DemoCard>
  )
}
