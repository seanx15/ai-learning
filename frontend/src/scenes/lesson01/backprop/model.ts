/**
 * 「反向传播」一节的纯逻辑：样本、初始权重，以及一次逐样本训练步用到的各量。
 * 数学全部来自 engine/models.ts，和代码面板里的 Python 写法是同一组公式、同一个约定：
 * 损失取半平方损失，修正误差 Δ = −∂E/∂in，参数以 += lr × 修正量 Δw 更新。
 * 一次训练步只用当前样本：前向、损失、反向与更新都只按这一个样本算，没有循环或累加。
 */
import type { Snap } from '../../../engine/knobnet'
import { backward, dSigmoid, forward, loss, sigmoid, type Params } from '../../../engine/models'

/** 代码面板的行数；每一行对应一段动画。一次训练步只用当前样本，更新一次。 */
export const LINES = 12

/** 各量在代码面板里算出来的那一行（从 0 起）。 */
export const LINE = { input: 0, sumH: 1, actH: 2, sumO: 3, actO: 4, loss: 5, deltaO: 6, prop: 7, deltaH: 8, grad: 9, gradOut: 10, update: 11 } as const

/** 学习率，代码面板里写作 lr。逐样本更新时每步只用一个样本；这个值按当前初始权重与样本顺序调好。 */
export const LR = 5

export const SIZES = [2, 2, 2]

export interface Sample {
  /** 输入 a_{i=1}、a_{i=2} */
  x: [number, number]
  /** 两个输出神经元的目标值：a_{k=1} 是进位（高位），a_{k=2} 是本位和（低位） */
  t: [number, number]
}

export const SAMPLES: Sample[] = [
  { x: [0, 0], t: [0, 0] },
  { x: [0, 1], t: [0, 1] },
  { x: [1, 0], t: [0, 1] },
  { x: [1, 1], t: [1, 0] },
]

/** 演示开始时的样本：样本 1（输入 0,0，目标 0,0）。初始权重下本位和偏高、与目标不符，是学习的起点。 */
export const DEFAULT_SAMPLE = 0

/**
 * 初始权重。W[l] 按行存：先列出到第 0 个神经元的各条输入权重，再到第 1 个神经元。
 * 隐藏层两个神经元取同一组输入权重 (2, 2)，偏置分别取 −1、−2：一个偏"或"（a_{j=1}），一个偏"与"（a_{j=2}）；
 * 输出层用它们合成进位（2·a_{j=2} − 1.1）和本位和（2·a_{j=1} − 2·a_{j=2} − 0.1）。
 * 这组权重初始时进位全对、本位和在样本 1（输入 0,0）与样本 4（输入 1,1）上偏高（四行里两行不符），
 * 逐样本循环训练几十步后四个样本全部判对；取值都在旋钮范围 ±2 内。
 */
export const INITIAL: Params = {
  sizes: SIZES,
  W: [Float64Array.from([2, 2, 2, 2]), Float64Array.from([0, 2, 2, -2])],
  b: [Float64Array.from([-1, -2]), Float64Array.from([-1.1, -0.1])],
}

export const cloneParams = (p: Params): Params => ({
  sizes: p.sizes,
  W: p.W.map((w) => w.slice()),
  b: p.b.map((b) => b.slice()),
})

/** 下方卡片要读的量：当前样本的误差、修正误差与损失。 */
export interface StepValues {
  /** 当前样本输出层两个神经元的误差 t − a */
  err: number[]
  /** 当前样本的修正误差：[隐藏层, 输出层] */
  delta: number[][]
  /** 当前样本的损失 E */
  loss: number
}

/** 当前样本的损失 E = ½ Σ (t − a)²（只看这一个样本）。 */
export function sampleLoss(p: Params, sample: Sample): number {
  return loss(forward(p, sample.x, sigmoid).a[1], sample.t)
}

/** 当前样本一次训练步的各量：前向、误差、修正误差与损失都在更新前的权重下计算。 */
export function describe(p: Params, sample: Sample): StepValues {
  const cache = forward(p, sample.x, sigmoid)
  const grads = backward(p, cache, sample.t, dSigmoid)
  const out = cache.a[cache.a.length - 1]
  return {
    err: Array.from(sample.t, (target, k) => target - out[k]),
    delta: grads.delta.map((row) => Array.from(row)),
    loss: loss(out, sample.t),
  }
}

/**
 * 一次训练步的完整快照：前向、损失、修正误差和参数更新都只按当前样本（shown）算。
 * 权重沿这个样本的修正量更新一次；没有对其它样本的累加。
 */
export function stepSnapshot(p: Params, shown: Sample): Snap {
  const cache = forward(p, shown.x, sigmoid)
  const grads = backward(p, cache, shown.t, dSigmoid)
  const out = cache.a[cache.a.length - 1]
  return {
    x: shown.x.slice(),
    in: cache.in,
    a: cache.a,
    delta: grads.delta,
    err: Array.from(shown.t, (target, k) => target - out[k]),
    W: p.W.map((w, l) => w.map((v, i) => v + LR * grads.dW[l][i])),
    b: p.b.map((b, l) => b.map((v, i) => v + LR * grads.db[l][i])),
    loss: loss(out, shown.t),
  }
}

/** 这一步更新之后，当前样本的损失。 */
export function lossAfter(snap: Snap, shown: Sample): number {
  const p: Params = { sizes: SIZES, W: snap.W!, b: snap.b! }
  return sampleLoss(p, shown)
}
