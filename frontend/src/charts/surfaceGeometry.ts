/**
 * 三维曲面图的几何：在输入平面上采样函数值，切成小片。
 * 渲染在 Surface3D.tsx（SVG）和 Surface3DCanvas.tsx（three.js）；这里不依赖 React 和 three.js，可以在 Node 里直接测。
 *
 * 底面是输入平面：单位坐标 u、v ∈ [0,1] 分别对应 a₁、a₂；函数值 z ∈ [0,1] 是高度。
 * depth 是小片中心在底面上的深度 u + v：越大越远。
 */

/** 画布边长（viewBox 单位），SVG 视图用。 */
export const VIEW = 300
/** 底面菱形的前角：u = v = 0、函数值为 0 的位置。 */
export const ORIGIN = { x: 166, y: 240 }
/** u − v 每 1 个单位在横向上走多少。 */
export const HALF_W = 108
/** u + v 每 1 个单位在纵向上抬高多少。 */
export const DEPTH = 60
/** 函数值每 1 个单位抬高多少。 */
export const HEIGHT = 92
/** 三维场景里函数值 1 抬高多少（底面边长为 1）。 */
export const Z_SCALE = 0.55
/** 输入空间三维图里叠加的水平平面高度：函数值 = 0.5。 */
export const PLANE_Z = 0.5

/** WebGL 三维视图的绘图缓冲硬预算：最大化时也把像素数压在 200 万以内（普通卡片仍按 DPR 清晰渲染）。 */
export const MAX_SURFACE_BUFFER_PIXELS = 2_000_000
/** 绘图缓冲单边上限（与上面的总像素预算一起约束超宽/超高视图）。 */
export const MAX_SURFACE_BUFFER_SIDE = 1600

/**
 * 三维 Canvas 的像素比（纯函数，便于单测）。
 * - 普通卡片：保持 min(devicePixelRatio, 2)，高分屏仍是 2×；
 * - 尺寸变大：按 sqrt(MAX_SURFACE_BUFFER_PIXELS / (w*h)) 与 MAX_SURFACE_BUFFER_SIDE / max(w,h) 收敛；
 * - 软件渲染（SwiftShader / llvmpipe 等）：封顶 1×（不叠加 MSAA），仍受预算/边长约束；
 * - 非法或极小尺寸（<2px）兜底 1；结果向下取到 3 位小数，保证 floor(w*ratio)*floor(h*ratio) 不超过预算。
 * 注意：只有当 CSS 尺寸本身大到超过预算/1600 边长时，结果才会低于 1（此时硬上限优先）。
 */
export function surfacePixelRatio(
  cssW: number,
  cssH: number,
  devicePixelRatio: number,
  software = false,
): number {
  if (!Number.isFinite(cssW) || !Number.isFinite(cssH) || cssW < 2 || cssH < 2) return 1
  const dprRaw = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1
  const base = software ? 1 : Math.min(Math.max(dprRaw, 1), 2)
  const budget = Math.min(
    Math.sqrt(MAX_SURFACE_BUFFER_PIXELS / (cssW * cssH)),
    MAX_SURFACE_BUFFER_SIDE / Math.max(cssW, cssH),
  )
  const ratio = Math.min(base, budget)
  if (!Number.isFinite(ratio) || ratio <= 0) return 1
  return Math.max(0.001, Math.floor(ratio * 1000) / 1000)
}

/** 软件 WebGL 渲染器名称识别：SwiftShader、llvmpipe、softpipe、SWANGLE、lavapipe、swrast、Basic Render Driver（WARP/远程桌面）等。 */
export function isSoftwareRenderer(renderer: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|swangle|lavapipe|swrast|basic render/i.test(renderer)
}

export interface Projected {
  x: number
  y: number
}

/** 单位坐标 (u, v) 与函数值 z（0 到 1）投影到 SVG 画布：前角在下方，a₁ 伸向右上方，a₂ 伸向左上方。 */
export function project(u: number, v: number, z: number): Projected {
  return { x: ORIGIN.x + (u - v) * HALF_W, y: ORIGIN.y - (u + v) * DEPTH - z * HEIGHT }
}

export type Vec3 = readonly [number, number, number]

/** 单位坐标 [u, v, z] → 三维场景坐标：底面中心在原点，函数值按 Z_SCALE 抬高。 */
export function toWorld(vert: Vec3): Vec3 {
  return [vert[0] - 0.5, vert[1] - 0.5, vert[2] * Z_SCALE]
}

/**
 * 把 meshData 的顶点数组整体换到三维场景坐标。
 * 坐标轴、底面网格和样本点都用场景坐标，曲面必须换算到同一套坐标里，否则会和底面错开。
 */
export function meshToWorld(src: Float32Array): Float32Array {
  const out = new Float32Array(src.length)
  for (let i = 0; i < src.length; i += 3) {
    out[i] = src[i] - 0.5
    out[i + 1] = src[i + 1] - 0.5
    out[i + 2] = src[i + 2] * Z_SCALE
  }
  return out
}

/** 坐标轴刻度：取范围内的整数；多于 5 个时间隔 2，窄卡片上也放得下。 */
export function axisTicks(lo: number, hi: number): number[] {
  const all: number[] = []
  for (let t = Math.ceil(lo); t <= hi; t++) all.push(t)
  const step = all.length > 5 ? 2 : 1
  return all.filter((t) => (t - all[0]) % step === 0)
}

export interface Patch {
  /** 顶点：[u, v, z]，按逆时针排列 */
  verts: Vec3[]
  /** 底面深度：越大越远 */
  depth: number
  /** 填色用的函数值（0 到 1） */
  value: number
  /** 是否在边上画网格线；崖壁不画，否则整面都是细竖线。默认画。 */
  wire?: boolean
}

export interface SurfacePoint {
  a1: number
  a2: number
  /** 这一点的目标值（0 或 1）：也是点画出来的高度，用来和当前曲面比较 */
  target: number
  /** 当前输出与目标不符 */
  mismatch?: boolean
  /** 当前样本 */
  current?: boolean
}

export interface SurfaceProps {
  /**
   * step：value 返回加权和，函数值大于 0 的地方画成平台，其余是底面，中间是竖直的崖壁；
   * smooth：value 直接返回函数值（0 到 1），画成连续曲面。
   */
  kind: 'step' | 'smooth'
  value: (a1: number, a2: number) => number
  /** 样本点：按目标值画在高度 0 或 1 上，叠在曲面上方始终可见 */
  points?: SurfacePoint[]
  lo?: number
  hi?: number
  /** 采样格数 */
  n?: number
  /** 两条横轴的标签（数学写法）：默认 a_{1}、a_{2}，各场景按自己的记号传入。 */
  labels?: { x: string; y: string }
  /** 读屏用的三维视图说明（含两条横轴的记号）；不传时用默认的 a₁、a₂。 */
  ariaLabel?: string
  className?: string
}

export type BoundaryEndpoints = [[number, number], [number, number]]

/**
 * 函数值 = 0.5 的平面与 sigmoid（smooth）曲面的交线，也是二维视图里的分界线。
 * 只有连续曲面叠 0.5 平面；阶跃曲面（step）的三维视图不画平面/交线，不调用这里。
 * 在输入平面 [lo, hi]² 的四条边上找 f = 0（f = value - 0.5）的根，返回线段两端点（输入坐标）。
 * 边界在取值范围内不存在（整条线在域外或只在角点相切）时返回 null。
 */
export function boundarySegment(
  value: (a1: number, a2: number) => number,
  lo: number,
  hi: number,
): BoundaryEndpoints | null {
  const f = (a1: number, a2: number) => value(a1, a2) - PLANE_Z
  const eps = 1e-9
  const points: [number, number][] = []
  const add = (p: [number, number]) => {
    if (!points.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-7)) points.push(p)
  }
  const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ]
  const scan = (a: [number, number], b: [number, number]) => {
    const steps = 64
    let prev = a
    let prevF = f(a[0], a[1])
    if (Math.abs(prevF) < eps) add(a)
    for (let i = 1; i <= steps; i++) {
      const cur = lerp(a, b, i / steps)
      const curF = f(cur[0], cur[1])
      if (Math.abs(curF) < eps) add(cur)
      if (prevF * curF < 0) {
        // 二分求根：线性函数与 sigmoid(线性) 在一条边上至多穿一次，根足够精确。
        let left = 0
        let right = 1
        for (let k = 0; k < 48; k++) {
          const mid = (left + right) / 2
          const fm = f(...lerp(prev, cur, mid))
          if (fm === 0) {
            left = right = mid
            break
          }
          if ((prevF < 0) !== (fm < 0)) right = mid
          else left = mid
        }
        add(lerp(prev, cur, (left + right) / 2))
      }
      prev = cur
      prevF = curF
    }
  }
  const corners: [number, number][] = [[lo, lo], [hi, lo], [hi, hi], [lo, hi]]
  for (let i = 0; i < corners.length; i++) scan(corners[i], corners[(i + 1) % corners.length])
  if (points.length < 2) return null
  let best: BoundaryEndpoints = [points[0], points[1]]
  let bestDistance = 0
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const d = Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1])
      if (d > bestDistance) {
        bestDistance = d
        best = [points[i], points[j]]
      }
    }
  }
  return bestDistance > 1e-6 ? best : null
}

/** 交线端点的 DOM 钩子格式：`a1,a2,a1,a2`（保留三位小数）；无交线时为空串。 */
export function boundaryEndpointsAttr(segment: BoundaryEndpoints | null): string {
  return segment ? segment.flat().map((v) => v.toFixed(3)).join(',') : ''
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/**
 * 连续曲面：n × n 个小方片，四个角取函数值，按由远到近排好序。
 * 高度场从斜上方看时，按底面深度由远到近绘制即可得到正确遮挡。
 */
export function smoothPatches(value: (a1: number, a2: number) => number, lo: number, hi: number, n: number): Patch[] {
  const cell = (hi - lo) / n
  const side = n + 1
  const z = new Float64Array(side * side)
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) z[i * side + j] = clamp01(value(lo + i * cell, lo + j * cell))
  }
  const patches: Patch[] = []
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const c = [i * side + j, (i + 1) * side + j, (i + 1) * side + j + 1, i * side + j + 1]
      patches.push({
        verts: [
          [i / n, j / n, z[c[0]]],
          [(i + 1) / n, j / n, z[c[1]]],
          [(i + 1) / n, (j + 1) / n, z[c[2]]],
          [i / n, (j + 1) / n, z[c[3]]],
        ],
        depth: (i + j + 1) / n,
        value: (z[c[0]] + z[c[1]] + z[c[2]] + z[c[3]]) / 4,
      })
    }
  }
  return patches.sort((a, b) => b.depth - a.depth)
}

export interface StepPatches {
  ground: Patch[]
  walls: Patch[]
  plateau: Patch[]
}

/**
 * 阶跃函数的三层：函数值为 0 的底面（只铺在函数值确实是 0 的地方，平台下面不铺）、
 * 沿分界线的竖直崖壁、函数值为 1 的平台。
 * 分界线在每个格子里按加权和的零点精确切开（marching squares），所以崖壁是平直的，不随网格出现锯齿。
 * 绘制顺序固定为底面 → 崖壁（由远到近）→ 平台：平台总是盖住它背后的崖壁，而崖壁不会挡住任何平台。
 */
export function stepPatches(pre: (a1: number, a2: number) => number, lo: number, hi: number, n: number): StepPatches {
  const cell = (hi - lo) / n
  const side = n + 1
  const g = new Float64Array(side * side)
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) g[i * side + j] = pre(lo + i * cell, lo + j * cell)
  }
  const ground: Patch[] = []
  const walls: Patch[] = []
  const plateau: Patch[] = []
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const u0 = i / n
      const u1 = (i + 1) / n
      const v0 = j / n
      const v1 = (j + 1) / n
      const depth = (i + j + 1) / n
      // 四个角按逆时针走：c0 → c1 → c2 → c3。
      const uv: [number, number][] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]
      const gv = [g[i * side + j], g[(i + 1) * side + j], g[(i + 1) * side + j + 1], g[i * side + j + 1]]
      const inside = gv.map((v) => v > 0)
      const count = inside.filter(Boolean).length
      if (count === 0) {
        // 整格函数值都是 0：底面铺满这一格。
        ground.push({ verts: uv.map(([u, v]) => [u, v, 0] as const), depth, value: 0 })
        continue
      }
      if (count === 4) {
        // 整格都是平台：这里没有函数值为 0 的部分，底面不铺。
        plateau.push({ verts: uv.map(([u, v]) => [u, v, 1] as const), depth, value: 1 })
        continue
      }
      // 沿格子边界走一圈：留下要的那一侧的角，符号变化的边上取零点。
      const walkSide = (keep: boolean) => {
        const list: { u: number; v: number; cut: boolean }[] = []
        for (let k = 0; k < 4; k++) {
          const next = (k + 1) % 4
          if (inside[k] === keep) list.push({ u: uv[k][0], v: uv[k][1], cut: false })
          if (inside[k] !== inside[next]) {
            const t = gv[k] / (gv[k] - gv[next])
            list.push({ u: uv[k][0] + (uv[next][0] - uv[k][0]) * t, v: uv[k][1] + (uv[next][1] - uv[k][1]) * t, cut: true })
          }
        }
        return list
      }
      const walk = walkSide(true)
      plateau.push({ verts: walk.map((p) => [p.u, p.v, 1] as const), depth, value: 1 })
      // 同一格的另一半是函数值为 0 的底面：取另一侧的角加同样的零点。
      ground.push({ verts: walkSide(false).map((p) => [p.u, p.v, 0] as const), depth, value: 0 })
      // 相邻的两个零点之间没有平台角隔着：这一段就是崖壁。
      for (let k = 0; k < walk.length; k++) {
        const a = walk[k]
        const b = walk[(k + 1) % walk.length]
        if (!a.cut || !b.cut) continue
        walls.push({
          verts: [[a.u, a.v, 0], [b.u, b.v, 0], [b.u, b.v, 1], [a.u, a.v, 1]],
          depth: (a.u + a.v + b.u + b.v) / 2,
          value: 0.5,
          wire: false,
        })
      }
    }
  }
  walls.sort((a, b) => b.depth - a.depth)
  return { ground, walls, plateau }
}

export interface MeshData {
  /** 三角形顶点，每 3 个一组 */
  triangles: Float32Array
  /** 每个三角形的函数值（0 到 1），用来上色 */
  values: Float32Array
  /** 网格线段，每 2 个一组 */
  lines: Float32Array
}

/** 把小片拆成三角形（扇形剖分，凸多边形适用）和边线，供 three.js 建网格。 */
export function meshData(patches: readonly Patch[]): MeshData {
  let triangles = 0
  let lines = 0
  for (const p of patches) {
    triangles += p.verts.length - 2
    if (p.wire !== false) lines += p.verts.length
  }
  const tri = new Float32Array(triangles * 9)
  const values = new Float32Array(triangles)
  const line = new Float32Array(lines * 6)
  let t = 0
  let ti = 0
  let l = 0
  for (const p of patches) {
    for (let k = 1; k < p.verts.length - 1; k++) {
      for (const vert of [p.verts[0], p.verts[k], p.verts[k + 1]]) {
        tri[t++] = vert[0]
        tri[t++] = vert[1]
        tri[t++] = vert[2]
      }
      values[ti++] = p.value
    }
    if (p.wire === false) continue
    for (let k = 0; k < p.verts.length; k++) {
      const a = p.verts[k]
      const b = p.verts[(k + 1) % p.verts.length]
      line.set([a[0], a[1], a[2], b[0], b[1], b[2]], l)
      l += 6
    }
  }
  return { triangles: tri, values, lines: line }
}
