import { sigmoid } from '../../../engine/models'
import { FONT, Label, MathText, T } from './MathText'

const W = 440
const H = 280
const X0 = 52
const X1 = 414
const Y1 = 28
const Y0 = 232

/** z 从 −5 到 5，纵轴是 g(z) 从 0 到 1；只画坐标轴和函数，不画柱/面积。 */
const sx = (z: number) => X0 + ((z + 5) / 10) * (X1 - X0)
const sy = (v: number) => Y0 - v * (Y0 - Y1)

const Z_TICKS = [-5, -2, 0, 2, 5]
const Y_TICKS = [0, 0.5, 1]
const CURVE = Array.from({ length: 121 }, (_, i) => {
  const z = -5 + (10 * i) / 120
  return `${sx(z).toFixed(2)},${sy(sigmoid(z)).toFixed(2)}`
}).join(' ')

/**
 * sigmoid 函数图像：横轴 z 取 ±5，纵轴 0–1；两条虚线是 y=0、y=1 的渐近线。
 * 静态 SVG，颜色全部走主题变量（曲线用 --neg 蓝）。
 */
export function SigmoidFigure() {
  const cx = sx(0)
  const cy = sy(0.5)
  return (
    <figure data-sigmoid-figure className="m-0 flex w-full max-w-[460px] flex-col items-center gap-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="sigmoid 函数图像：S 形曲线，输出在 0 到 1 之间，各处有斜率；两头趋于平缓"
      >
        {/* y=0、y=1 的渐近线 */}
        <g stroke={T.muted} strokeWidth={1.2} strokeDasharray="4 5" opacity={0.7}>
          <line x1={X0} y1={sy(0)} x2={X1} y2={sy(0)} />
          <line x1={X0} y1={sy(1)} x2={X1} y2={sy(1)} />
        </g>
        {/* 坐标轴 */}
        <line x1={X0} y1={Y1 - 10} x2={X0} y2={Y0 + 8} stroke={T.muted} strokeWidth={1.6} />
        <polygon points={`${X0 - 5},${Y1 - 8} ${X0 + 5},${Y1 - 8} ${X0},${Y1 - 18}`} fill={T.muted} />
        <line x1={X0 - 8} y1={Y0} x2={X1 + 10} y2={Y0} stroke={T.muted} strokeWidth={1.6} />
        <polygon points={`${X1 + 8},${Y0 - 5} ${X1 + 8},${Y0 + 5} ${X1 + 18},${Y0}`} fill={T.muted} />
        {/* z 轴刻度 */}
        {Z_TICKS.map((z) => (
          <g key={`z-${z}`}>
            <line x1={sx(z)} y1={Y0} x2={sx(z)} y2={Y0 + 6} stroke={T.muted} strokeWidth={1.2} />
            <text x={sx(z)} y={Y0 + 23} textAnchor="middle" fontSize={14} fill={T.muted} fontFamily={FONT}>
              {z}
            </text>
          </g>
        ))}
        {/* 输出轴刻度 */}
        {Y_TICKS.map((v) => (
          <g key={`y-${v}`}>
            <line x1={X0 - 6} y1={sy(v)} x2={X0} y2={sy(v)} stroke={T.muted} strokeWidth={1.2} />
            <text x={X0 - 11} y={sy(v) + 5} textAnchor="end" fontSize={14} fill={T.muted} fontFamily={FONT}>
              {v}
            </text>
          </g>
        ))}
        {/* S 形曲线 */}
        <polyline points={CURVE} fill="none" stroke={T.neg} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
        {/* (0, 0.5) 点 */}
        <circle cx={cx} cy={cy} r={4.5} fill={T.neg} stroke={T.panel} strokeWidth={1.6} />
        <Label x={cx + 10} y={cy - 9} size={13} color={T.muted}>
          (0, 0.5)
        </Label>
        {/* 轴名 */}
        <MathText x={X0 + 8} y={Y1 - 6} size={19} anchor="start">
          {'g(z)'}
        </MathText>
        <MathText x={X1 - 8} y={Y0 - 12} size={20} anchor="end">
          {'z'}
        </MathText>
      </svg>
      <figcaption className="text-center text-xs leading-relaxed text-muted-foreground">
        sigmoid 函数：输出在 0 到 1 之间，各处都有斜率；两头趋于平缓。
      </figcaption>
    </figure>
  )
}
