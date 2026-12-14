import { useId, useMemo } from 'react'
import { contourPath, contourSegments, joinSegments, sampleGrid, type Grid, type Point } from './contour'
import { Arrow, FONT, MathText, T } from './MathText'
import { BIAS, START, lossAt } from './trajectory'

const VIEW_W = 560
// 底部多留一点空白给右下角的三维开关，避免盖住横轴刻度和轴名；坐标区与刻度位置不变。
const VIEW_H = 596
const M = { l: 62, r: 18, t: 18, b: 58 }
const PW = VIEW_W - M.l - M.r
const PH = PW

/** 等高线图的取值范围：横轴 w_1，纵轴 w_2。 */
export const BOX = { x0: -4, y0: -4, x1: 8, y1: 8 }
/** 每 1 个权重单位对应的像素数；两个轴相同，方向才不会被拉伸。 */
const UNIT = PW / (BOX.x1 - BOX.x0)
const TICKS = [-4, -2, 0, 2, 4, 6, 8]
const GRID_N = 97

/** 等高线从 0.25 到 1.00，每隔 0.05 一条；每 0.25 加粗并标出数值。 */
const LEVEL_COUNT = 16
const LEVELS = Array.from({ length: LEVEL_COUNT }, (_, i) => (25 + 5 * i) / 100)
const isMajor = (i: number) => i % 5 === 0
/** 与二维图共用的等高线层级；三维损失曲面也用它，保证两边的 level 完全一致。 */
export const CONTOUR_LEVELS = LEVELS
export const isMajorContour = (i: number) => isMajor(i)

/** 损失最小点：对逻辑与、固定偏置 w0 = −1.5，在 (1, 1)。 */
const MINIMUM: [number, number] = [1, 1]

const sx = (v: number) => M.l + (v - BOX.x0) * UNIT
const sy = (v: number) => M.t + PH - (v - BOX.y0) * UNIT

interface Layer {
  level: number
  major: boolean
  d: string
}

let grid: Grid | null = null
/** 等高线只和固定的偏置 w0 = BIAS 有关，网格算一次就够。 */
function contourGrid(): Grid {
  if (!grid) grid = sampleGrid((w1, w2) => lossAt(w1, w2, BIAS), BOX, GRID_N, GRID_N)
  return grid
}

let layers: Layer[] | null = null
function contourLayers(): Layer[] {
  if (layers) return layers
  const g = contourGrid()
  layers = LEVELS.map((level, i) => ({
    level,
    major: isMajor(i),
    d: contourPath(g, level, (x, y) => [sx(x), sy(y)]),
  }))
  return layers
}

/** 一条等高线的权重坐标折线（与二维图同一套网格、level 和 marching squares 结果）。 */
export function contourPolylines(level: number): Point[][] {
  return joinSegments(contourSegments(contourGrid(), level))
}

let labelSpots: { level: number; x: number; y: number }[] | null = null
/** 加粗的等高线沿"谷底 → 右上"的射线标数值：这条射线上损失单调上升，间距均匀。 */
function contourLabels() {
  if (labelSpots) return labelSpots
  labelSpots = LEVELS.filter((_, i) => isMajor(i)).map((level) => {
    let lo = 0
    let hi = 8
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2
      if (lossAt(MINIMUM[0] + mid, MINIMUM[1] + mid, BIAS) < level) lo = mid
      else hi = mid
    }
    const t = (lo + hi) / 2
    return { level, x: sx(MINIMUM[0] + t), y: sy(MINIMUM[1] + t) }
  })
  return labelSpots
}

export interface StepArrow {
  /** 箭头起点（权重坐标） */
  from: [number, number]
  /** 修正量（方向），未乘学习率 */
  dir: [number, number]
  /** 箭头伸出的比例 0…1 */
  grow: number
}

const ARROW_MIN = 26
const ARROW_MAX = 130
/** 修正量的长度不小于 ARROW_MIN；方向本身很短时按比例缩短，到谷底附近自然消失。 */
const DIR_REF = 0.05

interface Props {
  /** 已走过的点，含起点 */
  trail: number[][]
  point: [number, number]
  arrow: StepArrow | null
  lr: number
}

/** 损失 E 在 (w_1, w_2) 平面上的等高线，加上当前点、修正量和下山轨迹。 */
export function ContourPlot({ trail, point, arrow, lr }: Props) {
  const clipId = useId()
  const contours = useMemo(contourLayers, [])
  const labels = useMemo(contourLabels, [])
  const px = sx(point[0])
  const py = sy(point[1])

  // 箭头长度跟着下一步的步长 η·g 走；太短时放大到最小长度，方向仍然看得见；
  // 修正量本身趋近于零（谷底）时，箭头按比例缩到没有。
  let tip: { x: number; y: number } | null = null
  if (arrow && arrow.grow > 0) {
    const dx = arrow.dir[0] * lr * UNIT
    const dy = -arrow.dir[1] * lr * UNIT
    const natural = Math.hypot(dx, dy)
    if (natural > 1e-9) {
      const floor = ARROW_MIN * Math.min(1, Math.hypot(arrow.dir[0], arrow.dir[1]) / DIR_REF)
      const len = Math.min(ARROW_MAX, Math.max(floor, natural)) * arrow.grow
      if (len > 1.5) {
        tip = { x: sx(arrow.from[0]) + (dx / natural) * len, y: sy(arrow.from[1]) + (dy / natural) * len }
      }
    }
  }

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      className="h-auto w-full"
      role="img"
      aria-label="损失等高线图：横轴 w₁、纵轴 w₂，当前点、修正量和下山轨迹"
      data-descent-plot
      data-trail={trail.length}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={M.l} y={M.t} width={PW} height={PH} />
        </clipPath>
      </defs>

      {/* 网格与边框 */}
      {TICKS.map((v) => (
        <g key={v}>
          <line x1={sx(v)} y1={M.t} x2={sx(v)} y2={M.t + PH} stroke={T.line} strokeWidth={1} />
          <line x1={M.l} y1={sy(v)} x2={M.l + PW} y2={sy(v)} stroke={T.line} strokeWidth={1} />
        </g>
      ))}
      <rect x={M.l} y={M.t} width={PW} height={PH} fill="none" stroke={T.muted} strokeWidth={1.2} opacity={0.7} />

      {/* 固定 w0 下的等高线 */}
      {contours.map((layer) => (
        <path
          key={layer.level}
          d={layer.d}
          fill="none"
          stroke={T.muted}
          strokeWidth={layer.major ? 1.7 : 1}
          opacity={layer.major ? 0.95 : 0.6}
          strokeLinejoin="round"
        />
      ))}
      {labels.map((label) => (
        <text
          key={label.level}
          x={label.x}
          y={label.y + 5}
          textAnchor="middle"
          fontSize={14}
          fill={T.fg}
          fontFamily={FONT}
          stroke={T.panel}
          strokeWidth={5}
          strokeLinejoin="round"
          paintOrder="stroke"
        >
          {label.level.toFixed(2)}
        </text>
      ))}

      {/* 谷底：固定偏置下的损失最小点 */}
      <g data-valley="true" stroke={T.fg} strokeWidth={1.6} strokeLinecap="round" opacity={0.8}>
        <line x1={sx(MINIMUM[0]) - 5} y1={sy(MINIMUM[1]) - 5} x2={sx(MINIMUM[0]) + 5} y2={sy(MINIMUM[1]) + 5} />
        <line x1={sx(MINIMUM[0]) - 5} y1={sy(MINIMUM[1]) + 5} x2={sx(MINIMUM[0]) + 5} y2={sy(MINIMUM[1]) - 5} />
      </g>

      {/* 轨迹、起点、修正量和当前点都裁在图框里 */}
      <g clipPath={`url(#${clipId})`}>
        <polyline
          points={trail.map(([x, y]) => `${sx(x).toFixed(2)},${sy(y).toFixed(2)}`).join(' ')}
          fill="none"
          stroke={T.accent}
          strokeWidth={2.2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {trail.map(([x, y], i) => (
          <circle key={i} cx={sx(x)} cy={sy(y)} r={2.4} fill={T.accent} />
        ))}
        <circle cx={sx(START[0])} cy={sy(START[1])} r={5.5} fill={T.panel} stroke={T.accent} strokeWidth={2} />
        {tip && <Arrow from={{ x: sx(arrow!.from[0]), y: sy(arrow!.from[1]) }} to={tip} color={T.pos} width={2.6} head={12} />}
        <circle cx={px} cy={py} r={13} fill={T.pos} opacity={0.16} />
        <circle cx={px} cy={py} r={6.5} fill={T.pos} stroke={T.panel} strokeWidth={2} />
      </g>

      {/* 刻度与轴名 */}
      {TICKS.map((v) => (
        <g key={`tick-${v}`}>
          <text x={sx(v)} y={M.t + PH + 20} textAnchor="middle" fontSize={14} fill={T.muted} fontFamily={FONT}>
            {v}
          </text>
          <text x={M.l - 8} y={sy(v) + 5} textAnchor="end" fontSize={14} fill={T.muted} fontFamily={FONT}>
            {v}
          </text>
        </g>
      ))}
      <MathText x={M.l + PW / 2} y={M.t + PH + 44} size={20}>
        {'w_1'}
      </MathText>
      <g transform={`rotate(-90 20 ${M.t + PH / 2})`}>
        <MathText x={20} y={M.t + PH / 2} size={20}>
          {'w_2'}
        </MathText>
      </g>
    </svg>
  )
}
