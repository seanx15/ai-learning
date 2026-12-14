import { useEffect, useRef } from 'react'
import type { Theme } from '../../../theme'
import { readColor } from './colors'
import { SNAPSHOTS, TRACE } from './data'

const [N_IN, N_HIDDEN] = TRACE.model.sizes
const SIDE = 28
/** 四排八列：32 个隐藏神经元各一张 28×28 的第一层权重图。 */
const COLS = 8
const ROWS = 4
const SCALE = 1
const GAP = 3
const WIDTH = COLS * SIDE * SCALE + (COLS - 1) * GAP
const HEIGHT = ROWS * SIDE * SCALE + (ROWS - 1) * GAP

/**
 * 第一层权重的可视化：每个隐藏神经元的 784 个权重按输入图的位置排成一张 28×28 的图，
 * 正权重用 --pos、负权重用 --neg，不透明度按绝对值（同一张快照内统一取最大值归一）。
 * 嵌在一次前向里，放在输入图与隐藏输出之间；随当前快照更新。
 */
export function WeightGrid({ index, theme }: { index: number; theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null)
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
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    ctx.globalAlpha = 1
    ctx.fillStyle = readColor('--panel')
    for (let o = 0; o < N_HIDDEN; o++) {
      ctx.fillRect((o % COLS) * (SIDE * SCALE + GAP), Math.floor(o / COLS) * (SIDE * SCALE + GAP), SIDE * SCALE, SIDE * SCALE)
    }
    for (let o = 0; o < N_HIDDEN; o++) {
      const ox = (o % COLS) * (SIDE * SCALE + GAP)
      const oy = Math.floor(o / COLS) * (SIDE * SCALE + GAP)
      for (let i = 0; i < N_IN; i++) {
        const v = W[o * N_IN + i]
        const t = max > 0 ? Math.min(1, Math.abs(v) / max) : 0
        if (t < 0.02) continue
        ctx.globalAlpha = t
        ctx.fillStyle = v > 0 ? pos : neg
        ctx.fillRect(ox + (i % SIDE) * SCALE, oy + Math.floor(i / SIDE) * SCALE, SCALE, SCALE)
      }
    }
    ctx.globalAlpha = 1
  }, [index, theme])
  return (
    <canvas
      ref={ref}
      width={WIDTH}
      height={HEIGHT}
      className="h-auto w-[245px] max-w-full"
      role="img"
      aria-label={`第一层权重：${N_HIDDEN} 个隐藏神经元各一张 28×28 的图，第 ${index + 1} / ${SNAPSHOTS.length} 张快照`}
      data-weight-snapshot={index}
    />
  )
}
