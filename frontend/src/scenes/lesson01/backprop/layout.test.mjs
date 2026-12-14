import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 应用由 Vite 解析无扩展名 import；仅在此测试进程里补 TS 扩展名。
const url = (name) => new URL(name, import.meta.url).href
const knobURL = url('../../../engine/knobnet.ts')
const modelURL = url('./model.ts')
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === knobURL && ['./anim', './models', './mathtext', './cssColor'].includes(specifier)) {
      return nextResolve(`${specifier}.ts`, context)
    }
    if (context.parentURL === modelURL && specifier === '../../../engine/models') {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})
const { KnobNet } = await import('../../../engine/knobnet.ts')
const { KNOB_LAYOUT, placeKnobs } = await import('./layout.ts')
const { DEFAULT_SAMPLE, INITIAL, SAMPLES, stepSnapshot } = await import('./model.ts')
hooks.deregister()

const WIDTH = 900
const HEIGHT = 480
const CHAR_W = 7

/** 记录所有画出来的文字；其余画布调用都是空操作。 */
function fixture({ place = true, options = {} } = {}) {
  const texts = []
  const state = { font: '', align: 'left' }
  const ctx = new Proxy(
    {
      measureText: (text) => ({ width: [...text].length * CHAR_W }),
      fillText: (text, x, y) => texts.push({ text, x, y, align: state.align, size: Number(/([\d.]+)px/.exec(state.font)?.[1] ?? 12) }),
    },
    {
      get(target, key) {
        if (key === 'font') return state.font
        if (key === 'textAlign') return state.align
        return key in target ? target[key] : () => {}
      },
      set(target, key, value) {
        if (key === 'font') state.font = value
        if (key === 'textAlign') state.align = value
        return true
      },
    },
  )
  class Canvas extends EventTarget {
    style = {}
    getContext() { return ctx }
    getBoundingClientRect() { return { left: 0, top: 0, width: WIDTH, height: HEIGHT } }
    setPointerCapture() {}
    hasPointerCapture() { return false }
    releasePointerCapture() {}
  }
  const saved = new Map()
  const globals = { window: Object.assign(new EventTarget(), { devicePixelRatio: 1 }), document: Object.assign(new EventTarget(), { documentElement: {} }) }
  for (const [key, value] of Object.entries({
    ...globals,
    getComputedStyle: () => ({ getPropertyValue: () => '#123456' }),
    ResizeObserver: class { observe() {} disconnect() {} },
  })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  }
  const net = new KnobNet(new Canvas(), {
    width: WIDTH, height: HEIGHT, padX: 100, top: 120, bottom: 110,
    sizes: INITIAL.sizes, activation: 'sigmoid', biasNode: false, biasIds: ['i=0', 'j=0'],
    inputLabels: ['a_{i=1}', 'a_{i=2}'], unitLabels: [['a_{j=1}', 'a_{j=2}'], ['a_{k=1}', 'a_{k=2}']],
    showWeights: true, showUnitIn: false, loss: true, lossMax: 0.6,
    ...options,
  })
  if (place) placeKnobs(net, KNOB_LAYOUT)
  const sample = SAMPLES[DEFAULT_SAMPLE]
  net.setWeights(INITIAL.W, INITIAL.b)
  net.setInputs(sample.x)
  net.showPending()
  return {
    net,
    sample,
    texts,
    restore() {
      net.destroy()
      for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    },
  }
}

const run = (net, phases) => {
  for (const p of phases) { p.begin?.(); p.update?.(1, 1); p.end?.() }
  net.render()
}

function boxes(texts) {
  return texts.map((t) => {
    const w = [...t.text].length * CHAR_W
    const left = t.align === 'center' ? t.x - w / 2 : t.align === 'right' ? t.x - w : t.x
    return { text: t.text, left, right: left + w, top: t.y - t.size * 0.78, bottom: t.y + t.size * 0.28 }
  })
}

function circles(net) {
  const list = []
  net.edges.forEach((e, i) => list.push({ name: `旋钮 ${i}`, x: e.knob.x, y: e.knob.y, r: 13 }))
  net.units.forEach((layer, l) => layer.forEach((u, j) => {
    list.push({ name: `神经元 ${l}-${j}`, x: u.x, y: u.y, r: 30 + 5 })
    if (u.biasKnob) list.push({ name: `偏置旋钮 ${l}-${j}`, x: u.biasKnob.x, y: u.biasKnob.y, r: 11 })
  }))
  return list
}

function knobs(net) {
  return circles(net).filter((c) => !c.name.startsWith('神经元'))
}

/** 每个旋钮下方权重名的文字片段，按 x 排好拼成一行。 */
function knobLabels(net, texts) {
  return knobs(net).map((k) => {
    const y = k.y + k.r + 18
    return texts.filter((t) => Math.abs(t.y - y) < 3.5 && Math.abs(t.x - k.x) < 70).sort((a, b) => a.x - b.x).map((t) => t.text).join('')
  })
}

function overlaps(a, b) {
  const dx = Math.max(a.left - b.x, 0, b.x - a.right)
  const dy = Math.max(a.top - b.y, 0, b.y - a.bottom)
  return dx * dx + dy * dy < b.r * b.r
}

function assertClear(net, texts, label) {
  const cs = circles(net)
  // 神经元右半边显示的输出值本来就在圆内，不参与遮挡检查。
  const inside = net.units.flat().map((u) => ({ x: u.x, y: u.y, r: u.r }))
  // 只放过完全落在神经元圆里的文字（神经元自己画在圆里的输出值）；压到圆周上的文字照常检查。
  const bs = boxes(texts).filter((b) => !inside.some((u) => Math.hypot((b.left + b.right) / 2 - u.x, (b.top + b.bottom) / 2 - u.y) < u.r - 8))
  for (const b of bs) {
    assert.ok(b.left >= 0 && b.right <= WIDTH && b.top >= 0 && b.bottom <= HEIGHT, `${label}：文字出界 ${JSON.stringify(b)}`)
    for (const c of cs) assert.ok(!overlaps(b, c), `${label}：文字 ${b.text} 压住 ${c.name} ${JSON.stringify(b)} ${JSON.stringify(c)}`)
  }
  for (let i = 0; i < bs.length; i++) {
    for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i]
      const b = bs[j]
      const hit = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      assert.ok(!hit, `${label}：文字重叠 ${a.text} × ${b.text} ${JSON.stringify(a)} ${JSON.stringify(b)}`)
    }
  }
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i]
      const b = cs[j]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      assert.ok(d >= a.r + b.r + 4, `${label}：${a.name} 与 ${b.name} 太近 ${d.toFixed(1)}`)
    }
  }
}

test('默认布局：权重名、神经元、旋钮互不遮挡，也不出画布', (t) => {
  const f = fixture()
  t.after(() => f.restore())
  f.texts.length = 0
  f.net.render()
  assert.ok(f.texts.length > 40, `画出了 ${f.texts.length} 段文字`)
  assertClear(f.net, f.texts, '初始')
  const knobs = f.net.edges.map((e) => ({ x: e.knob.x, y: e.knob.y }))
  assert.equal(new Set(knobs.map((k) => `${k.x},${k.y}`)).size, knobs.length, '没有两个旋钮落在同一点')
})

test('不调整时，交叉连线的两个旋钮落在同一点', (t) => {
  const f = fixture({ place: false })
  t.after(() => f.restore())
  const at = f.net.edges.map((e) => `${e.knob.x},${e.knob.y}`)
  assert.ok(new Set(at).size < at.length, '引擎默认把每条连线的旋钮放在中点')
})

test('权重名按层字母和序号区分两层：w_{i=1,j=1}、w_{j=1,k=1}、w_{j=0,k=2}', (t) => {
  const f = fixture()
  t.after(() => f.restore())
  f.texts.length = 0
  f.net.render()
  const labels = knobLabels(f.net, f.texts)
  for (const name of ['wi=1,j=1=2.00', 'wi=2,j=2=2.00', 'wj=1,k=1=0.00', 'wj=2,k=2=−2.00']) {
    assert.ok(labels.includes(name), `${name} 不在 ${labels.join(' ')}`)
  }
})

test('偏置旋钮的名字按层给编号：隐藏层 w_{i=0,j=…}，输出层 w_{j=0,k=…}', (t) => {
  const f = fixture()
  t.after(() => f.restore())
  assert.equal(f.net.biasNode, null, '画布上没有假输入节点')
  f.texts.length = 0
  f.net.render()
  const labels = knobLabels(f.net, f.texts)
  for (const name of ['wi=0,j=1=−1.00', 'wi=0,j=2=−2.00', 'wj=0,k=1=−1.10', 'wj=0,k=2=−0.10']) {
    assert.ok(labels.includes(name), `${name} 不在 ${labels.join(' ')}`)
  }
  assert.ok(!labels.some((line) => line.includes('wi=0,k')), `输出层的偏置不再写成 w_{i=0,k}：${labels.join(' ')}`)
})

test('引擎默认布局里，假输入节点到输出层的连线穿过隐藏神经元：所以演示改用每个神经元自带的旋钮', (t) => {
  const f = fixture({ place: false, options: { biasNode: true, biasLabel: 'a_{i=0} = 1', biasIds: ['i=0', 'j=0'] } })
  t.after(() => f.restore())
  const j1 = f.net.units[0][0]
  const toK1 = f.net.edges.find((e) => e.from.kind === 'bias' && e.to === f.net.units[1][0])
  assert.ok(toK1, '存在偏置到 a_{k=1} 的连线')
  assert.ok(Math.abs(toK1.knob.x - j1.x) < 1e-6 && Math.abs(toK1.knob.y - j1.y) < 1e-6, '它的旋钮正好落在 a_{j=1} 的圆心，会被神经元圆盖住')
  assert.equal(toK1.from.y, toK1.to.y, '连线是水平的，与 偏置→a_{j=1}、a_{j=1}→a_{k=1} 两段完全重合')
})
test('执行到"更新量"一行：Δ、Err 和每个旋钮上方的更新量都放得下', (t) => {
  const f = fixture()
  t.after(() => f.restore())
  const snap = stepSnapshot(INITIAL, f.sample)
  for (const phases of [f.net.phasesInput(snap), f.net.phasesSum(0, snap), f.net.phasesAct(0, snap), f.net.phasesSum(1, snap), f.net.phasesAct(1, snap), f.net.phasesLoss(snap), f.net.phasesDelta(1, snap), f.net.phasesProp(1, snap), f.net.phasesDelta(0, snap)]) run(f.net, phases)
  f.texts.length = 0
  run(f.net, [...f.net.phasesGrad(0, snap), ...f.net.phasesGrad(1, snap)])
  assert.ok(f.texts.length > 40, `画出了 ${f.texts.length} 段文字`)
  const marked = knobs(f.net).filter((k) => f.texts.some((t) => (t.text === '+' || t.text === '−') && Math.abs(t.y - (k.y - k.r - 9)) < 0.5 && Math.abs(t.x - k.x) < 40))
  assert.equal(marked.length, 12, '12 个旋钮都标出更新量')
  assert.ok(f.texts.some((x) => x.text.startsWith('Δ')), '神经元上方标出修正误差')
  assert.ok(f.texts.some((x) => x.text.startsWith('Err')), '输出神经元上方标出误差')
  assertClear(f.net, f.texts, '更新量')
})

test('执行到"权重更新"一行：旋钮转到新值时更新量仍在画布内', (t) => {
  const f = fixture()
  t.after(() => f.restore())
  const snap = stepSnapshot(INITIAL, f.sample)
  for (const phases of [f.net.phasesInput(snap), f.net.phasesSum(0, snap), f.net.phasesAct(0, snap), f.net.phasesSum(1, snap), f.net.phasesAct(1, snap), f.net.phasesLoss(snap), f.net.phasesDelta(1, snap), f.net.phasesProp(1, snap), f.net.phasesDelta(0, snap)]) run(f.net, phases)
  f.texts.length = 0
  const update = f.net.phasesUpdate(snap)
  update[0].begin?.()
  update[0].update?.(0.5, 0.5)
  f.net.render()
  assertClear(f.net, f.texts, '更新中')
  update[0].end?.()
  const after = f.net.readWeights()
  assert.deepEqual(Array.from(after.W[0]), Array.from(snap.W[0]))
  assert.deepEqual(Array.from(after.b[1]), Array.from(snap.b[1]))
})








