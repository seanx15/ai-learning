import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { MAIN_FONT, MATH_FONT, tokenize } from '../engine/mathtext'
import { Surface3DCanvas } from './Surface3DCanvas'
import { DEPTH, HALF_W, HEIGHT, PLANE_Z, VIEW, axisTicks, boundaryEndpointsAttr, boundarySegment, project, smoothPatches, stepPatches, type BoundaryEndpoints, type Patch, type SurfacePoint, type SurfaceProps } from './surfaceGeometry'

export type { SurfacePoint, SurfaceProps }

const FRONT = project(0, 0, 0)
const RIGHT = project(1, 0, 0)
const LEFT = project(0, 1, 0)
const BACK = project(1, 1, 0)
const LEN = Math.hypot(HALF_W, DEPTH)
/** 两条前缘轴各自向外的法线（远离底面菱形内部的一侧）。 */
const N1 = { x: DEPTH / LEN, y: HALF_W / LEN }
const N2 = { x: -DEPTH / LEN, y: HALF_W / LEN }
const num = (v: number) => (v < 0 ? `−${Math.abs(v)}` : String(v))
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const fmt = (p: { x: number; y: number }) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`

/** SVG 里的数学文本：变量斜体、下标 0.7 倍字号并下移，与画布和页面公式一致。 */
function MathLabel({ x, y, children, size = 17 }: { x: number; y: number; children: string; size?: number }) {
  const runs = tokenize(children)
  let prev = 0
  let gap = 0
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={size} fontWeight={600} fill="var(--fg)">
      {runs.map((r, i) => {
        gap += r.gap * size
        if (!r.text) return null
        const offset = r.script === -1 ? size * 0.2 : r.script === 1 ? -size * 0.36 : 0
        const dy = offset - prev
        prev = offset
        const dx = gap
        gap = 0
        return (
          <tspan key={i} dx={dx} dy={dy} fontSize={r.script ? size * 0.7 : size} fontFamily={r.italic ? MATH_FONT : MAIN_FONT}>
            {r.text}
          </tspan>
        )
      })}
    </text>
  )
}

/** 底面的一条前缘轴：轴线、整数刻度、轴名（放在轴的远端）。 */
function Axis({
  from,
  to,
  normal,
  label,
  ticks,
  lo,
  hi,
}: {
  from: { x: number; y: number }
  to: { x: number; y: number }
  normal: { x: number; y: number }
  label: string
  ticks: number[]
  lo: number
  hi: number
}) {
  const at = (t: number) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })
  return (
    <g>
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--muted-foreground)" strokeWidth={1.2} />
      {ticks.map((v) => {
        const p = at((v - lo) / (hi - lo))
        return (
          <g key={v}>
            <line x1={p.x} y1={p.y} x2={p.x + normal.x * 5} y2={p.y + normal.y * 5} stroke="var(--muted-foreground)" strokeWidth={1} />
            <text x={p.x + normal.x * 13} y={p.y + normal.y * 13 + 4} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">
              {num(v)}
            </text>
          </g>
        )
      })}
      <MathLabel x={to.x + normal.x * 16} y={to.y + normal.y * 16 + 6}>
        {label}
      </MathLabel>
    </g>
  )
}

/**
 * 曲面的一片。连续曲面的颜色随函数值从底色过渡到 --pos；
 * 阶跃曲面按函数值分三档：底面（0）暖色、崖壁（0.5）中间色、平台（1）最亮。
 * 带一层细网格；崖壁不画网格，否则整面都是细竖线。
 */
function Quad({ patch, kind }: { patch: Patch; kind: SurfaceProps['kind'] }) {
  const fill = kind === 'step'
    ? patch.value >= 1
      ? 'color-mix(in oklab, var(--pos) 82%, var(--panel))'
      : patch.value > 0
        ? 'color-mix(in oklab, var(--pos) 50%, var(--panel))'
        : 'color-mix(in oklab, var(--pos) 34%, var(--panel))'
    : `color-mix(in oklab, var(--pos) ${Math.round(8 + 57 * patch.value)}%, var(--panel))`
  return (
    <polygon
      points={patch.verts.map(([u, v, z]) => fmt(project(u, v, z))).join(' ')}
      style={{ fill }}
      stroke={patch.wire === false ? 'none' : 'var(--muted-foreground)'}
      strokeOpacity={0.3}
      strokeWidth={0.6}
      strokeLinejoin="round"
    />
  )
}

/**
 * 曲面上的一个样本点：高度 = 目标值（0 或 1），和当前曲面 f(x) 的落差就是当前输出与目标的差距。
 * 目标 1 是实心目标色圆点，目标 0 是空心（目标色描边、暗底）圆点；
 * 红圈表示当前输出与目标不符；前景色虚线圈表示当前样本。点叠在曲面上方绘制，不被曲面挡住。
 */
function Marker({ pt, index, lo, hi, drop }: { pt: SurfacePoint; index: number; lo: number; hi: number; drop: boolean }) {
  const u = (pt.a1 - lo) / (hi - lo)
  const v = (pt.a2 - lo) / (hi - lo)
  const z = clamp01(pt.target)
  const p = project(u, v, z)
  const g = project(u, v, 0)
  const on = pt.target >= 0.5
  return (
    <g data-point-index={index} data-a1={pt.a1} data-a2={pt.a2}>
      {drop && <line x1={g.x} y1={g.y} x2={p.x} y2={p.y} stroke="var(--muted-foreground)" strokeWidth={1} strokeDasharray="2 2" />}
      {pt.mismatch && <circle cx={p.x} cy={p.y} r={9} fill="none" stroke="var(--destructive)" strokeWidth={2} data-mismatch="true" />}
      <circle
        cx={p.x}
        cy={p.y}
        r={5}
        strokeWidth={2}
        data-marker-point="true"
        data-target={pt.target}
        fill={on ? 'var(--target)' : 'var(--panel)'}
        stroke="var(--target)"
      />
      {pt.current && <circle cx={p.x} cy={p.y} r={11} fill="none" stroke="var(--fg)" strokeWidth={1.5} strokeDasharray="3 3" data-current="true" />}
    </g>
  )
}

/**
 * 函数值 = 0.5 的水平参考面：半透明 --neg 填充 + 四条边线 + 轻微网格。
 * 只用于连续曲面（sigmoid，第 4 节输入空间）；阶跃曲面不画平面，也不画交线。
 * 画在曲面之后、样本点之前，既能看到曲面穿过它，也不会把目标点盖住。
 */
function PlaneOverlay() {
  const at = (u: number, v: number) => project(u, v, PLANE_Z)
  const corners = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]
  const points = corners.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const thirds = [1 / 3, 2 / 3]
  return (
    <g data-surface-plane-visual aria-hidden>
      <polygon data-plane-fill points={points} fill="var(--neg)" fillOpacity={0.1} />
      {thirds.map((t) => {
        const a = at(t, 0)
        const b = at(t, 1)
        const c = at(0, t)
        const d = at(1, t)
        return (
          <g key={t}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--neg)" strokeOpacity={0.28} strokeWidth={0.8} />
            <line x1={c.x} y1={c.y} x2={d.x} y2={d.y} stroke="var(--neg)" strokeOpacity={0.28} strokeWidth={0.8} />
          </g>
        )
      })}
      {/* 四条边线压在填充上，平面边界更清楚。 */}
      <polygon points={points} fill="none" stroke="var(--neg)" strokeOpacity={0.52} strokeWidth={1.1} />
    </g>
  )
}

/** 二维分界线在三维里的对应物：函数值 = 0.5 平面与 sigmoid 曲面的交线，橙色高亮，随权重/输入变化。 */
function BoundaryOverlay({ segment, lo, hi }: { segment: BoundaryEndpoints; lo: number; hi: number }) {
  const [from, to] = segment.map(([a1, a2]) => project((a1 - lo) / (hi - lo), (a2 - lo) / (hi - lo), PLANE_Z))
  return (
    <g aria-hidden>
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--pos)" strokeOpacity={0.18} strokeWidth={6} strokeLinecap="round" />
      <line
        data-boundary-line
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
        stroke="var(--pos)"
        strokeWidth={2.4}
        strokeLinecap="round"
      />
    </g>
  )
}

/**
 * 三维视图的静态 SVG 画法：底面是 a₁、a₂，高度是函数值。
 * 连续曲面按由远到近的顺序绘制，近处的面会盖住远处的面；阶跃函数分三层绘制：
 * 函数值为 0 的底面、竖直的崖壁、函数值为 1 的平台。
 * 连续曲面（sigmoid）的绘制顺序：曲面 → 函数值 = 0.5 平面 → 交线（分界线）→ 样本点；
 * 阶跃曲面（step）不画平面/交线，只有曲面 → 样本点。样本点按目标值的高度画在曲面上方，
 * 始终可见，它和当前曲面的高度差就是当前输出与目标的差距（目标 0 落在平台下面时也能看到）。
 * WebGL 不可用时用它代替可交互的 three.js 视图。
 */
function Surface3DSvg({ kind, value, points = [], lo = -0.5, hi = 1.5, n = 24, labels = { x: 'a_{1}', y: 'a_{2}' }, ariaLabel, className = 'h-full w-full' }: SurfaceProps) {
  const ticks = axisTicks(lo, hi)
  const showPlane = kind === 'smooth'
  const boundary = showPlane ? boundarySegment(value, lo, hi) : null

  let surface: ReactNode
  if (kind === 'step') {
    const { ground, walls, plateau } = stepPatches(value, lo, hi, n)
    surface = (
      <>
        {ground.map((p, i) => <Quad key={`g${i}`} patch={p} kind={kind} />)}
        {walls.map((p, i) => <Quad key={`w${i}`} patch={p} kind={kind} />)}
        {plateau.map((p, i) => <Quad key={`p${i}`} patch={p} kind={kind} />)}
      </>
    )
  } else {
    surface = <>{smoothPatches(value, lo, hi, n).map((p, i) => <Quad key={`q${i}`} patch={p} kind={kind} />)}</>
  }

  const baseAria = ariaLabel ?? '输入空间的三维视图：横轴 a₁、a₂，曲面高度为当前函数值，样本点的高度为目标值'
  return (
    <svg
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      className={className}
      role="img"
      aria-label={showPlane ? `${baseAria}；图中含函数值 = 0.5 的平面，它与曲面的交线就是二维视图里的分界线` : baseAria}
      data-surface-renderer="svg"
      data-surface-plane={showPlane ? String(PLANE_Z) : undefined}
      data-plane-height={showPlane ? String(PLANE_Z) : undefined}
      data-surface-boundary={showPlane ? (boundary ? 'true' : 'false') : undefined}
      data-boundary-endpoints={showPlane ? boundaryEndpointsAttr(boundary) : undefined}
    >
      {/* 底面后缘画在曲面下面：被曲面挡住的地方看不到。 */}
      <polyline points={`${LEFT.x},${LEFT.y} ${BACK.x},${BACK.y} ${RIGHT.x},${RIGHT.y}`} fill="none" stroke="var(--line)" strokeWidth={1} />
      {surface}
      {showPlane && <PlaneOverlay />}
      {showPlane && boundary && <BoundaryOverlay segment={boundary} lo={lo} hi={hi} />}
      {points.map((pt, i) => <Marker key={`m${i}`} pt={pt} index={i} lo={lo} hi={hi} drop={kind !== 'step'} />)}
      <Axis from={FRONT} to={RIGHT} normal={N1} label={labels.x} ticks={ticks} lo={lo} hi={hi} />
      <Axis from={FRONT} to={LEFT} normal={N2} label={labels.y} ticks={ticks} lo={lo} hi={hi} />
      {/* 高度轴立在左角，刻度标在左侧；0 就是底面，不另标。 */}
      <line x1={LEFT.x} y1={LEFT.y} x2={LEFT.x} y2={LEFT.y - HEIGHT} stroke="var(--muted-foreground)" strokeWidth={1.2} />
      {[0.5, 1].map((v) => {
        const emphasized = showPlane && v === PLANE_Z
        return (
        <g key={v}>
          <line
            x1={LEFT.x - 4}
            y1={LEFT.y - v * HEIGHT}
            x2={LEFT.x}
            y2={LEFT.y - v * HEIGHT}
            stroke={emphasized ? 'var(--neg)' : 'var(--muted-foreground)'}
            strokeWidth={emphasized ? 1.5 : 1}
          />
          <text
            x={LEFT.x - 8}
            y={LEFT.y - v * HEIGHT + 4}
            textAnchor="end"
            fontSize={12}
            fontWeight={emphasized ? 600 : undefined}
            fill={emphasized ? 'var(--neg)' : 'var(--muted-foreground)'}
          >
            {v}
          </text>
        </g>
        )
      })}
      <text x={LEFT.x} y={LEFT.y - HEIGHT - 12} textAnchor="middle" fontSize={12} fill="var(--fg)" fontFamily="var(--font-sans)">
        函数值
      </text>
      {showPlane && (() => {
        const p = project(0.84, 0.16, PLANE_Z)
        return (
          <text x={p.x + 4} y={p.y - 4} fontSize={10.5} fill="var(--neg)" fontFamily="var(--font-sans)" paintOrder="stroke" stroke="var(--panel)" strokeWidth={2.5}>
            函数值 = 0.5
          </text>
        )
      })()}
    </svg>
  )
}

let webglSupport: boolean | undefined

/** 浏览器是否提供 WebGL；只探测一次，探测用的上下文随即释放。 */
function webglAvailable(): boolean {
  if (webglSupport !== undefined) return webglSupport
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    webglSupport = !!gl
  } catch {
    webglSupport = false
  }
  return webglSupport
}

/**
 * 输入空间的三维视图：底面是 a₁、a₂，高度是函数值。
 * 硬阈值函数画出来是一道陡坎，sigmoid 是一条平缓的斜面。
 * 默认用 three.js 渲染，可以拖动旋转、缩放；WebGL 不可用或渲染器创建失败时回退到静态的 SVG 视图。
 */
export function Surface3D(props: SurfaceProps) {
  const [webgl, setWebgl] = useState(webglAvailable)
  if (!webgl) return <Surface3DSvg {...props} />
  return <Surface3DCanvas {...props} onUnavailable={() => setWebgl(false)} />
}

/** 输入空间卡片右下角的视图开关：按下时显示三维视图。 */
export function ViewSwitch({ pressed, onPressedChange }: { pressed: boolean; onPressedChange: (pressed: boolean) => void }) {
  return (
    <Button
      type="button"
      size="xs"
      variant={pressed ? 'default' : 'outline'}
      aria-pressed={pressed}
      title={pressed ? '切回平面视图' : '切到三维视图'}
      onClick={() => onPressedChange(!pressed)}
      className="absolute right-1 bottom-1"
    >
      三维
    </Button>
  )
}
