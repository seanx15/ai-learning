import { useEffect, useRef } from 'react'
import katex from 'katex'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { cssColor } from '../engine/cssColor'
import { PLANE_Z, Z_SCALE, axisTicks, boundaryEndpointsAttr, boundarySegment, isSoftwareRenderer, meshData, meshToWorld, smoothPatches, stepPatches, surfacePixelRatio, toWorld, type Patch, type SurfaceProps, type Vec3 } from './surfaceGeometry'

/** 取景方向：从前角的斜上方看，与 SVG 视图一致（a₁ 向右、a₂ 向左）。 */
const VIEW_DIR = new THREE.Vector3(-1, -1, 0.78).normalize()
/** 仰角范围：可以自由转到接近正上方或正下方，只留一点余量避免转到极点时方位角失去意义。 */
const MIN_ELEVATION = -1.45
const MAX_ELEVATION = 1.45
/** 取景的注视点：略高于底面，让画面重心偏上一点，下方留出操作提示的位置。 */
const FIT_TARGET = new THREE.Vector3(0, 0, 0.24)
/** 取景要覆盖的世界坐标范围：底面四角向外留出轴标签的余量，高度到"函数值"标签之上。 */
const FIT_CORNERS: THREE.Vector3[] = (() => {
  const corners: THREE.Vector3[] = []
  for (const x of [-0.63, 0.63]) for (const y of [-0.63, 0.63]) for (const z of [-0.03, 0.7]) corners.push(new THREE.Vector3(x, y, z))
  return corners
})()
/** 取景余量（NDC）：左右、上方各留一点，下方多留一些给操作提示。 */
const FIT_MARGIN = { x: 0.88, top: 0.9, bottom: 0.8 }

/**
 * 一次性探测当前 WebGL 是否跑在软件渲染器（SwiftShader / llvmpipe / softpipe / SWANGLE / lavapipe / Basic Render Driver 等）上。
 * 探测用的 canvas 随即 loseContext；探测失败按硬件处理（渲染器创建失败时仍会回退 SVG）。结果缓存，整个页面只探测一次。
 */
let softwareWebGL: boolean | undefined
function isSoftwareWebGL(): boolean {
  if (softwareWebGL !== undefined) return softwareWebGL
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    if (!gl) {
      softwareWebGL = false
      return softwareWebGL
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) ?? '')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    softwareWebGL = isSoftwareRenderer(renderer)
  } catch {
    softwareWebGL = false
  }
  return softwareWebGL
}

type Colors = Record<'panel' | 'pos' | 'neg' | 'target' | 'danger' | 'fg' | 'muted' | 'line', string>

/** 主题颜色：从 CSS 变量读，主题切换时重读。 */
function readColors(): Colors {
  const css = getComputedStyle(document.documentElement)
  const get = (name: string) => cssColor(css.getPropertyValue(name).trim())
  // 画布用不透明的主题色：three.js 不认带 alpha 的颜色。
  // 破坏性红色没有 --k-danger：直接读主题 token，不额外新增画布 token。
  return {
    panel: get('--k-body'), pos: get('--k-pos'), neg: get('--k-neg'), target: get('--k-target'),
    danger: get('--destructive'), fg: get('--k-text'), muted: get('--k-sub'), line: get('--k-line'),
  }
}

/** 单位坐标与函数值 → 场景坐标：底面是以原点为中心的单位正方形，函数值向上。 */
const world = (v: Vec3) => new THREE.Vector3(...toWorld(v))

const num = (v: number) => (v < 0 ? `−${Math.abs(v)}` : String(v))

/** 用 2D 画布画一个小圆点或圆环，作为精灵的贴图。 */
function markerTexture(draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 96
  canvas.height = 96
  const ctx = canvas.getContext('2d')!
  draw(ctx)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function discTexture(fill: string, stroke: string): THREE.CanvasTexture {
  return markerTexture((ctx) => {
    ctx.beginPath()
    ctx.arc(48, 48, 30, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.lineWidth = 11
    ctx.strokeStyle = stroke
    ctx.stroke()
  })
}

function ringTexture(color: string, dashed = false): THREE.CanvasTexture {
  return markerTexture((ctx) => {
    ctx.beginPath()
    ctx.arc(48, 48, 38, 0, Math.PI * 2)
    ctx.lineWidth = 7
    ctx.strokeStyle = color
    ctx.setLineDash(dashed ? [13, 10] : [])
    ctx.stroke()
  })
}

/**
 * 一次三维视图的全部 three.js 状态：渲染器、相机、轨道控制和场景里的对象。
 * React 组件只负责创建、更新参数和销毁它。
 */
class SurfaceScene {
  private readonly renderer: THREE.WebGLRenderer
  private readonly onUnavailable: () => void
  private readonly software: boolean
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.05, 40)
  private readonly controls: OrbitControls
  private readonly scene = new THREE.Scene()
  private readonly surface: THREE.Mesh
  private readonly wire: THREE.LineSegments
  private readonly axes: THREE.LineSegments
  private readonly back: THREE.LineSegments
  private readonly drops: THREE.LineSegments
  /** 底面的淡网格：连续曲面没有底面时给一个位置参照。 */
  private readonly ground: THREE.LineSegments
  /** 函数值 = 0.5 的水平参考面：只用于连续曲面（sigmoid）；阶跃曲面隐藏不画。 */
  private readonly planeFill: THREE.Mesh
  private readonly planeLines: THREE.LineSegments
  private readonly boundary: THREE.Mesh
  private readonly markers = new THREE.Group()
  private readonly labels: { el: HTMLElement; at: THREE.Vector3 }[] = []
  private readonly overlay: HTMLElement
  private colors = readColors()
  private textures: { target: [THREE.Texture, THREE.Texture]; ring: THREE.Texture; current: THREE.Texture } | null = null
  private markerBases: { sprite: THREE.Sprite; base: THREE.Vector3 }[] = []
  private props: SurfaceProps
  /** 坐标轴是按取值范围建的：范围没变就不重建标签。 */
  private range = { lo: NaN, hi: NaN }
  private axesReady = false
  private raf = 0
  private resizeRaf = 0
  private dirty = true
  /** WebGL 上下文是否已丢失：丢失后停 rAF、不再渲染，并由组件回退到静态 SVG。 */
  private lost = false
  /** 当前绘图缓冲的像素比（由 resize 按尺寸 + devicePixelRatio 计算）。 */
  private pixelRatio = 0
  private width = 0
  private height = 0
  /** 复位用的默认视角：按画布尺寸算出的位置和注视点。 */
  private home = { position: new THREE.Vector3(0, 0, 1), target: new THREE.Vector3(), distance: 3.5 }
  /** 用户是否动过视角：动过之后，容器尺寸变化不再把相机拉回默认视角。 */
  private touched = false
  private readonly observer: ResizeObserver
  private readonly themeObserver: MutationObserver
  private readonly disposables: { dispose(): void }[] = []

  constructor(host: HTMLElement, overlay: HTMLElement, props: SurfaceProps, onUnavailable: () => void) {
    this.overlay = overlay
    this.props = props
    this.onUnavailable = onUnavailable
    this.software = isSoftwareWebGL()
    // 软件 WebGL（SwiftShader 等）关闭 antialias，避免最大化时 4× MSAA 叠加软件光栅化拖垮帧率；
    // 硬件路径请求高性能 GPU（双显卡笔记本尽量用独显），软件路径不设该提示。
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.software,
      alpha: true,
      ...(this.software ? {} : { powerPreference: 'high-performance' as const }),
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x000000, 0)
    const canvas = this.renderer.domElement
    canvas.className = 'block h-full w-full touch-pan-y outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
    canvas.tabIndex = 0
    canvas.setAttribute('role', 'img')
    const baseAria = props.ariaLabel ?? '输入空间的三维视图：横轴 a₁、a₂，曲面高度为当前函数值，样本点的高度为目标值'
    const planeAria = props.kind === 'smooth' ? '；图中含函数值 = 0.5 的平面，它与曲面的交线就是二维视图里的分界线' : ''
    canvas.setAttribute('aria-label', `${baseAria}${planeAria}；可拖动或用方向键旋转`)
    canvas.dataset.surface3d = ''
    if (this.software) canvas.dataset.surfaceSoftware = 'true'
    host.prepend(canvas)

    this.camera.up.set(0, 0, 1)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enablePan = false
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.15
    // 拖动灵敏度：默认值拖几十像素就转过半圈，读图时不好控制。
    this.controls.rotateSpeed = 0.5
    // 仰角只避开正上方、正下方两个极点（OrbitControls 的极角从"正上方"量起），其余方向都能转。
    this.controls.minPolarAngle = Math.PI / 2 - MAX_ELEVATION
    this.controls.maxPolarAngle = Math.PI / 2 - MIN_ELEVATION
    // OrbitControls 把触摸动作设成了 none；改回只允许纵向平移：一指横向拖动旋转，纵向滑动仍然滚动页面。
    canvas.style.touchAction = 'pan-y'
    this.controls.addEventListener('start', this.onStart)
    this.controls.addEventListener('change', this.requestFrame)
    canvas.addEventListener('dblclick', this.reset)
    canvas.addEventListener('keydown', this.onKey)
    canvas.addEventListener('webglcontextlost', this.onContextLost)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    // 不带 Ctrl 的滚轮留给页面滚动：事件在到达画布之前就拦下，three.js 的缩放不会响应。
    host.addEventListener('wheel', this.onWheel, { capture: true, passive: true })

    const surfaceGeometry = new THREE.BufferGeometry()
    const surfaceMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
    this.surface = new THREE.Mesh(surfaceGeometry, surfaceMaterial)
    const wireMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.3 })
    this.wire = new THREE.LineSegments(new THREE.BufferGeometry(), wireMaterial)
    const axisMaterial = new THREE.LineBasicMaterial()
    this.axes = new THREE.LineSegments(new THREE.BufferGeometry(), axisMaterial)
    const backMaterial = new THREE.LineBasicMaterial()
    this.back = new THREE.LineSegments(new THREE.BufferGeometry(), backMaterial)
    // 样本点和落线都叠在曲面上方：目标 0 落在平台下面时也要看得见，和 SVG 视图一致。
    const dropMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6, depthTest: false })
    this.drops = new THREE.LineSegments(new THREE.BufferGeometry(), dropMaterial)
    // 底面网格：画在单位正方形上，略微低于底面，逐格画出的底面会盖住它。
    const grid: number[] = []
    const divisions = 4
    for (let i = 0; i <= divisions; i++) {
      const t = i / divisions - 0.5
      grid.push(t, -0.5, -0.004, t, 0.5, -0.004)
      grid.push(-0.5, t, -0.004, 0.5, t, -0.004)
    }
    const gridGeometry = new THREE.BufferGeometry()
    gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3))
    const gridMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45 })
    this.ground = new THREE.LineSegments(gridGeometry, gridMaterial)
    // 函数值 = 0.5 平面：半透明填充 + 四条边线和 2×2 细网格；只用于 sigmoid（smooth），阶跃曲面不显示。
    const planeGeometry = new THREE.PlaneGeometry(1, 1)
    const planeMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.colors.neg),
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    this.planeFill = new THREE.Mesh(planeGeometry, planeMaterial)
    this.planeFill.position.z = PLANE_Z * Z_SCALE
    this.planeFill.renderOrder = 1
    const planeLines: number[] = []
    const planeZ = PLANE_Z * Z_SCALE
    const planeLine = (x1: number, y1: number, x2: number, y2: number) => planeLines.push(x1, y1, planeZ, x2, y2, planeZ)
    for (const t of [-0.5, -1 / 6, 1 / 6, 0.5]) {
      planeLine(t, -0.5, t, 0.5)
      planeLine(-0.5, t, 0.5, t)
    }
    const planeLineGeometry = new THREE.BufferGeometry()
    planeLineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(planeLines, 3))
    const planeLineMaterial = new THREE.LineBasicMaterial({
      color: new THREE.Color(this.colors.neg),
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    })
    this.planeLines = new THREE.LineSegments(planeLineGeometry, planeLineMaterial)
    this.planeLines.renderOrder = 2
    // 交线用一根细圆柱，WebGL 的 line width 普遍只有 1px，细圆柱在远近视角下都明显可辨。
    const boundaryGeometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1)
    const boundaryMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.colors.pos) })
    this.boundary = new THREE.Mesh(boundaryGeometry, boundaryMaterial)
    this.boundary.visible = false
    this.boundary.renderOrder = 3
    // 透明对象按 renderOrder 排序：落线先画，样本点（圆点 + 红圈 + 虚线圈）叠在最上面。
    this.drops.renderOrder = 0
    this.markers.renderOrder = 4
    this.scene.add(
      this.surface, this.wire, this.ground, this.axes, this.back, this.drops,
      this.planeFill, this.planeLines, this.boundary, this.markers,
    )
    this.disposables.push(
      surfaceGeometry, surfaceMaterial, wireMaterial, axisMaterial, backMaterial, dropMaterial,
      gridGeometry, gridMaterial, planeGeometry, planeMaterial, planeLineGeometry, planeLineMaterial,
      boundaryGeometry, boundaryMaterial,
      this.wire.geometry, this.axes.geometry, this.back.geometry, this.drops.geometry,
    )

    this.observer = new ResizeObserver(() => this.requestResize())
    this.observer.observe(host)
    window.addEventListener('resize', this.onWindowResize)
    this.themeObserver = new MutationObserver(() => this.onTheme())
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

    this.applyColors()
    this.update(props)
    this.resize()
    // 创建后上下文已丢失（极少数驱动/资源耗尽场景）也直接回退 SVG。
    if (this.renderer.getContext().isContextLost()) {
      this.onContextLost(new Event('webglcontextlost', { cancelable: true }))
    }
  }

  /** 拖动、滚轮、按键都算动过视角。 */
  private readonly onStart = () => {
    this.touched = true
    this.requestFrame()
  }

  /**
   * WebGL 上下文丢失：阻止默认行为（允许浏览器恢复），停掉 rAF 并把视图交给静态 SVG 回退。
   * 不在丢失状态下继续渲染或自动重试，避免黑屏/反复创建上下文卡死页面。
   */
  private readonly onContextLost = (event: Event) => {
    event.preventDefault()
    if (this.lost) return
    this.lost = true
    if (this.raf) {
      cancelAnimationFrame(this.raf)
      this.raf = 0
    }
    if (this.resizeRaf) {
      cancelAnimationFrame(this.resizeRaf)
      this.resizeRaf = 0
    }
    this.onUnavailable()
  }

  /** 上下文恢复：清理丢失标记和待执行的帧；视图已回退 SVG，不重新启动渲染循环。 */
  private readonly onContextRestored = () => {
    this.lost = false
    if (this.raf) {
      cancelAnimationFrame(this.raf)
      this.raf = 0
    }
    if (this.resizeRaf) {
      cancelAnimationFrame(this.resizeRaf)
      this.resizeRaf = 0
    }
  }

  private readonly onWindowResize = () => this.requestResize()

  /** 用 rAF 合并连续的 ResizeObserver / window resize 回调，避免窗口缩放或拖正文宽度时每帧重分配缓冲。 */
  private readonly requestResize = () => {
    if (this.lost || this.resizeRaf) return
    this.resizeRaf = requestAnimationFrame(() => {
      this.resizeRaf = 0
      this.resize()
    })
  }

  /** 参数变化：重算曲面、坐标轴和样本点。 */
  update(props: SurfaceProps) {
    if (this.lost) return
    const lo = props.lo ?? -0.5
    const hi = props.hi ?? 1.5
    const n = props.n ?? 24
    const rangeChanged = lo !== this.range.lo || hi !== this.range.hi
    this.range = { lo, hi }
    this.props = props
    let patches: Patch[]
    if (props.kind === 'step') {
      // 阶跃曲面三层都画：函数值为 0 的底面、竖直的崖壁、函数值为 1 的平台。
      const { ground, walls, plateau } = stepPatches(props.value, lo, hi, n)
      patches = [...ground, ...walls, ...plateau]
    } else {
      patches = smoothPatches(props.value, lo, hi, n)
    }
    const data = meshData(patches)
    const panel = new THREE.Color(this.colors.panel)
    const pos = new THREE.Color(this.colors.pos)
    // 阶跃曲面按函数值分三档上色：底面（函数值 0）偏暗的暖色、崖壁（0.5）中间色、平台（1）最亮。
    const ground = new THREE.Color(this.colors.panel).lerp(pos, 0.34)
    const wall = new THREE.Color(this.colors.panel).lerp(pos, 0.5)
    const top = new THREE.Color(this.colors.panel).lerp(pos, 0.82)
    const step = props.kind === 'step'
    const colors = new Float32Array(data.values.length * 9)
    const color = new THREE.Color()
    data.values.forEach((value, i) => {
      if (step) color.copy(value >= 1 ? top : value > 0 ? wall : ground)
      else color.copy(panel).lerp(pos, 0.08 + 0.57 * value)
      for (let k = 0; k < 3; k++) colors.set([color.r, color.g, color.b], i * 9 + k * 3)
    })
    // 曲面网格与坐标轴、底面网格、样本点用同一套场景坐标。
    this.surface.geometry.setAttribute('position', new THREE.BufferAttribute(meshToWorld(data.triangles), 3))
    this.surface.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    this.wire.geometry.setAttribute('position', new THREE.BufferAttribute(meshToWorld(data.lines), 3))

    // 只有 sigmoid（smooth）画 0.5 平面与交线；step 面不画平面/交线，并清掉相关 data-* 钩子。
    const showPlane = props.kind === 'smooth'
    this.planeFill.visible = showPlane
    this.planeLines.visible = showPlane
    const boundary = showPlane ? boundarySegment(props.value, lo, hi) : null
    const canvas = this.renderer.domElement
    canvas.dataset.surfaceRenderer = 'canvas'
    if (showPlane) {
      canvas.dataset.surfacePlane = String(PLANE_Z)
      canvas.dataset.planeHeight = String(PLANE_Z)
      canvas.dataset.surfaceBoundary = boundary ? 'true' : 'false'
      canvas.dataset.boundaryEndpoints = boundaryEndpointsAttr(boundary)
    } else {
      delete canvas.dataset.surfacePlane
      delete canvas.dataset.planeHeight
      delete canvas.dataset.surfaceBoundary
      delete canvas.dataset.boundaryEndpoints
    }
    if (showPlane && boundary) {
      const [a, b] = boundary.map(([a1, a2]) => world([(a1 - lo) / (hi - lo), (a2 - lo) / (hi - lo), PLANE_Z]))
      const direction = b.clone().sub(a)
      const length = direction.length()
      this.boundary.visible = length > 1e-6
      if (length > 1e-6) {
        this.boundary.position.copy(a).add(b).multiplyScalar(0.5)
        this.boundary.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
        this.boundary.scale.set(0.012, length, 0.012)
      }
    } else {
      this.boundary.visible = false
    }

    if (rangeChanged || !this.axesReady) this.buildAxes(lo, hi)
    this.buildMarkers(props, lo, hi)
    this.requestFrame()
  }

  private buildAxes(lo: number, hi: number) {
    const tick = 0.035
    const points: number[] = []
    const segment = (a: Vec3, b: Vec3) => {
      const p = world(a)
      const q = world(b)
      points.push(p.x, p.y, p.z, q.x, q.y, q.z)
    }
    // a₁ 轴、a₂ 轴和立在左角的高度轴。
    segment([0, 0, 0], [1, 0, 0])
    segment([0, 0, 0], [0, 1, 0])
    segment([0, 1, 0], [0, 1, 1])
    // 底面的另外两条边画成更淡的颜色。
    const back: number[] = []
    for (const [a, b] of [[[0, 1, 0], [1, 1, 0]], [[1, 1, 0], [1, 0, 0]]] as [Vec3, Vec3][]) {
      const p = world(a)
      const q = world(b)
      back.push(p.x, p.y, p.z, q.x, q.y, q.z)
    }
    this.back.geometry.setAttribute('position', new THREE.Float32BufferAttribute(back, 3))

    const labels: { el: HTMLElement; at: THREE.Vector3 }[] = []
    const add = (at: Vec3, html: string, className: string) => {
      const el = document.createElement('span')
      el.className = `absolute left-0 top-0 whitespace-nowrap ${className}`
      // 细描边：标签压在曲面上时也读得清。
      el.style.textShadow = '0 0 3px var(--panel), 0 0 3px var(--panel)'
      el.innerHTML = html
      this.overlay.appendChild(el)
      labels.push({ el, at: world(at) })
    }
    const tex = (src: string) => katex.renderToString(src, { throwOnError: false })
    const axisLabels = this.props.labels ?? { x: 'a_{1}', y: 'a_{2}' }
    add([1.09, -0.09, 0], tex(axisLabels.x), 'text-[15px]')
    add([-0.09, 1.09, 0], tex(axisLabels.y), 'text-[15px]')
    add([0, 1, 1.12], '函数值', 'text-[11px] text-fg')
    for (const t of axisTicks(lo, hi)) {
      const u = (t - lo) / (hi - lo)
      segment([u, 0, 0], [u, -tick, 0])
      segment([0, u, 0], [-tick, u, 0])
      add([u, -0.1, 0], num(t), 'text-[11px] text-muted-foreground')
      add([-0.1, u, 0], num(t), 'text-[11px] text-muted-foreground')
    }
    const showPlane = this.props.kind === 'smooth'
    for (const z of [0.5, 1]) {
      segment([-tick, 1, z], [0, 1, z])
      add([-0.1, 1, z], String(z), showPlane && z === PLANE_Z ? 'text-[11px] font-semibold text-neg' : 'text-[11px] text-muted-foreground')
    }
    if (showPlane) add([0.84, 0.16, PLANE_Z], '函数值 = 0.5', 'text-[10px] text-neg')
    this.axes.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    for (const label of this.labels) label.el.remove()
    this.labels.length = 0
    this.labels.push(...labels)
    this.axesReady = true
  }

  private buildMarkers(props: SurfaceProps, lo: number, hi: number) {
    for (const { sprite } of this.markerBases) {
      this.markers.remove(sprite)
      sprite.material.dispose()
    }
    this.markerBases = []
    const c = this.colors
    const textures = this.textures ?? (this.textures = {
      // 目标 1 实心、目标 0 空心（目标色描边、暗底圆点）；红圈表示与目标不符。
      target: [discTexture(c.target, c.target), discTexture(c.panel, c.target)],
      ring: ringTexture(c.danger),
      current: ringTexture(c.fg, true),
    })
    const drops: number[] = []
    const put = (texture: THREE.Texture, base: THREE.Vector3, size: number) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false }))
      sprite.scale.setScalar(size)
      sprite.position.copy(base)
      this.markers.add(sprite)
      this.markerBases.push({ sprite, base })
    }
    const points = props.points ?? []
    // 只读测试钩子：样本点的目标值和实际用于高度的值（两者必须一致）。
    const canvas = this.renderer.domElement
    canvas.dataset.markerTargets = points.map((pt) => String(pt.target)).join(',')
    canvas.dataset.markerHeights = points.map((pt) => String(Math.min(1, Math.max(0, pt.target)))).join(',')
    for (const pt of points) {
      const u = (pt.a1 - lo) / (hi - lo)
      const v = (pt.a2 - lo) / (hi - lo)
      // 点的高度 = 目标值（0 或 1），和当前曲面的落差就是当前输出与目标的差距。
      const z = Math.min(1, Math.max(0, pt.target))
      const base = world([u, v, z])
      put(z >= 0.5 ? textures.target[0] : textures.target[1], base, 0.085)
      if (pt.mismatch) put(textures.ring, base, 0.14)
      if (pt.current) put(textures.current, base, 0.17)
      if (props.kind === 'smooth') {
        const g = world([u, v, 0])
        drops.push(g.x, g.y, g.z, base.x, base.y, base.z)
      }
    }
    this.drops.geometry.setAttribute('position', new THREE.Float32BufferAttribute(drops, 3))
  }

  private applyColors() {
    const c = this.colors
    ;(this.wire.material as THREE.LineBasicMaterial).color.set(c.muted)
    ;(this.axes.material as THREE.LineBasicMaterial).color.set(c.muted)
    ;(this.back.material as THREE.LineBasicMaterial).color.set(c.line)
    ;(this.ground.material as THREE.LineBasicMaterial).color.set(c.line)
    ;(this.drops.material as THREE.LineBasicMaterial).color.set(c.muted)
    ;(this.planeFill.material as THREE.MeshBasicMaterial).color.set(c.neg)
    ;(this.planeLines.material as THREE.LineBasicMaterial).color.set(c.neg)
    ;(this.boundary.material as THREE.MeshBasicMaterial).color.set(c.pos)
  }

  private onTheme() {
    this.colors = readColors()
    if (this.textures) {
      for (const t of [...this.textures.target, this.textures.ring, this.textures.current]) t.dispose()
      this.textures = null
    }
    this.applyColors()
    this.update(this.props)
  }

  resize() {
    if (this.lost) return
    const host = this.renderer.domElement.parentElement
    if (!host) return
    const w = host.clientWidth
    const h = host.clientHeight
    if (w < 2 || h < 2) return
    // 每次按当前 CSS 尺寸 + devicePixelRatio 重算像素比：普通卡片仍 min(dpr, 2)，最大化时按 2MP / 1600 边长收敛。
    const ratio = surfacePixelRatio(w, h, window.devicePixelRatio || 1, this.software)
    if (this.width === w && this.height === h && this.pixelRatio === ratio) return
    this.width = w
    this.height = h
    this.pixelRatio = ratio
    // 先设 pixelRatio 再 setSize，canvas.width/height 才会按新比例分配绘图缓冲。
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h, false)
    const canvas = this.renderer.domElement
    canvas.dataset.surfacePixelRatio = ratio.toFixed(2)
    canvas.dataset.surfaceBufferPixels = String(canvas.width * canvas.height)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.fit()
    this.requestFrame()
  }

  /**
   * 取景：把底面、曲面和轴标签按当前宽高比放进画布，四边留出余量（下方多留一点给操作提示）。
   * 容器尺寸变化时重算；用户还没动过视角时直接套用新的默认视角。
   */
  private fit() {
    if (this.width < 2 || this.height < 2) return
    const probe = new THREE.PerspectiveCamera(this.camera.fov, this.width / this.height, 0.05, 40)
    probe.up.set(0, 0, 1)
    const target = FIT_TARGET.clone()
    const fits = (distance: number) => {
      probe.position.copy(target).addScaledVector(VIEW_DIR, distance)
      probe.lookAt(target)
      probe.updateMatrixWorld(true)
      return FIT_CORNERS.every((corner) => {
        const p = corner.clone().project(probe)
        return Math.abs(p.x) <= FIT_MARGIN.x && p.y <= FIT_MARGIN.top && p.y >= -FIT_MARGIN.bottom
      })
    }
    // 二分找最小的距离：再远就是白边，再近就会把图裁掉。
    let lo = 1
    let hi = 12
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2
      if (fits(mid)) hi = mid
      else lo = mid
    }
    this.home = { distance: hi, target, position: target.clone().addScaledVector(VIEW_DIR, hi) }
    // 缩放留出范围：拉太近会裁掉图，拉太远图就太小。
    this.controls.minDistance = hi * 0.55
    this.controls.maxDistance = hi * 1.9
    if (!this.touched) this.applyHome()
  }

  /** 回到默认视角：清掉阻尼惯性，再把相机摆回取景算出的位置。 */
  private applyHome() {
    this.controls.enableDamping = false
    this.controls.update()
    this.camera.position.copy(this.home.position)
    this.controls.target.copy(this.home.target)
    this.camera.lookAt(this.home.target)
    this.controls.update()
    this.controls.enableDamping = true
    this.touched = false
    this.requestFrame()
  }

  private readonly requestFrame = () => {
    if (this.lost) return
    this.dirty = true
    this.scheduleFrame()
  }

  /** 只排帧、不标脏：阻尼续帧与 controls.update() 里的 change 事件共用同一入口，不会重复排两帧。 */
  private readonly scheduleFrame = () => {
    if (this.lost) return
    if (!this.raf) this.raf = requestAnimationFrame(this.frame)
  }

  private readonly frame = () => {
    this.raf = 0
    if (this.lost) return
    const moved = this.controls.update()
    if (moved || this.dirty) {
      this.dirty = false
      this.draw()
    }
    // 阻尼让相机在松手后继续动一会儿：只要还在动就继续排下一帧。
    // 这里走 scheduleFrame 而不是直接 requestAnimationFrame：controls.update() 里的 change 事件
    // 可能已经排过一帧，直接再排会让待执行回调指数增长（最大缩放全屏渲染时把页面拖死）。
    if (moved) this.scheduleFrame()
  }

  private draw() {
    if (this.lost) return
    this.renderer.render(this.scene, this.camera)
    // 当前缩放档位（相机距离 / 默认取景距离）：0.55 为最近档位（minDistance），1.00 为双击复位后的默认视角。
    this.renderer.domElement.dataset.surfaceDistance = (this.camera.position.distanceTo(this.controls.target) / this.home.distance).toFixed(2)
    const projected = new THREE.Vector3()
    for (const { el, at } of this.labels) {
      projected.copy(at).project(this.camera)
      const visible = projected.z < 1 && Math.abs(projected.x) < 1.2 && Math.abs(projected.y) < 1.2
      el.style.display = visible ? '' : 'none'
      if (!visible) continue
      const x = ((projected.x + 1) / 2) * this.width
      const y = ((1 - projected.y) / 2) * this.height
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`
    }
  }

  /** 绕目标点转动相机：水平角、仰角各变一点，仰角限制在底面以上。 */
  private orbit(dAzimuth: number, dElevation: number) {
    const offset = this.camera.position.clone().sub(this.controls.target)
    if (dAzimuth) offset.applyAxisAngle(new THREE.Vector3(0, 0, 1), dAzimuth)
    if (dElevation) {
      // 绕水平面内垂直于视线的轴转：正角度抬高相机。
      const axis = new THREE.Vector3(offset.y, -offset.x, 0).normalize()
      offset.applyAxisAngle(axis, dElevation)
      // 把偏移摆回允许的仰角，方位和距离不变。
      const length = offset.length()
      const horizontal = Math.hypot(offset.x, offset.y)
      const elevation = Math.min(MAX_ELEVATION, Math.max(MIN_ELEVATION, Math.atan2(offset.z, horizontal)))
      const scale = horizontal > 1e-9 ? (length * Math.cos(elevation)) / horizontal : 0
      offset.set(offset.x * scale, offset.y * scale, length * Math.sin(elevation))
    }
    this.camera.position.copy(this.controls.target).add(offset)
    this.camera.lookAt(this.controls.target)
    this.touched = true
    this.controls.update()
    this.requestFrame()
  }

  private dolly(factor: number) {
    const offset = this.camera.position.clone().sub(this.controls.target)
    const distance = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, offset.length() * factor))
    offset.setLength(distance)
    this.camera.position.copy(this.controls.target).add(offset)
    this.touched = true
    this.controls.update()
    this.requestFrame()
  }

  private readonly reset = () => {
    this.applyHome()
  }

  private readonly onKey = (event: KeyboardEvent) => {
    const step = 0.12
    switch (event.key) {
      case 'ArrowLeft': this.orbit(step, 0); break
      case 'ArrowRight': this.orbit(-step, 0); break
      case 'ArrowUp': this.orbit(0, step); break
      case 'ArrowDown': this.orbit(0, -step); break
      case '+': case '=': this.dolly(0.9); break
      case '-': case '_': this.dolly(1 / 0.9); break
      case '0': case 'Home': this.reset(); break
      default: return
    }
    event.preventDefault()
  }

  private readonly onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) event.stopPropagation()
  }

  dispose() {
    if (this.raf) cancelAnimationFrame(this.raf)
    if (this.resizeRaf) cancelAnimationFrame(this.resizeRaf)
    this.observer.disconnect()
    this.themeObserver.disconnect()
    const canvas = this.renderer.domElement
    this.controls.removeEventListener('start', this.onStart)
    this.controls.removeEventListener('change', this.requestFrame)
    canvas.removeEventListener('dblclick', this.reset)
    canvas.removeEventListener('keydown', this.onKey)
    canvas.removeEventListener('webglcontextlost', this.onContextLost)
    canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    window.removeEventListener('resize', this.onWindowResize)
    canvas.parentElement?.removeEventListener('wheel', this.onWheel, { capture: true })
    this.controls.dispose()
    for (const item of this.disposables) item.dispose()
    if (this.textures) for (const t of [...this.textures.target, this.textures.ring, this.textures.current]) t.dispose()
    for (const { sprite } of this.markerBases) sprite.material.dispose()
    for (const label of this.labels) label.el.remove()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    canvas.remove()
  }
}

/**
 * 输入空间的三维视图（three.js）：可拖动旋转、Ctrl + 滚轮或双指缩放、双击复位，也可用方向键和 + / - 操作。
 * 不带 Ctrl 的滚轮留给页面滚动。WebGL 不可用时由调用方回退到 SVG 视图。
 */
export function Surface3DCanvas({ onUnavailable, ...props }: SurfaceProps & { onUnavailable: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const scene = useRef<SurfaceScene | null>(null)

  useEffect(() => {
    const el = host.current
    const labels = overlay.current
    if (!el || !labels) return
    let instance: SurfaceScene
    try {
      instance = new SurfaceScene(el, labels, props, onUnavailable)
    } catch {
      onUnavailable()
      return
    }
    scene.current = instance
    return () => {
      instance.dispose()
      scene.current = null
    }
    // 只在挂载时创建一次；之后的参数变化由下面的 effect 交给同一个实例。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    scene.current?.update(props)
  })

  return (
    <div ref={host} className="relative h-full w-full">
      <div ref={overlay} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />
      <p className="pointer-events-none absolute bottom-1 left-1 rounded bg-panel/80 px-1 text-[10px] leading-tight text-muted-foreground">
        拖动旋转 · Ctrl+滚轮缩放 · 双击复位
      </p>
    </div>
  )
}
