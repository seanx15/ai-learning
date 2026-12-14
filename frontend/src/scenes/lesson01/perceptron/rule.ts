/**
 * 感知机学习规则的纯逻辑：目标、初始权重、一步更新和训练计划。
 * 演示与单元测试共用；前向计算用引擎的 forward，激活函数是硬阈值。
 */
import { forward, step, type Params } from '../../../engine/models'

/** 学习率 η：每次调整的步长。 */
export const LEARNING_RATE = 0.5
/** 步数上限：一次训练最多处理的样本数，四个样本循环三轮。 */
export const MAX_STEPS = 12
/** 四个输入组合，按固定顺序循环。 */
export const COMBOS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 1],
]

export type PresetName = 'AND' | 'XOR'

/** 输出神经元的初始权重和偏置，两个预设共用。 */
export const INITIAL_WEIGHTS: readonly number[] = [0.5, 1]
export const INITIAL_BIASES: readonly number[] = [-0.75]

export function initialParams(): Params {
  return {
    sizes: [2, 1],
    W: [Float64Array.from(INITIAL_WEIGHTS)],
    b: [Float64Array.from(INITIAL_BIASES)],
  }
}

/** 预设在四种输入组合下的目标。 */
export function targetsOf(preset: PresetName): number[] {
  const f = preset === 'AND' ? (a: number, b: number) => a & b : (a: number, b: number) => a ^ b
  return COMBOS.map(([a1, a2]) => f(a1, a2))
}

/** 真值表的一行：一种输入组合下的加权和、输出与目标。 */
export interface Row {
  x1: number
  x2: number
  in: number
  out: number
  target: number
  /** 输出与目标不符 */
  mismatch: boolean
}

export function rowsOf(p: Params, preset: PresetName): Row[] {
  const targets = targetsOf(preset)
  return COMBOS.map(([x1, x2], k) => {
    const cache = forward(p, [x1, x2], step)
    const out = cache.a[0][0]
    const target = targets[k]
    return { x1, x2, in: cache.in[0][0], out, target, mismatch: out !== target }
  })
}

/**
 * 感知机学习规则的一步：wᵢ ← wᵢ + η (t − y) xᵢ，w₀ ← w₀ + η (t − y)。
 * 输出与目标相符时 t − y = 0，权重不变。返回新参数，不改原值。
 */
export function applyRule(p: Params, x: readonly [number, number], target: number, lr = LEARNING_RATE): Params {
  const cache = forward(p, x, step)
  const err = target - cache.a[0][0]
  const W = p.W.map((w) => Float64Array.from(w))
  const b = p.b.map((v) => Float64Array.from(v))
  for (let i = 0; i < x.length; i++) W[0][i] += lr * err * x[i]
  b[0][0] += lr * err
  return { sizes: p.sizes, W, b }
}

/**
 * 从当前状态起，这次训练还要处理多少个样本：
 * 逐个样本按固定顺序处理，直到四行全部相符或到步数上限；至少处理一个样本。
 */
export function planSteps(p: Params, preset: PresetName, cursor: number, steps: number): number {
  const targets = targetsOf(preset)
  let current = p
  let at = cursor
  let done = steps
  let count = 0
  while (count === 0 || (done < MAX_STEPS && rowsOf(current, preset).some((row) => row.mismatch))) {
    current = applyRule(current, COMBOS[at], targets[at])
    at = (at + 1) % COMBOS.length
    done += 1
    count += 1
  }
  return count
}
