/**
 * 平方误差与梯度下降的纯计算：四个样本（逻辑与）在一个 sigmoid 神经元上的损失、
 * 修正量和下山轨迹。数学全部走 engine/models.ts 的 forward / backward / update / loss。
 *
 * 约定与引擎一致：backward 返回的 dW 是权重的修正量（−∂E/∂w），参数以 += lr × dW 更新。
 * 第 4 节只更新两个输入权重 (w1, w2)；偏置固定为 w0 = BIAS（Δw0 = 0），不参与训练。
 */
import { backward, dSigmoid, forward, loss, sigmoid, update, type Grads, type Params } from '../../../engine/models'

/** 四个样本：[x₁, x₂, 目标 t]。目标取逻辑与：只有两个输入都为 1 时目标为 1。 */
export const SAMPLES: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 1],
]

/** 演示固定的偏置：损失图是 w_0 = BIAS 处的切片，训练时不更新偏置。 */
export const BIAS = -1.5

/** 初始权重 (w_1, w_2)：在右上方的陡坡上，离谷底有一段路。 */
export const START: readonly [number, number] = [4.5, 3]

/** 一次演示最多走多少步。 */
export const TOTAL_STEPS = 60

/** 学习率范围。谷底附近的曲率决定稳定上界约在 η ≈ 8.7，范围要跨过它才能看到震荡与越过谷底。 */
export const LR_MIN = 0.05
export const LR_MAX = 30
export const LR_DEFAULT = 2

export function paramsAt(w1: number, w2: number, bias = BIAS): Params {
  return { sizes: [2, 1], W: [Float64Array.from([w1, w2])], b: [Float64Array.from([bias])] }
}

export interface Evaluation {
  /** E = ½ Σ_s (t_s − y^{(s)})² */
  E: number
  /** 两个权重的修正量 Δw_i = −∂E/∂w_i */
  dW: Float64Array
  /** 偏置的修正量 Δw_0 = −∂E/∂w_0；偏置固定，演示里不用它 */
  db: Float64Array
}

/** 四个样本的平方误差之和，以及它对三个参数的修正量。 */
export function evaluate(p: Params): Evaluation {
  let E = 0
  const dW = new Float64Array(p.W[0].length)
  const db = new Float64Array(p.b[0].length)
  for (const [x1, x2, t] of SAMPLES) {
    const cache = forward(p, [x1, x2], sigmoid)
    E += loss(cache.a[0], [t])
    const g = backward(p, cache, [t], dSigmoid)
    for (let i = 0; i < dW.length; i++) dW[i] += g.dW[0][i]
    for (let i = 0; i < db.length; i++) db[i] += g.db[0][i]
  }
  return { E, dW, db }
}

/** 沿修正量走一步：w += lr × Δw。偏置固定，不更新。 */
export function descend(p: Params, lr: number): void {
  const { dW, db } = evaluate(p)
  db.fill(0)
  const grads: Grads = { delta: [], dW: [dW], db: [db] }
  update(p, grads, lr)
}

export interface StepPlan {
  /** 这一步的起点 (w_1, w_2) */
  from: [number, number]
  /** 起点的修正量（方向），未乘学习率 */
  dir: [number, number]
  /** 这一步的落点 */
  to: [number, number]
  /** 起点的损失 */
  E: number
  /** 落点的损失 */
  E1: number
}

/**
 * 预演一步：算出起点、修正量、落点和两端的损失。动画照着它走，
 * 结束时由 descend 提交；两者算的是同一条更新式，落点逐位相同。
 */
export function planStep(p: Params, lr: number): StepPlan {
  const { E, dW } = evaluate(p)
  const from: [number, number] = [p.W[0][0], p.W[0][1]]
  const dir: [number, number] = [dW[0], dW[1]]
  const target = paramsAt(from[0] + lr * dir[0], from[1] + lr * dir[1])
  return { from, dir, to: [target.W[0][0], target.W[0][1]], E, E1: evaluate(target).E }
}

/** 给定 (w1, w2) 的平方误差；只做前向标量计算，供等高线/曲面网格使用。 */
export function lossAt(w1: number, w2: number, bias = BIAS): number {
  let E = 0
  for (const [x1, x2, t] of SAMPLES) {
    const y = sigmoid(bias + w1 * x1 + w2 * x2)
    E += loss([y], [t])
  }
  return E
}

/** (w_1, w_2) 处的修正量。 */
export function directionAt(w1: number, w2: number, bias = BIAS): [number, number] {
  const { dW } = evaluate(paramsAt(w1, w2, bias))
  return [dW[0], dW[1]]
}

export interface TracePoint {
  w1: number
  w2: number
  E: number
}

/** 从起点出发做 steps 步梯度下降，返回每一步之后的点（含起点）。 */
export function trace(start: readonly [number, number], lr: number, steps: number, bias = BIAS): TracePoint[] {
  const p = paramsAt(start[0], start[1], bias)
  const out: TracePoint[] = [{ w1: start[0], w2: start[1], E: evaluate(p).E }]
  for (let i = 0; i < steps; i++) {
    descend(p, lr)
    out.push({ w1: p.W[0][0], w2: p.W[0][1], E: evaluate(p).E })
  }
  return out
}

/** 学习率滑块用对数刻度：0.05 … 30，滑块位置 0 … 100。 */
export function sliderFromLr(lr: number): number {
  return (Math.log(lr / LR_MIN) / Math.log(LR_MAX / LR_MIN)) * 100
}

export function lrFromSlider(position: number): number {
  return LR_MIN * Math.pow(LR_MAX / LR_MIN, position / 100)
}

/** 滑块给出的学习率取两位有效数字，界面上的读数与实际使用的一致。 */
export function roundLr(lr: number): number {
  return Number(Math.min(LR_MAX, Math.max(LR_MIN, lr)).toPrecision(2))
}
