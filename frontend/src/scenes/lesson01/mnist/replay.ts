import type { PlaybackState, PlaybackStatus } from '../../../playback/PlaybackController'
import { LAST_REPLAY, REPLAY } from './data'

/** 自动播放时每张快照停留的时间（固定节奏；不再有速度滑块）。 */
export const SNAPSHOT_MS = 600

/** 可注入的计时器：浏览器用 setTimeout；单元测试用假时钟。 */
export interface ReplayTimers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(id: unknown): void
}

const defaultTimers: ReplayTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}

/**
 * 100 张快照的播放状态机：位置 0..99，每张都是一张完整权重快照。
 * 点播放后固定节奏自动前进，播到最后一张停住；暂停、重置、拖动滑块都会停下自动播放。
 * 没有逐行、速度、下一快照这些概念了。
 */
export class TraceReplay {
  private readonly timers: ReplayTimers
  private timer: unknown = null
  private position = 0
  private status: PlaybackStatus = 'ready'
  private listener: (() => void) | null = null
  private resolveAuto: (() => void) | null = null

  constructor(timers: ReplayTimers = defaultTimers) {
    this.timers = timers
  }

  /** 位置或播放状态变化时调用。 */
  onChange(listener: (() => void) | null) {
    this.listener = listener
  }

  private notify() {
    this.listener?.()
  }

  private finishAuto() {
    const resolve = this.resolveAuto
    this.resolveAuto = null
    resolve?.()
  }

  private clearTimer() {
    if (this.timer !== null) {
      this.timers.clearTimeout(this.timer)
      this.timer = null
    }
  }

  private readonly tick = () => {
    this.timer = null
    if (this.status !== 'playing') return
    if (this.position >= LAST_REPLAY) {
      this.status = 'complete'
      this.notify()
      this.finishAuto()
      return
    }
    this.position += 1
    if (this.position >= LAST_REPLAY) this.status = 'complete'
    this.notify()
    if (this.status === 'complete') {
      this.finishAuto()
      return
    }
    this.schedule()
  }

  private schedule() {
    this.clearTimer()
    this.timer = this.timers.setTimeout(this.tick, SNAPSHOT_MS)
  }

  get state(): PlaybackState {
    return { status: this.status, line: -1, committedLine: -1, total: REPLAY }
  }

  /** 当前快照位置（0..99）；界面显示为 1..100。 */
  get index(): number {
    return this.position
  }

  get atEnd(): boolean {
    return this.status === 'complete'
  }

  /** 回到第一张快照并停下。 */
  reset() {
    this.clearTimer()
    this.position = 0
    this.status = 'ready'
    this.finishAuto()
    this.notify()
  }

  /** 回到未播放状态，位置不动（换测试样本时用）。 */
  hold() {
    this.clearTimer()
    // 换样本只取消自动播放，快照位置不动；停在末尾时仍回到未执行画面（再点播放会从头开始）。
    this.status = 'ready'
    this.finishAuto()
    this.notify()
  }

  /** 跳到指定快照（夹取到 0..99）；跳到末尾即停在末尾。 */
  seek(index: number) {
    if (!Number.isFinite(index)) return
    this.clearTimer()
    this.position = Math.min(LAST_REPLAY, Math.max(0, Math.round(index)))
    this.status = this.position >= LAST_REPLAY ? 'complete' : 'ready'
    this.finishAuto()
    this.notify()
  }

  /** 从当前位置开始自动播放到最后一张；已经在末尾时直接结束。 */
  auto(): Promise<void> {
    if (this.status === 'playing') return Promise.resolve()
    if (this.position >= LAST_REPLAY) {
      this.status = 'complete'
      this.notify()
      return Promise.resolve()
    }
    this.status = 'playing'
    this.notify()
    return new Promise<void>((resolve) => {
      this.resolveAuto = resolve
      this.schedule()
    })
  }

  /** 暂停并保留当前帧。 */
  stop() {
    this.clearTimer()
    if (this.status === 'playing') {
      this.status = 'ready'
      this.notify()
    }
    this.finishAuto()
  }

  /** 播放按钮：播放中点一下暂停；暂停后从当前位置继续；已经在末尾时从第一张重新播放。 */
  play() {
    if (this.status === 'playing') {
      this.stop()
      return
    }
    if (this.position >= LAST_REPLAY) {
      this.clearTimer()
      this.position = 0
      this.status = 'ready'
      this.notify()
    }
    void this.auto()
  }

  dispose() {
    this.clearTimer()
    this.status = 'ready'
    this.finishAuto()
    this.listener = null
  }
}
