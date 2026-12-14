import { memo } from 'react'
import katex from 'katex'
import type { Theme } from '../../../theme'
import { SAMPLES, TRACE } from './data'
import { FONT, T } from './MathText'
import { WeightGrid } from './WeightGrid'

const [N_IN, N_HIDDEN, N_OUT] = TRACE.model.sizes
const tex = (src: string) => katex.renderToString(src, { throwOnError: false })
const INPUT_LABEL = tex('a_i')
const WEIGHT_LABEL = tex('W^{(1)}')
const HIDDEN_LABEL = tex('a_j')
const OUTPUT_LABEL = tex('a_k')
const E_TEX = tex('E')
const ARROW = '→'

/** 输入图：28×28 的灰度图，灰度用 --fg 加透明度表示，深浅主题都自适应。 */
const CELL = 4
const TILE = 28 * CELL

const InputImage = memo(function InputImage({ index }: { index: number }) {
  const sample = SAMPLES[index]
  return (
    <svg
      viewBox={`0 0 ${TILE} ${TILE}`}
      className="w-[84px] shrink-0"
      role="img"
      aria-label={`输入图像：28×28 灰度图，真实数字是 ${sample.label}`}
    >
      <rect x={0.5} y={0.5} width={TILE - 1} height={TILE - 1} fill="none" stroke={T.line} strokeWidth={1} />
      <g shapeRendering="crispEdges">
        {Array.from(sample.gray, (v, i) =>
          v === 0 ? null : (
            <rect
              key={i}
              x={(i % 28) * CELL}
              y={Math.floor(i / 28) * CELL}
              width={CELL}
              height={CELL}
              fill={T.fg}
              fillOpacity={v / 255}
            />
          ),
        )}
      </g>
    </svg>
  )
})

/** 隐藏层：32 个神经元的输出，8 列 × 4 行；底色越深输出越大，格子里写出数值。 */
function HiddenGrid({ hidden }: { hidden: Float64Array }) {
  return (
    <div className="grid grid-cols-8 gap-[3px]" role="img" aria-label={`隐藏层 ${N_HIDDEN} 个神经元的输出`}>
      {Array.from(hidden, (v, i) => (
        <div
          key={i}
          className="flex size-[24px] items-center justify-center rounded-[3px] border border-line text-[9px] tabular-nums"
          style={{
            background: `color-mix(in srgb, var(--primary) ${Math.round(v * 100)}%, transparent)`,
            // 底色接近强调色时换成强调色上的文字色，两种主题下都读得清。
            color: v > 0.7 ? 'var(--on-accent)' : undefined,
          }}
          data-hidden-unit={i}
        >
          {v.toFixed(2)}
        </div>
      ))}
    </div>
  )
}

/** 输出层：10 个神经元的输出条形；圈出的数字是目标，三角标出预测。 */
const ROW = 23
const TOP = 12
const BAR_X = 24
const BAR_W = 96

function OutputBars({ out, target, predict }: { out: Float64Array; target: number; predict: number }) {
  return (
    <svg
      viewBox={`0 0 180 ${TOP + N_OUT * ROW}`}
      className="w-[180px] shrink-0"
      role="img"
      aria-label={`输出层 ${N_OUT} 个神经元的输出，目标是 ${target}，预测是 ${predict}`}
    >
      {Array.from(out, (v, k) => {
        const cy = TOP + k * ROW + ROW / 2
        return (
          <g key={k} data-output-unit={k} data-target={k === target ? true : undefined} data-predict={k === predict ? true : undefined}>
            <rect x={BAR_X} y={cy - 6} width={BAR_W} height={12} rx={3} fill={T.soft} />
            <rect x={BAR_X} y={cy - 6} width={Math.max(0, Math.min(1, v)) * BAR_W} height={12} rx={3} fill={T.accent} />
            <text
              x={BAR_X + BAR_W + 6}
              y={cy + 4}
              fontSize={11}
              fill={T.fg}
              fontFamily={FONT}
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {v.toFixed(3)}
            </text>
            <text
              x={10}
              y={cy + 4.5}
              textAnchor="middle"
              fontSize={13}
              fontWeight={k === target ? 700 : 400}
              fill={k === target ? T.pos : T.fg}
              fontFamily={FONT}
            >
              {k}
            </text>
            {k === target && <circle cx={10} cy={cy} r={8.5} fill="none" stroke={T.pos} strokeWidth={1.5} />}
            {k === predict && <polygon points={`162,${cy} 171,${cy - 5.5} 171,${cy + 5.5}`} fill={T.accent} />}
          </g>
        )
      })}
    </svg>
  )
}

interface Props {
  /** 当前测试样本的下标 */
  sample: number
  /** 当前快照下标（0..99）；权重图跟着它更新 */
  snapshot: number
  theme: Theme
  hidden: Float64Array
  out: Float64Array
  predict: number
  target: number
  /** 这个样本的半平方误差 */
  loss: number
}

/**
 * 一次前向：输入图 → 第一层权重图（8 列 × 4 行，每张对应一个隐藏神经元）→ 隐藏输出（8 列 × 4 行）
 * → 输出条形。第一层权重图放在输入与隐藏输出之间，与两侧用箭头和标签衔接。
 */
export function NetworkView({ sample, snapshot, theme, hidden, out, predict, target, loss }: Props) {
  return (
    <section className="flex min-w-0 flex-1 flex-col gap-2 bg-panel p-3" data-network>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-xs font-semibold">一次前向</span>
        <span className="flex flex-wrap items-baseline gap-x-3 text-[11px] text-muted-foreground tabular-nums">
          <span data-readout="predict">
            预测 {predict} · 目标 {target}
            {predict === target ? '（认对）' : '（认错）'}
          </span>
          <span data-readout="loss">
            平方误差 <span dangerouslySetInnerHTML={{ __html: E_TEX }} /> = {loss.toFixed(4)}
          </span>
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-3" data-forward-flow>
        <figure className="flex flex-col items-center gap-1">
          <InputImage index={sample} />
          <figcaption className="text-[11px] text-muted-foreground">
            输入 <span dangerouslySetInnerHTML={{ __html: INPUT_LABEL }} />
          </figcaption>
        </figure>
        <span aria-hidden className="text-xs text-muted-foreground">{ARROW}</span>
        <figure className="flex min-w-0 flex-col items-center gap-1" data-weight-figure>
          <WeightGrid index={snapshot} theme={theme} />
          <figcaption className="text-center text-[11px] leading-snug text-muted-foreground">
            <span className="text-fg">第一层权重</span> <span dangerouslySetInnerHTML={{ __html: WEIGHT_LABEL }} />：{N_HIDDEN} 个隐藏神经元各一张 28×28 图
          </figcaption>
        </figure>
        <span aria-hidden className="text-xs text-muted-foreground">{ARROW}</span>
        <figure className="flex flex-col items-center gap-1">
          <HiddenGrid hidden={hidden} />
          <figcaption className="text-[11px] text-muted-foreground">
            隐藏输出 <span dangerouslySetInnerHTML={{ __html: HIDDEN_LABEL }} />
          </figcaption>
        </figure>
        <span aria-hidden className="text-xs text-muted-foreground">{ARROW}</span>
        <figure className="flex flex-col items-center gap-1">
          <OutputBars out={out} target={target} predict={predict} />
          <figcaption className="text-[11px] text-muted-foreground">
            输出 <span dangerouslySetInnerHTML={{ __html: OUTPUT_LABEL }} />
          </figcaption>
        </figure>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground" data-weight-legend>
        每个隐藏神经元的 {N_IN} 个权重排成一张 28×28 的图；<span className="text-pos">正</span>、<span className="text-neg">负</span>
        各用一种颜色，越深绝对值越大。方块的底色越深、条形越长，输出越大；<span className="text-pos">圈出的数字</span>是目标，
        <span className="text-highlight">三角</span>标出预测。
      </p>
    </section>
  )
}
