import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 应用由 Vite 解析无扩展名 import；仅在此测试进程里为 model.ts 补 TS 扩展名。
const modelURL = new URL('./model.ts', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === modelURL && specifier === '../../../engine/models') {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})
const { DEFAULT_SAMPLE, INITIAL, LINE, LINES, LR, SAMPLES, describe, lossAfter, stepSnapshot } = await import('./model.ts')
const { BACKPROP_CODE } = await import('./code.ts')
const { backward, dSigmoid, forward, loss, sigmoid, update } = await import('../../../engine/models.ts')
hooks.deregister()

const close = (a, b, eps = 1e-12) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps)
const clone = (p) => ({ sizes: p.sizes, W: p.W.map((w) => w.slice()), b: p.b.map((b) => b.slice()) })
const lossOf = (p, s) => loss(forward(p, s.x, sigmoid).a[1], s.t)
const meanLoss = (p) => SAMPLES.reduce((sum, s) => sum + lossOf(p, s), 0) / SAMPLES.length
/** 四个样本、两个输出里离 0.5 最近的分类余量。 */
const margin = (p) => Math.min(...SAMPLES.flatMap((s) => Array.from(forward(p, s.x, sigmoid).a[1], (v) => Math.abs(v - 0.5))))
const judged = (p, s) => {
  const a = forward(p, s.x, sigmoid).a[1]
  return [0, 1].every((k) => (a[k] >= 0.5) === (s.t[k] >= 0.5))
}
const allJudged = (p) => SAMPLES.every((s) => judged(p, s))

/** 代码面板里的 Python 写法（逐样本更新），逐行改写成普通数组运算（输入维在前的 W[i][j]）。 */
function codePanel(p, s) {
  const a_i = s.x
  const in_j = [0, 1].map((j) => a_i[0] * p.W[0][j * 2] + a_i[1] * p.W[0][j * 2 + 1] + p.b[0][j])
  const a_j = in_j.map(sigmoid)
  const in_k = [0, 1].map((k) => a_j[0] * p.W[1][k * 2] + a_j[1] * p.W[1][k * 2 + 1] + p.b[1][k])
  const a_k = in_k.map(sigmoid)
  const E = 0.5 * ((s.t[0] - a_k[0]) ** 2 + (s.t[1] - a_k[1]) ** 2)
  const d_k = [0, 1].map((k) => (s.t[k] - a_k[k]) * a_k[k] * (1 - a_k[k]))
  // back = d_k @ W_k.T；W_k 按行存：W_k[k][j] 就是从隐藏 j 到输出 k 的权重。
  const back = [0, 1].map((j) => p.W[1][j] * d_k[0] + p.W[1][2 + j] * d_k[1])
  const d_j = [0, 1].map((j) => back[j] * a_j[j] * (1 - a_j[j]))
  const dW_j = [0, 1].map((j) => [0, 1].map((i) => a_i[i] * d_j[j]))
  const dW_k = [0, 1].map((k) => [0, 1].map((j) => a_j[j] * d_k[k]))
  return {
    in_j, a_j, in_k, a_k, E, err: [s.t[0] - a_k[0], s.t[1] - a_k[1]], d_k, d_j,
    W_j: [0, 1].map((j) => [0, 1].map((i) => p.W[0][j * 2 + i] + LR * dW_j[j][i])),
    biasH: [0, 1].map((j) => p.b[0][j] + LR * d_j[j]),
    W_k: [0, 1].map((k) => [0, 1].map((j) => p.W[1][k * 2 + j] + LR * dW_k[k][j])),
    biasO: [0, 1].map((k) => p.b[1][k] + LR * d_k[k]),
  }
}

test('代码面板是单样本版本：行数与演示的 lines() 一致，没有 batch、循环、累加或平均', () => {
  // 代码面板的源码现在是 code.ts 里的字符串（官方 Code Block 运行时高亮），不再是 content.md 的代码围栏。
  const lines = BACKPROP_CODE.replace(/\n$/, '').split('\n')
  assert.equal(lines.length, LINES)
  assert.equal(LINES, 12)
  assert.ok(lines[0].startsWith('def train_step('))
  assert.ok(lines[0].includes('a_i, t, lr'))
  assert.ok(lines[0].includes('W_0j') && lines[0].includes('W_0k'))
  assert.ok(BACKPROP_CODE.includes('dW_0j = d_j') && BACKPROP_CODE.includes('dW_0k = d_k'))
  assert.ok(!/batch|for|len\(|\/ n/.test(BACKPROP_CODE), '代码里不应出现 batch、for、len( 或 / n')
  assert.ok(!/dW_[jk]\s*\+=/.test(BACKPROP_CODE), '修正量直接赋值，不做累加')
  assert.equal(LINE.input, 0)
  assert.equal(LINE.update, LINES - 1)
  assert.ok(lines[LINE.loss].includes('E ='), '损失在 LINE.loss 这一行')
  assert.ok(lines[LINE.update].includes('W_k += lr * dW_k'), '最后一行更新全部参数')
})

test('代码面板的公式与 engine/models.ts 逐步一致（只按当前样本）', () => {
  for (const shown of SAMPLES) {
    const snap = stepSnapshot(INITIAL, shown)
    const c = codePanel(INITIAL, shown)
    assert.ok(close(Array.from(snap.in[0]), c.in_j), `in_j ${shown.x}`)
    assert.ok(close(Array.from(snap.a[0]), c.a_j), `a_j ${shown.x}`)
    assert.ok(close(Array.from(snap.in[1]), c.in_k), `in_k ${shown.x}`)
    assert.ok(close(Array.from(snap.a[1]), c.a_k), `a_k ${shown.x}`)
    assert.ok(close(Array.from(snap.delta[1]), c.d_k), `Δ 输出层 ${shown.x}`)
    assert.ok(close(Array.from(snap.delta[0]), c.d_j), `Δ 隐藏层 ${shown.x}`)
    assert.ok(close(snap.err, c.err), `误差 ${shown.x}`)
    assert.ok(Math.abs(snap.loss - c.E) <= 1e-12, `损失 E ${shown.x}`)
    assert.ok(close(Array.from(snap.W[0]), c.W_j.flat()), `W_j ${shown.x}`)
    assert.ok(close(Array.from(snap.W[1]), c.W_k.flat()), `W_k ${shown.x}`)
    assert.ok(close(Array.from(snap.b[0]), c.biasH), `隐藏层偏置 ${shown.x}`)
    assert.ok(close(Array.from(snap.b[1]), c.biasO), `输出层偏置 ${shown.x}`)
    // 卡片读到的量同样是当前样本的
    const d = describe(INITIAL, shown)
    assert.ok(close(d.err, c.err), `describe 误差 ${shown.x}`)
    assert.ok(close(d.delta[1], c.d_k), `describe Δ 输出层 ${shown.x}`)
    assert.ok(close(d.delta[0], c.d_j), `describe Δ 隐藏层 ${shown.x}`)
    assert.ok(Math.abs(d.loss - c.E) <= 1e-12, `describe 损失 ${shown.x}`)
  }
})

test('单步只按当前样本更新：换样本就换梯度，与整批平均不同', () => {
  const a = SAMPLES[0]
  const b = SAMPLES[1]
  const snapA = stepSnapshot(INITIAL, a)
  const snapB = stepSnapshot(INITIAL, b)
  // 换一个样本，修正误差、误差和更新量都不同。
  assert.ok(!close(Array.from(snapA.delta[1]), Array.from(snapB.delta[1])))
  assert.ok(!close(snapA.err, snapB.err))
  assert.ok(!close(Array.from(snapA.W[0]), Array.from(snapB.W[0])))
  assert.ok(!close(Array.from(snapA.W[1]), Array.from(snapB.W[1])))
  // 快照里的新权重 = 初始权重 + LR × 只用样本 a 算出的负梯度。
  const gA = backward(INITIAL, forward(INITIAL, a.x, sigmoid), a.t, dSigmoid)
  const pA = clone(INITIAL)
  update(pA, gA, LR)
  assert.ok(close(Array.from(snapA.W[0]), Array.from(pA.W[0])))
  assert.ok(close(Array.from(snapA.W[1]), Array.from(pA.W[1])))
  assert.ok(close(Array.from(snapA.b[0]), Array.from(pA.b[0])))
  assert.ok(close(Array.from(snapA.b[1]), Array.from(pA.b[1])))
  // 整批平均的负梯度走一步是另一组权重：当前实现不能是整批平均。
  const dW = INITIAL.W.map((w) => w.map(() => 0))
  const db = INITIAL.b.map((bb) => bb.map(() => 0))
  for (const s of SAMPLES) {
    const g = backward(INITIAL, forward(INITIAL, s.x, sigmoid), s.t, dSigmoid)
    for (let l = 0; l < dW.length; l++) {
      for (let i = 0; i < dW[l].length; i++) dW[l][i] += g.dW[l][i] / SAMPLES.length
      for (let i = 0; i < db[l].length; i++) db[l][i] += g.db[l][i] / SAMPLES.length
    }
  }
  const pBatch = clone(INITIAL)
  update(pBatch, { dW, db, delta: [] }, LR)
  assert.ok(!close(Array.from(snapA.W[0]), Array.from(pBatch.W[0])), '不是整批平均后的权重')
  assert.ok(!close(Array.from(snapA.W[1]), Array.from(pBatch.W[1])), '不是整批平均后的权重')
  // 误差和损失只由样本 a 决定。
  assert.ok(close(snapA.err, [a.t[0] - forward(INITIAL, a.x, sigmoid).a[1][0], a.t[1] - forward(INITIAL, a.x, sigmoid).a[1][1]]))
  assert.ok(Math.abs(snapA.loss - lossOf(INITIAL, a)) <= 1e-12)
  assert.ok(Math.abs(lossAfter(snapA, a) - lossOf(pA, a)) <= 1e-12, '更新后的损失只看样本 a')
  assert.ok(!close([lossAfter(snapA, a)], [meanLoss(pA)]), '不是四样本平均损失')
})

test('逐样本循环几十步后四个样本全部判对，单步只降低当前样本的损失', () => {
  const initialMean = meanLoss(INITIAL)
  // 单步：当前样本的损失下降，各神经元的修正误差非零。
  for (const s of SAMPLES) {
    const snap = stepSnapshot(INITIAL, s)
    assert.ok(lossAfter(snap, s) < snap.loss, `当前样本损失下降 ${s.x}：${snap.loss} → ${lossAfter(snap, s)}`)
    assert.ok([...snap.delta[0], ...snap.delta[1]].every((v) => Number.isFinite(v) && Math.abs(v) > 1e-6), `修正误差非零 ${s.x}`)
  }
  // 自动训练：从任意样本开始、按 1→2→3→4 循环逐样本更新 90 步，四行全部判对，平均损失显著下降。
  for (const start of [0, 1, 2, 3]) {
    const p = clone(INITIAL)
    for (let t = 0; t < 90; t++) {
      const s = SAMPLES[(start + t) % SAMPLES.length]
      update(p, backward(p, forward(p, s.x, sigmoid), s.t, dSigmoid), LR)
    }
    assert.ok(allJudged(p), `从样本 ${start + 1} 开始 90 步后四样本全部判对`)
    assert.ok(margin(p) > 0.15, `从样本 ${start + 1} 开始的分类余量 ${margin(p)}`)
    assert.ok(meanLoss(p) < 0.05, `从样本 ${start + 1} 开始 90 步后的平均损失 ${meanLoss(p)}`)
    assert.ok(meanLoss(p) < initialMean, '平均损失比初始低')
  }
  // 默认样本（样本 1）初始与目标不符；初始四行里两行不符。
  assert.ok(!judged(INITIAL, SAMPLES[DEFAULT_SAMPLE]), '默认样本初始与目标不符')
})

test('初始权重都在旋钮的取值范围内，初始有与目标不符的样本', () => {
  for (const w of [...INITIAL.W, ...INITIAL.b]) for (const v of w) assert.ok(Math.abs(v) <= 2, v)
  const verdicts = SAMPLES.map((s) => judged(INITIAL, s))
  assert.ok(verdicts.some((v) => !v), '初始至少一行与目标不符')
  assert.equal(verdicts[DEFAULT_SAMPLE], false, '默认样本初始与目标不符')
})
