import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { BOX, CONTOUR_LEVELS, contourPolylines, isMajorContour } from './ContourPlot'
import { FONT, MathText, T } from './MathText'
import { BIAS, START, lossAt } from './trajectory'

const W = 480
// 底部多留一点空白给图内操作提示和右下角的三维开关，避免盖住底面刻度。
const H = 400
const CX = 240
const CY = 250
const RX = 125
const RY = 90
/** 纵向比例：配合收窄到约 1.05 的 E 轴，把高度差放大约 1.7 倍。 */
const RZ = 150
const BASE_HEIGHT = { rz: 125, top: 1.5 }
const N = 25
const DEFAULT_VIEW = { az: -0.62, el: 0.72, zoom: 1 }
const Z_TICKS = [-4, -2, 0, 2, 4, 6, 8]
const MINIMUM: [number, number] = [1, 1]

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const HALF_X = (BOX.x1 - BOX.x0) / 2
const HALF_Y = (BOX.y1 - BOX.y0) / 2
const MID_X = (BOX.x0 + BOX.x1) / 2
const MID_Y = (BOX.y0 + BOX.y1) / 2

interface View {
  az: number
  el: number
  zoom: number
}

interface P {
  x: number
  y: number
  depth: number
}

/** 将权重平面上的点 (w1, w2) 和损失 E 投到屏幕；eMax 只用于高度归一化。 */
function makeProjector(eMax: number, view: View) {
  const ca = Math.cos(view.az)
  const sa = Math.sin(view.az)
  const ce = Math.cos(view.el)
  const se = Math.sin(view.el)
  return (w1: number, w2: number, E: number): P => {
    const x = (w1 - MID_X) / HALF_X
    const y = (w2 - MID_Y) / HALF_Y
    const z = clamp(E / eMax, 0, 1.05)
    const rx = x * ca - y * sa
    const ry = x * sa + y * ca
    return {
      x: CX + rx * RX * view.zoom,
      y: CY - (ry * RY * se + z * RZ * ce) * view.zoom,
      depth: ry,
    }
  }
}

interface Props {
  /** 已走过的点（权重坐标），含起点 */
  trail: number[][]
  /** 当前点（权重坐标） */
  point: [number, number]
}

interface Quad {
  points: string
  depth: number
  z: number
}

interface ContourCurve {
  level: number
  major: boolean
  lines: string[]
}

/** 曲面小片只随视角/缩放重画；步进和播放只更新轨迹与当前点，不重算曲面网格。 */
const SurfaceMesh = memo(function SurfaceMesh({ quads }: { quads: Quad[] }) {
  return (
    <>
      {quads.map((q, i) => (
        <polygon
          key={i}
          points={q.points}
          fill={T.pos}
          fillOpacity={0.14 + 0.36 * Math.min(1, q.z)}
          stroke={T.muted}
          strokeOpacity={0.32}
          strokeWidth={0.6}
          strokeLinejoin="round"
        />
      ))}
    </>
  )
})

/** 曲面上的等高线：与二维图共用 level 与折线，画在曲面上、轨迹和标记下面。 */
const ContourMesh = memo(function ContourMesh({ contours }: { contours: ContourCurve[] }) {
  return (
    <>
      {contours.map((c) => (
        <g key={c.level} data-contour-level={c.level.toFixed(2)} data-contour-major={c.major ? 'true' : 'false'}>
          {c.lines.map((points, i) => (
            <polyline
              key={i}
              points={points}
              fill="none"
              stroke={T.muted}
              strokeWidth={c.major ? 1.7 : 1}
              opacity={c.major ? 0.95 : 0.6}
              strokeLinejoin="round"
            />
          ))}
        </g>
      ))}
    </>
  )
})

/**
 * 固定偏置 w0 = BIAS 时损失 E(w1, w2) 的三维曲面：曲面、等高线、下山轨迹、起点、当前点和谷底。
 * 拖动旋转、Ctrl/⌘ + 滚轮缩放、双击复位；曲面网格和等高线只随视角/缩放重画，步进时只更新轨迹和当前点。
 */
export function LossSurface3D({ trail, point }: Props) {
  const [view, setView] = useState<View>(DEFAULT_VIEW)
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{ x: number; y: number; az: number; el: number; id: number } | null>(null)

  const { values, eMax, eTicks } = useMemo(() => {
    const rows: number[][] = []
    let maxE = 0
    for (let j = 0; j < N; j++) {
      const w2 = BOX.y0 + ((BOX.y1 - BOX.y0) * j) / (N - 1)
      const row: number[] = []
      for (let i = 0; i < N; i++) {
        const w1 = BOX.x0 + ((BOX.x1 - BOX.x0) * i) / (N - 1)
        const E = lossAt(w1, w2, BIAS)
        row.push(E)
        if (E > maxE) maxE = E
      }
      rows.push(row)
    }
    // E 轴收到约 1.1（刻度 0 / 0.25 / 0.5 / 0.75 / 1），再配合 RZ 把纵向放大约 1.6 倍。
    const top = Math.max(1.1, Math.ceil(maxE * 10) / 10)
    const step = top <= 1.2 ? 0.25 : top <= 2 ? 0.5 : 1
    const ticks: number[] = []
    for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Number(v.toFixed(2)))
    return { values: rows, eMax: top, eTicks: ticks }
  }, [])
  const zExaggeration = (RZ / eMax) / (BASE_HEIGHT.rz / BASE_HEIGHT.top)

  const project = useMemo(() => makeProjector(eMax, view), [eMax, view])

  // 曲面小片：投影后按深度从远到近排；只在视角/缩放变化时重算。
  const quads = useMemo(() => {
    const out: Quad[] = []
    const w1At = (i: number) => BOX.x0 + ((BOX.x1 - BOX.x0) * i) / (N - 1)
    const w2At = (j: number) => BOX.y0 + ((BOX.y1 - BOX.y0) * j) / (N - 1)
    for (let j = 0; j < N - 1; j++) {
      for (let i = 0; i < N - 1; i++) {
        const e00 = values[j][i]
        const e10 = values[j][i + 1]
        const e11 = values[j + 1][i + 1]
        const e01 = values[j + 1][i]
        const p00 = project(w1At(i), w2At(j), e00)
        const p10 = project(w1At(i + 1), w2At(j), e10)
        const p11 = project(w1At(i + 1), w2At(j + 1), e11)
        const p01 = project(w1At(i), w2At(j + 1), e01)
        out.push({
          points: `${p00.x.toFixed(1)},${p00.y.toFixed(1)} ${p10.x.toFixed(1)},${p10.y.toFixed(1)} ${p11.x.toFixed(1)},${p11.y.toFixed(1)} ${p01.x.toFixed(1)},${p01.y.toFixed(1)}`,
          depth: (p00.depth + p10.depth + p11.depth + p01.depth) / 4,
          z: (e00 + e10 + e11 + e01) / (4 * eMax),
        })
      }
    }
    out.sort((a, b) => b.depth - a.depth)
    return out
  }, [project, values, eMax])

  // 等高线的 level 和权重坐标折线与二维图完全一致；只随视角/缩放重投影。
  const contourShapes = useMemo(
    () => CONTOUR_LEVELS.map((level, i) => ({ level, major: isMajorContour(i), lines: contourPolylines(level) })),
    [],
  )
  const contourCurves = useMemo(
    () =>
      contourShapes.map(({ level, major, lines }) => ({
        level,
        major,
        lines: lines.map((line) =>
          line
            .map(([w1, w2]) => {
              const p = project(w1, w2, level)
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`
            })
            .join(' '),
        ),
      })),
    [contourShapes, project],
  )

  const p0 = project(BOX.x0, BOX.y0, 0)
  const p1 = project(BOX.x1, BOX.y0, 0)
  const p2 = project(BOX.x0, BOX.y1, 0)
  const p3 = project(BOX.x1, BOX.y1, 0)
  const pTop = project(BOX.x0, BOX.y0, eMax)
  const base = `${p0.x.toFixed(1)},${p0.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)} ${p3.x.toFixed(1)},${p3.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`

  const trailPts = trail.map(([w1, w2]) => project(w1, w2, lossAt(w1, w2, BIAS)))
  const startPt = project(START[0], START[1], lossAt(START[0], START[1], BIAS))
  const curPt = project(point[0], point[1], lossAt(point[0], point[1], BIAS))
  const valleyPt = project(MINIMUM[0], MINIMUM[1], lossAt(MINIMUM[0], MINIMUM[1], BIAS))

  // 滚轮缩放用原生监听（passive: false），拖动和双击在 React 事件里处理。
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      // 与输入空间三维视图一致：Ctrl/⌘ + 滚轮缩放，普通滚轮留给页面滚动。
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setView((v) => ({ ...v, zoom: clamp(v.zoom * Math.exp(-e.deltaY * 0.0012), 0.65, 1.55) }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const reset = () => setView(DEFAULT_VIEW)
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, az: view.az, el: view.el, id: e.pointerId }
  }
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    setView((v) => ({
      ...v,
      az: d.az + (e.clientX - d.x) * 0.008,
      el: clamp(d.el + (e.clientY - d.y) * 0.006, 0.22, 1.15),
    }))
  }
  const endDrag = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const onKeyDown = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    let handled = true
    if (e.key === 'ArrowLeft') setView((v) => ({ ...v, az: v.az - 0.12 }))
    else if (e.key === 'ArrowRight') setView((v) => ({ ...v, az: v.az + 0.12 }))
    else if (e.key === 'ArrowUp') setView((v) => ({ ...v, el: clamp(v.el + 0.08, 0.22, 1.15) }))
    else if (e.key === 'ArrowDown') setView((v) => ({ ...v, el: clamp(v.el - 0.08, 0.22, 1.15) }))
    else if (e.key === '+' || e.key === '=') setView((v) => ({ ...v, zoom: clamp(v.zoom * 1.12, 0.65, 1.55) }))
    else if (e.key === '-') setView((v) => ({ ...v, zoom: clamp(v.zoom / 1.12, 0.65, 1.55) }))
    else if (e.key === '0') reset()
    else handled = false
    if (handled) e.preventDefault()
  }

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-none select-none"
        style={{ cursor: drag.current ? 'grabbing' : 'grab' }}
        role="img"
        tabIndex={0}
        aria-label={`损失曲面三维视图：固定偏置 w₀=-1.5 时 E(w₁,w₂) 的曲面（E 轴 0 到 ${eMax.toFixed(2)}，纵向已放大），含等高线、下山轨迹、起点、当前点和谷底；可拖动旋转、Ctrl/⌘ + 滚轮缩放、双击复位`}
        data-loss-surface
        data-trail-count={trail.length}
        data-current-w1={point[0].toFixed(3)}
        data-current-w2={point[1].toFixed(3)}
        data-az={view.az.toFixed(3)}
        data-el={view.el.toFixed(3)}
        data-zoom={view.zoom.toFixed(2)}
        data-patches={quads.length}
        data-contour-count={contourShapes.length}
        data-z-scale={RZ}
        data-z-top={eMax.toFixed(2)}
        data-z-exaggeration={zExaggeration.toFixed(2)}
        data-z-ticks={eTicks.join(',')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={reset}
        onKeyDown={onKeyDown}
      >
      {/* 底面 */}
      <polygon points={base} fill={T.soft} fillOpacity={0.4} stroke={T.line} strokeWidth={1} />
      {/* 损失曲面：远处先画，近处后画 */}
      <g data-loss-surface-patches>
        <SurfaceMesh quads={quads} />
      </g>
      {/* 曲面上的等高线：与二维图同一套 level/折线，画在曲面之上、轨迹和标记之下 */}
      <g data-loss-3d-contours>
        <ContourMesh contours={contourCurves} />
      </g>
      {/* 下山轨迹（画在曲面上方，始终可见） */}
      <g data-loss-trail>
        <polyline points={trailPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} fill="none" stroke={T.neg} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        {trailPts.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={2.6} fill={T.neg} />
        ))}
      </g>
      {/* 起点、谷底、当前点 */}
      <g data-loss-start>
        <circle cx={startPt.x} cy={startPt.y} r={5.5} fill={T.panel} stroke={T.neg} strokeWidth={2} />
      </g>
      <g data-loss-valley stroke={T.fg} strokeWidth={1.6} strokeLinecap="round">
        <line x1={valleyPt.x - 5} y1={valleyPt.y - 5} x2={valleyPt.x + 5} y2={valleyPt.y + 5} />
        <line x1={valleyPt.x - 5} y1={valleyPt.y + 5} x2={valleyPt.x + 5} y2={valleyPt.y - 5} />
      </g>
      <g data-loss-current>
        <circle cx={curPt.x} cy={curPt.y} r={13} fill={T.neg} opacity={0.18} />
        <circle cx={curPt.x} cy={curPt.y} r={6} fill={T.neg} stroke={T.panel} strokeWidth={2} />
      </g>

      {/* 底面两条轴、E 轴与刻度；轴名和刻度值放在图的上层 */}
      <g stroke={T.muted} strokeWidth={1.4} fill="none">
        <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} />
        <line x1={p0.x} y1={p0.y} x2={p2.x} y2={p2.y} />
        <line x1={p0.x} y1={p0.y} x2={pTop.x} y2={pTop.y} />
      </g>
      {Z_TICKS.map((v) => {
        const p = project(v, BOX.y0, 0)
        return (
          <g key={`w1-${v}`}>
            <line x1={p.x} y1={p.y} x2={p.x} y2={p.y + 5} stroke={T.muted} strokeWidth={1.1} />
            <text x={p.x} y={p.y + 19} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
              {v}
            </text>
          </g>
        )
      })}
      {Z_TICKS.slice(1).map((v) => {
        const p = project(BOX.x0, v, 0)
        return (
          <g key={`w2-${v}`}>
            <line x1={p.x} y1={p.y} x2={p.x - 5} y2={p.y - 2} stroke={T.muted} strokeWidth={1.1} />
            <text x={p.x - 9} y={p.y + 3} textAnchor="end" fontSize={12} fill={T.muted} fontFamily={FONT}>
              {v}
            </text>
          </g>
        )
      })}
      {eTicks.map((v) => {
        const p = project(BOX.x0, BOX.y0, v)
        return (
          <g key={`e-${v}`}>
            <line x1={p.x} y1={p.y} x2={p.x - 5} y2={p.y} stroke={T.muted} strokeWidth={1.1} />
            <text x={p.x - 9} y={p.y + 4} textAnchor="end" fontSize={12} fill={T.muted} fontFamily={FONT}>
              {v}
            </text>
          </g>
        )
      })}
      <MathText x={p1.x + 12} y={p1.y + 2} size={19} anchor="start">
        {'w_1'}
      </MathText>
      <MathText x={p2.x + 12} y={p2.y - 2} size={19} anchor="start">
        {'w_2'}
      </MathText>
      <MathText x={pTop.x + 8} y={pTop.y - 6} size={19} anchor="start">
        {'E'}
      </MathText>
      </svg>
      {/* 与输入空间三维视图同款的操作提示：图内左下角 */}
      <p
        data-loss-3d-hint
        className="pointer-events-none absolute bottom-1 left-1 rounded bg-panel/80 px-1 text-[10px] leading-tight text-muted-foreground"
      >
        拖动旋转 · Ctrl+滚轮缩放 · 双击复位
      </p>
    </div>
  )
}
