import { Chart, type FunctionPlotDatum } from 'function-plot'

export type ActivationKind = 'step' | 'sigmoid'

interface PlotSize {
  width: number
  height: number
}

interface Colors {
  curve: string
  point: string
}

/** 与可视范围无关的真实函数值。 */
export function activationValue(kind: ActivationKind, input: number): number {
  return kind === 'step' ? (input > 0 ? 1 : 0) : 1 / (1 + Math.exp(-input))
}

/**
 * 默认横轴范围 [-base, base]。
 * 硬阈值取 ±1：当前点在函数上的移动才明显。
 * sigmoid 取 ±5：要看到两头趋于平缓的 S 形，±2 以内还看不出两端的平台。
 * 实际输入超出时坐标轴自动扩展，点不会被截断；输入回到范围内时再收回默认范围。
 */
const baseDomain = (kind: ActivationKind) => (kind === 'sigmoid' ? 5 : 1)

/**
 * function-plot 的生命周期适配层。
 * 一个面板只有一个 Chart：输入变化只更新点/注释；尺寸、主题、坐标范围改变才重建坐标轴。
 * dispose 同时清理事件、DOM 和 function-plot 的静态实例缓存。
 */
export class ActivationPlot {
  private readonly target: HTMLElement
  private readonly kind: ActivationKind
  private readonly chart: Chart
  private readonly curves: FunctionPlotDatum[]
  private readonly marker: FunctionPlotDatum
  private colors: Colors
  private size: PlotSize
  /** 默认范围；坐标轴只会在实际输入超出它时向外扩展。 */
  private readonly base: number
  private domain: number
  private disposed = false

  constructor(target: HTMLElement, kind: ActivationKind, size: PlotSize, colors: Colors, xLabel = 'z') {
    this.target = target
    this.kind = kind
    this.colors = colors
    this.size = size
    const base = baseDomain(kind)
    this.base = base
    this.domain = base
    this.curves = kind === 'step'
      ? [
          { fn: () => 0, range: [-base, 0], color: colors.curve, graphType: 'polyline', skipTip: true, attr: { 'stroke-width': 2 } },
          { fn: () => 1, range: [0, base], color: colors.curve, graphType: 'polyline', skipTip: true, attr: { 'stroke-width': 2 } },
        ]
      : [{ fn: scope => activationValue('sigmoid', scope.x), color: colors.curve, graphType: 'polyline', nSamples: 200, skipTip: true, attr: { 'stroke-width': 2 } }]
    this.marker = {
      fnType: 'points', graphType: 'scatter', points: [], text: 'current-input',
      color: colors.point, skipTip: true, attr: { r: 4.5 },
    }
    this.chart = new Chart({
      target, width: size.width, height: size.height, disableZoom: true,
      xAxis: { domain: [-base, base], label: xLabel }, yAxis: { domain: [-0.1, 1.1] },
      grid: true, data: [...this.curves, this.marker], annotations: [],
    })
    this.buildAxes()
  }

  private buildAxes() {
    this.chart.build()
    // 横轴刻度按当前范围取 5 个点：sigmoid ±5 时刻度是 −5、−2.5、0、2.5、5，
    // 硬阈值默认 ±1 时是 −1、−0.5、0、0.5、1；输入超出范围时跟着扩展后的范围走。
    this.chart.meta.xAxis?.tickValues([-this.domain, -this.domain / 2, 0, this.domain / 2, this.domain])
    // 负刻度统一用排版减号（−），和页面里其它数学记号一致。
    this.chart.meta.xAxis?.tickFormat((value: number) => (value < 0 ? '−' : '') + String(Math.abs(value)))
    this.chart.meta.yAxis?.ticks(3)
    this.chart.updateAxes()
    // 可观察的实例标识，便于测试确认更新时没有重新创建图表。
    this.target.dataset.chartInstance = this.chart.options.id
  }

  update(input: number | null, size: PlotSize, colors: Colors) {
    if (this.disposed) return
    // 横轴范围跟着当前输入走：超出默认范围才放大，回到范围内就收回（硬阈值平时就是 ±1）。
    const needed = input === null ? this.base : Math.max(this.base, Math.ceil(Math.abs(input)))
    const domainChanged = needed !== this.domain
    this.domain = needed
    const geometryChanged = size.width !== this.size.width || size.height !== this.size.height || domainChanged
    const themeChanged = colors.curve !== this.colors.curve || colors.point !== this.colors.point
    this.size = size
    this.colors = colors
    const options = this.chart.options
    options.width = size.width
    options.height = size.height
    options.xAxis!.domain = [-this.domain, this.domain]
    this.curves.forEach(curve => { curve.color = colors.curve })
    if (this.kind === 'step') {
      this.curves[0].range = [-this.domain, 0]
      this.curves[1].range = [0, this.domain]
    }
    this.marker.color = colors.point
    this.marker.points = input === null ? [] : [[input, activationValue(this.kind, input)]]
    options.annotations = input === null ? [] : [{ x: input }]
    if (geometryChanged || themeChanged) this.buildAxes()
    else this.chart.draw()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.chart.removeAllListeners()
    const id = this.chart.options.id
    if (id && Chart.cache[id] === this.chart) delete Chart.cache[id]
    this.target.replaceChildren()
    delete this.target.dataset.chartInstance
  }
}
