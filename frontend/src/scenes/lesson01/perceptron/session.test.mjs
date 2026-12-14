import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 应用由 Vite 解析无扩展名 import；仅在此测试进程里给 .ts 补扩展名。
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const bare = specifier.startsWith('.') && !/\.[a-z]+$/.test(specifier)
    if (bare && context.parentURL?.endsWith('.ts')) return nextResolve(`${specifier}.ts`, context)
    return nextResolve(specifier, context)
  },
})
const { Anim } = await import('../../../engine/anim.ts')
const { MAX_STEPS } = await import('./rule.ts')
const { createSession, initialView } = await import('./session.ts')
hooks.deregister()

// Anim 用 requestAnimationFrame 驱动；Node 里用 setTimeout 顶替，动画段都是零时长。
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 0)
globalThis.cancelAnimationFrame = (id) => clearTimeout(id)

const INITIAL = { W: [0.5, 1], b: [-0.75] }
const waitFor = async (predicate) => {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('等待超时')
}

/** 假画布：只保留会话用到的语义（权重、输入、神经元的显示值），动画段全部即时完成。 */
class FakeNet {
  constructor() {
    this.anim = new Anim()
    this.anim.onFrame = () => {}
    this.W = [new Float64Array(2)]
    this.b = [new Float64Array(1)]
    this.inputs = [0, 0]
    this.units = [{ in: 0, a: 0, known: false }]
  }

  setWeights(W, b) {
    this.W = W.map((w) => Float64Array.from(w))
    this.b = b.map((v) => Float64Array.from(v))
  }

  setInputs(x) {
    this.inputs = Array.from(x)
  }

  showPending() {
    this.units = this.units.map((unit) => ({ ...unit, known: false }))
  }

  showLive(snap) {
    this.inputs = Array.from(snap.x)
    this.units = this.units.map((_, j) => ({ in: snap.in[0][j], a: snap.a[0][j], known: true }))
  }

  readWeights() {
    return { W: this.W.map((w) => Float64Array.from(w)), b: this.b.map((v) => Float64Array.from(v)) }
  }

  snapshot() {
    return { inputs: this.inputs.slice(), W: Array.from(this.W[0]), b: Array.from(this.b[0]), units: this.units.map((unit) => ({ ...unit })) }
  }

  restore(frame) {
    this.inputs = frame.inputs.slice()
    this.W = [Float64Array.from(frame.W)]
    this.b = [Float64Array.from(frame.b)]
    this.units = frame.units.map((unit) => ({ ...unit }))
  }

  phasesInput(snap) {
    return [{ dur: 0, begin: () => { this.inputs = Array.from(snap.x) } }]
  }

  phasesSum(l, snap) {
    return [{ dur: 0, end: () => { this.units = this.units.map((unit, j) => ({ ...unit, in: snap.in[l][j] })) } }]
  }

  phasesAct(l, snap) {
    return [{ dur: 0, end: () => { this.units = this.units.map((unit, j) => ({ ...unit, a: snap.a[l][j], known: true })) } }]
  }

  phasesGrad() {
    return [{ dur: 0 }]
  }

  phasesUpdate(snap) {
    return [{ dur: 0, end: () => { this.W = snap.W.map((w) => Float64Array.from(w)); this.b = snap.b.map((v) => Float64Array.from(v)) } }]
  }
}

function fixture() {
  const net = new FakeNet()
  const log = { views: [], notes: [], presets: [], playback: [] }
  const session = createSession(net, {
    onView: (view) => log.views.push(view),
    onNote: (note) => log.notes.push(note),
    onPreset: (name) => log.presets.push(name),
    onPlayback: (state) => log.playback.push(state),
  })
  const last = (list) => list[list.length - 1]
  return {
    net,
    session,
    log,
    view: () => last(log.views),
    note: () => last(log.notes),
    weights: () => ({ W: Array.from(net.W[0]), b: Array.from(net.b[0]) }),
    wrong: () => last(log.views).rows.filter((row) => row.mismatch).length,
  }
}

test('初始画面：预设是与，初始权重，尚未执行', () => {
  const f = fixture()
  assert.deepEqual(f.session.state(), { status: 'ready', line: -1, committedLine: -1, total: 6 })
  assert.equal(f.session.line(), -1)
  assert.equal(f.session.lines(), 6)
  assert.deepEqual(f.session.progress(), { cursor: 0, steps: 0, mode: 'train' })
  assert.deepEqual(f.weights(), INITIAL)
  assert.equal(f.wrong(), 1)
  assert.deepEqual(f.note(), { kind: 'idle', wrong: 1 })
  // 画布直接显示初始权重下第一个样本的前向结果。
  assert.deepEqual(f.net.inputs, [0, 0])
  assert.deepEqual(f.net.units.map((unit) => unit.known), [true])
  assert.deepEqual(initialView(), f.view())
})

test('与：自动执行到结束后四行全部相符', async () => {
  const f = fixture()
  f.session.loadPreset('AND')
  assert.deepEqual(f.log.presets, ['AND'])
  await f.session.controller.auto()
  assert.equal(f.session.state().status, 'complete')
  assert.equal(f.session.state().line, 5)
  assert.equal(f.session.state().total, 6)
  assert.equal(f.session.progress().steps, 6)
  assert.equal(f.wrong(), 0)
  assert.deepEqual(f.weights(), { W: [1, 0.5], b: [-1.25] })
  assert.deepEqual(f.note(), { kind: 'done', steps: 6, wrong: 0 })
  assert.equal(await f.session.controller.next(), false)
  assert.equal(f.log.playback.at(-1).status, 'complete')
})

test('异或：到步数上限仍有与目标不符的行，再播一轮也一样', async () => {
  const f = fixture()
  f.session.loadPreset('XOR')
  assert.equal(f.session.lines(), MAX_STEPS)
  assert.equal(f.wrong(), 2)
  await f.session.controller.auto()
  assert.equal(f.session.state().status, 'complete')
  assert.equal(f.session.progress().steps, MAX_STEPS)
  assert.equal(f.wrong(), 2)
  assert.deepEqual(f.note(), { kind: 'done', steps: MAX_STEPS, wrong: 2 })
  // 再播一轮：从初始权重重新开始，仍有不符合的行。
  f.session.reset()
  f.session.controller.reset()
  await f.session.controller.auto()
  assert.equal(f.session.progress().steps, MAX_STEPS)
  assert.equal(f.wrong(), 2)
})

test('单步与回退：每行处理一个样本，回退恢复权重和进度', async () => {
  const f = fixture()
  f.session.reset()
  assert.equal(await f.session.controller.next(), true)
  assert.equal(f.session.line(), 0)
  assert.equal(f.session.progress().steps, 1)
  const afterFirst = f.weights()
  // 第一个样本 (0, 0) 的输出与目标相符，权重不变。
  assert.deepEqual(afterFirst, INITIAL)
  assert.equal(await f.session.controller.next(), true)
  assert.equal(f.session.progress().steps, 2)
  assert.notDeepEqual(f.weights(), afterFirst)
  assert.equal(f.session.controller.prev(), true)
  assert.equal(f.session.line(), 0)
  assert.deepEqual(f.weights(), afterFirst)
  assert.equal(f.session.progress().steps, 1)
  assert.equal(f.session.controller.prev(), true)
  assert.equal(f.session.line(), -1)
  assert.equal(f.session.progress().steps, 0)
  assert.deepEqual(f.weights(), INITIAL)
  assert.equal(f.session.controller.prev(), false)
})

test('暂停后继续：auto 播到一半 stop，再 auto 从暂停处继续到结束', async () => {
  const f = fixture()
  f.session.reset()
  const running = f.session.controller.auto()
  assert.equal(f.session.state().status, 'playing')
  f.session.controller.pause()
  assert.equal(f.session.state().status, 'paused')
  await f.session.controller.auto()
  await running
  assert.equal(f.session.state().status, 'complete')
  assert.equal(f.session.progress().steps, 6)
  assert.equal(f.wrong(), 0)
})

test('点击输入开关：只播一遍前向，权重和训练进度不变', async () => {
  const f = fixture()
  f.session.reset()
  await f.session.controller.next()
  const before = f.weights()
  const progress = f.session.progress()
  f.session.setInput(0, 1)
  assert.equal(f.session.lines(), 1)
  await waitFor(() => f.session.state().status === 'complete')
  assert.equal(f.session.line(), 0)
  assert.deepEqual(f.weights(), before)
  assert.equal(f.session.progress().cursor, progress.cursor)
  assert.equal(f.session.progress().steps, progress.steps)
  assert.deepEqual(f.net.inputs, [1, 0])
  assert.deepEqual(f.net.units.map((unit) => unit.known), [true])
  assert.deepEqual(f.view().current, [1, 0])
  // 输入 (1, 0)：加权和 0.5 − 0.75 = −0.25，输出 0，与「与」的目标相符。
  assert.deepEqual(f.note(), { kind: 'probe', x: [1, 0], target: 0, out: 0, wrong: false })
  // 查看只播一遍：之后再单步不会接着训练。
  assert.equal(await f.session.controller.next(), false)
})

test('拖动旋钮：权重随手改，训练从第一个样本重新算起', async () => {
  const f = fixture()
  f.session.reset()
  await f.session.controller.next()
  await f.session.controller.next()
  assert.equal(f.session.progress().steps, 2)
  f.net.setWeights([Float64Array.from([1, 1])], [Float64Array.from([-1.5])])
  f.session.weightsChanged()
  assert.deepEqual(f.session.progress(), { cursor: 0, steps: 0, mode: 'train' })
  assert.equal(f.wrong(), 0)
  // 已经全部相符：计划只剩一行，处理完不再调整。
  assert.equal(f.session.lines(), 1)
  await f.session.controller.auto()
  assert.equal(f.session.state().status, 'complete')
  assert.deepEqual(f.weights(), { W: [1, 1], b: [-1.5] })
})

test('每一行的说明：先报样本与目标，再报输出是否相符', async () => {
  const f = fixture()
  f.session.reset()
  await f.session.controller.next()
  assert.deepEqual(f.log.notes.at(-1), { kind: 'verdict', step: 1, x: [0, 0], out: 0, wrong: false })
  await f.session.controller.next()
  assert.deepEqual(f.log.notes.at(-1), { kind: 'verdict', step: 2, x: [0, 1], out: 1, wrong: true })
  assert.ok(f.log.notes.some((note) => note.kind === 'sample' && note.step === 2 && note.target === 0))
})
