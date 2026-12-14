/** 一段动画：时长、开始、逐帧更新（e 是缓动后的进度，t 是线性进度）、结束。 */
export interface Phase {
  dur: number
  begin?: () => void
  update?: (e: number, t: number) => void
  end?: () => void
  t0?: number
}

export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)

export type AnimResult = 'finished' | 'cancelled'

/**
 * 帧调度器。默认用全局的 requestAnimationFrame；
 * 测试里注入自己的实现，就不用改全局（单进程跑多个测试文件时，全局替身会互相覆盖）。
 */
export interface FrameScheduler {
  requestAnimationFrame(callback: (now: number) => void): number
  cancelAnimationFrame(id: number): void
}

interface Session {
  queue: Phase[]
  cur: Phase | null
  elapsed: number
  lastNow: number | null
  paused: boolean
  raf: number
  done: (result: AnimResult) => void
}

/** 串行动画。暂停保留进度；stop 取消会话，不补执行剩余 update/end。 */
export class Anim {
  onFrame: (() => void) | null = null
  private readonly scheduler: FrameScheduler
  private session: Session | null = null
  private speed = 1

  constructor(scheduler?: Partial<FrameScheduler>) {
    this.scheduler = {
      requestAnimationFrame: scheduler?.requestAnimationFrame ?? ((callback) => requestAnimationFrame(callback)),
      cancelAnimationFrame: scheduler?.cancelAnimationFrame ?? ((id) => cancelAnimationFrame(id)),
    }
  }

  setSpeed(s: number) {
    if (!Number.isFinite(s) || s <= 0) throw new RangeError('Animation speed must be positive and finite')
    this.speed = s
  }

  /** 运行或暂停中的会话都算忙碌，不能靠当前是否排了 RAF 判断。 */
  get busy() {
    return this.session !== null
  }

  get paused() {
    return this.session?.paused ?? false
  }

  /** 新任务先取消旧任务。调用方只应在 finished 后提交行号/历史状态。 */
  run(phases: Phase[]): Promise<AnimResult> {
    this.stop()
    if (!phases.length) return Promise.resolve('finished')
    return new Promise((resolve) => {
      const s: Session = {
        queue: phases.slice(), cur: null, elapsed: 0, lastNow: null,
        paused: false, raf: 0, done: resolve,
      }
      this.session = s
      this.schedule(s)
    })
  }

  pause() {
    const s = this.session
    if (!s || s.paused) return
    s.paused = true
    s.lastNow = null
    if (s.raf) this.scheduler.cancelAnimationFrame(s.raf)
    s.raf = 0
  }

  resume() {
    const s = this.session
    if (!s || !s.paused) return
    s.paused = false
    // 恢复后的首帧重新锚定时钟，不把暂停期间算进 elapsed。
    s.lastNow = null
    this.schedule(s)
  }

  stop() {
    const s = this.session
    if (s) this.finish(s, 'cancelled')
  }

  private finish(s: Session, result: AnimResult) {
    if (this.session !== s) return
    this.session = null
    if (s.raf) this.scheduler.cancelAnimationFrame(s.raf)
    s.raf = 0
    s.queue = []
    s.cur = null
    s.done(result)
  }

  private schedule(s: Session) {
    if (this.session !== s || s.paused || s.raf) return
    s.raf = this.scheduler.requestAnimationFrame((now) => this.tick(s, now))
  }

  private tick(s: Session, now: number) {
    if (this.session !== s || s.paused) return
    s.raf = 0
    if (!s.cur) {
      const next = s.queue.shift()
      if (!next) {
        this.finish(s, 'finished')
        return
      }
      s.cur = next
      s.elapsed = 0
      s.lastNow = now
      next.begin?.()
      if (this.session !== s || s.paused) return
    } else {
      if (s.lastNow !== null) s.elapsed += Math.max(0, now - s.lastNow) * this.speed
      s.lastNow = now
    }
    const c = s.cur
    const t = c.dur > 0 ? Math.min(1, s.elapsed / c.dur) : 1
    c.update?.(ease(t), t)
    if (this.session !== s || s.paused) return
    if (t >= 1) {
      // 先提交阶段结束，再调用可能重入 pause/stop/run 的外部回调。
      s.cur = null
      s.elapsed = 0
      s.lastNow = null
      c.end?.()
      if (this.session !== s) return
    }
    this.onFrame?.()
    if (this.session !== s) return
    if (s.cur || s.queue.length) this.schedule(s)
    else this.finish(s, 'finished')
  }
}
