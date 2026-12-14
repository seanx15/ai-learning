import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { sigmoid } from '../../../engine/models.ts'

// 应用由 Vite 解析无扩展名 import；仅在此测试进程里给本目录的 .ts 补扩展名。
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const bare = specifier.startsWith('.') && !/\.[a-z]+$/.test(specifier)
    if (bare && context.parentURL?.endsWith('.ts')) return nextResolve(`${specifier}.ts`, context)
    return nextResolve(specifier, context)
  },
})
const {
  BIAS,
  LR_DEFAULT,
  LR_MAX,
  LR_MIN,
  SAMPLES,
  START,
  TOTAL_STEPS,
  descend,
  directionAt,
  evaluate,
  lossAt,
  lrFromSlider,
  paramsAt,
  planStep,
  roundLr,
  sliderFromLr,
  trace,
} = await import('./trajectory.ts')
hooks.deregister()

const near = (a, b, eps) => Math.abs(a - b) <= eps
/** 直接按定义算平方误差，不经过引擎；偏置固定为 BIAS。 */
const direct = (w1, w2) => SAMPLES.reduce((s, [x1, x2, t]) => s + 0.5 * (t - sigmoid(w1 * x1 + w2 * x2 + BIAS)) ** 2, 0)

test('the four samples are the AND truth table', () => {
  assert.deepEqual(SAMPLES.map((s) => [...s]), [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 1]])
  assert.deepEqual([...START], [4.5, 3])
  assert.equal(BIAS, -1.5)
})

test('loss and correction amount match the definition and the numerical negative gradient', () => {
  for (const [w1, w2] of [[4.5, 3], [0, 0], [-3, 4], [1, 1], [2.5, -1.5]]) {
    const { E, dW, db } = evaluate(paramsAt(w1, w2))
    assert.ok(near(E, direct(w1, w2), 1e-12))
    const eps = 1e-6
    const d1 = (direct(w1 + eps, w2) - direct(w1 - eps, w2)) / (2 * eps)
    const d2 = (direct(w1, w2 + eps) - direct(w1, w2 - eps)) / (2 * eps)
    // dW 是修正量：Δw_i = −∂E/∂w_i（i=1,2）
    assert.ok(near(dW[0], -d1, 1e-8), `Δw1 at ${w1},${w2}`)
    assert.ok(near(dW[1], -d2, 1e-8), `Δw2 at ${w1},${w2}`)
    assert.deepEqual(directionAt(w1, w2), [dW[0], dW[1]])
    assert.ok(near(lossAt(w1, w2), E, 1e-12))
    assert.equal(db.length, 1)
    assert.ok(Number.isFinite(db[0]))
  }
  assert.ok(near(lossAt(4.5, 3), 0.8046, 1e-4))
})

test('one step moves along the correction amount and leaves the bias fixed', () => {
  const p = paramsAt(...START)
  const before = evaluate(p)
  descend(p, 2)
  assert.equal(p.b[0][0], BIAS)
  assert.ok(near(p.W[0][0], START[0] + 2 * before.dW[0], 1e-12))
  assert.ok(near(p.W[0][1], START[1] + 2 * before.dW[1], 1e-12))
  assert.ok(near(evaluate(p).E, lossAt(p.W[0][0], p.W[0][1]), 1e-12))
})

test('the animated step plan lands exactly where the committed step does', () => {
  for (const lr of [0.05, 2, 12, 30]) {
    const p = paramsAt(...START)
    const plan = planStep(p, lr)
    assert.deepEqual(plan.from, [...START])
    assert.deepEqual(plan.dir, directionAt(...START))
    assert.equal(plan.E, lossAt(...START))
    // 预演不改动参数
    assert.deepEqual([p.W[0][0], p.W[0][1]], [...START])
    descend(p, lr)
    assert.deepEqual([p.W[0][0], p.W[0][1]], plan.to)
    assert.equal(evaluate(p).E, plan.E1)
  }
})

test('a moderate learning rate walks down to the valley floor', () => {
  const path = trace(START, LR_DEFAULT, TOTAL_STEPS)
  assert.equal(path.length, TOTAL_STEPS + 1)
  for (let i = 1; i < path.length; i++) assert.ok(path[i].E <= path[i - 1].E + 1e-12, `step ${i} rose`)
  const last = path.at(-1)
  assert.ok(near(last.E, 0.2304, 1e-3), `E=${last.E}`)
  assert.ok(near(last.w1, 1, 0.05) && near(last.w2, 1, 0.05), `w=${last.w1},${last.w2}`)
  assert.ok(near(path[0].E, direct(...START), 1e-12))
  // 轨迹始终在等高线图的范围里
  for (const p of path) assert.ok(p.w1 > -4 && p.w1 < 8 && p.w2 > -4 && p.w2 < 8)
  for (const [x1, x2, t] of SAMPLES) assert.equal(sigmoid(last.w1 * x1 + last.w2 * x2 + BIAS) >= 0.5, t === 1)
})

test('a tiny learning rate is slow: the loss falls, but is still far from the floor', () => {
  const path = trace(START, LR_MIN, TOTAL_STEPS)
  assert.ok(path.at(-1).E < path[0].E)
  assert.ok(path.at(-1).E > 0.7, `E=${path.at(-1).E}`)
  // 同样的步数，步子小的一路都落在步子大的一路后面
  const fast = trace(START, LR_DEFAULT, TOTAL_STEPS)
  for (let i = 1; i < path.length; i++) assert.ok(path[i].E > fast[i].E)
})

test('a large learning rate overshoots and oscillates across the valley', () => {
  const path = trace(START, 12, TOTAL_STEPS)
  const floor = Math.min(...path.map((p) => p.E))
  assert.ok(path.some((p, i) => i > 1 && p.E > path[i - 1].E + 1e-3), 'the loss never rose')
  const a = path.at(-1)
  const b = path.at(-2)
  const c = path.at(-3)
  assert.ok(Math.hypot(a.w1 - b.w1, a.w2 - b.w2) > 0.5, 'the last two points are close')
  assert.ok(Math.hypot(a.w1 - c.w1, a.w2 - c.w2) < 1e-6, 'the cycle is not a two-point alternation')
  assert.ok(a.E > floor + 0.02)
  assert.ok(a.E < 2)
})

test('an excessive learning rate leaves the valley and ends on a plateau', () => {
  const path = trace(START, LR_MAX, TOTAL_STEPS)
  const last = path.at(-1)
  assert.ok(last.E > 0.45, `E=${last.E}`)
  assert.ok(Math.max(Math.abs(last.w1), Math.abs(last.w2)) > 1.2)
  // 损失有界：sigmoid 饱和后误差不超过 2
  for (const p of path) assert.ok(p.E >= 0 && p.E <= 2)
})

test('the slider maps positions to learning rates on a log scale', () => {
  assert.equal(sliderFromLr(LR_MIN), 0)
  assert.equal(sliderFromLr(LR_MAX), 100)
  for (const lr of [0.05, 0.3, 1, 2, 8.7, 20, 30]) {
    assert.ok(near(lrFromSlider(sliderFromLr(lr)), lr, 1e-9))
    assert.ok(near(sliderFromLr(lrFromSlider(sliderFromLr(lr))), sliderFromLr(lr), 1e-9))
  }
  // 相邻刻度是等比而不是等差
  assert.ok(near(lrFromSlider(50) / lrFromSlider(40), lrFromSlider(60) / lrFromSlider(50), 1e-9))
  assert.deepEqual([roundLr(0.0501), roundLr(2.04), roundLr(29.6), roundLr(1e9)], [0.05, 2, 30, 30])
  // 范围跨过稳定上界：η ≈ 8.7 以上开始震荡
  assert.ok(LR_MIN < 1 && LR_MAX > 2 / 0.231)
})
