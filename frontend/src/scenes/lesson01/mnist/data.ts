import traceJson from './trace.json'
import type { Params } from '../../../engine/models'
import { decodeGray, decodeParams, decodePixels, movingAverage, type Trace } from './trace'

/** 录制脚本的产物：784 → 32 → 10 的 MLP 在 MNIST 上训练 6 轮的 100 张完整权重快照。 */
export const TRACE = traceJson as unknown as Trace

/** 页面回放的总快照数与最后一个快照位置（0..99）。 */
export const REPLAY = TRACE.steps.length
export const LAST_REPLAY = REPLAY - 1

export interface Sample {
  label: number
  /** 784 个灰度值（0–255），画图用 */
  gray: Uint8Array
  /** 归一化到 0–1 的输入，前向计算用 */
  x: Float64Array
}

/** 10 张测试图，0–9 各一张。 */
export const SAMPLES: Sample[] = TRACE.samples.map((s) => ({
  label: s.label,
  gray: decodeGray(s),
  x: decodePixels(s),
}))

/**
 * 权重快照按需解码：每个回放位置就是一张完整快照，只解码当前用到的那张并缓存。
 * 不在模块初始化时解码 100 张（约 3.4 MB 的 int8 数据）。
 */
const snapshotCache = new Map<number, Params>()
export function snapshotAt(index: number): Params {
  const i = Math.min(LAST_REPLAY, Math.max(0, Math.round(index)))
  const cached = snapshotCache.get(i)
  if (cached) return cached
  const p = decodeParams(TRACE.steps[i], TRACE.model.sizes)
  snapshotCache.set(i, p)
  return p
}

/** 惰性快照集合：`length` 是快照数（100），`at(i)` 解码/取第 i 张（1-based 显示为 i+1）。 */
export const SNAPSHOTS = {
  length: TRACE.steps.length,
  at: snapshotAt,
}

/** 训练损失曲线的滑动平均窗口，单位是快照数：11 个快照。 */
export const LOSS_WINDOW = 11

/** 100 张快照的训练损失（原始值，未平滑）；读数卡的“本步训练损失”直接取它。 */
export const REPLAY_LOSS: readonly number[] = TRACE.steps.map((s) => s.loss)

/** 100 张快照的训练损失滑动平均；用于损失曲线。 */
export const REPLAY_LOSS_SMOOTH: Float64Array = movingAverage(REPLAY_LOSS, LOSS_WINDOW)

/** 每张快照对应的累计训练准确率。 */
export const REPLAY_ACC: readonly number[] = TRACE.steps.map((s) => s.acc)

/** 每张快照对应的真实训练步（首 1，尾 360000）。 */
export const REPLAY_STEPS: readonly number[] = TRACE.steps.map((s) => s.step)

/** 每张快照对应的真实训练轮次。 */
export const REPLAY_EPOCH: readonly number[] = TRACE.steps.map((s) => s.epoch)
