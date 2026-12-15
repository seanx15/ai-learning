import { useEffect, useRef } from 'react'
import katex from 'katex'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import type { Theme } from '../../../theme'
import { readColor } from './colors'
import { SNAPSHOTS, TRACE } from './data'

const [N_IN, N_HIDDEN] = TRACE.model.sizes
const SIDE = 28
/** 四排八列：32 个隐藏神经元各一张 28×28 的第一层权重图。 */
const COLS = 8
/** 主图 1×（245×121）；HoverCard 放大版 2×（490×242，gap 也翻倍）。 */
const LAYOUTS = {
  main: { scale: 1, gap: 3, width: 245, height: 121 },
  zoom: { scale: 2, gap: 6, width: 490, height: 242 },
} as const
type WeightVariant = keyof typeof LAYOUTS
const tex = (src: string) => katex.renderToString(src, { throwOnError: false })
const W_TEX = tex('W^{(1)}')

/**
 * 第一层权重的可视化：每个隐藏神经元的 784 个权重按输入图的位置排成一张 28×28 的图，
 * 正权重用 --pos、负权重用 --neg，不透明度按绝对值（同一张快照内统一取最大值归一）。
 * 主图（variant="main"）嵌在一次前向里；放大版（variant="zoom"）用同一份绘制逻辑、2 倍尺寸。
 */
export function WeightGrid({ index, theme, variant = 'main' }: { index: number; theme: Theme; variant?: WeightVariant }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { scale, gap, width, height } = LAYOUTS[variant]
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const W = SNAPSHOTS.at(index).W[0]
    const pos = readColor('--pos')
    const neg = readColor('--neg')
    let max = 0
    for (let i = 0; i < W.length; i++) {
      const v = Math.abs(W[i])
      if (v > max) max = v
    }
    ctx.clearRect(0, 0, width, height)
    ctx.globalAlpha = 1
    ctx.fillStyle = readColor('--panel')
    for (let o = 0; o < N_HIDDEN; o++) {
      ctx.fillRect((o % COLS) * (SIDE * scale + gap), Math.floor(o / COLS) * (SIDE * scale + gap), SIDE * scale, SIDE * scale)
    }
    for (let o = 0; o < N_HIDDEN; o++) {
      const ox = (o % COLS) * (SIDE * scale + gap)
      const oy = Math.floor(o / COLS) * (SIDE * scale + gap)
      for (let i = 0; i < N_IN; i++) {
        const v = W[o * N_IN + i]
        const t = max > 0 ? Math.min(1, Math.abs(v) / max) : 0
        if (t < 0.02) continue
        ctx.globalAlpha = t
        ctx.fillStyle = v > 0 ? pos : neg
        ctx.fillRect(ox + (i % SIDE) * scale, oy + Math.floor(i / SIDE) * scale, scale, scale)
      }
    }
    ctx.globalAlpha = 1
  }, [index, theme, scale, gap, width, height])
  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      className={variant === 'zoom' ? 'h-auto w-[490px] max-w-full' : 'h-auto w-[245px] max-w-full'}
      role="img"
      aria-label={
        variant === 'zoom'
          ? `第一层权重放大图：${N_HIDDEN} 个隐藏神经元各一张 28×28 的图，第 ${index + 1} / ${SNAPSHOTS.length} 张快照`
          : `第一层权重：${N_HIDDEN} 个隐藏神经元各一张 28×28 的图，第 ${index + 1} / ${SNAPSHOTS.length} 张快照`
      }
      data-weight-snapshot={index}
      data-weight-zoom-canvas={variant === 'zoom' ? 'true' : undefined}
    />
  )
}

/**
 * 悬停/键盘聚焦主权重图 → 官方 HoverCard 弹出 2 倍放大版。
 * 触发区是原生 button（无可见按钮外观、不改变单行布局）；弹出层随当前快照更新，窄屏等比缩小不溢出。
 */
export function WeightZoom({ index, theme }: { index: number; theme: Theme }) {
  return (
    <HoverCard>
      <HoverCardTrigger
        delay={150}
        closeDelay={120}
        render={
          <button
            type="button"
            className="inline-flex cursor-zoom-in appearance-none rounded-md border-0 bg-transparent p-0 align-top focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            aria-label={`放大查看第一层权重图（第 ${index + 1} / ${SNAPSHOTS.length} 张快照）`}
            data-weight-zoom-trigger="true"
          />
        }
      >
        <WeightGrid index={index} theme={theme} />
      </HoverCardTrigger>
      <HoverCardContent
        side="top"
        align="center"
        sideOffset={8}
        className="w-auto max-w-[calc(100vw-1rem)] p-3"
        data-weight-zoom="true"
        data-weight-snapshot={index}
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-xs font-semibold">
              第一层权重 <span dangerouslySetInnerHTML={{ __html: W_TEX }} />
            </span>
            <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
              快照 {index + 1} / {SNAPSHOTS.length}
            </span>
          </div>
          <WeightGrid index={index} theme={theme} variant="zoom" />
          <p className="max-w-[490px] text-[11px] leading-relaxed text-muted-foreground">
            每个隐藏神经元的 {N_IN} 个权重排成一张 28×28 的图；<span className="text-pos">正</span>、<span className="text-neg">负</span>
            各用一种颜色，越深绝对值越大。
          </p>
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
