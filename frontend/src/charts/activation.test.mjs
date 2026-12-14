import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// 只替换本适配层依赖的DOM绘图库，验证其生命周期与数据协议；不需要jsdom或浏览器。
const source = `
export class Chart {
  static cache = {};
  static made = 0;
  constructor(options) {
    this.options = options;
    options.id = 'mock-' + (++Chart.made);
    Chart.cache[options.id] = this;
    this.builds = 0; this.draws = 0; this.removed = false;
    this.meta = {
      xAxis: {
        ticks() {},
        tickValues(v) { this.lastTickValues = v },
        tickFormat(f) { this.lastTickFormat = f },
      },
      yAxis: { ticks() {} },
    };
  }
  build() { this.builds++; return this; }
  updateAxes() {}
  draw() { this.draws++; }
  removeAllListeners() { this.removed = true; }
}
`
const mockUrl = `data:text/javascript,${encodeURIComponent(source)}`
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'function-plot' && context.parentURL?.endsWith('/ActivationPlot.ts')) {
      return { url: mockUrl, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { ActivationPlot, activationValue } = await import('./ActivationPlot.ts')
const { Chart } = await import(mockUrl)
hooks.deregister()

const size = { width: 240, height: 160 }
const colors = { curve: '#123456', point: '#654321' }
const target = () => ({ dataset: {}, clears: 0, replaceChildren() { this.clears++ } })

test('the default range depends on the activation: step ±1, sigmoid ±5', () => {
  // 硬阈值取 ±1：当前点在函数上的移动才明显；横轴刻度是 −1、−0.5、0、0.5、1。
  const el = target()
  const plot = new ActivationPlot(el, 'step', size, colors)
  const chart = Chart.cache[el.dataset.chartInstance]
  assert.deepEqual(chart.options.xAxis.domain, [-1, 1])
  assert.deepEqual(chart.options.data[0].range, [-1, 0])
  assert.deepEqual(chart.options.data[1].range, [0, 1])
  assert.deepEqual(chart.meta.xAxis.lastTickValues, [-1, -0.5, 0, 0.5, 1])
  plot.dispose()
  // sigmoid 取 ±5：两头要能看到趋于平缓的平台；刻度含端点 −5、−2.5、0、2.5、5，负号用排版减号。
  const el2 = target()
  const plot2 = new ActivationPlot(el2, 'sigmoid', size, colors)
  const chart2 = Chart.cache[el2.dataset.chartInstance]
  assert.deepEqual(chart2.options.xAxis.domain, [-5, 5])
  assert.deepEqual(chart2.meta.xAxis.lastTickValues, [-5, -2.5, 0, 2.5, 5])
  assert.equal(chart2.meta.xAxis.lastTickFormat(-2.5), '−2.5')
  assert.equal(chart2.meta.xAxis.lastTickFormat(5), '5')
  plot2.dispose()
})

test('80 input updates keep one chart and one registered instance', () => {
  const el = target()
  const made = Chart.made
  const plot = new ActivationPlot(el, 'sigmoid', size, colors)
  const id = el.dataset.chartInstance
  // 输入都落在默认范围内，不触发坐标轴扩展。
  for (let i = 0; i < 80; i++) plot.update(i / 80 - 0.5, size, colors)
  assert.equal(Chart.made - made, 1)
  assert.ok(Chart.cache[id])
  assert.equal(Chart.cache[id].builds, 1)
  assert.equal(Chart.cache[id].draws, 80)
  plot.dispose()
  assert.equal(Chart.cache[id], undefined)
  assert.equal(el.dataset.chartInstance, undefined)
  assert.equal(el.clears, 1)
  plot.dispose()
  assert.equal(el.clears, 1)
})

test('out of view inputs expand the range and are never clamped before sigmoid evaluation', () => {
  const el = target()
  const plot = new ActivationPlot(el, 'sigmoid', size, colors)
  const id = el.dataset.chartInstance
  plot.update(6, size, colors)
  const chart = Chart.cache[id]
  assert.deepEqual(chart.options.xAxis.domain, [-6, 6])
  const marker = chart.options.data.at(-1)
  assert.equal(marker.points[0][0], 6)
  assert.equal(marker.points[0][1], activationValue('sigmoid', 6))
  assert.notEqual(marker.points[0][1], activationValue('sigmoid', 4))
  plot.dispose()
})

test('the range shrinks back once the input returns inside the default range', () => {
  // 硬阈值平时就是 ±1：输入一度很大 → 放大；回到范围内 → 收回，不会一直停在放大后的范围。
  const el = target()
  const plot = new ActivationPlot(el, 'step', size, colors)
  const id = el.dataset.chartInstance
  plot.update(6, size, colors)
  assert.deepEqual(Chart.cache[id].options.xAxis.domain, [-6, 6])
  plot.update(0.5, size, colors)
  assert.deepEqual(Chart.cache[id].options.xAxis.domain, [-1, 1], '输入回到 ±1 内，横轴收回 ±1')
  plot.dispose()
})

test('resize and theme changes rebuild axes but not the chart object', () => {
  const el = target()
  const plot = new ActivationPlot(el, 'step', size, colors)
  const id = el.dataset.chartInstance
  plot.update(1, { width: 260, height: 180 }, colors)
  plot.update(2, { width: 260, height: 180 }, { curve: '#abcdef', point: '#ff0000' })
  assert.equal(el.dataset.chartInstance, id)
  assert.equal(Chart.cache[id].builds, 3)
  assert.equal(Chart.cache[id].options.data.at(-1).color, '#ff0000')
  plot.dispose()
})

test('mount and dispose repeatedly leave the chart registry empty', () => {
  for (let i = 0; i < 20; i++) {
    const el = target()
    const plot = new ActivationPlot(el, 'step', size, colors)
    plot.update(null, size, colors)
    plot.dispose()
  }
  assert.equal(Object.keys(Chart.cache).length, 0)
  assert.equal(activationValue('step', 0), 0)
  assert.equal(activationValue('step', Number.EPSILON), 1)
})
