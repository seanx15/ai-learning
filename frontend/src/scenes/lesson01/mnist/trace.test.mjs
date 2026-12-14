import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 应用由 Vite 解析无扩展名 import；仅在此测试进程里为 trace.ts 补 TS 扩展名。
const traceURL = new URL('./trace.ts', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === traceURL && specifier === '../../../engine/models') {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})
const { decodeBase64, decodeGray, decodeParams, decodePixels, dequantize, evaluate, movingAverage } = await import('./trace.ts')
const { forward, loss, sigmoid } = await import('../../../engine/models.ts')
hooks.deregister()

const trace = JSON.parse(readFileSync(new URL('./trace.json', import.meta.url), 'utf8'))
const sizes = trace.model.sizes
const [nIn, nHidden, nOut] = sizes
const last = trace.steps.at(-1)
const first = trace.steps[0]
const close = (a, b, eps = 1e-12) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps)
const MILESTONES = [1, 400, 2000, 8000, 20_000, 40_000, 60_000, 120_000, 180_000, 240_000, 300_000, 360_000]

test('轨迹的结构与 100 张完整快照', () => {
  assert.equal(trace.schema, 2)
  assert.deepEqual(Object.keys(trace).sort(), ['dataset', 'model', 'samples', 'schema', 'steps'])
  assert.deepEqual(sizes, [784, 32, 10])
  assert.equal(trace.model.activation, 'sigmoid')
  assert.equal(trace.steps.length, 100)
  assert.equal(trace.samples.length, 10)
  assert.deepEqual(trace.samples.map((s) => s.label), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  // 每一条都是完整快照：没有逐行的 line / code / lineVars / checkpoints 概念。
  for (const field of ['code', 'lineVars', 'checkpoints']) assert.equal(field in trace, false)
  trace.steps.forEach((s, i) => {
    assert.deepEqual(Object.keys(s).sort(), ['W', 'acc', 'b', 'epoch', 'loss', 'sample', 'scale', 'step'], `第 ${i} 条`)
    assert.equal('line' in s, false)
    assert.ok(s.acc >= 0 && s.acc <= 1 && s.loss >= 0)
    assert.equal(s.scale.length, 2)
  })
  assert.equal(trace.steps[0].step, 1)
  assert.equal(trace.steps.at(-1).step, 360_000)
  for (let i = 1; i < trace.steps.length; i++) assert.ok(trace.steps[i].step > trace.steps[i - 1].step, `第 ${i} 张快照的训练步未递增`)
  for (const step of MILESTONES) assert.ok(trace.steps.some((s) => s.step === step), `缺少原里程碑快照 ${step}`)
  assert.equal(trace.steps.findIndex((s) => s.step === 60_000), 19)
  // 这一步的损失/准确率口径与旧录制一致：首张 1.279332 / 0.0000，末张 0.000357 / 0.9441。
  assert.equal(trace.steps[0].loss, 1.279332)
  assert.equal(trace.steps[0].acc, 0)
  assert.equal(trace.steps.at(-1).loss, 0.000357)
  assert.equal(trace.steps.at(-1).acc, 0.9441)
})

test('base64 解码与反量化的尺寸正确', () => {
  const step = trace.steps.at(-1)
  const p = decodeParams(step, sizes)
  assert.deepEqual(p.sizes, sizes)
  assert.equal(p.W.length, 2)
  assert.equal(p.b.length, 2)
  assert.equal(p.W[0].length, nHidden * nIn)
  assert.equal(p.W[1].length, nOut * nHidden)
  assert.equal(p.b[0].length, nHidden)
  assert.equal(p.b[1].length, nOut)
  // 反量化后的值落在 int8 × scale 的范围内，且不是全零。
  for (let l = 0; l < 2; l++) {
    const scale = step.scale[l]
    assert.ok(scale > 0)
    const bound = 127 * scale
    assert.ok(p.W[l].every((v) => Math.abs(v) <= bound + 1e-12))
    assert.ok(p.b[l].every((v) => Math.abs(v) <= bound + 1e-12))
    assert.ok(p.W[l].some((v) => v !== 0))
  }
  // int8 的最高位是符号位：解码结果里两种符号都有。
  const q = new Int8Array(decodeBase64(step.W[0]).buffer)
  assert.ok(q.some((v) => v > 0) && q.some((v) => v < 0))
  assert.equal(decodeBase64(step.b[0]).length, nHidden)
})

test('测试图是 784 个灰度值，归一化后落在 0–1', () => {
  for (const s of trace.samples) {
    const gray = decodeGray(s)
    assert.equal(gray.length, 784)
    assert.ok(gray.every((v) => v >= 0 && v <= 255))
    assert.ok(gray.some((v) => v > 0))
    const x = decodePixels(s)
    assert.ok(close(Array.from(x), Array.from(gray, (v) => v / 255)))
  }
})

test('缺字段或尺寸不符的快照会报错，而不是悄悄给出空权重', () => {
  assert.throws(() => decodeParams({ epoch: 1, step: 1, loss: 0, acc: 0, sample: 0 }, sizes), /没有权重快照/)
  assert.throws(() => decodeParams({ ...last, W: [last.W[1], last.W[1]] }, sizes), /第 0 层权重应有 25088 个数/)
  assert.throws(() => decodeParams({ ...last, b: [last.b[1], last.b[1]] }, sizes), /第 0 层偏置应有 32 个数/)
})

test('用最后一张快照的权重对 10 张测试样本做前向：9 张正确，数字 5 被认成 6', () => {
  const p = decodeParams(last, sizes)
  const wrong = []
  for (const s of trace.samples) {
    const x = decodePixels(s)
    const r = evaluate(p, x, s.label)
    if (r.predict !== s.label) wrong.push(`${s.label}→${r.predict}`)
    assert.equal(r.hidden.length, nHidden)
    assert.equal(r.out.length, nOut)
    // sigmoid 的输出落在 0–1；训练后期加权和很大，会饱和到端点。
    assert.ok(r.hidden.every((v) => v >= 0 && v <= 1))
    assert.ok(r.out.every((v) => v >= 0 && v <= 1))
    // 认对的样本平方误差小；认错的那张（输出很自信地错）平方误差接近 1。
    if (r.predict === s.label) assert.ok(r.loss < 0.5, `数字 ${s.label} 的平方误差 ${r.loss}`)
    else assert.ok(r.loss > 0.5, `数字 ${s.label} 的平方误差 ${r.loss}`)
    // 与 models.ts 直接算出来的一致。
    const cache = forward(p, x, sigmoid)
    assert.ok(close(Array.from(r.hidden), Array.from(cache.a[0])))
    assert.ok(close(Array.from(r.out), Array.from(cache.a[1])))
    const t = new Float64Array(nOut)
    t[s.label] = 1
    assert.ok(Math.abs(r.loss - loss(cache.a[1], t)) <= 1e-12)
  }
  // 测试集准确率 0.9518，这 10 张里错 1 张属于正常；解码或前向写错时会错 8 张以上。
  assert.deepEqual(wrong, ['5→6'])
  // 认错的那张，目标的输出明显低于预测的输出。
  const five = trace.samples[5]
  const r5 = evaluate(p, decodePixels(five), 5)
  assert.ok(r5.out[6] > 0.9 && r5.out[5] < 0.2, `${r5.out[6]} / ${r5.out[5]}`)
})

test('第 60000 步的快照：10 张测试样本全部预测正确', () => {
  const i = trace.steps.findIndex((s) => s.step === 60_000)
  assert.equal(i, 19)
  const p = decodeParams(trace.steps[i], sizes)
  for (const s of trace.samples) {
    const r = evaluate(p, decodePixels(s), s.label)
    assert.equal(r.predict, s.label, `数字 ${s.label} 被认成 ${r.predict}`)
    assert.ok(r.loss < 0.5, `数字 ${s.label} 的平方误差 ${r.loss}`)
  }
})

test('第一张快照（训练 1 步之后）10 张测试图全判成同一个数字', () => {
  const p = decodeParams(first, sizes)
  const preds = trace.samples.map((s) => evaluate(p, decodePixels(s), s.label).predict)
  assert.equal(new Set(preds).size, 1, `预测：${preds.join('')}`)
  assert.equal(preds[0], 3)
  // 训练前的损失接近 1.25：十个输出都在 0.5 附近，只有一个目标为 1。
  const r = evaluate(p, decodePixels(trace.samples[0]), trace.samples[0].label)
  assert.ok(r.loss > 0.5 && r.loss < 2, `初始损失 ${r.loss}`)
})

test('滑动平均：居中窗口，两端收窄', () => {
  const values = [1, 2, 3, 4, 5]
  assert.deepEqual(Array.from(movingAverage(values, 3)), [1.5, 2, 3, 4, 4.5])
  assert.deepEqual(Array.from(movingAverage(values, 5)), [2, 2.5, 3, 3.5, 4])
  assert.deepEqual(Array.from(movingAverage(values, 1)), [1, 2, 3, 4, 5])
  assert.deepEqual(Array.from(movingAverage([], 5)), [])
  // 窗口比数据长时取全段平均。
  assert.deepEqual(Array.from(movingAverage(values, 99)), [3, 3, 3, 3, 3])
})

test('损失曲线对 100 张快照做 11 点滑动平均，把尖峰压平', () => {
  const raw = trace.steps.map((s) => s.loss)
  const smooth = movingAverage(raw, 11)
  assert.equal(smooth.length, 100)
  assert.ok(smooth.every((v) => v >= 0 && v <= Math.max(...raw)))
  const spread = (a) => Math.max(...a) - Math.min(...a)
  const tail = raw.slice(60)
  assert.ok(spread(smooth.slice(60)) < spread(tail) / 2, `${spread(smooth.slice(60))} 对 ${spread(tail)}`)
  // 训练初期损失高，之后降下来。
  assert.ok(smooth[0] > 0.3)
  assert.ok(smooth[60] < smooth[0] / 2)
})
