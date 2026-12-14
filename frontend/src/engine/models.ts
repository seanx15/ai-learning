/**
 * 小网络的手写数学，和 courseware 里的 mlp.py 实现一一对应。
 * 只用于小网络的演示；MNIST 的 MLP 不在前端实现。
 */

export type Act = (z: number) => number
export type DAct = (z: number, a: number) => number

export const sigmoid: Act = (z) => 1 / (1 + Math.exp(-z))
export const step: Act = (z) => (z > 0 ? 1 : 0)
export const dSigmoid: DAct = (_z, a) => a * (1 - a)
export const dStep: DAct = () => 0

export interface Params {
  /** [输入数, 隐藏层..., 输出数] */
  sizes: number[]
  /** W[l] 按行存：第 o 行是"到第 o 个神经元"的权重 */
  W: Float64Array[]
  b: Float64Array[]
}

export interface Cache {
  x: Float64Array
  /** in[l]：第 l 个神经元层的加权和 */
  in: Float64Array[]
  /** a[l]：第 l 个神经元层的激活值（不含输入层） */
  a: Float64Array[]
}

/** 历史命名 Grads；保存的是权重的修正量（修正方向），而非损失的正梯度。 */
export interface Grads {
  /** delta[l]：修正误差 Δ = −∂E/∂in */
  delta: Float64Array[]
  /** dW[l]：权重的修正量 Δw = −∂E/∂W */
  dW: Float64Array[]
  /** db[l]：偏置的修正量 Δw = −∂E/∂b */
  db: Float64Array[]
}

export function initParams(sizes: number[], rng: () => number, scale = 0.5): Params {
  const W: Float64Array[] = []
  const b: Float64Array[] = []
  for (let l = 0; l < sizes.length - 1; l++) {
    const nOut = sizes[l + 1]
    const nIn = sizes[l]
    const w = new Float64Array(nOut * nIn)
    for (let i = 0; i < w.length; i++) w[i] = (rng() * 2 - 1) * scale
    W.push(w)
    b.push(new Float64Array(nOut))
  }
  return { sizes, W, b }
}

export function forward(p: Params, x: ArrayLike<number>, act: Act): Cache {
  const inSum: Float64Array[] = []
  const a: Float64Array[] = []
  let cur = Float64Array.from(x)
  for (let l = 0; l < p.W.length; l++) {
    const nOut = p.sizes[l + 1]
    const nIn = p.sizes[l]
    const z = new Float64Array(nOut)
    const h = new Float64Array(nOut)
    for (let o = 0; o < nOut; o++) {
      let s = p.b[l][o]
      const off = o * nIn
      for (let i = 0; i < nIn; i++) s += p.W[l][off + i] * cur[i]
      z[o] = s
      h[o] = act(s)
    }
    inSum.push(z)
    a.push(h)
    cur = h
  }
  return { x: Float64Array.from(x), in: inSum, a }
}

/**
 * 反向传播。E = ½ Σ (t − a)²，采用 t−a 的修正误差约定：
 *   Δ_out = (t − a) ⊙ g'(in)，Δ_hidden = (Wᵀ Δ_next) ⊙ g'(in)
 * 返回的 dW/db 是权重的修正量 −∇E，所以参数以 += 更新。
 */
export function backward(p: Params, cache: Cache, t: ArrayLike<number>, dact: DAct): Grads {
  const L = p.W.length
  const delta: Float64Array[] = []
  const dW: Float64Array[] = []
  const db: Float64Array[] = []

  const d = new Float64Array(p.sizes[L])
  for (let k = 0; k < d.length; k++) {
    d[k] = (t[k] - cache.a[L - 1][k]) * dact(cache.in[L - 1][k], cache.a[L - 1][k])
  }
  delta[L - 1] = d

  for (let l = L - 2; l >= 0; l--) {
    const nOut = p.sizes[l + 1]
    const nNext = p.sizes[l + 2]
    const dd = new Float64Array(nOut)
    for (let j = 0; j < nOut; j++) {
      let s = 0
      for (let k = 0; k < nNext; k++) s += p.W[l + 1][k * nOut + j] * delta[l + 1][k]
      dd[j] = s * dact(cache.in[l][j], cache.a[l][j])
    }
    delta[l] = dd
  }

  for (let l = 0; l < L; l++) {
    const no = p.sizes[l + 1]
    const ni = p.sizes[l]
    const src = l === 0 ? cache.x : cache.a[l - 1]
    const dw = new Float64Array(no * ni)
    const dbb = new Float64Array(no)
    for (let j = 0; j < no; j++) {
      dbb[j] = delta[l][j]
      for (let i = 0; i < ni; i++) dw[j * ni + i] = delta[l][j] * src[i]
    }
    dW.push(dw)
    db.push(dbb)
  }
  return { delta, dW, db }
}

/** 沿修正量下降：W += lr × dW，b += lr × db。 */
export function update(p: Params, grads: Grads, lr: number) {
  for (let l = 0; l < p.W.length; l++) {
    for (let i = 0; i < p.W[l].length; i++) p.W[l][i] += lr * grads.dW[l][i]
    for (let j = 0; j < p.b[l].length; j++) p.b[l][j] += lr * grads.db[l][j]
  }
}

/** 半平方误差之和：E = ½ Σ (t_k − a_k)²，与 backward 的修正方向严格对应。 */
export function loss(a: ArrayLike<number>, t: ArrayLike<number>) {
  let s = 0
  for (let k = 0; k < a.length; k++) s += (t[k] - a[k]) * (t[k] - a[k])
  return 0.5 * s
}

/** 固定种子的随机数（mulberry32）。 */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
