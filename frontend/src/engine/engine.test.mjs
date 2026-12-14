import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { Anim } from './anim.ts'
import { drawMath, measureMath, texSubscripts, unicodeSubscripts } from './mathtext.ts'
import { backward, dSigmoid, forward, initParams, loss, rng, sigmoid, step, update } from './models.ts'

// 应用由 Vite 解析无扩展名 import；仅在此测试进程里为 KnobNet 补 TS 扩展名。
const knobURL = new URL('./knobnet.ts', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === knobURL && (specifier === './anim' || specifier === './models' || specifier === './mathtext' || specifier === './cssColor')) {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})
const { KnobNet, texOf, unitIndexOf } = await import('./knobnet.ts')
hooks.deregister()

const f64 = (...layers) => layers.map((values) => Float64Array.from(values))

function clockFixture(t) {
  const saved = new Map()
  const cleanups = []
  const frames = new Map()
  const timers = new Map()
  let serial = 0
  let timerNow = 0
  const globals = (values) => {
    for (const [key, value] of Object.entries(values)) {
      if (!saved.has(key)) saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
      Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    }
  }
  globals({
    requestAnimationFrame: (cb) => {
      const id = ++serial
      frames.set(id, cb)
      return id
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    setTimeout: (cb, delay = 0, ...args) => {
      const id = ++serial
      timers.set(id, { at: timerNow + delay, cb: () => cb(...args) })
      return id
    },
    clearTimeout: (id) => timers.delete(id),
  })
  t.after(() => {
    for (const cleanup of cleanups.reverse()) cleanup()
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  return {
    globals,
    cleanup: (cb) => cleanups.push(cb),
    pendingFrames: () => frames.size,
    pendingTimers: () => timers.size,
    frame(now) {
      const callbacks = Array.from(frames.values())
      frames.clear()
      for (const cb of callbacks) cb(now)
    },
    advance(ms) {
      const target = timerNow + ms
      for (;;) {
        const next = Array.from(timers).filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        const [id, timer] = next
        timers.delete(id)
        timerNow = timer.at
        timer.cb()
      }
      timerNow = target
    },
  }
}

function pointer(target, type, x, y, id = 1, options = {}) {
  const event = new Event(type, { cancelable: true })
  Object.assign(event, {
    clientX: x, clientY: y, pointerId: id, pointerType: 'mouse', isPrimary: true, button: 0,
    ...options,
  })
  target.dispatchEvent(event)
}

function netFixture(t, options = {}) {
  const clock = clockFixture(t)
  const win = Object.assign(new EventTarget(), { devicePixelRatio: 1 })
  const doc = Object.assign(new EventTarget(), { documentElement: {} })
  const ctx = new Proxy({ measureText: (text) => ({ width: text.length * 6 }) }, {
    get(target, key) { return key in target ? target[key] : () => {} },
  })
  class Canvas extends EventTarget {
    cssWidth = 480
    style = {}
    captures = new Set()
    getContext() { return ctx }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.cssWidth, height: 310 * this.cssWidth / 480 } }
    setPointerCapture(id) { this.captures.add(id) }
    hasPointerCapture(id) { return this.captures.has(id) }
    releasePointerCapture(id) {
      if (this.captures.delete(id)) pointer(this, 'lostpointercapture', 0, 0, id)
    }
  }
  clock.globals({
    window: win,
    document: doc,
    getComputedStyle: () => ({ getPropertyValue: () => '#123456' }),
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  })
  const canvas = new Canvas()
  const net = new KnobNet(canvas, {
    width: 480, height: 310, top: 50, bottom: 62, sizes: [2, 1], activation: 'step',
    biasNode: true, inputLabels: ['x₁', 'x₂'], unitLabels: [['j']],
    panelSide: { gap: 20, width: 234, height: 250 },
    ...options,
  })
  clock.cleanup(() => net.destroy())
  return { clock, net, canvas, win }
}

test('speed changes accumulate dt without rewinding, and serial phases finish once', async (t) => {
  const clock = clockFixture(t)
  const anim = new Anim()
  const progress = []
  const events = []
  const result = anim.run([
    { dur: 100, begin: () => events.push('a.begin'), update: (_e, p) => progress.push(p), end: () => events.push('a.end') },
    { dur: 0, begin: () => events.push('b.begin'), end: () => events.push('b.end') },
  ])
  clock.frame(0)
  clock.frame(40)
  assert.equal(progress.at(-1), 0.4)
  anim.setSpeed(0.25)
  clock.frame(80)
  assert.equal(progress.at(-1), 0.5)
  anim.setSpeed(2)
  clock.frame(105)
  assert.equal(progress.at(-1), 1)
  clock.frame(120)
  assert.equal(await result, 'finished')
  assert.deepEqual(events, ['a.begin', 'a.end', 'b.begin', 'b.end'])
  assert.equal(anim.busy, false)
  assert.equal(clock.pendingFrames(), 0)
})

test('pause retains a busy session and resume excludes paused wall time', async (t) => {
  const clock = clockFixture(t)
  const anim = new Anim()
  let progress = 0
  let begins = 0
  let ends = 0
  const result = anim.run([{ dur: 100, begin: () => begins++, update: (_e, p) => { progress = p }, end: () => ends++ }])
  clock.frame(10)
  clock.frame(35)
  anim.pause()
  anim.pause()
  assert.equal(anim.busy, true)
  assert.equal(anim.paused, true)
  assert.equal(clock.pendingFrames(), 0)
  clock.frame(1000)
  assert.equal(progress, 0.25)
  anim.resume()
  anim.resume()
  assert.equal(clock.pendingFrames(), 1)
  clock.frame(2000)
  assert.equal(progress, 0.25)
  clock.frame(2025)
  assert.equal(progress, 0.5)
  clock.frame(2075)
  assert.equal(await result, 'finished')
  assert.equal(anim.paused, false)
  assert.equal(begins, 1)
  assert.equal(ends, 1)
})

test('stop and replacement cancel running or paused sessions without executing end', async (t) => {
  const clock = clockFixture(t)
  const anim = new Anim()
  let ends = 0
  const first = anim.run([{ dur: 100, end: () => ends++ }])
  clock.frame(0)
  clock.frame(50)
  anim.stop()
  assert.equal(await first, 'cancelled')
  assert.equal(anim.busy, false)
  const second = anim.run([{ dur: 100, end: () => ends++ }])
  anim.pause()
  const third = anim.run([{ dur: 100, end: () => ends++ }])
  assert.equal(await second, 'cancelled')
  assert.equal(anim.paused, false)
  assert.equal(await anim.run([]), 'finished')
  assert.equal(await third, 'cancelled')
  assert.equal(ends, 0)
  assert.equal(clock.pendingFrames(), 0)
  assert.throws(() => anim.setSpeed(0), RangeError)
  assert.throws(() => anim.setSpeed(Number.NaN), RangeError)
})

test('a phase callback may replace its session without the old tick scheduling work', async (t) => {
  const clock = clockFixture(t)
  const anim = new Anim()
  let replacement
  let oldUpdates = 0
  let ends = 0
  const old = anim.run([{
    dur: 100,
    begin: () => { replacement = anim.run([{ dur: 0, end: () => ends++ }]) },
    update: () => oldUpdates++,
  }])
  clock.frame(0)
  assert.equal(await old, 'cancelled')
  assert.equal(oldUpdates, 0)
  assert.equal(clock.pendingFrames(), 1)
  clock.frame(20)
  assert.equal(await replacement, 'finished')
  assert.equal(ends, 1)
  assert.equal(clock.pendingFrames(), 0)
})

test('half-SSE and multilayer correction amounts agree with negative numerical gradients', () => {
  assert.equal(loss([0.5], [1]), 0.125)
  const params = initParams([2, 3, 2], rng(42))
  const x = [0.3, 0.8]
  const t = [1, 0]
  const cache = forward(params, x, sigmoid)
  const grads = backward(params, cache, t, dSigmoid)
  const error = () => loss(forward(params, x, sigmoid).a.at(-1), t)
  const before = error()
  const eps = 1e-6
  for (const [values, directions] of [[params.W, grads.dW], [params.b, grads.db]]) {
    values.forEach((layer, l) => layer.forEach((value, i) => {
      layer[i] = value + eps
      const plus = error()
      layer[i] = value - eps
      const minus = error()
      layer[i] = value
      const numerical = (plus - minus) / (2 * eps)
      assert.ok(Math.abs(numerical + directions[l][i]) < 2e-9)
    }))
  }
  update(params, grads, 0.3)
  assert.ok(error() < before)
  assert.deepEqual([step(-1), step(0), step(1)], [0, 0, 1])
})

test('snapshots restore input semantics, weights, biases and presentation', (t) => {
  const { net } = netFixture(t)
  const W = f64([0.75, -0.4])
  const b = f64([-0.2])
  net.setInputs([1, 0])
  net.setWeights(W, b)
  const saved = net.snapshot()
  net.setInputs([0, 1])
  net.setWeights(f64([-1, 2]), f64([0.8]))
  net.restore(saved)
  assert.deepEqual(net.readWeights(), { W, b })
  assert.deepEqual(net.snapshot(), saved)
  assert.deepEqual(net.inputs.map((n) => [n.value, n.shown]), [[1, 1], [0, 0]])
})

test('pending settles cancelled input animation to the selected input, without losing it', (t) => {
  const { net } = netFixture(t)
  net.setInputs([1, 0])
  const phase = net.phasesInput({ x: [1, 1], in: [], a: [] })[0]
  phase.begin()
  phase.update(0.4, 0.4)
  const saved = net.snapshot()
  assert.deepEqual(saved.inputValues, [1, 1])
  assert.deepEqual(saved.inputs, [1, 0.4])
  net.setInputs([0, 0])
  net.restore(saved)
  assert.equal(net.inputs[1].shown, 0.4)
  net.showPending({ preserveInputMotion: true })
  assert.equal(net.inputs[1].shown, 0.4)
  assert.equal(net.inputs[1].value, 1)
  net.showPending()
  assert.deepEqual(net.inputs.map((n) => [n.value, n.shown]), [[1, 1], [1, 1]])
  assert.equal(net.units[0][0].aKnown, false)
})

for (const biasNode of [true, false]) {
  test(`weight animation commits/restores semantic values (biasNode=${biasNode})`, (t) => {
    const { net } = netFixture(t, { biasNode })
    const old = { W: f64([1, 1]), b: f64([-0.5]) }
    const target = { W: f64([1.2, 0.7]), b: f64([-0.25]) }
    net.setWeights(old.W, old.b)
    const phase = net.phasesUpdate({ x: [1, 0], in: [], a: [], ...target })[0]
    phase.begin()
    phase.update(0.5, 0.5)
    const half = net.snapshot()
    assert.deepEqual(net.readWeights(), old)
    phase.end()
    assert.deepEqual(net.readWeights(), target)
    net.restore(half)
    assert.deepEqual(net.readWeights(), old)
    assert.deepEqual(net.snapshot(), half)
  })
}

test('hover stays open along the neuron-panel corridor and uses a cancellable 180ms close delay', (t) => {
  let hover = null
  const { net, win, clock } = netFixture(t, { onHoverUnit: (value) => { hover = value } })
  pointer(win, 'pointermove', 400, 149)
  assert.ok(hover)
  for (let x = 430; x <= 620; x += 10) {
    pointer(win, 'pointermove', x, 149)
    clock.advance(50)
    assert.ok(hover)
  }
  pointer(win, 'pointermove', 0, 300)
  clock.advance(179)
  assert.ok(hover)
  pointer(win, 'pointermove', 620, 149)
  clock.advance(500)
  assert.ok(hover)
  pointer(win, 'pointermove', 0, 300)
  clock.advance(180)
  assert.equal(hover, null)
  assert.equal(net.expanded, null)
})

test('resize recomputes fixed CSS side-panel size and gap while expanded', (t) => {
  let hover = null
  const { net, canvas, win } = netFixture(t, { onHoverUnit: (value) => { hover = value } })
  pointer(win, 'pointermove', 400, 149)
  for (const width of [960, 320, 480]) {
    canvas.cssWidth = width
    net.resize()
    assert.equal(hover.panel.w * hover.scale, 234)
    assert.equal(hover.panel.h * hover.scale, 250)
    assert.equal(hover.panel.x * hover.scale - width, 20)
  }
})

test('setPanelSide updates an expanded panel immediately and supports negative gaps', (t) => {
  let hover = null
  const { net, win } = netFixture(t, { onHoverUnit: (value) => { hover = value } })
  net.setPanelSide({ gap: -240, width: 220, height: 200 })
  assert.equal(hover, null)
  pointer(win, 'pointermove', 400, 149)
  assert.deepEqual(hover.panel, { x: 240, y: 0, w: 220, h: 200 })
  net.setPanelSide({ gap: -280, width: 200, height: 180 })
  assert.deepEqual(hover.panel, { x: 200, y: 0, w: 200, h: 180 })
})

test('keyboard activation focus wins over hover and delayed close until explicitly cleared', (t) => {
  let hover = null
  const { net, canvas, win, clock } = netFixture(t, {
    sizes: [2, 2], unitLabels: [['j', 'k']], onHoverUnit: (value) => { hover = value },
  })
  pointer(win, 'pointermove', 400, 50)
  pointer(win, 'pointermove', 0, 300)
  assert.equal(clock.pendingTimers(), 1)
  net.setActivationFocus(0, 1)
  assert.equal(hover.label, 'k')
  assert.equal(clock.pendingTimers(), 0)
  pointer(win, 'pointermove', 400, 50)
  assert.equal(hover.label, 'k')
  pointer(win, 'pointermove', 0, 300)
  document.dispatchEvent(new Event('pointerleave'))
  clock.advance(500)
  assert.equal(hover.label, 'k')
  assert.equal(clock.pendingTimers(), 0)
  pointer(canvas, 'pointerdown', 400, 50, 3, { pointerType: 'touch' })
  assert.equal(hover.label, 'k')
  net.setActivationFocus(null)
  assert.equal(hover, null)
  pointer(win, 'pointermove', 400, 50)
  assert.equal(hover.label, 'j')
  pointer(win, 'pointermove', 0, 300)
  clock.advance(180)
  assert.equal(hover, null)
  net.setActivationFocus(0)
  net.destroy()
  assert.equal(net.focusUnit, null)
  assert.equal(net.expanded, null)
})

test('hover emits known-state changes even if the displayed numeric output remains zero', (t) => {
  let hover = null
  const { net, win } = netFixture(t, { onHoverUnit: (value) => { hover = value } })
  net.showPending()
  pointer(win, 'pointermove', 400, 149)
  const snap = { x: [0, 0], in: f64([0]), a: f64([0]) }
  const sum = net.phasesSum(0, snap)[1]
  sum.begin()
  sum.end()
  net.render()
  assert.equal(hover.inKnown, true)
  assert.equal(hover.aKnown, false)
  net.phasesAct(0, snap)[0].end()
  net.render()
  assert.equal(hover.aKnown, true)
  assert.equal(hover.aShown, 0)
})

test('weight tooltips keep the comma between the two subscripts', (t) => {
  const { net, win } = netFixture(t)
  pointer(win, 'pointermove', 240, 149)
  assert.equal(net.hoverText, 'w_{1,j}')
  pointer(win, 'pointermove', 240, 198.5)
  assert.equal(net.hoverText, 'w_{2,j}')
  pointer(win, 'pointermove', 240, 99.5)
  assert.equal(net.hoverText, 'w_{0,j}')
})

test('three-layer labels give weight names with the layer letter and number', (t) => {
  // 假输入（偏置）的编号由 biasId 指定：三层网络里是 i=0，权重写成 w_{i=0,k}。
  const { net, win } = netFixture(t, { inputLabels: ['a_{i=1}', 'a_{i=2}'], unitLabels: [['a_k']], biasId: 'i=0' })
  pointer(win, 'pointermove', 240, 149)
  assert.equal(net.hoverText, 'w_{i=1,k}')
  pointer(win, 'pointermove', 240, 198.5)
  assert.equal(net.hoverText, 'w_{i=2,k}')
  pointer(win, 'pointermove', 240, 99.5)
  assert.equal(net.hoverText, 'w_{i=0,k}')
})

test('single-neuron labels give weight names by source alone: w_{1}, w_{2}, w_{0}', (t) => {
  const { net, win } = netFixture(t, { inputLabels: ['x₁', 'x₂'], unitLabels: [['y']], biasLabel: 'b', weightNames: 'from' })
  pointer(win, 'pointermove', 240, 149)
  assert.equal(net.hoverText, 'w_{1}')
  pointer(win, 'pointermove', 240, 198.5)
  assert.equal(net.hoverText, 'w_{2}')
  pointer(win, 'pointermove', 240, 99.5)
  assert.equal(net.hoverText, 'w_{0}')
  assert.equal(net.biasNode.label, 'b')
})

test('only the active pointer changes a knob, and cancel/lost capture end dragging', (t) => {
  let changes = 0
  const { net, canvas, win } = netFixture(t, { onWeights: () => changes++ })
  net.setWeights(f64([1, 1]), f64([-0.5]))
  pointer(canvas, 'pointerdown', 240, 149, 7)
  assert.equal(net.activePointerId, 7)
  pointer(win, 'pointermove', 280, 149, 8)
  pointer(win, 'pointerup', 280, 149, 8)
  assert.equal(changes, 0)
  assert.ok(net.drag)
  pointer(win, 'pointermove', 280, 149, 7)
  assert.equal(changes, 1)
  pointer(win, 'pointercancel', 280, 149, 7)
  assert.equal(net.activePointerId, null)
  assert.equal(net.drag, null)
  assert.equal(canvas.hasPointerCapture(7), false)
  pointer(win, 'pointermove', 260, 150, 7)
  assert.equal(changes, 1)
  pointer(canvas, 'pointerdown', 240, 149, 9)
  canvas.releasePointerCapture(9)
  assert.equal(net.drag, null)
  assert.equal(net.activePointerId, null)
  pointer(canvas, 'pointerdown', 240, 149, 10, { isPrimary: false })
  assert.equal(net.drag, null)
  pointer(canvas, 'pointerdown', 240, 149, 10, { button: 2 })
  assert.equal(net.drag, null)
})

test('destroy cancels delayed hover close, knob growth and captured dragging', (t) => {
  const { net, canvas, win, clock } = netFixture(t)
  pointer(win, 'pointermove', 400, 149)
  pointer(win, 'pointermove', 0, 300)
  assert.equal(clock.pendingTimers(), 1)
  pointer(canvas, 'pointerdown', 240, 149, 5)
  assert.ok(clock.pendingFrames() > 0)
  net.destroy()
  assert.equal(net.activePointerId, null)
  assert.equal(canvas.hasPointerCapture(5), false)
  assert.equal(clock.pendingFrames(), 0)
  assert.equal(clock.pendingTimers(), 0)
  clock.advance(1000)
  clock.frame(1000)
})

/** 记录每次 fillText 的画布替身。 */
function mathCtx() {
  const calls = []
  const ctx = {
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillStyle: '',
    measureText: (text) => ({ width: text.length * 8 }),
    save() {},
    restore() {},
    fillText(text, x, y) {
      calls.push({ text, x, y, font: this.font })
    },
  }
  return { ctx, calls }
}

test('math text typesets variables in italic, digits upright, subscripts smaller and lower', () => {
  const { ctx, calls } = mathCtx()
  drawMath(ctx, 'w_{1,j} = -1.50', 100, 50, 13, '#000')
  assert.deepEqual(calls.map((c) => c.text), ['w', '1', ',', 'j', '=', '−', '1.50'])
  // 变量斜体，数字和标点正体
  assert.ok(calls[0].font.includes('KaTeX_Math'))
  assert.ok(calls[1].font.includes('KaTeX_Main'))
  assert.ok(calls[3].font.includes('KaTeX_Math'))
  assert.ok(calls[4].font.includes('KaTeX_Main'))
  // 下标用 0.7 倍字号并下移，主字号保持不变
  assert.match(calls[0].font, /^13px /)
  assert.match(calls[1].font, /^9\.1px /)
  assert.equal(calls[1].y, 50 + 13 * 0.2)
  assert.equal(calls[0].y, 50)
  // 等号两侧留出间距，不贴在一起
  assert.ok(calls[4].x - (calls[3].x + 8) >= 13 * 0.28 - 0.01)
  assert.ok(calls[5].x - (calls[4].x + 8) >= 13 * 0.28 - 0.01)
  // 减号用数学减号
  assert.equal(calls[5].text, '−')
})

test('math text renders Greek commands as letters: lowercase italic, uppercase upright', () => {
  // \eta \Delta w_{i,j}：命令后面的一个空格只是结束命令，不产生间距。
  const { ctx, calls } = mathCtx()
  drawMath(ctx, '\\eta \\Delta w_{i,j}', 0, 0, 13, '#000')
  assert.deepEqual(calls.map((c) => c.text), ['η', 'Δ', 'w', 'i', ',', 'j'])
  assert.ok(calls[0].font.includes('KaTeX_Math'), '小写希腊字母用斜体')
  assert.ok(calls[1].font.includes('KaTeX_Main'), '大写希腊字母用正体')
  assert.equal(calls[1].x, calls[0].x + 8, '命令后的空格不留间距')
  // 直接写希腊字母字符同样处理；大写是正体。
  const upper = mathCtx()
  drawMath(upper.ctx, 'Δ = η', 0, 0, 13, '#000')
  assert.deepEqual(upper.calls.map((c) => c.text), ['Δ', '=', 'η'])
  assert.ok(upper.calls[0].font.includes('KaTeX_Main'), '大写希腊字母用正体')
  assert.ok(upper.calls[2].font.includes('KaTeX_Math'))
  // 不认识的命令原样保留，不吞字符。
  const unknown = mathCtx()
  drawMath(unknown.ctx, '\\foo', 0, 0, 13, '#000')
  assert.deepEqual(unknown.calls.map((c) => c.text), ['\\', 'foo'])
})

test('math text centres on x and measures the same width it draws', () => {
  const { ctx, calls } = mathCtx()
  const width = drawMath(ctx, 'a_1', 100, 0, 13, '#000')
  assert.equal(width, measureMath(ctx, 'a_1', 13))
  const first = calls[0]
  const last = calls.at(-1)
  assert.ok(Math.abs((first.x + last.x + 8) / 2 - 100) < 0.01)
})

test('equals signs get relation spacing on both sides, in subscripts too', () => {
  const { ctx, calls } = mathCtx()
  drawMath(ctx, 'a_{i=1}', 0, 0, 20, '#000')
  assert.deepEqual(calls.map((c) => c.text), ['a', 'i', '=', '1'])
  // 下标字号是 14px：等号两侧各留 0.28 em 的下标字号间距，不贴在一起。
  const sub = 20 * 0.7
  assert.match(calls[2].font, /^14px /)
  assert.ok(Math.abs(calls[2].x - (calls[1].x + 8) - sub * 0.28) < 0.01, '等号前')
  assert.ok(Math.abs(calls[3].x - (calls[2].x + 8) - sub * 0.28) < 0.01, '等号后')
  // 源码里等号两侧已经写了空格时不再重复计间距。
  const spaced = mathCtx()
  drawMath(spaced.ctx, 'a_{i = 1}', 0, 0, 20, '#000')
  assert.deepEqual(spaced.calls.map((c) => c.x), calls.map((c) => c.x))
})

test('labels keep ASCII digits as body text, only Unicode subscripts become subscripts', () => {
  // 假输入标签：0 是下标，等号右边的 1 是正文，不能排成下标。
  assert.equal(texOf('a₀ = 1'), 'a_{0} = 1')
  assert.equal(texOf('a₁'), 'a_{1}')
  assert.equal(texOf('a₂'), 'a_{2}')
  assert.equal(texOf('j'), 'j')
  const { ctx, calls } = mathCtx()
  drawMath(ctx, texOf('a₀ = 1'), 0, 0, 13, '#000')
  const runs = calls.map((c) => c.text)
  assert.deepEqual(runs, ['a', '0', '=', '1'])
  // 只有 0 是下标（0.7 倍字号并下移），1 与 a、= 同为主字号。
  assert.match(calls[1].font, /^9\.1px /)
  assert.match(calls[0].font, /^13px /)
  assert.match(calls[2].font, /^13px /)
  assert.match(calls[3].font, /^13px /)
  assert.equal(calls[1].y, 13 * 0.2)
  assert.equal(calls[3].y, 0)
})

test('activation panel subscripts keep the equals sign inside the subscript', () => {
  // 读数与坐标轴标签排成纯文本下标：a_{k=1} 的编号 k=1 整段都要落在下标里，"=" 不能掉回正文。
  assert.equal(unicodeSubscripts('k=1'), 'ₖ₌₁')
  assert.equal(unicodeSubscripts('j=2'), 'ⱼ₌₂')
  assert.equal(unicodeSubscripts('i=1'), 'ᵢ₌₁')
  assert.equal(unicodeSubscripts('k'), 'ₖ')
  // KaTeX 的写法保持原样：a_{k=1} = g(in_{k=1})。
  assert.equal(texSubscripts('k=1'), 'k=1')
  assert.equal(texSubscripts('j=2'), 'j=2')
})

test('neuron labels named by output symbol give the index used in weight subscripts', () => {
  // 按输出符号标注的神经元：取其中的编号。
  assert.equal(unitIndexOf('a_j'), 'j')
  assert.equal(unitIndexOf('a_{h1}'), 'h1')
  assert.equal(unitIndexOf('a_{h2}'), 'h2')
  assert.equal(unitIndexOf('a_{j1}'), 'j1')
  assert.equal(unitIndexOf('a_{j10}'), 'j10')
  // 三层网络：编号写成"层字母 = 序号"，等号保留。
  assert.equal(unitIndexOf('a_{i=1}'), 'i=1')
  assert.equal(unitIndexOf('a_{i=2}'), 'i=2')
  assert.equal(unitIndexOf('a_{j=1}'), 'j=1')
  assert.equal(unitIndexOf('a_{j=32}'), 'j=32')
  assert.equal(unitIndexOf('a_{k=10}'), 'k=10')
  assert.equal(unitIndexOf('a_k'), 'k')
  // 直接写编号的标签原样返回。
  assert.equal(unitIndexOf('j'), 'j')
  assert.equal(unitIndexOf('h₁'), 'h1')
  assert.equal(unitIndexOf('j₁'), 'j1')
})
