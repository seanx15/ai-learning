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
const {
  COMBOS,
  INITIAL_BIASES,
  INITIAL_WEIGHTS,
  LEARNING_RATE,
  MAX_STEPS,
  applyRule,
  initialParams,
  planSteps,
  rowsOf,
  targetsOf,
} = await import('./rule.ts')
hooks.deregister()

const near = (a, b) => Math.abs(a - b) < 1e-12
const list = (values) => Array.from(values)
const weightsOf = (p) => ({ W: p.W.map(list), b: p.b.map(list) })
const sameParams = (p, q) => p.W.every((w, l) => w.every((v, i) => near(v, q.W[l][i]))) && p.b.every((v, l) => v.every((x, i) => near(x, q.b[l][i])))

/** 按演示的方式训练：逐个样本按固定顺序处理，直到四行全部相符或到步数上限。 */
function train(preset, cap = MAX_STEPS) {
  const targets = targetsOf(preset)
  let p = initialParams()
  const trace = []
  for (let s = 0; s < cap; s++) {
    const k = s % COMBOS.length
    const before = rowsOf(p, preset)
    const next = applyRule(p, COMBOS[k], targets[k])
    trace.push({ sample: k, before, after: rowsOf(next, preset), changed: !sameParams(p, next) })
    p = next
    if (!rowsOf(p, preset).some((row) => row.mismatch)) break
  }
  return { p, trace }
}

test('四个输入组合按固定顺序排列', () => {
  assert.deepEqual(COMBOS.map((c) => [...c]), [[0, 0], [0, 1], [1, 0], [1, 1]])
})

test('两个预设的目标是逻辑与和异或', () => {
  assert.deepEqual(targetsOf('AND'), [0, 0, 0, 1])
  assert.deepEqual(targetsOf('XOR'), [0, 1, 1, 0])
})

test('初始权重固定，且两个预设在初始权重下都有与目标不符的行', () => {
  assert.deepEqual([...INITIAL_WEIGHTS], [0.5, 1])
  assert.deepEqual([...INITIAL_BIASES], [-0.75])
  const p = initialParams()
  assert.deepEqual(p.sizes, [2, 1])
  assert.equal(rowsOf(p, 'AND').filter((row) => row.mismatch).length, 1)
  assert.equal(rowsOf(p, 'XOR').filter((row) => row.mismatch).length, 2)
  // 初始分界直线 0.5·x₁ + x₂ − 0.75 = 0 把 (0, 1) 和 (1, 1) 判为 1。
  assert.deepEqual(rowsOf(p, 'AND').map((row) => row.out), [0, 1, 0, 1])
})

test('输出与目标相符时权重不变', () => {
  const p = initialParams()
  // 样本 (0, 0) 与 (1, 1)：输出分别是 0 和 1，与两个预设的目标都相符。
  assert.ok(sameParams(applyRule(p, COMBOS[0], targetsOf('AND')[0]), p))
  assert.ok(sameParams(applyRule(p, COMBOS[0], targetsOf('XOR')[0]), p))
  assert.ok(sameParams(applyRule(p, COMBOS[3], targetsOf('AND')[3]), p))
})

test('输出与目标不符时按 wᵢ ← wᵢ + η (t − y) xᵢ、w₀ ← w₀ + η (t − y) 调整', () => {
  const p = initialParams()
  // 样本 (0, 1)，目标「与」为 0：输出是 1，偏高，t − y = −1；x₁ = 0 所以第一个权重不动。
  const next = applyRule(p, COMBOS[1], targetsOf('AND')[1])
  assert.ok(near(next.W[0][0], p.W[0][0]))
  assert.ok(near(next.W[0][1], p.W[0][1] - LEARNING_RATE))
  assert.ok(near(next.b[0][0], p.b[0][0] - LEARNING_RATE))
  // 不改原值。
  assert.deepEqual(weightsOf(p), weightsOf(initialParams()))
  // 样本 (1, 1)，目标「异或」为 0：输出是 1，偏高，两个权重和偏置都减 η。
  const xor = applyRule(p, COMBOS[3], targetsOf('XOR')[3])
  assert.ok(near(xor.W[0][0], p.W[0][0] - LEARNING_RATE))
  assert.ok(near(xor.W[0][1], p.W[0][1] - LEARNING_RATE))
  assert.ok(near(xor.b[0][0], p.b[0][0] - LEARNING_RATE))
  // 样本 (1, 0)，目标「异或」为 1：输出是 0，偏低，t − y = 1；x₂ = 0 所以第二个权重不动。
  const low = applyRule(p, COMBOS[2], targetsOf('XOR')[2])
  assert.ok(near(low.W[0][0], p.W[0][0] + LEARNING_RATE))
  assert.ok(near(low.W[0][1], p.W[0][1]))
  assert.ok(near(low.b[0][0], p.b[0][0] + LEARNING_RATE))
})

test('与：六步之后四行全部相符，之后再处理样本权重不再变化', () => {
  const { p, trace } = train('AND')
  assert.equal(trace.length, 6)
  assert.equal(planSteps(initialParams(), 'AND', 0, 0), 6)
  assert.equal(rowsOf(p, 'AND').filter((row) => row.mismatch).length, 0)
  assert.deepEqual(rowsOf(p, 'AND').map((row) => row.out), [0, 0, 0, 1])
  // 收敛后的权重：x₁ + 0.5·x₂ − 1.25 = 0 把 (1, 1) 分出来。
  assert.deepEqual(weightsOf(p), { W: [[1, 0.5]], b: [[-1.25]] })
  const settled = applyRule(p, COMBOS[3], targetsOf('AND')[3])
  assert.ok(sameParams(settled, p))
})

test('异或：到步数上限仍有与目标不符的行', () => {
  const { p, trace } = train('XOR')
  assert.equal(trace.length, MAX_STEPS)
  assert.equal(planSteps(initialParams(), 'XOR', 0, 0), MAX_STEPS)
  const wrong = rowsOf(p, 'XOR').filter((row) => row.mismatch)
  assert.equal(wrong.length, 2)
  assert.ok(trace.every((step) => step.after.some((row) => row.mismatch)))
  // 权重始终在旋钮的显示范围内。
  for (const step of trace) {
    for (const row of step.after) assert.ok(Math.abs(row.in) <= 2)
  }
  assert.deepEqual(weightsOf(p), { W: [[0, 0.5]], b: [[-0.25]] })
})

test('异或：任意权重下都至少有一行与目标不符', () => {
  // 权重取 −2 到 2 之间步长 0.25 的全部组合，覆盖旋钮能调到的范围。
  const grid = []
  for (let v = -2; v <= 2; v += 0.25) grid.push(v)
  const params = (w1, w2, b) => ({ sizes: [2, 1], W: [Float64Array.from([w1, w2])], b: [Float64Array.from([b])] })
  let checked = 0
  for (const w1 of grid) for (const w2 of grid) for (const b of grid) {
    const rows = rowsOf(params(w1, w2, b), 'XOR')
    assert.ok(rows.some((row) => row.mismatch), `权重 ${w1}, ${w2}, ${b} 把异或分开了`)
    checked += 1
  }
  assert.equal(checked, grid.length ** 3)
  // 与之对照：同样的判据下，与存在全对的权重，说明上面的断言不是判据失效。
  assert.equal(rowsOf(params(1, 1, -1.5), 'AND').filter((row) => row.mismatch).length, 0)
  assert.equal(rowsOf(params(1, 1, -0.5), 'AND').filter((row) => row.mismatch).length, 2)
})

test('训练计划：从任意进度接着算，直到全部相符或到步数上限', () => {
  const p = initialParams()
  // 从第一个样本处理完的状态接着算，剩下的步数与从头算的一致。
  const first = applyRule(p, COMBOS[0], targetsOf('AND')[0])
  assert.equal(planSteps(first, 'AND', 1, 1), 5)
  // 已经全部相符、或已到步数上限时，仍至少处理一个样本，单步才有可播的内容。
  const settled = train('AND').p
  assert.equal(planSteps(settled, 'AND', 0, 0), 1)
  assert.equal(planSteps(p, 'XOR', 0, MAX_STEPS), 1)
})
