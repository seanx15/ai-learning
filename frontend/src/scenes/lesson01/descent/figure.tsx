import { Arrow, Label, MathText, T } from './MathText'

const W = 520
const H = 300
const AX = 64
const TOP = 26
const BASE = 250
const W_MAX = 6.2
const E_MAX = 3.3

const sx = (w: number) => AX + (w / W_MAX) * (W - 64 - 34)
const sy = (e: number) => BASE - (e / E_MAX) * (BASE - TOP)

/** 损失曲线：E(w) = ½·c·(w − w*)²，一个权重的平方误差。 */
const STAR = 4
const CURV = 0.4
const curve = (w: number) => 0.5 * CURV * (w - STAR) ** 2
const slope = (w: number) => CURV * (w - STAR)

/** 曲线上的一点，以及沿修正量走一步之后的位置。 */
const W_FROM = 1
const LR = 1.5
const E_FROM = curve(W_FROM)
/** 修正量 Δw = −∂E/∂w。 */
const DW = -slope(W_FROM)
const W_TO = W_FROM + LR * DW
const E_TO = curve(W_TO)

// 曲线从 w = 0.6 画起：再往左就和切线贴在一起，"切线"的标注也会压到曲线上。
const CURVE_FROM = 0.6
const SAMPLES = Array.from({ length: 113 }, (_, i) => CURVE_FROM + (i * (W_MAX - CURVE_FROM)) / 112)
const curvePath = SAMPLES.map((w, i) => `${i === 0 ? 'M' : 'L'}${sx(w).toFixed(2)} ${sy(curve(w)).toFixed(2)}`).join('')

/** 切线：从 w = 0.15 画到与横轴相交。 */
const TANGENT_FROM = 0.15
const TANGENT_TO = W_FROM + E_FROM / -slope(W_FROM)
const tangent = (w: number) => E_FROM + slope(W_FROM) * (w - W_FROM)

const p0 = { x: sx(W_FROM), y: sy(E_FROM) }
const p1 = { x: sx(W_TO), y: sy(E_TO) }
const GUIDE = { stroke: T.muted, strokeWidth: 1.2, strokeDasharray: '3 4', opacity: 0.7 }

/**
 * 平方误差与最速下降的 1D 示意：其余权重固定，只看损失随 w_i 的变化；
 * 曲线上一点的切线斜率是 −Δw_i，沿修正量 Δw_i 走一步 η·Δw_i，新位置的损失更低。
 */
export function DescentFigure() {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[520px]" role="img" aria-label="损失曲线上的切线与下降步">
      {/* 坐标轴 */}
      <Arrow from={{ x: AX, y: BASE + 8 }} to={{ x: AX, y: TOP - 12 }} color={T.muted} width={1.6} head={10} />
      <Arrow from={{ x: AX - 8, y: BASE }} to={{ x: W - 22, y: BASE }} color={T.muted} width={1.6} head={10} />
      <MathText x={AX - 22} y={TOP + 6} size={20}>
        {'E'}
      </MathText>
      <MathText x={W - 40} y={BASE + 30} size={20}>
        {'w_i'}
      </MathText>

      {/* 辅助线：旧位置的损失水平、新旧位置到横轴的垂线 */}
      <line x1={AX} y1={p0.y} x2={p1.x} y2={p0.y} {...GUIDE} />
      <line x1={p0.x} y1={p0.y} x2={p0.x} y2={BASE} {...GUIDE} />
      <line x1={p1.x} y1={p1.y} x2={p1.x} y2={BASE} {...GUIDE} />

      {/* 损失曲线与切线 */}
      <path d={curvePath} fill="none" stroke={T.accent} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
      <line
        x1={sx(TANGENT_FROM)}
        y1={sy(tangent(TANGENT_FROM))}
        x2={sx(TANGENT_TO)}
        y2={sy(tangent(TANGENT_TO))}
        stroke={T.muted}
        strokeWidth={1.8}
        strokeDasharray="6 5"
      />
      <Label x={sx(TANGENT_FROM) + 22} y={sy(tangent(TANGENT_FROM)) - 4} size={15}>
        切线
      </Label>

      {/* 沿修正量的一步：横轴上的 η·Δw_i */}
      <Arrow from={{ x: p0.x, y: BASE }} to={{ x: p1.x, y: BASE }} color={T.pos} width={3} head={13} />
      <MathText x={(p0.x + p1.x) / 2} y={BASE - 12} size={18} color={T.pos} halo>
        {'\\eta  \\Delta w_i'}
      </MathText>
      {/* 这一步带来的损失下降 */}
      <Arrow from={{ x: p1.x, y: p0.y }} to={{ x: p1.x, y: p1.y - 10 }} color={T.neg} width={2.2} head={10} />
      <Label x={p1.x + 12} y={(p0.y + p1.y) / 2 + 5} size={15} color={T.neg}>
        下降
      </Label>

      {/* 两个位置 */}
      <circle cx={p0.x} cy={p0.y} r={6.5} fill={T.pos} stroke={T.panel} strokeWidth={2} />
      <circle cx={p1.x} cy={p1.y} r={6.5} fill={T.pos} stroke={T.panel} strokeWidth={2} />
      <MathText x={p0.x} y={BASE + 30} size={18}>
        {'w_i'}
      </MathText>
      <MathText x={p1.x + 8} y={BASE + 30} size={18}>
        {'w_i + \\eta  \\Delta w_i'}
      </MathText>
    </svg>
  )
}
