import type { Phase } from '../engine/anim'

export type PlaybackStatus = 'ready' | 'stepping' | 'playing' | 'paused' | 'complete'

/** 唯一的播放状态；界面不再分别维护 auto、busy 和行号。 */
export interface PlaybackState {
  status: PlaybackStatus
  /** 当前显示或正在播放的代码行，-1 表示尚未开始。 */
  line: number
  /** 最后一个完整执行完的代码行。 */
  committedLine: number
  total: number
}

interface Driver {
  run(phases: Phase[]): Promise<'finished' | 'cancelled'>
  pause(): void
  resume(): void
  stop(): void
}

interface Options<Frame> {
  driver: Driver
  total: number
  /** 同步语义输入并回到未执行画面，不修改样例参数。 */
  prepare(): void
  capture(): Frame
  restore(frame: Frame): void
  phases(line: number): Phase[]
  onChange?(state: PlaybackState): void
}

/**
 * 与绘制方式、模型来源无关的播放控制器。
 * 小网络可以现算每行，录制轨迹也可以用同样的 phases/capture/restore 接口。
 * 暂停保留当前帧；重置或更换输入会取消旧任务；回退只恢复已提交快照。
 */
export class PlaybackController<Frame> {
  private readonly options: Options<Frame>
  private value: PlaybackState
  private generation = 0
  private prepared = false
  private initial: Frame | undefined
  private frames: Frame[] = []
  private active: Promise<boolean> | null = null
  private loop: Promise<void> | null = null
  private intent: 'single' | 'auto' | 'none' = 'none'
  private disposed = false

  constructor(options: Options<Frame>) {
    this.options = options
    this.value = { status: 'ready', line: -1, committedLine: -1, total: options.total }
  }

  get state(): PlaybackState {
    return { ...this.value }
  }

  private publish(patch: Partial<PlaybackState>) {
    this.value = { ...this.value, ...patch }
    if (!this.disposed) this.options.onChange?.(this.state)
  }

  private cancel() {
    this.generation++
    this.intent = 'none'
    this.options.driver.stop()
    this.active = null
    this.loop = null
  }

  /** 参数变更后直接展示新结果；下一次单步从第一行重新演示。 */
  refresh(renderLive: () => void) {
    this.cancel()
    renderLive()
    this.prepared = false
    this.initial = undefined
    this.frames = []
    this.publish({ status: 'ready', line: -1, committedLine: -1 })
  }

  reset() {
    this.cancel()
    this.options.prepare()
    this.initial = this.options.capture()
    this.frames = []
    this.prepared = true
    this.publish({ status: 'ready', line: -1, committedLine: -1 })
  }

  /**
   * 用于输入平滑过渡：before 留下动画起始画面，但返回语义一致的未执行快照。
   * 第一行 phases 可以包含输入滑动；回退时不会恢复到滑动中途的旧输入。
   */
  startFresh(before: () => Frame): Promise<void> {
    this.cancel()
    this.initial = before()
    this.frames = []
    this.prepared = true
    this.publish({ status: 'ready', line: -1, committedLine: -1 })
    return this.auto()
  }

  private ensurePrepared() {
    if (this.prepared) return
    this.options.prepare()
    this.initial = this.options.capture()
    this.frames = []
    this.prepared = true
  }

  private executeLine(index: number): Promise<boolean> {
    const token = this.generation
    this.publish({ status: this.intent === 'auto' ? 'playing' : 'stepping', line: index })
    const task = (async () => {
      const result = await this.options.driver.run(this.options.phases(index))
      if (token !== this.generation || result !== 'finished') return false
      this.frames[index] = this.options.capture()
      this.active = null
      const complete = index === this.options.total - 1
      this.publish({
        committedLine: index,
        line: index,
        status: complete ? 'complete' : this.intent === 'auto' ? 'playing' : 'ready',
      })
      return true
    })()
    this.active = task
    return task
  }

  next(): Promise<boolean> {
    // 操作准入在修改任何令牌/意图之前，避免夺走正在运行的单步。
    if (this.value.status === 'playing' || this.value.status === 'stepping') return Promise.resolve(false)
    if (this.value.status === 'complete') return Promise.resolve(false)
    this.intent = 'single'
    if (this.value.status === 'paused' && this.active) {
      this.publish({ status: 'stepping' })
      this.options.driver.resume()
      return this.active
    }
    this.ensurePrepared()
    return this.executeLine(this.value.committedLine + 1)
  }

  auto(): Promise<void> {
    if (this.value.status === 'stepping' || this.value.status === 'complete') return Promise.resolve()
    this.ensurePrepared()
    this.intent = 'auto'
    if (this.value.status === 'paused') {
      this.publish({ status: 'playing' })
      this.options.driver.resume()
    }
    if (this.loop) return this.loop
    const token = this.generation
    const task = (async () => {
      while (token === this.generation && this.intent === 'auto' && this.value.committedLine < this.options.total - 1) {
        const ok = await (this.active ?? this.executeLine(this.value.committedLine + 1))
        if (!ok) break
      }
    })()
    this.loop = task
    void task.finally(() => {
      if (this.loop === task) this.loop = null
    })
    return task
  }

  pause() {
    if (this.value.status !== 'playing' && this.value.status !== 'stepping') return
    this.intent = 'none'
    this.options.driver.pause()
    this.publish({ status: 'paused' })
  }

  prev(): boolean {
    if (this.value.status === 'playing' || this.value.status === 'stepping') return false
    if (this.value.line < 0) return false
    // 暂停在行中时，先回到上一条已提交边界；完整行则退一行。
    const target = this.active ? this.value.committedLine : this.value.committedLine - 1
    const frame = target < 0 ? this.initial : this.frames[target]
    if (frame === undefined) return false
    this.cancel()
    this.options.restore(frame)
    this.frames = this.frames.slice(0, target + 1)
    this.publish({ status: 'ready', line: target, committedLine: target })
    return true
  }

  dispose() {
    this.disposed = true
    this.cancel()
    this.frames = []
    this.initial = undefined
  }
}
