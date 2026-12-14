/**
 * 旋钮网络：输入是 0/1 开关，连线上的权重是旋钮，神经元是圆形——
 * 左半边画激活函数（圆点标出当前加权和的位置），右半边显示输出。
 * 组件只负责画和播放；数学在 models.ts 里。
 */
import { cssColor } from './cssColor'
import { Anim, type Phase } from './anim'
import { sigmoid } from './models'
import { drawMath, loadMathFonts, measureMath } from './mathtext'

const DEG = Math.PI / 180
const A0 = -135 * DEG
const A1 = 135 * DEG
export const WMIN = -2
export const WMAX = 2
const FONT = '"Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif'
/** 输入开关的尺寸 */
const SW_W = 50
const SW_H = 26
/**
 * 神经元内示意图形显示的横轴范围。
 * 硬阈值取 ±1：圆点随加权和变化的移动才明显。
 * sigmoid 取 ±5：与卡片上激活函数图的横轴一致，能看出两端的平台。
 */
const Z_STEP = 1
const Z_SIGMOID = 5

export interface Palette {
  pos: string
  neg: string
  zero: string
  pulse: string
  body: string
  ring: string
  track: string
  needle: string
  text: string
  sub: string
  lit: string
  glow: string
  on: string
  line: string
}

const VARS: Record<keyof Palette, string> = {
  pos: '--k-pos',
  neg: '--k-neg',
  zero: '--k-zero',
  pulse: '--k-pulse',
  body: '--k-body',
  ring: '--k-ring',
  track: '--k-track',
  needle: '--k-needle',
  text: '--k-text',
  sub: '--k-sub',
  lit: '--k-lit',
  glow: '--k-glow',
  on: '--k-on',
  line: '--k-line',
}

/** 读 CSS 变量里的画布配色。主题切换后调用，组件会重画。 */
export function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement)
  const out = {} as Palette
  for (const k of Object.keys(VARS) as (keyof Palette)[]) out[k] = cssColor(cs.getPropertyValue(VARS[k]).trim())
  return out
}

interface Knob {
  x: number
  y: number
  r: number
}

interface Node {
  kind: 'input' | 'bias' | 'unit'
  label: string
  /** 神经元圆的半径 */
  r: number
  x: number
  y: number
  value: number
  shown: number
  fShown: number
  inShown: number
  fIn: number
  inKnown: boolean
  aKnown: boolean
  deltaShown: number
  fDelta: number
  deltaMax: number
  deltaKnown: boolean
  errShown: number
  lit: boolean
  b: number
  bShown: number
  bFlash: number
  bChange: number
  biasKnob: Knob | null
  biasEdge: Edge | null
}

interface Edge {
  from: Node
  to: Node
  layer: number
  w: number
  shown: number
  flash: number
  change: number
  knob: Knob
}

interface Pulse {
  edge: Edge
  t: number
  s0: number
  s1: number
  dir: 1 | -1
}

interface Drag {
  knob: Knob
  edge: Edge | null
  unit: Node | null
}

/** 一个可以显示数值、可以转动的旋钮：连线上的权重，或神经元的偏置。 */
interface KnobRef {
  knob: Knob
  get(): number
  set(v: number): void
  commit(v: number): void
  flash(v: number): void
  change(v: number): void
}

export interface KnobNetOptions {
  /** 逻辑宽高，画布按容器宽度等比缩放 */
  width: number
  height: number
  sizes: number[]
  activation: 'sigmoid' | 'step'
  padX?: number
  top?: number
  bottom?: number
  /**
   * 按父容器的高度等比适配：卡片主体比"按宽度缩放后的画布"矮时，整体缩到能放进父容器
   * （宽度按比例收窄、由外层居中），保证画布内容不被裁掉。默认 false，按容器宽度缩放。
   */
  fitToParent?: boolean
  /** 把偏置画成假输入节点（单神经元演示用）；节点的标签由 biasLabel 指定。 */
  biasNode?: boolean
  /** 画不画偏置旋钮。false 时偏置只参与计算、不在画布上出现（梯度下降演示的偏置固定）。 */
  showBias?: boolean
  /** 旋钮能否拖动。false 时开关仍可点，权重只由外层驱动（梯度下降演示里权重由动画决定）。 */
  interactive?: boolean
  /** 假输入节点的标签，默认 'a₀ = 1'。 */
  biasLabel?: string
  /** 偏置的编号，默认 '0'（单层网络写成 w_{0}）。各层不同时用 biasIds。 */
  biasId?: string
  /** 偏置旋钮相对神经元圆心的偏移；默认放在圆的左上方外面。 */
  biasKnobOffset?: { dx: number; dy: number }
  /**
   * 按偏置到达的神经元所在层指定编号（下标与 units 的第一维相同）。
   * 三层网络里隐藏层的偏置写作 i=0（w_{i=0,j}），输出层的偏置写作 j=0（w_{j=0,k}）。
   * 没列到的层退回 biasId。
   */
  biasIds?: string[]
  inputLabels?: string[]
  unitLabels?: string[][]
  /** 神经元圆的半径 */
  unitRadius?: number
  clickInputs?: boolean
  loss?: boolean
  lossMax?: number
  /** 激活函数面板的固定位置（画布逻辑坐标）。不指定时自动找不遮挡节点的位置。 */
  panelRegion?: { x: number; y: number; w: number; h: number }
  /** 把激活函数面板放在画布右侧：与画布右缘的间距、宽高，单位是 CSS 像素 */
  panelSide?: { gap: number; width: number; height: number }
  onWeights?: () => void
  onInput?: (i: number, v: number) => void
  onHoverUnit?: (u: HoverUnit | null) => void
  /** 始终把某个神经元的状态交给外层（不依赖悬停），用于常驻的激活函数面板。 */
  trackUnit?: { layer: number; index: number }
  onTrackUnit?: (u: UnitInfo) => void
  /** 点按神经元时通知外层：哪一层的第几个（用于切换激活函数面板跟踪的神经元）。 */
  onUnitClick?: (layer: number, index: number) => void
  /** 在每个旋钮下方常驻标出权重名和数值。 */
  showWeights?: boolean
  /** 在神经元下方标出加权和（默认显示）。 */
  showUnitIn?: boolean
  /** 加权和读数的标签覆盖（单神经元用，如 `in`）；不传时按神经元编号写成 `in_{…}`。 */
  inLabel?: string
  /**
   * 权重名的写法：'from-to'（默认）写成 w_{出发,到达}（w_{1,j}、w_{i=1,j=1}）；
   * 'from' 只按出发神经元编号，写成 w_0、w_1、w_2（输入 x、输出 y 的单神经元记号）。
   */
  weightNames?: 'from-to' | 'from'
}

/** 神经元当前的加权和与输出。 */
export interface UnitInfo {
  label: string
  activation: 'sigmoid' | 'step'
  inShown: number
  inKnown: boolean
  aShown: number
  aKnown: boolean
}

/** 鼠标悬停在神经元上时交给外层渲染激活函数面板的信息。 */
export interface HoverUnit extends UnitInfo {
  /** 面板的位置，画布逻辑坐标 */
  panel: { x: number; y: number; w: number; h: number }
  /** 画布逻辑坐标到 CSS 像素的缩放 */
  scale: number
}

/** 一次前向（或反向）计算的结果，动画按它来播。 */
export interface Snap {
  x: number[]
  in: Float64Array[]
  a: Float64Array[]
  delta?: Float64Array[]
  err?: number[]
  W?: Float64Array[]
  b?: Float64Array[]
  loss?: number
}

export interface UnitState {
  value: number
  shown: number
  inShown: number
  inKnown: boolean
  aKnown: boolean
  deltaShown: number
  deltaMax: number
  deltaKnown: boolean
  errShown: number
  lit: boolean
  b: number
  bShown: number
  bFlash: number
  bChange: number
}

/** 语义值与显示值一并保存，用来取消/回退后继续计算，而不只是重画旧画面。 */
export interface NetState {
  /** 输入的显示值（动画中可以是小数）。 */
  inputs: number[]
  inputValues: number[]
  units: UnitState[][]
  /** 连线权重的显示值，以及真正用于计算的值。包含假输入的偏置连线。 */
  edges: number[]
  edgeWeights: number[]
  edgeFlashes: number[]
  edgeChanges: number[]
  lossShown: number
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const valToAngle = (v: number, lo: number, hi: number) =>
  A0 + ((clamp(v, lo, hi) - lo) / (hi - lo)) * (A1 - A0)
const angleToVal = (th: number, lo: number, hi: number) =>
  lo + ((clamp(th, A0, A1) - A0) / (A1 - A0)) * (hi - lo)
const polar = (x: number, y: number, r: number, th: number) => ({
  x: x + Math.sin(th) * r,
  y: y - Math.cos(th) * r,
})
const fmt = (v: number, d = 2) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(d)
/** 下标字符：x₁ → ₁，j → ⱼ，3 → ₃。 */
const SUBS: Record<string, string> = {
  0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉',
  i: 'ᵢ', j: 'ⱼ', k: 'ₖ', o: 'ₒ',
}
/** 反向映射：Unicode 下标 → ASCII 字符（₁ → 1，ⱼ → j）。 */
const UNSUBS: Record<string, string> = Object.fromEntries(Object.entries(SUBS).map(([ascii, uni]) => [uni, ascii]))
/** 取标签里的下标部分，返回 ASCII 写法：x₁ → 1，j → j。 */
const sub = (s: string) => [...s].map((c) => UNSUBS[c] ?? (SUBS[c] ? c : '')).join('')
/**
 * 标签的完整写法，保留字母和等号：h₁ → h1，j₁ → j1，j → j，i=1 → i=1。
 */
const unitKey = (label: string) => [...label].map((c) => UNSUBS[c] ?? (/[a-zA-Z0-9=]/.test(c) ? c : '')).join('')
/**
 * 神经元的编号：权重下标（w_{1,h1}、w_{h1,j}、w_{i=1,j=1}）和加权和下标（in_{h1}、in_{j=1}）都用它。
 * 神经元按输出符号标注时（a_{h1}、a_{h2}、a_j、a_{j1}、a_{j=1}），取其中的编号（h1、h2、j、j1、j=1）；
 * 直接写编号时（h₁、j）原样返回。写成数学写法的输入也走这里：a_{i=1} → i=1。
 */
export function unitIndexOf(label: string): string {
  const m = /^a_\{?(.+?)\}?$/.exec(label)
  return m ? unitKey(m[1]) : unitKey(label)
}
/**
 * 把带 Unicode 下标的标签（如 a₁、a₀ = 1）转成画布数学文本的写法（a_{1}、a_{0} = 1）。
 * 只有已经是 Unicode 下标的字符才当下标；ASCII 数字是正文，不能排成下标。
 */
export function texOf(label: string): string {
  let out = ''
  let subs = ''
  const flush = () => {
    if (subs) out += `_{${subs}}`
    subs = ''
  }
  for (const ch of label) {
    const s = UNSUBS[ch] ?? ''
    if (s) subs += s
    else {
      flush()
      out += ch
    }
  }
  flush()
  return out
}

function makeNode(kind: Node['kind'], label: string, r: number): Node {
  return {
    kind,
    label,
    r,
    x: 0,
    y: 0,
    value: 0,
    shown: 0,
    fShown: 0,
    inShown: 0,
    fIn: 0,
    inKnown: false,
    aKnown: false,
    deltaShown: 0,
    fDelta: 0,
    deltaMax: 0,
    deltaKnown: false,
    errShown: 0,
    lit: false,
    b: 0,
    bShown: 0,
    bFlash: 0,
    bChange: 0,
    biasKnob: null,
    biasEdge: null,
  }
}

export class KnobNet {
  readonly anim = new Anim()
  private opts: KnobNetOptions
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private pal: Palette = readPalette()
  private inputs: Node[] = []
  private biasNode: Node | null = null
  private units: Node[][] = []
  private edges: Edge[] = []
  private edgeIndex: Edge[][] = []
  private pulses: Pulse[] = []
  private drag: Drag | null = null
  private activePointerId: number | null = null
  private hover: Drag | null = null
  private hoverOn = false
  private hoverText = ''
  private trackSig = ''
  private grow = 0
  private growRaf = 0
  /** 鼠标悬停的神经元：它的激活函数面板由外层渲染 */
  private expanded: Node | null = null
  /** 键盘入口持有的神经元，优先于短暂的鼠标 hover/离开。 */
  private focusUnit: Node | null = null
  private panelRect: { x: number; y: number; w: number; h: number } | null = null
  private hoverSig = ''
  private hoverDirty = false
  private panelCloseTimer: ReturnType<typeof setTimeout> | null = null
  private lossShown = 0
  private scale = 1
  private dpr = 1
  private ro: ResizeObserver
  private destroyed = false

  constructor(canvas: HTMLCanvasElement, opts: KnobNetOptions) {
    this.canvas = canvas
    this.opts = opts
    this.ctx = canvas.getContext('2d')!
    this.anim.onFrame = () => this.render()
    this.build()
    this.resize()
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    if (opts.fitToParent && canvas.parentElement) this.ro.observe(canvas.parentElement)
    canvas.addEventListener('pointerdown', this.onDown)
    window.addEventListener('pointermove', this.onMove)
    window.addEventListener('pointerup', this.onUp)
    window.addEventListener('pointercancel', this.onCancel)
    canvas.addEventListener('lostpointercapture', this.onCancel)
    document.addEventListener('pointerleave', this.onDocLeave)
    // 数学字体按需加载；到位后重绘，避免首次绘制用到回退字体。
    loadMathFonts(() => {
      if (!this.destroyed) this.render()
    })
    this.render()
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.anim.stop()
    this.anim.onFrame = null
    this.cancelPanelClose()
    this.focusUnit = null
    this.expanded = null
    this.panelRect = null
    this.endDrag()
    this.ro.disconnect()
    this.canvas.removeEventListener('pointerdown', this.onDown)
    window.removeEventListener('pointermove', this.onMove)
    window.removeEventListener('pointerup', this.onUp)
    window.removeEventListener('pointercancel', this.onCancel)
    this.canvas.removeEventListener('lostpointercapture', this.onCancel)
    document.removeEventListener('pointerleave', this.onDocLeave)
    if (this.growRaf) cancelAnimationFrame(this.growRaf)
    this.growRaf = 0
  }

  // ---------- 搭建 ----------

  private build() {
    const o = this.opts
    let next = 1
    for (let i = 0; i < o.sizes[0]; i++) {
      this.inputs.push(makeNode('input', o.inputLabels ? o.inputLabels[i] : String(next++), 0))
    }
    if (o.biasNode) this.biasNode = makeNode('bias', o.biasLabel ?? 'a₀ = 1', 0)
    for (let l = 1; l < o.sizes.length; l++) {
      const layer: Node[] = []
      for (let j = 0; j < o.sizes[l]; j++) {
        const label = o.unitLabels ? o.unitLabels[l - 1][j] : String(next++)
        layer.push(makeNode('unit', label, o.unitRadius ?? 30))
      }
      this.units.push(layer)
    }
    for (let l = 0; l < this.units.length; l++) {
      const src = this.src(l)
      const idx: Edge[] = []
      for (let j = 0; j < this.units[l].length; j++) {
        const u = this.units[l][j]
        for (let i = 0; i < src.length; i++) {
          const e: Edge = { from: src[i], to: u, layer: l, w: 0, shown: 0, flash: 0, change: 0, knob: { x: 0, y: 0, r: 13 } }
          idx.push(e)
          this.edges.push(e)
        }
        if (o.biasNode && this.biasNode) {
          u.biasEdge = { from: this.biasNode, to: u, layer: l, w: 0, shown: 0, flash: 0, change: 0, knob: { x: 0, y: 0, r: 13 } }
          this.edges.push(u.biasEdge)
        } else if (o.showBias !== false) {
          u.biasKnob = { x: 0, y: 0, r: 11 }
        }
      }
      this.edgeIndex.push(idx)
    }
    this.layout()
  }

  private layout() {
    const o = this.opts
    const padX = o.padX ?? 80
    const top = o.top ?? 56
    const bottom = o.height - (o.bottom ?? 64)
    const col0 = this.biasNode ? [this.biasNode, ...this.inputs] : this.inputs
    const cols = [col0, ...this.units]
    const n = cols.length
    for (let c = 0; c < n; c++) {
      const x = n === 1 ? o.width / 2 : padX + ((o.width - 2 * padX) * c) / (n - 1)
      const list = cols[c]
      const m = list.length
      for (let i = 0; i < m; i++) {
        list[i].x = x
        list[i].y = m === 1 ? (top + bottom) / 2 : top + ((bottom - top) * i) / (m - 1)
      }
    }
    for (const e of this.edges) {
      e.knob.x = lerp(e.from.x, e.to.x, 0.5)
      e.knob.y = lerp(e.from.y, e.to.y, 0.5)
    }
    for (const layer of this.units) {
      for (const u of layer) {
        if (u.biasKnob) {
          const offset = o.biasKnobOffset ?? { dx: -(u.r + 44), dy: -(u.r + 29) }
          u.biasKnob.x = u.x + offset.dx
          u.biasKnob.y = u.y + offset.dy
        }
      }
    }
  }

  private src(l: number) {
    return l === 0 ? this.inputs : this.units[l - 1]
  }

  // ---------- 状态 ----------

  setPalette(p: Palette) {
    this.pal = p
    this.render()
  }

  /** 外层按可用宽度调整侧面板；gap 可为负，让面板收进画布范围。 */
  setPanelSide(side: { gap: number; width: number; height: number }): void {
    this.opts.panelSide = { ...side }
    if (!this.expanded) return
    this.panelRect = this.placePanel(this.expanded)
    this.hoverDirty = true
    this.render()
  }

  /** 键盘查看入口；null 显式释放并关闭，鼠标经过不会夺走焦点持有的面板。 */
  setActivationFocus(layer: number | null, index = 0): void {
    this.focusUnit = layer === null ? null : this.units[layer]?.[index] ?? null
    this.setExpanded(this.focusUnit)
  }

  /** 切换常驻跟踪的神经元：画布上给它加一圈虚线，激活函数面板跟着换成它。 */
  setTrackUnit(layer: number, index = 0): void {
    this.opts.trackUnit = { layer, index }
    this.trackSig = ''
    this.emitTrack()
    this.render()
  }

  /** 外层更改/恢复输入时同步语义值与开关显示；不会触发 onInput。 */
  setInputs(x: ArrayLike<number>) {
    this.syncInputs(x)
    this.render()
  }

  private syncInputs(x: ArrayLike<number>) {
    this.inputs.forEach((n, i) => {
      n.value = n.shown = x[i]
    })
  }

  setWeights(W: Float64Array[], b: Float64Array[]) {
    for (let l = 0; l < this.units.length; l++) {
      const nOut = this.units[l].length
      const nIn = this.src(l).length
      for (let j = 0; j < nOut; j++) {
        for (let i = 0; i < nIn; i++) {
          const e = this.edgeIndex[l][j * nIn + i]
          e.w = e.shown = W[l][j * nIn + i]
        }
        const u = this.units[l][j]
        u.b = u.bShown = b[l][j]
        if (u.biasEdge) u.biasEdge.w = u.biasEdge.shown = b[l][j]
      }
    }
    this.render()
  }

  readWeights(): { W: Float64Array[]; b: Float64Array[] } {
    const W: Float64Array[] = []
    const b: Float64Array[] = []
    for (let l = 0; l < this.units.length; l++) {
      const nOut = this.units[l].length
      const nIn = this.src(l).length
      const w = new Float64Array(nOut * nIn)
      const bb = new Float64Array(nOut)
      for (let j = 0; j < nOut; j++) {
        for (let i = 0; i < nIn; i++) w[j * nIn + i] = this.edgeIndex[l][j * nIn + i].w
        const u = this.units[l][j]
        bb[j] = u.biasEdge ? u.biasEdge.w : u.b
      }
      W.push(w)
      b.push(bb)
    }
    return { W, b }
  }

  /** 直接显示计算结果（拖动旋钮、载入预设时用）。 */
  showLive(snap: Snap) {
    const isStep = this.opts.activation === 'step'
    this.syncInputs(snap.x)
    this.units.forEach((layer, l) =>
      layer.forEach((n, j) => {
        n.inShown = snap.in[l][j]
        n.inKnown = true
        n.shown = snap.a[l][j]
        n.aKnown = true
        n.lit = isStep && snap.a[l][j] >= 0.5
        n.deltaShown = 0
        n.deltaMax = 0
        n.deltaKnown = false
        n.errShown = 0
      }),
    )
    this.clearTransient()
    this.render()
  }

  /** 默认将输入显示同步到目标值；新一轮输入动画可保留旧 shown 作为滑动起点。 */
  showPending({ preserveInputMotion = false }: { preserveInputMotion?: boolean } = {}) {
    if (!preserveInputMotion) {
      for (const n of this.inputs) n.shown = n.value
    }
    for (const layer of this.units) {
      for (const n of layer) {
        n.shown = 0
        n.inShown = 0
        n.inKnown = false
        n.aKnown = false
        n.deltaShown = 0
        n.deltaMax = 0
        n.deltaKnown = false
        n.errShown = 0
        n.lit = false
      }
    }
    this.clearTransient()
    this.render()
  }

  private clearTransient() {
    this.pulses = []
    for (const e of this.edges) e.flash = e.change = 0
    for (const layer of this.units) {
      for (const n of layer) n.bFlash = n.bChange = 0
    }
  }

  snapshot(): NetState {
    return {
      inputs: this.inputs.map((n) => n.shown),
      inputValues: this.inputs.map((n) => n.value),
      units: this.units.map((layer) =>
        layer.map((n) => ({
          value: n.value,
          shown: n.shown,
          inShown: n.inShown,
          inKnown: n.inKnown,
          aKnown: n.aKnown,
          deltaShown: n.deltaShown,
          deltaMax: n.deltaMax,
          deltaKnown: n.deltaKnown,
          errShown: n.errShown,
          lit: n.lit,
          b: n.biasEdge ? n.biasEdge.w : n.b,
          bShown: n.bShown,
          bFlash: n.bFlash,
          bChange: n.bChange,
        })),
      ),
      edges: this.edges.map((e) => e.shown),
      edgeWeights: this.edges.map((e) => e.w),
      edgeFlashes: this.edges.map((e) => e.flash),
      edgeChanges: this.edges.map((e) => e.change),
      lossShown: this.lossShown,
    }
  }

  restore(s: NetState) {
    this.pulses = []
    this.inputs.forEach((n, i) => {
      n.value = s.inputValues[i]
      n.shown = s.inputs[i]
    })
    this.units.forEach((layer, l) =>
      layer.forEach((n, j) => {
        const u = s.units[l][j]
        n.value = u.value
        n.shown = u.shown
        n.inShown = u.inShown
        n.inKnown = u.inKnown
        n.aKnown = u.aKnown
        n.deltaShown = u.deltaShown
        n.deltaMax = u.deltaMax
        n.deltaKnown = u.deltaKnown
        n.errShown = u.errShown
        n.lit = u.lit
        n.b = u.b
        n.bShown = u.bShown
        n.bFlash = u.bFlash
        n.bChange = u.bChange
      }),
    )
    this.edges.forEach((e, k) => {
      e.w = s.edgeWeights[k]
      e.shown = s.edges[k]
      e.flash = s.edgeFlashes[k]
      e.change = s.edgeChanges[k]
    })
    this.lossShown = s.lossShown
    this.render()
  }

  // ---------- 动画：每一段对应一行代码 ----------

  private capture(list: Node[], prop: 'shown' | 'inShown' | 'deltaShown') {
    for (const n of list) {
      if (prop === 'shown') n.fShown = n.shown
      else if (prop === 'inShown') n.fIn = n.inShown
      else n.fDelta = n.deltaShown
    }
  }

  private tween(list: Node[], prop: 'shown' | 'inShown' | 'deltaShown', targets: ArrayLike<number>, e: number) {
    list.forEach((n, i) => {
      if (prop === 'shown') n.shown = lerp(n.fShown, targets[i], e)
      else if (prop === 'inShown') n.inShown = lerp(n.fIn, targets[i], e)
      else n.deltaShown = lerp(n.fDelta, targets[i], e)
    })
  }

  private settle(list: Node[], prop: 'shown' | 'inShown' | 'deltaShown', targets: ArrayLike<number>) {
    list.forEach((n, i) => {
      if (prop === 'shown') n.shown = targets[i]
      else if (prop === 'inShown') n.inShown = targets[i]
      else n.deltaShown = targets[i]
    })
  }

  private pulsesForward(l: number, snap: Snap): Pulse[] {
    const src = this.src(l)
    const list: Pulse[] = []
    this.units[l].forEach((_u, j) => {
      src.forEach((_s, i) => {
        const e = this.edgeIndex[l][j * src.length + i]
        const a = l === 0 ? snap.x[i] : snap.a[l - 1][i]
        list.push({ edge: e, t: 0, s0: Math.abs(a), s1: Math.abs(a * e.w), dir: 1 })
      })
    })
    return list
  }

  private pulsesBackward(l: number, snap: Snap): Pulse[] {
    const src = this.src(l)
    const list: Pulse[] = []
    this.units[l].forEach((_u, j) => {
      const d = snap.delta![l][j]
      src.forEach((_s, i) => {
        const e = this.edgeIndex[l][j * src.length + i]
        list.push({ edge: e, t: 0, s0: Math.abs(d), s1: Math.abs(d * e.w), dir: -1 })
      })
    })
    return list
  }

  /** 输入开关拨到样本值。 */
  phasesInput(snap: Snap): Phase[] {
    const xs = this.inputs
    return [
      {
        dur: 300,
        begin: () => {
          this.capture(xs, 'shown')
          xs.forEach((n, i) => (n.value = snap.x[i]))
        },
        update: (e) => this.tween(xs, 'shown', snap.x, e),
        end: () => this.settle(xs, 'shown', snap.x),
      },
    ]
  }

  /** in = X·W + b：脉冲流入第 l 层，圆点沿激活函数曲线滑到加权和的位置。 */
  phasesSum(l: number, snap: Snap): Phase[] {
    const layer = this.units[l]
    const pulses = this.pulsesForward(l, snap)
    return [
      {
        dur: 600,
        begin: () => {
          this.pulses = pulses
        },
        update: (_e, t) => pulses.forEach((p) => (p.t = t)),
        end: () => {
          this.pulses = []
        },
      },
      {
        dur: 300,
        begin: () => {
          this.capture(layer, 'inShown')
          for (const n of layer) n.inKnown = true
        },
        update: (e) => this.tween(layer, 'inShown', snap.in[l], e),
        end: () => this.settle(layer, 'inShown', snap.in[l]),
      },
    ]
  }

  /** a = g(in)：第 l 层的神经元显示输出。 */
  phasesAct(l: number, snap: Snap): Phase[] {
    const layer = this.units[l]
    const isStep = this.opts.activation === 'step'
    return [
      {
        dur: 300,
        begin: () => this.capture(layer, 'shown'),
        update: (e) => this.tween(layer, 'shown', snap.a[l], e),
        end: () => {
          this.settle(layer, 'shown', snap.a[l])
          layer.forEach((n, j) => {
            n.aKnown = true
            n.lit = isStep && snap.a[l][j] >= 0.5
          })
        },
      },
    ]
  }

  /** 损失表更新。 */
  phasesLoss(snap: Snap): Phase[] {
    let from = 0
    return [
      {
        dur: 250,
        begin: () => {
          from = this.lossShown
        },
        update: (e) => {
          this.lossShown = lerp(from, snap.loss ?? 0, e)
        },
        end: () => {
          this.lossShown = snap.loss ?? 0
        },
      },
    ]
  }

  /** Δ = 误差 ⊙ g'(in)：第 l 层的修正误差出现。输出层同时显示误差。 */
  phasesDelta(l: number, snap: Snap): Phase[] {
    const layer = this.units[l]
    const isOut = l === this.units.length - 1
    const d = snap.delta![l]
    const max = Math.max(1e-9, ...Array.from(d, Math.abs))
    return [
      {
        dur: 400,
        begin: () => {
          this.capture(layer, 'deltaShown')
          for (const n of layer) {
            n.deltaMax = max
            n.deltaKnown = true
          }
          if (isOut) layer.forEach((n, j) => (n.errShown = snap.err?.[j] ?? 0))
        },
        update: (e) => this.tween(layer, 'deltaShown', d, e),
        end: () => this.settle(layer, 'deltaShown', d),
      },
    ]
  }

  /** 脉冲从第 l 层反向流回上一层。 */
  phasesProp(l: number, snap: Snap): Phase[] {
    const pulses = this.pulsesBackward(l, snap)
    return [
      {
        dur: 600,
        begin: () => {
          this.pulses = pulses
        },
        update: (_e, t) => pulses.forEach((p) => (p.t = t)),
        end: () => {
          this.pulses = []
        },
      },
    ]
  }

  private biasRef(u: Node): KnobRef {
    if (u.biasEdge) {
      const e = u.biasEdge
      return {
        knob: e.knob,
        get: () => e.shown,
        set: (v) => {
          e.shown = u.bShown = v
        },
        commit: (v) => {
          e.w = e.shown = u.b = u.bShown = v
        },
        flash: (v) => {
          e.flash = v
        },
        change: (v) => {
          e.change = v
        },
      }
    }
    return {
      knob: u.biasKnob!,
      get: () => u.bShown,
      set: (v) => {
        u.bShown = v
      },
      commit: (v) => {
        u.b = u.bShown = v
      },
      flash: (v) => {
        u.bFlash = v
      },
      change: (v) => {
        u.bChange = v
      },
    }
  }

  private edgeRef(e: Edge): KnobRef {
    return {
      knob: e.knob,
      get: () => e.shown,
      set: (v) => {
        e.shown = v
      },
      commit: (v) => {
        e.w = e.shown = v
      },
      flash: (v) => {
        e.flash = v
      },
      change: (v) => {
        e.change = v
      },
    }
  }

  /** dW = 输入ᵀ·Δ：第 l 层的权重旋钮上亮出这一步的更新量，旋钮先不转。 */
  phasesGrad(l: number, snap: Snap): Phase[] {
    const items: { ref: KnobRef; change: number }[] = []
    const src = this.src(l)
    this.units[l].forEach((u, j) => {
      for (let i = 0; i < src.length; i++) {
        const e = this.edgeIndex[l][j * src.length + i]
        items.push({ ref: this.edgeRef(e), change: snap.W![l][j * src.length + i] - e.w })
      }
      const b = this.biasRef(u)
      items.push({ ref: b, change: snap.b![l][j] - (u.biasEdge ? u.biasEdge.w : u.b) })
    })
    return [
      {
        dur: 450,
        begin: () => items.forEach((it) => (it.ref.change(it.change))),
        update: (_e, t) => items.forEach((it) => it.ref.flash(Math.min(1, t * 3))),
        end: () => items.forEach((it) => it.ref.flash(1)),
      },
    ]
  }

  /** W += lr·dW：所有权重旋钮转到新值。 */
  phasesUpdate(snap: Snap): Phase[] {
    const items: { ref: KnobRef; from: number; to: number }[] = []
    this.units.forEach((layer, l) => {
      const src = this.src(l)
      layer.forEach((u, j) => {
        for (let i = 0; i < src.length; i++) {
          const e = this.edgeIndex[l][j * src.length + i]
          items.push({ ref: this.edgeRef(e), from: e.shown, to: snap.W![l][j * src.length + i] })
        }
        const b = this.biasRef(u)
        items.push({ ref: b, from: b.get(), to: snap.b![l][j] })
      })
    })
    return [
      {
        dur: 700,
        begin: () => items.forEach((it) => (it.from = it.ref.get())),
        update: (e, t) => {
          const glow = Math.sin(Math.PI * t)
          for (const it of items) {
            it.ref.set(lerp(it.from, it.to, e))
            it.ref.flash(glow)
            it.ref.change((it.to - it.from) * e)
          }
        },
        end: () => {
          for (const it of items) {
            it.ref.commit(it.to)
            it.ref.flash(0)
          }
        },
      },
    ]
  }

  // ---------- 交互 ----------

  private pos(ev: PointerEvent) {
    const r = this.canvas.getBoundingClientRect()
    return { x: (ev.clientX - r.left) / this.scale, y: (ev.clientY - r.top) / this.scale }
  }

  /** 鼠标位置下的旋钮。命中范围按旋钮当前画出来的半径算，所以放大的旋钮不会在边缘处反复进出。 */
  private knobAt(p: { x: number; y: number }): Drag | null {
    let best: Drag | null = null
    let bestD = Infinity
    const consider = (knob: Knob, edge: Edge | null, unit: Node | null) => {
      const r = knob.r * (knob === this.hover?.knob ? 1 + 0.9 * this.grow : 1)
      const d = Math.hypot(p.x - knob.x, p.y - knob.y)
      if (d <= r + 6 && d - r < bestD) {
        bestD = d - r
        best = { knob, edge, unit }
      }
    }
    for (const e of this.edges) consider(e.knob, e, null)
    for (const layer of this.units) {
      for (const u of layer) if (u.biasKnob) consider(u.biasKnob, null, u)
    }
    return best
  }

  private switchAt(p: { x: number; y: number }): number {
    return this.inputs.findIndex(
      (n) => Math.abs(p.x - n.x) <= SW_W / 2 + 4 && Math.abs(p.y - n.y) <= SW_H / 2 + 4,
    )
  }

  private neuronAt(p: { x: number; y: number }): Node | null {
    for (const layer of this.units) {
      for (const n of layer) if (Math.hypot(p.x - n.x, p.y - n.y) <= n.r + 3) return n
    }
    return null
  }

  private onDown = (ev: PointerEvent) => {
    if (ev.button !== 0 || ev.isPrimary === false || this.activePointerId !== null) return
    const p = this.pos(ev)
    const k = this.opts.interactive === false ? null : this.knobAt(p)
    if (k) {
      this.drag = k
      this.activePointerId = ev.pointerId
      this.setHover(k)
      ev.preventDefault()
      this.canvas.setPointerCapture(ev.pointerId)
      this.canvas.style.cursor = 'grabbing'
      this.render()
      return
    }
    const i = this.opts.clickInputs === false ? -1 : this.switchAt(p)
    if (i >= 0) {
      const n = this.inputs[i]
      // 只改目标值；开关的滑动和后续的前向计算由演示播放动画
      n.value = n.value >= 0.5 ? 0 : 1
      this.opts.onInput?.(i, n.value)
      return
    }
    const u = this.neuronAt(p)
    const slot = u ? this.unitSlot(u) : null
    if (slot && this.opts.onUnitClick) {
      this.opts.onUnitClick(slot.layer, slot.index)
      return
    }
    // 触屏没有悬停，点按神经元切换面板
    if (ev.pointerType === 'touch') {
      if (u) this.setExpanded(this.expanded === u ? null : u)
    }
  }

  /** 神经元在第几层第几个；不是神经元时返回 null。 */
  private unitSlot(node: Node): { layer: number; index: number } | null {
    const layer = this.layerOf(node)
    if (layer < 0) return null
    const index = this.units[layer].indexOf(node)
    return index < 0 ? null : { layer, index }
  }

  private onMove = (ev: PointerEvent) => {
    if (this.activePointerId !== null && ev.pointerId !== this.activePointerId) return
    if (ev.isPrimary === false) return
    const p = this.pos(ev)
    const k = this.drag
    if (!k) {
      // 触屏的面板由点按切换，不将滚动经过神经元当作 hover。
      if (ev.pointerType === 'touch') return
      const inside = p.x >= 0 && p.x <= this.opts.width && p.y >= 0 && p.y <= this.opts.height
      const h = inside && this.opts.interactive !== false ? this.knobAt(p) : null
      this.setHover(h)
      const u = inside ? this.neuronAt(p) : null
      if (this.focusUnit) this.setExpanded(this.focusUnit)
      else if (u) this.setExpanded(u)
      else if (this.inPanelRegion(p)) this.cancelPanelClose()
      else this.schedulePanelClose()
      this.canvas.style.cursor = h ? 'grab' : inside && (this.switchAt(p) >= 0 || u) ? 'pointer' : 'default'
      return
    }
    const v = angleToVal(Math.atan2(p.x - k.knob.x, -(p.y - k.knob.y)), WMIN, WMAX)
    if (k.edge) {
      k.edge.w = k.edge.shown = v
      if (k.edge.from.kind === 'bias') k.edge.to.b = k.edge.to.bShown = v
    } else if (k.unit) {
      k.unit.b = k.unit.bShown = v
    }
    this.opts.onWeights?.()
  }

  private endDrag() {
    const id = this.activePointerId
    this.activePointerId = null
    this.drag = null
    this.canvas.style.cursor = 'default'
    if (id !== null && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
  }

  private onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== this.activePointerId) return
    this.endDrag()
    const h = ev.pointerType === 'touch' ? null : this.knobAt(this.pos(ev))
    this.setHover(h)
    this.canvas.style.cursor = h ? 'grab' : 'default'
    this.render()
  }

  private onCancel = (ev: PointerEvent) => {
    if (ev.pointerId !== this.activePointerId) return
    this.endDrag()
    this.setHover(null)
    this.schedulePanelClose()
    this.canvas.style.cursor = 'default'
    this.render()
  }

  private onDocLeave = () => {
    if (this.drag) return
    this.setHover(null)
    this.schedulePanelClose()
  }

  /** 神经元到面板近侧边缘之间的梯形走廊，允许连续移动进入侧面板。 */
  private inPanelRegion(p: { x: number; y: number }): boolean {
    const n = this.expanded
    const r = this.panelRect
    if (!n || !r) return false
    const pad = 8 / this.scale
    if (p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad) return true
    if (r.x >= n.x + n.r || r.x + r.w <= n.x - n.r) {
      const edgeX = r.x >= n.x + n.r ? r.x : r.x + r.w
      const t = (p.x - n.x) / (edgeX - n.x)
      return t >= 0 && t <= 1 && p.y >= lerp(n.y - n.r - pad, r.y - pad, t) && p.y <= lerp(n.y + n.r + pad, r.y + r.h + pad, t)
    }
    if (r.y >= n.y + n.r || r.y + r.h <= n.y - n.r) {
      const edgeY = r.y >= n.y + n.r ? r.y : r.y + r.h
      const t = (p.y - n.y) / (edgeY - n.y)
      return t >= 0 && t <= 1 && p.x >= lerp(n.x - n.r - pad, r.x - pad, t) && p.x <= lerp(n.x + n.r + pad, r.x + r.w + pad, t)
    }
    return false
  }

  private cancelPanelClose() {
    if (this.panelCloseTimer === null) return
    clearTimeout(this.panelCloseTimer)
    this.panelCloseTimer = null
  }

  private schedulePanelClose() {
    if (this.focusUnit || !this.expanded || this.panelCloseTimer !== null) return
    this.panelCloseTimer = setTimeout(() => {
      this.panelCloseTimer = null
      if (!this.destroyed) this.setExpanded(null)
    }, 180)
  }

  private setExpanded(n: Node | null) {
    this.cancelPanelClose()
    n = this.focusUnit ?? n
    if (n === this.expanded) return
    this.expanded = n
    this.panelRect = n ? this.placePanel(n) : null
    this.hoverDirty = true
    this.render()
  }

  /** 鼠标悬停或拖动的旋钮放大，并显示数值。 */
  private setHover(k: Drag | null) {
    if (k) {
      if (k.knob === this.hover?.knob && this.hoverOn) return
      this.hover = k
      this.hoverOn = true
      this.hoverText = this.knobName(k)
    } else if (this.hoverOn) {
      this.hoverOn = false
    } else {
      return
    }
    if (this.growRaf) return
    const step = () => {
      this.growRaf = 0
      if (this.destroyed) return
      const target = this.hoverOn ? 1 : 0
      this.grow = target > this.grow ? Math.min(1, this.grow + 0.2) : Math.max(0, this.grow - 0.2)
      if (!this.hoverOn && this.grow === 0) this.hover = null
      this.render()
      if (this.grow !== target) this.growRaf = requestAnimationFrame(step)
    }
    this.growRaf = requestAnimationFrame(step)
  }

  private knobName(k: Drag): string {
    const plain = this.opts.weightNames === 'from'
    if (k.edge) {
      // 出发神经元：偏置按 biasId；带 Unicode 下标的输入按序号（a₁ → 1），
      // 写成数学写法的输入和神经元按编号（a_{i=1} → i=1、a_{j=1} → j=1）。
      const from = k.edge.from
      const src = from.kind === 'bias' ? this.biasOf(k.edge.layer) : from.kind === 'input' && !from.label.startsWith('a_{') ? sub(from.label) : unitIndexOf(from.label)
      return plain ? `w_{${src}}` : `w_{${src},${unitIndexOf(k.edge.to.label)}}`
    }
    const unit = k.unit!
    const bias = this.biasOf(this.layerOf(unit))
    return plain ? `w_{${bias}}` : `w_{${bias},${unitIndexOf(unit.label)}}`
  }

  /** 神经元在第几层（units 的下标）。 */
  private layerOf(node: Node): number {
    return this.units.findIndex((layer) => layer.includes(node))
  }

  /** 偏置的编号：该层在 biasIds 里指定了就用它，否则退回 biasId。 */
  private biasOf(layer: number): string {
    return this.opts.biasIds?.[layer] ?? this.opts.biasId ?? '0'
  }

  // ---------- 绘制 ----------

  private colorOf(v: number) {
    return v > 1e-9 ? this.pal.pos : v < -1e-9 ? this.pal.neg : this.pal.zero
  }

  private resize = () => {
    if (this.destroyed) return
    const rect = this.canvas.getBoundingClientRect()
    const parent = this.opts.fitToParent ? this.canvas.parentElement : null
    // fitToParent 时以父容器为准（画布自身的宽度会被上一轮缩放改动），否则仍按画布当前宽度。
    const baseW = (parent?.clientWidth || rect.width || this.opts.width)
    this.dpr = window.devicePixelRatio || 1
    let cssW = baseW
    let scale = cssW / this.opts.width
    let cssH = this.opts.height * scale
    const maxH = parent?.clientHeight ?? 0
    if (parent && maxH > 0 && cssH > maxH) {
      cssH = maxH
      scale = cssH / this.opts.height
      cssW = this.opts.width * scale
    }
    this.scale = scale
    // 只有 fitToParent 才写宽度（宽度可能比容器窄）；默认宽度交给 CSS（w-full），否则内联宽度会把画布钉死在首次测量值上。
    if (parent) this.canvas.style.width = `${cssW}px`
    this.canvas.style.height = `${cssH}px`
    this.canvas.width = Math.round(cssW * this.dpr)
    this.canvas.height = Math.round(cssH * this.dpr)
    if (this.expanded) {
      this.panelRect = this.placePanel(this.expanded)
      this.hoverDirty = true
    }
    this.render()
  }

  private drawPulse(p: Pulse) {
    const e = p.edge
    const ctx = this.ctx
    const f = p.dir > 0 ? p.t : 1 - p.t
    const before = f < 0.5
    const mag = clamp(before ? p.s0 : p.s1, 0, 1)
    ctx.save()
    ctx.beginPath()
    ctx.arc(lerp(e.from.x, e.to.x, f), lerp(e.from.y, e.to.y, f), 3 + 8 * mag, 0, 2 * Math.PI)
    ctx.fillStyle = this.pal.pulse
    ctx.globalAlpha = 0.35 + 0.65 * mag
    ctx.fill()
    ctx.restore()
  }

  private drawKnob(k: Knob, v: number, flash: number, change: number, hot: boolean) {
    const ctx = this.ctx
    const g = this.hover?.knob === k ? this.grow : 0
    const r = k.r * (1 + 0.9 * g)
    const tip = polar(k.x, k.y, r - 3, valToAngle(v, WMIN, WMAX))
    ctx.save()
    if (flash > 0) {
      ctx.beginPath()
      ctx.arc(k.x, k.y, r + 5, 0, 2 * Math.PI)
      ctx.strokeStyle = this.pal.lit
      ctx.globalAlpha = 0.9 * flash
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.globalAlpha = 1
      drawMath(ctx, (change >= 0 ? '+' : '-') + Math.abs(change).toFixed(3), k.x, k.y - r - 9, 11, this.colorOf(change))
    }
    ctx.beginPath()
    ctx.arc(k.x, k.y, r, 0, 2 * Math.PI)
    ctx.fillStyle = this.pal.body
    ctx.fill()
    ctx.lineWidth = hot ? 2.5 : 1.5
    ctx.strokeStyle = hot ? this.pal.needle : this.pal.ring
    ctx.stroke()
    ctx.strokeStyle = this.colorOf(v)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(k.x, k.y)
    ctx.lineTo(tip.x, tip.y)
    ctx.stroke()
    if (g > 0 && this.hoverText) {
      const text = `${this.hoverText} = ${fmt(v)}`
      ctx.globalAlpha = g
      const w = measureMath(ctx, text, 13) + 18
      const bx = k.x - w / 2
      const by = k.y - r - 28
      ctx.beginPath()
      ctx.roundRect(bx, by, w, 24, 6)
      ctx.fillStyle = this.pal.body
      ctx.fill()
      ctx.lineWidth = 1
      ctx.strokeStyle = this.pal.ring
      ctx.stroke()
      drawMath(ctx, text, k.x, by + 17, 13, this.pal.text)
    }
    ctx.restore()
  }

  /** 常驻标出旋钮对应的权重名和数值，画在旋钮下方；悬停时上方仍有放大的数值提示。 */
  private drawKnobValue(k: Knob, v: number, name: string) {
    drawMath(this.ctx, `${name} = ${fmt(v)}`, k.x, k.y + k.r + 18, 13, this.pal.sub)
  }

  /** 输入：0 / 1 开关。 */
  private drawSwitch(n: Node) {
    const ctx = this.ctx
    const x = n.x - SW_W / 2
    const y = n.y - SW_H / 2
    const t = clamp(n.shown, 0, 1)
    const kw = SW_W / 2 - 3
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, SW_W, SW_H, SW_H / 2)
    ctx.fillStyle = this.pal.track
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = this.pal.ring
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(x + 3 + t * kw, y + 3, kw, SW_H - 6, (SW_H - 6) / 2)
    ctx.fillStyle = this.pal.on
    ctx.fill()
    ctx.font = `bold 12px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = t < 0.5 ? this.pal.body : this.pal.sub
    ctx.fillText('0', x + SW_W / 4 + 1, n.y + 0.5)
    ctx.fillStyle = t >= 0.5 ? this.pal.body : this.pal.sub
    ctx.fillText('1', x + (3 * SW_W) / 4 - 1, n.y + 0.5)
    ctx.restore()
  }

  /** 固定值的节点（假输入 a₀ = 1）画成标签。 */
  private drawBadge(n: Node) {
    const ctx = this.ctx
    const w = 56
    const h = 24
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(n.x - w / 2, n.y - h / 2, w, h, 6)
    ctx.fillStyle = this.pal.body
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = this.pal.ring
    ctx.stroke()
    drawMath(ctx, texOf(n.label), n.x, n.y + 4.5, 13, this.pal.text)
    ctx.restore()
  }

  /** 神经元：圆形，左半边是激活函数，右半边是输出。 */
  private drawNeuron(n: Node) {
    const ctx = this.ctx
    const R = n.r
    const isStep = this.opts.activation === 'step'
    const act = isStep ? (z: number) => (z > 0 ? 1 : 0) : sigmoid
    ctx.save()
    if (n.lit) {
      ctx.beginPath()
      ctx.arc(n.x, n.y, R + 9, 0, 2 * Math.PI)
      ctx.fillStyle = this.pal.glow
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(n.x, n.y, R, 0, 2 * Math.PI)
    ctx.fillStyle = this.pal.body
    ctx.fill()
    if (n.lit) {
      // 输出为 1：右半边点亮
      ctx.beginPath()
      ctx.arc(n.x, n.y, R - 1, -Math.PI / 2, Math.PI / 2)
      ctx.closePath()
      ctx.fillStyle = this.pal.lit
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(n.x, n.y, R, 0, 2 * Math.PI)
    ctx.lineWidth = 2
    ctx.strokeStyle = this.pal.ring
    ctx.stroke()
    // 常驻跟踪的神经元：虚线圆提示点它能切换下方的激活函数图像。
    if (this.opts.trackUnit && this.units[this.opts.trackUnit.layer]?.[this.opts.trackUnit.index] === n) {
      ctx.beginPath()
      ctx.arc(n.x, n.y, R + 8, 0, 2 * Math.PI)
      ctx.setLineDash([4, 4])
      ctx.lineWidth = 1.4
      ctx.globalAlpha = 0.8
      ctx.stroke()
      ctx.globalAlpha = 1
      ctx.setLineDash([])
    }
    ctx.beginPath()
    ctx.moveTo(n.x, n.y - R + 3)
    ctx.lineTo(n.x, n.y + R - 3)
    ctx.lineWidth = 1
    ctx.stroke()

    // 左半边：激活函数的示意图形，只表示大致形状，不画坐标轴。
    // 横轴范围是 [-zUnit, zUnit]，采样点必须落在这个范围内，否则折线会伸出神经元圆外。
    const zUnit = isStep ? Z_STEP : Z_SIGMOID
    const px0 = n.x - R + 5
    const px1 = n.x - 3
    const py0 = n.y + R - 17
    const py1 = n.y - R + 19
    const zx = (z: number) => px0 + ((z + zUnit) / (2 * zUnit)) * (px1 - px0)
    const ay = (a: number) => py0 + a * (py1 - py0)
    ctx.beginPath()
    if (isStep) {
      ctx.moveTo(zx(-zUnit), ay(0))
      ctx.lineTo(zx(0), ay(0))
      ctx.lineTo(zx(0), ay(1))
      ctx.lineTo(zx(zUnit), ay(1))
    } else {
      // 用 9 个采样点连成的折线表示 S 形
      const zs = Array.from({ length: 9 }, (_, i) => -zUnit + (2 * zUnit * i) / 8)
      zs.forEach((z, i) => {
        if (i) ctx.lineTo(zx(z), ay(act(z)))
        else ctx.moveTo(zx(z), ay(act(z)))
      })
    }
    ctx.lineWidth = 2
    ctx.strokeStyle = this.pal.on
    ctx.lineJoin = 'round'
    ctx.stroke()
    if (n.inKnown) {
      // 圆点：当前加权和在激活函数上的位置
      const z = clamp(n.inShown, -zUnit, zUnit)
      ctx.beginPath()
      ctx.arc(zx(z), ay(act(z)), 3.6, 0, 2 * Math.PI)
      ctx.fillStyle = this.pal.pos
      ctx.fill()
    }

    // 右半边：输出
    const out = n.aKnown ? (isStep ? String(Math.round(n.shown)) : n.shown.toFixed(2)) : '?'
    drawMath(ctx, out, n.x + R / 2, n.y + 5.5, 15, n.lit ? '#1f2328' : this.pal.text, 'center', 'bold')

    // 修正误差：神经元外圈着色
    if (n.deltaKnown && Math.abs(n.deltaShown) > 0) {
      ctx.lineWidth = 4
      ctx.strokeStyle = this.colorOf(n.deltaShown)
      ctx.globalAlpha = clamp(Math.abs(n.deltaShown) / n.deltaMax, 0.15, 1)
      ctx.beginPath()
      ctx.arc(n.x, n.y, R + 5, 0, 2 * Math.PI)
      ctx.stroke()
    }
    ctx.restore()
  }

  /** 激活函数面板的位置（画布逻辑坐标）。 */
  private placePanel(n: Node): { x: number; y: number; w: number; h: number } {
    const side = this.opts.panelSide
    if (side) {
      const s = this.scale || 1
      return { x: this.opts.width + side.gap / s, y: 0, w: side.width / s, h: side.height / s }
    }
    const fixed = this.opts.panelRegion
    if (fixed) return { ...fixed }
    const W = 240
    const H = 200
    const cw = this.opts.width
    const ch = this.opts.height
    const cx = (x: number) => clamp(x, 4, Math.max(4, cw - W - 4))
    const cy = (y: number) => clamp(y, 4, Math.max(4, ch - H - 4))
    const cands: { x: number; y: number; w: number; h: number }[] = [
      { x: cx(n.x + n.r + 14), y: cy(n.y - H / 2), w: W, h: H },
      { x: cx(n.x - n.r - 14 - W), y: cy(n.y - H / 2), w: W, h: H },
      { x: cx(cw - W - 4), y: cy(n.y + n.r + 14), w: W, h: H },
      { x: cx(cw - W - 4), y: cy(n.y - n.r - 14 - H), w: W, h: H },
    ]
    const blockers: { x: number; y: number; r: number }[] = [{ x: n.x, y: n.y, r: n.r + 8 }]
    for (const i of this.inputs) blockers.push({ x: i.x, y: i.y, r: 30 })
    if (this.biasNode) blockers.push({ x: this.biasNode.x, y: this.biasNode.y, r: 28 })
    for (const layer of this.units) for (const u of layer) if (u !== n) blockers.push({ x: u.x, y: u.y, r: u.r + 6 })
    for (const e of this.edges) blockers.push({ x: e.knob.x, y: e.knob.y, r: e.knob.r + 4 })
    const clear = (c: { x: number; y: number }) =>
      blockers.every((b) => {
        const dx = Math.max(c.x - b.x, 0, b.x - (c.x + W))
        const dy = Math.max(c.y - b.y, 0, b.y - (c.y + H))
        return dx * dx + dy * dy > b.r * b.r
      })
    return cands.find(clear) ?? cands[2]
  }

  private label(text: string, x: number, y: number, color: string, size: number, bold = false) {
    drawMath(this.ctx, text, x, y, size, color, 'center', bold ? 'bold' : '')
  }

  render() {
    if (this.destroyed) return
    const ctx = this.ctx
    const pal = this.pal
    const k = this.scale * this.dpr
    ctx.setTransform(k, 0, 0, k, 0, 0)
    ctx.clearRect(0, 0, this.opts.width, this.opts.height)

    for (const e of this.edges) {
      ctx.save()
      ctx.lineWidth = 1.5 + Math.min(4, Math.abs(e.shown) * 2)
      ctx.strokeStyle = this.colorOf(e.shown)
      ctx.globalAlpha = 0.4
      ctx.beginPath()
      ctx.moveTo(e.from.x, e.from.y)
      ctx.lineTo(e.to.x, e.to.y)
      ctx.stroke()
      ctx.restore()
    }
    for (const layer of this.units) {
      for (const u of layer) {
        if (!u.biasKnob) continue
        ctx.save()
        ctx.strokeStyle = this.colorOf(u.bShown)
        ctx.globalAlpha = 0.4
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(u.biasKnob.x, u.biasKnob.y)
        ctx.lineTo(u.x, u.y)
        ctx.stroke()
        ctx.restore()
      }
    }

    for (const p of this.pulses) this.drawPulse(p)

    const hot = this.drag?.knob
    const hk = this.hover?.knob
    for (const e of this.edges) {
      if (e.knob !== hk) this.drawKnob(e.knob, e.shown, e.flash, e.change, hot === e.knob)
    }
    for (const layer of this.units) {
      for (const u of layer) {
        if (u.biasKnob && u.biasKnob !== hk) this.drawKnob(u.biasKnob, u.bShown, u.bFlash, u.bChange, hot === u.biasKnob)
      }
    }
    if (this.opts.showWeights) {
      for (const e of this.edges) this.drawKnobValue(e.knob, e.shown, this.knobName({ knob: e.knob, edge: e, unit: null }))
      for (const layer of this.units) {
        for (const u of layer) {
          if (u.biasKnob) this.drawKnobValue(u.biasKnob, u.bShown, this.knobName({ knob: u.biasKnob, edge: null, unit: u }))
        }
      }
    }

    for (const n of this.inputs) {
      this.drawSwitch(n)
      this.label(texOf(n.label), n.x, n.y + SW_H / 2 + 19, pal.text, 14)
    }
    if (this.biasNode) this.drawBadge(this.biasNode)
    for (const layer of this.units) {
      for (const n of layer) {
        this.drawNeuron(n)
        this.label(texOf(n.label), n.x, n.y + n.r + 19, pal.text, 14)
        if (this.opts.showUnitIn !== false) {
          const inName = this.opts.inLabel ?? `in_{${unitIndexOf(n.label)}}`
          this.label(n.inKnown ? `${inName} = ${fmt(n.inShown)}` : `${inName} = ?`, n.x, n.y + n.r + 35, pal.sub, 12)
        }
        if (n.errShown) this.label(`Err = ${fmt(n.errShown, 3)}`, n.x, n.y - n.r - 26, pal.text, 12)
        if (n.deltaKnown) this.label(`Δ = ${fmt(n.deltaShown, 4)}`, n.x, n.y - n.r - 12, this.colorOf(n.deltaShown), 12, true)
      }
    }

    // 悬停或拖动的旋钮最后画，盖在其他元素上面
    const h = this.hover
    if (h) {
      if (h.edge) this.drawKnob(h.edge.knob, h.edge.shown, h.edge.flash, h.edge.change, hot === h.edge.knob)
      else if (h.unit?.biasKnob) this.drawKnob(h.unit.biasKnob, h.unit.bShown, h.unit.bFlash, h.unit.bChange, hot === h.unit.biasKnob)
    }

    this.emitHover()
    this.emitTrack()

    if (this.opts.loss) this.drawLoss()
  }

  /** 悬停的神经元或其数值变化时通知外层。 */
  private emitHover() {
    const n = this.expanded
    const r = this.panelRect
    if (n && r) {
      const sig = `${n.label}|${n.inKnown}|${n.aKnown}|${n.inShown.toFixed(4)}|${n.shown.toFixed(4)}|${r.x},${r.y},${r.w},${r.h}|${this.scale.toFixed(3)}`
      if (!this.hoverDirty && sig === this.hoverSig) return
      this.hoverDirty = false
      this.hoverSig = sig
      this.opts.onHoverUnit?.({
        label: n.label,
        activation: this.opts.activation,
        inShown: n.inShown,
        inKnown: n.inKnown,
        aShown: n.aKnown ? n.shown : 0,
        aKnown: n.aKnown,
        panel: r,
        scale: this.scale,
      })
    } else if (this.hoverSig) {
      this.hoverSig = ''
      this.opts.onHoverUnit?.(null)
    }
  }

  /** 常驻跟踪的神经元：每次重绘后把它的状态交给外层，数值没变就不重复通知。 */
  private emitTrack() {
    const t = this.opts.trackUnit
    const cb = this.opts.onTrackUnit
    if (!t || !cb) return
    const n = this.units[t.layer]?.[t.index]
    if (!n) return
    const sig = `${n.label}|${n.inKnown}|${n.aKnown}|${n.inShown.toFixed(4)}|${n.shown.toFixed(4)}`
    if (sig === this.trackSig) return
    this.trackSig = sig
    cb({
      label: n.label,
      activation: this.opts.activation,
      inShown: n.inShown,
      inKnown: n.inKnown,
      aShown: n.aKnown ? n.shown : 0,
      aKnown: n.aKnown,
    })
  }

  private drawLoss() {
    const ctx = this.ctx
    const x = this.opts.width - 200
    const y = 16
    const w = 180
    const full = this.opts.lossMax || 1
    ctx.save()
    ctx.font = `12px ${FONT}`
    ctx.textAlign = 'left'
    ctx.fillStyle = this.pal.sub
    ctx.fillText('损失', x, y + 9)
    ctx.fillStyle = this.pal.track
    ctx.fillRect(x + 32, y, w - 32, 10)
    ctx.fillStyle = this.pal.pos
    ctx.fillRect(x + 32, y, (w - 32) * clamp(this.lossShown / full, 0, 1), 10)
    ctx.textAlign = 'right'
    ctx.fillStyle = this.pal.text
    ctx.fillText(this.lossShown.toFixed(3), x + w, y + 27)
    ctx.restore()
  }
}
