/**
 * 「隐藏表示」演示的纯逻辑：两组人工设定的权重、四种输入组合的前向结果。
 * 演示与单元测试共用；前向计算用引擎的 forward，激活函数是硬阈值。
 * 权重按引擎约定存放：W[l] 按行存，第 o 行是到第 o 个神经元的权重。
 */
import { forward, step, type Params } from '../../../engine/models'

/** 四种输入组合，顺序与真值表一致。 */
export const COMBOS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 1],
]

/** 异或的目标输出，与 COMBOS 一一对应。 */
export const XOR_TARGET: readonly number[] = [0, 1, 1, 0]

/** 判定：输出为 1 记作 1（硬阈值下输出本身就是 0 或 1）。 */
export const isOn = (out: number) => out >= 0.5

export type PresetName = 'xor' | 'initial'

interface Preset {
  /** 第 0 行是到 a_{j=1} 的权重（来自 a_{i=1}、a_{i=2}），第 1 行是到 a_{j=2} 的权重；W[1] 是到 a_k 的权重（来自 a_{j=1}、a_{j=2}）。 */
  W: readonly (readonly number[])[]
  b: readonly (readonly number[])[]
}

/**
 * 两组权重都在旋钮的取值范围（−2 到 2）之内。
 * xor：a_{j=1} 是逻辑或（a_{i=1} + a_{i=2} > 0.5），a_{j=2} 是逻辑与（a_{i=1} + a_{i=2} > 1.5）；
 *      输出神经元在 a_{j=1} − a_{j=2} > 0.5 时输出 1，即"或且非与"，恰为异或。
 * initial：两个隐藏神经元的权重相同，隐藏表示只取决于 a_{i=1} + a_{i=2}：
 *      (0,0) 落在 (0,0)，其余三种输入都落在 (1,1)，而它们的目标不同，输出神经元分不开。
 */
export const PRESETS: Record<PresetName, Preset> = {
  xor: { W: [[1, 1, 1, 1], [1, -1]], b: [[-0.5, -1.5], [-0.5]] },
  initial: { W: [[1, 1, 1, 1], [1, 1]], b: [[-0.5, -0.5], [-1]] },
}

export const PRESET_LABEL: Record<PresetName, string> = { xor: '异或', initial: '初始' }

export function presetParams(name: PresetName): Params {
  const p = PRESETS[name]
  return {
    sizes: [2, 2, 1],
    W: p.W.map((row) => Float64Array.from(row)),
    b: p.b.map((row) => Float64Array.from(row)),
  }
}

/** 真值表的一行：一种输入组合下，两个隐藏神经元的输出、输出神经元的加权和、输出与目标。 */
export interface ComboResult {
  x1: number
  x2: number
  h1: number
  h2: number
  /** 输出神经元的加权和 in_k */
  sum: number
  /** 输出神经元的输出 a_k */
  out: number
  target: number
}

export interface View {
  points: ComboResult[]
  current: [number, number]
  W: Float64Array[]
  b: Float64Array[]
}

export function computeView(p: Params, x: readonly number[]): View {
  const points = COMBOS.map(([x1, x2], k) => {
    const cache = forward(p, [x1, x2], step)
    return {
      x1,
      x2,
      h1: cache.a[0][0],
      h2: cache.a[0][1],
      sum: cache.in[1][0],
      out: cache.a[1][0],
      target: XOR_TARGET[k],
    }
  })
  return { points, current: [x[0], x[1]], W: p.W, b: p.b }
}

/** 给定输入时输出神经元的输出；输入空间图按它逐格采样。 */
export function outputAt(W: Float64Array[], b: Float64Array[], a1: number, a2: number): number {
  return step(preActivationAt(W, b, a1, a2))
}

/** 给定输入时输出神经元的加权和 in_k；输出是它的硬阈值。三维视图按它的零点画崖壁。 */
export function preActivationAt(W: Float64Array[], b: Float64Array[], a1: number, a2: number): number {
  const h1 = step(W[0][0] * a1 + W[0][1] * a2 + b[0][0])
  const h2 = step(W[0][2] * a1 + W[0][3] * a2 + b[0][1])
  return W[1][0] * h1 + W[1][1] * h2 + b[1][0]
}
