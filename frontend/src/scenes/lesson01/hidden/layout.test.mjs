import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 应用由 Vite 解析无扩展名 import；仅在此测试进程里补 TS 扩展名。
const url = (name) => new URL(name, import.meta.url).href
const knobURL = url('../../../engine/knobnet.ts')
const presetsURL = url('./presets.ts')
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === knobURL && ['./anim', './models', './mathtext'].includes(specifier)) {
      return nextResolve(`${specifier}.ts`, context)
    }
    if (context.parentURL === presetsURL && specifier === '../../../engine/models') {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier)
  },
})
const { KnobNet } = await import('../../../engine/knobnet.ts')
const { placeKnobs } = await import('./layout.ts')
const { presetParams } = await import('./presets.ts')
hooks.deregister()

// 与 demo.tsx 里的画布一致。
const WIDTH = 780
const HEIGHT = 470
const UNIT_R = 34
/** 文字宽度按每字符 7 个单位估算（下标也按这个宽度算，偏保守）。 */
const CHAR_W = 7

/** 记录所有画出来的文字；其余画布调用都是空操作。 */
function fixture({ place = true, preset = 'xor' } = {}) {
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
    width: WIDTH, height: HEIGHT, padX: 80, top: 80, bottom: 112,
    sizes: [2, 2, 1], activation: 'step', biasNode: false, biasIds: ['i=0', 'j=0'],
    inputLabels: ['a_{i=1}', 'a_{i=2}'], unitLabels: [['a_{j=1}', 'a_{j=2}'], ['a_k']],
    unitRadius: UNIT_R, showWeights: true, showUnitIn: false,
  })
  if (place) placeKnobs(net)
  const params = presetParams(preset)
  net.setWeights(params.W, params.b)
  net.setInputs([1, 0])
  net.showPending()
  return {
    net,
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

function boxes(texts) {
  return texts.map((t) => {
    const w = [...t.text].length * CHAR_W
    const left = t.align === 'center' ? t.x - w / 2 : t.align === 'right' ? t.x - w : t.x
    return { text: t.text, left, right: left + w, top: t.y - t.size * 0.78, bottom: t.y + t.size * 0.28 }
  })
}

/** 画布上的圆形：连线上的旋钮和神经元（神经元按点亮时的光晕半径算）。 */
function circles(net) {
  const list = []
  net.edges.forEach((e, i) => list.push({ name: `旋钮 ${i}`, x: e.knob.x, y: e.knob.y, r: 13 }))
  net.units.forEach((layer, l) => layer.forEach((u, j) => {
    list.push({ name: `神经元 ${l}-${j}`, x: u.x, y: u.y, r: UNIT_R + 5 })
    if (u.biasKnob) list.push({ name: `偏置旋钮 ${l}-${j}`, x: u.biasKnob.x, y: u.biasKnob.y, r: 11 })
  }))
  return list
}

/** 画布上的矩形：输入开关（50×26）和假输入标签（56×24）。 */
function rects(net) {
  const list = net.inputs.map((n, i) => ({ name: `开关 ${i}`, left: n.x - 25, right: n.x + 25, top: n.y - 13, bottom: n.y + 13 }))
  if (net.biasNode) list.push({ name: '假输入标签', left: net.biasNode.x - 28, right: net.biasNode.x + 28, top: net.biasNode.y - 12, bottom: net.biasNode.y + 12 })
  return list
}

/** 每个旋钮下方权重名的文字片段，按 x 排好拼成一行。 */
function knobLabels(net, texts) {
  const knobs = net.edges.map((e) => e.knob)
  for (const layer of net.units) for (const u of layer) if (u.biasKnob) knobs.push(u.biasKnob)
  return knobs.map((k) => {
    const y = k.y + k.r + 18
    // 同一高度可能有两组权重名：只取离旋钮中心最近的一组。
    return texts.filter((t) => Math.abs(t.y - y) < 3.5 && Math.abs(t.x - k.x) < 58).sort((a, b) => a.x - b.x).map((t) => t.text).join('')
  })
}

function hitsCircle(a, b) {
  const dx = Math.max(a.left - b.x, 0, b.x - a.right)
  const dy = Math.max(a.top - b.y, 0, b.y - a.bottom)
  return dx * dx + dy * dy < b.r * b.r
}

const hitsRect = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

function assertClear(net, texts, label) {
  const cs = circles(net)
  const rs = rects(net)
  // 神经元圆里的输出值、开关和假输入标签里的文字本来就在图形内部，不参与遮挡检查。
  const inside = (b) => {
    const cx = (b.left + b.right) / 2
    const cy = (b.top + b.bottom) / 2
    return net.units.flat().some((u) => Math.hypot(cx - u.x, cy - u.y) < UNIT_R)
      || rs.some((r) => cx > r.left && cx < r.right && cy > r.top && cy < r.bottom)
  }
  const bs = boxes(texts).filter((b) => !inside(b))
  for (const b of bs) {
    assert.ok(b.left >= 0 && b.right <= WIDTH && b.top >= 0 && b.bottom <= HEIGHT, `${label}：文字出界 ${JSON.stringify(b)}`)
    for (const c of cs) assert.ok(!hitsCircle(b, c), `${label}：文字 ${b.text} 压住 ${c.name} ${JSON.stringify(b)} ${JSON.stringify(c)}`)
    for (const r of rs) assert.ok(!hitsRect(b, r), `${label}：文字 ${b.text} 压住 ${r.name} ${JSON.stringify(b)} ${JSON.stringify(r)}`)
  }
  for (let i = 0; i < bs.length; i++) {
    for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i]
      const b = bs[j]
      assert.ok(!hitsRect(a, b), `${label}：文字重叠 ${a.text} × ${b.text} ${JSON.stringify(a)} ${JSON.stringify(b)}`)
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

for (const preset of ['xor', 'initial']) {
  test(`默认布局（${preset}）：权重名、神经元、旋钮、开关互不遮挡，也不出画布`, (t) => {
    const f = fixture({ preset })
    t.after(() => f.restore())
    f.texts.length = 0
    f.net.render()
    assert.ok(f.texts.length > 40, `画出了 ${f.texts.length} 段文字`)
    assertClear(f.net, f.texts, preset)
    const knobs = f.net.edges.map((e) => `${e.knob.x},${e.knob.y}`)
    assert.equal(new Set(knobs).size, knobs.length, '没有两个旋钮落在同一点')
  })
}

test('不调整时，两条交叉连线的旋钮落在同一点', (t) => {
  const f = fixture({ place: false })
  t.after(() => f.restore())
  const at = f.net.edges.map((e) => `${e.knob.x},${e.knob.y}`)
  assert.ok(new Set(at).size < at.length, '引擎默认把每条连线的旋钮放在中点')
})

test('权重名按层字母和序号：w_{i=1,j=1}、w_{j=1,k}、w_{i=0,j}、w_{j=0,k}', (t) => {
  const f = fixture()
  t.after(() => f.restore())
  assert.equal(f.net.biasNode, null, '画布上没有假输入节点')
  f.texts.length = 0
  f.net.render()
  const labels = knobLabels(f.net, f.texts)
  for (const name of ['wi=1,j=1=1.00', 'wi=2,j=1=1.00', 'wi=1,j=2=1.00', 'wi=2,j=2=1.00', 'wj=1,k=1.00', 'wj=2,k=−1.00']) {
    assert.ok(labels.includes(name), `${name} 不在 ${labels.join(' ')}`)
  }
  // 偏置：隐藏层从假输入 i=0 出发，输出层从假隐藏神经元 j=0 出发。
  for (const name of ['wi=0,j=1=−0.50', 'wi=0,j=2=−1.50', 'wj=0,k=−0.50']) {
    assert.ok(labels.includes(name), `${name} 不在 ${labels.join(' ')}`)
  }
  assert.ok(!labels.some((line) => line.includes('wi=0,k')), `输出层的偏置不再写成 w_{i=0,k}：${labels.join(' ')}`)
})





