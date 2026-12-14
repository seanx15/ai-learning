import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// 应用由 Vite 解析无扩展名 import 和 JSON；这里只在测试进程里补上这两件事。
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context)
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.json')) return { format: 'json', source: readFileSync(fileURLToPath(url), 'utf8'), shortCircuit: true }
    return nextLoad(url, context)
  },
})
const {
  LAST_REPLAY,
  REPLAY,
  REPLAY_ACC,
  REPLAY_EPOCH,
  REPLAY_LOSS,
  REPLAY_LOSS_SMOOTH,
  REPLAY_STEPS,
  SNAPSHOTS,
  TRACE,
} = await import('./data.ts')
const { SNAPSHOT_MS, TraceReplay } = await import('./replay.ts')
hooks.deregister()

/** 假时钟：注入 TraceReplay，不碰全局计时器；按时间推进到期任务。 */
function fakeTimers() {
  let now = 0
  let nextId = 0
  const tasks = new Map()
  return {
    timers: {
      setTimeout: (cb, ms) => {
        const id = ++nextId
        tasks.set(id, { at: now + ms, cb })
        return id
      },
      clearTimeout: (id) => tasks.delete(id),
    },
    advance(ms) {
      const target = now + ms
      for (;;) {
        const due = [...tasks.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
        if (!due) break
        now = due[1].at
        tasks.delete(due[0])
        due[1].cb()
      }
      now = target
    },
    pending: () => tasks.size,
  }
}

test('100 张完整快照与回放规模', () => {
  assert.equal(REPLAY, 100)
  assert.equal(LAST_REPLAY, 99)
  assert.equal(TRACE.steps.length, 100)
  assert.equal(SNAPSHOTS.length, 100)
  assert.equal(REPLAY_STEPS.length, 100)
  assert.equal(REPLAY_STEPS[0], 1)
  assert.equal(REPLAY_STEPS.at(-1), 360_000)
  assert.equal(REPLAY_EPOCH[0], 1)
  assert.equal(REPLAY_EPOCH.at(-1), 6)
  assert.equal(REPLAY_ACC.length, 100)
  assert.equal(REPLAY_LOSS.length, 100)
  assert.equal(REPLAY_LOSS_SMOOTH.length, 100)
  // 按需解码：每个位置就是一张完整快照，同一张重复取是同一对象（缓存）。
  const p0 = SNAPSHOTS.at(0)
  assert.equal(SNAPSHOTS.at(0), p0)
  assert.deepEqual(p0.sizes, [784, 32, 10])
  assert.equal(SNAPSHOTS.at(LAST_REPLAY).W[1].length, 10 * 32)
})

test('初始状态：停在第一张快照，尚未播放', () => {
  const clock = fakeTimers()
  const replay = new TraceReplay(clock.timers)
  replay.reset()
  assert.deepEqual(replay.state, { status: 'ready', line: -1, committedLine: -1, total: 100 })
  assert.equal(replay.index, 0)
  assert.equal(replay.atEnd, false)
  assert.equal(clock.pending(), 0, '未播放时不排队定时器')
})

test('自动播放：固定节奏逐张前进，播到第 100 张自动停住', async () => {
  const clock = fakeTimers()
  const replay = new TraceReplay(clock.timers)
  replay.reset()
  const done = replay.auto()
  assert.equal(replay.state.status, 'playing')
  clock.advance(SNAPSHOT_MS - 1)
  assert.equal(replay.index, 0)
  clock.advance(1)
  assert.equal(replay.index, 1)
  assert.equal(replay.state.status, 'playing')
  // 直接推进到末尾：第 100 张后不再排队定时器。
  clock.advance(SNAPSHOT_MS * 200)
  await done
  assert.equal(replay.index, LAST_REPLAY)
  assert.equal(replay.state.status, 'complete')
  assert.equal(replay.atEnd, true)
  assert.equal(clock.pending(), 0)
  // 已经在末尾：auto 不再前进。
  await replay.auto()
  assert.equal(replay.index, LAST_REPLAY)
  assert.equal(replay.state.status, 'complete')
})

test('播放 / 暂停：暂停保留当前快照，继续后从原位置接着走', () => {
  const clock = fakeTimers()
  const replay = new TraceReplay(clock.timers)
  replay.reset()
  void replay.auto()
  clock.advance(SNAPSHOT_MS * 3)
  assert.equal(replay.index, 3)
  replay.stop()
  assert.equal(replay.state.status, 'ready')
  clock.advance(SNAPSHOT_MS * 10)
  assert.equal(replay.index, 3, '暂停期间不再前进')
  assert.equal(clock.pending(), 0)
  // 播放按钮从暂停处继续。
  replay.play()
  assert.equal(replay.state.status, 'playing')
  clock.advance(SNAPSHOT_MS)
  assert.equal(replay.index, 4)
  // 播放中再点一次：暂停；播放按钮不会继续排定时器。
  replay.play()
  assert.equal(replay.state.status, 'ready')
  assert.equal(clock.pending(), 0)
})

test('跳到末尾再播放会从第一张重新开始', async () => {
  const clock = fakeTimers()
  const replay = new TraceReplay(clock.timers)
  replay.reset()
  replay.seek(LAST_REPLAY)
  assert.equal(replay.index, LAST_REPLAY)
  assert.equal(replay.state.status, 'complete')
  assert.equal(replay.atEnd, true)
  replay.play()
  assert.equal(replay.index, 0)
  assert.equal(replay.state.status, 'playing')
  clock.advance(SNAPSHOT_MS)
  assert.equal(replay.index, 1)
  replay.stop()
})

test('重置、换样本、拖动滑块都会取消自动播放', async () => {
  const clock = fakeTimers()
  const replay = new TraceReplay(clock.timers)
  replay.reset()
  void replay.auto()
  clock.advance(SNAPSHOT_MS * 2)
  assert.equal(replay.index, 2)
  replay.reset()
  assert.equal(replay.index, 0)
  assert.equal(replay.state.status, 'ready')
  assert.equal(clock.pending(), 0, '旧定时器已清掉')
  clock.advance(SNAPSHOT_MS * 10)
  assert.equal(replay.index, 0)

  void replay.auto()
  clock.advance(SNAPSHOT_MS * 2)
  const before = replay.index
  replay.hold()
  assert.equal(replay.index, before, '换样本不动快照位置')
  assert.equal(replay.state.status, 'ready')
  assert.equal(clock.pending(), 0)
  clock.advance(SNAPSHOT_MS * 10)
  assert.equal(replay.index, before)

  void replay.auto()
  clock.advance(SNAPSHOT_MS * 2)
  replay.seek(42)
  assert.equal(replay.index, 42)
  assert.equal(replay.state.status, 'ready')
  assert.equal(clock.pending(), 0)
  clock.advance(SNAPSHOT_MS * 10)
  assert.equal(replay.index, 42, '拖动滑块后停在目标快照')
})

test('seek 越界钳制、非整数取整；停在末尾即 atEnd', () => {
  const clock = fakeTimers()
  const replay = new TraceReplay(clock.timers)
  replay.reset()
  replay.seek(5000)
  assert.equal(replay.index, LAST_REPLAY)
  assert.equal(replay.state.status, 'complete')
  replay.seek(-3)
  assert.equal(replay.index, 0)
  assert.equal(replay.state.status, 'ready')
  replay.seek(Number.NaN)
  assert.equal(replay.index, 0)
  replay.seek(12.6)
  assert.equal(replay.index, 13)
  replay.seek(99.4)
  assert.equal(replay.index, 99)
  assert.equal(replay.atEnd, true)
  assert.equal(clock.pending(), 0)
})

test('auto 的 promise 在播完、暂停或重置时都会结束', async () => {
  const clock = fakeTimers()
  const replay = new TraceReplay(clock.timers)
  replay.reset()
  const paused = replay.auto()
  clock.advance(SNAPSHOT_MS * 2)
  replay.stop()
  await paused
  assert.equal(replay.state.status, 'ready')
  const reset = replay.auto()
  clock.advance(SNAPSHOT_MS * 2)
  replay.reset()
  await reset
  assert.equal(replay.index, 0)
  assert.equal(replay.state.status, 'ready')
})

test('重置/换样本不改变快照内容：当前位置就是第 index 张完整快照', () => {
  const clock = fakeTimers()
  const replay = new TraceReplay(clock.timers)
  replay.reset()
  replay.seek(51)
  assert.equal(replay.index, 51)
  assert.equal(REPLAY_STEPS[replay.index], 180_000)
  assert.equal(REPLAY_ACC[replay.index], 0.9323)
  assert.equal(REPLAY_EPOCH[replay.index], 3)
})
