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
const { COMBOS, PRESETS, XOR_TARGET, computeView, isOn, outputAt, presetParams } = await import('./presets.ts')
hooks.deregister()

const near = (a, b, eps = 1e-12) => Math.abs(a - b) <= eps

test('四种输入组合按固定顺序排列，目标是异或', () => {
  assert.deepEqual(COMBOS.map((c) => [...c]), [[0, 0], [0, 1], [1, 0], [1, 1]])
  assert.deepEqual([...XOR_TARGET], [0, 1, 1, 0])
})

test('两组预设的权重都在旋钮的取值范围内', () => {
  for (const preset of Object.values(PRESETS)) {
    for (const row of [...preset.W, ...preset.b]) for (const v of row) assert.ok(Math.abs(v) <= 2, v)
  }
})

test('异或预设：四种输入组合的输出与目标一致', () => {
  const view = computeView(presetParams('xor'), [1, 0])
  assert.equal(view.points.length, 4)
  view.points.forEach((p, k) => {
    assert.deepEqual([p.x1, p.x2], [...COMBOS[k]])
    assert.equal(p.target, XOR_TARGET[k])
    // 硬阈值：输出本身就是 0 或 1。
    assert.ok(p.out === 0 || p.out === 1, `输入 ${p.x1}${p.x2} 输出 ${p.out}`)
    assert.equal(isOn(p.out), p.target === 1, `输入 ${p.x1}${p.x2} 输出 ${p.out}`)
    // 加权和离 0 有余量：隐藏表示里的分界直线不贴着任何一个点。
    assert.ok(Math.abs(p.sum) >= 0.2, `输入 ${p.x1}${p.x2} 加权和 ${p.sum}`)
  })
  // 隐藏层：a_{j=1} 是逻辑或，a_{j=2} 是逻辑与。
  const [p00, p01, p10, p11] = view.points
  assert.deepEqual([p00.h1, p00.h2], [0, 0])
  assert.deepEqual([p01.h1, p01.h2], [1, 0])
  assert.deepEqual([p10.h1, p10.h2], [1, 0])
  assert.deepEqual([p11.h1, p11.h2], [1, 1])
})

test('初始预设：两个隐藏神经元给出相同的表示，输出与目标有相符也有不符', () => {
  const view = computeView(presetParams('initial'), [0, 0])
  for (const p of view.points) assert.ok(near(p.h1, p.h2))
  const wrong = view.points.filter((p) => isOn(p.out) !== (p.target === 1))
  assert.ok(wrong.length >= 1)
})

test('真值表用的前向结果与逐点采样一致', () => {
  for (const name of Object.keys(PRESETS)) {
    const view = computeView(presetParams(name), [0, 1])
    view.points.forEach((p) => {
      assert.ok(near(outputAt(view.W, view.b, p.x1, p.x2), p.out))
      assert.ok(near(isOn(p.out) ? 1 : 0, p.out >= 0.5 ? 1 : 0))
    })
  }
})
