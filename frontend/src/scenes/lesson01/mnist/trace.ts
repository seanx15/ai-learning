/**
 * 录制轨迹的纯逻辑：base64 解码、反量化、一次前向、曲线平滑。
 * 不导入 trace.json，也不碰 DOM：演示把轨迹对象传进来，单元测试从文件读出轨迹后传进来。
 */
import { forward, loss, sigmoid, type Params } from '../../../engine/models'

/** 一张快照：某一步更新后的完整权重 + 这一步的损失、累计准确率与训练样本。 */
export interface TraceStep {
  epoch: number
  /** 全局训练步数，从 1 起 */
  step: number
  /** 这一步前向算出的半平方误差（参数更新之前） */
  loss: number
  /** 到这一步为止的累计训练准确率 */
  acc: number
  /** 这一步用的训练样本在训练集里的下标 */
  sample: number
  /** 第 l 层的权重：int8 按行优先展开后的 base64 */
  W?: string[]
  /** 第 l 层的偏置：int8 的 base64 */
  b?: string[]
  /** 第 l 层的反量化系数，W[l] 与 b[l] 共用 */
  scale?: number[]
}

export interface TraceSample {
  /** 真实数字 */
  label: number
  /** 784 个 uint8（0–255）按行优先的 base64 */
  pixels: string
}

export interface Trace {
  schema: number
  model: { sizes: number[]; activation: string }
  dataset: { name: string; train: number; test: number }
  samples: TraceSample[]
  /** 100 张完整权重快照，一步一张，快照是这一步更新之后的参数。 */
  steps: TraceStep[]
}

/** base64 → 字节。浏览器和 Node 都有 atob。 */
export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** int8 的量化值 → 实数：w ≈ int8 × scale。 */
export function dequantize(bytes: Uint8Array, scale: number): Float64Array {
  // 同一段内存按补码重新解释成有符号数。
  const quantized = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out = new Float64Array(quantized.length)
  for (let i = 0; i < quantized.length; i++) out[i] = quantized[i] * scale
  return out
}

/** 一张测试图的 784 个灰度值（0–255），画图用。 */
export function decodeGray(sample: TraceSample): Uint8Array {
  return decodeBase64(sample.pixels)
}

/** 一张测试图归一化到 0–1 的输入，前向计算用。 */
export function decodePixels(sample: TraceSample): Float64Array {
  const gray = decodeGray(sample)
  const out = new Float64Array(gray.length)
  for (let i = 0; i < gray.length; i++) out[i] = gray[i] / 255
  return out
}

/** 一张权重快照 → Params。快照是这一步更新之后的参数。 */
export function decodeParams(step: TraceStep, sizes: number[]): Params {
  if (!step.W || !step.b || !step.scale) throw new Error(`第 ${step.step} 步没有权重快照`)
  const W: Float64Array[] = []
  const b: Float64Array[] = []
  for (let l = 0; l < sizes.length - 1; l++) {
    const nOut = sizes[l + 1]
    const nIn = sizes[l]
    const w = dequantize(decodeBase64(step.W[l]), step.scale[l])
    const bias = dequantize(decodeBase64(step.b[l]), step.scale[l])
    if (w.length !== nOut * nIn) throw new Error(`第 ${l} 层权重应有 ${nOut * nIn} 个数，实际 ${w.length}`)
    if (bias.length !== nOut) throw new Error(`第 ${l} 层偏置应有 ${nOut} 个数，实际 ${bias.length}`)
    W.push(w)
    b.push(bias)
  }
  return { sizes, W, b }
}

export interface Evaluation {
  /** 隐藏层输出 */
  hidden: Float64Array
  /** 输出层输出 */
  out: Float64Array
  /** 输出最大的神经元 */
  predict: number
  /** 真实数字 */
  target: number
  /** 这个样本的半平方误差 */
  loss: number
}

/** 用给定参数对一张测试图做一次前向：隐藏层与输出层的输出、预测、平方误差。 */
export function evaluate(p: Params, x: ArrayLike<number>, label: number): Evaluation {
  const cache = forward(p, x, sigmoid)
  const hidden = cache.a[0]
  const out = cache.a[cache.a.length - 1]
  const y = new Float64Array(out.length)
  y[label] = 1
  let predict = 0
  for (let k = 1; k < out.length; k++) if (out[k] > out[predict]) predict = k
  return { hidden, out, predict, target: label, loss: loss(out, y) }
}

/** 居中滑动平均：窗口取奇数，两端窗口收窄到边界。 */
export function movingAverage(values: ArrayLike<number>, window: number): Float64Array {
  const half = Math.max(0, Math.floor(window / 2))
  const n = values.length
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    let count = 0
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      sum += values[j]
      count++
    }
    out[i] = count ? sum / count : 0
  }
  return out
}
