import test from 'node:test'
import assert from 'node:assert/strict'
import { PlaybackController } from './PlaybackController.ts'

class Driver {
  job = null
  paused = false
  runs = 0
  run(phases) {
    this.stop()
    this.runs++
    return new Promise(resolve => {
      this.job = { phases, resolve }
      phases[0]?.begin?.()
    })
  }
  pause() { if (this.job) this.paused = true }
  resume() { this.paused = false }
  finish() {
    assert.ok(this.job)
    assert.equal(this.paused, false)
    const job = this.job
    this.job = null
    for (const phase of job.phases) { phase.update?.(1, 1); phase.end?.() }
    job.resolve('finished')
  }
  stop() {
    const job = this.job
    this.job = null
    this.paused = false
    job?.resolve('cancelled')
  }
}

function fixture() {
  const driver = new Driver()
  let frame = 0
  const states = []
  const player = new PlaybackController({
    driver, total: 2,
    prepare: () => { frame = 0 },
    capture: () => frame,
    restore: value => { frame = value },
    phases: line => [{ dur: 100, end: () => { frame = line + 1 } }],
    onChange: state => states.push(state),
  })
  return { player, driver, states, frame: () => frame, setFrame: value => { frame = value } }
}
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() }

test('single step commits only after the row finishes, then restores the prior boundary', async () => {
  const f = fixture()
  f.player.reset()
  const first = f.player.next()
  assert.equal(f.player.state.status, 'stepping')
  assert.equal(f.player.state.committedLine, -1)
  f.driver.finish()
  assert.equal(await first, true)
  assert.equal(f.frame(), 1)
  assert.equal(f.player.state.status, 'ready')
  const second = f.player.next()
  f.driver.finish()
  await second
  assert.equal(f.player.state.status, 'complete')
  assert.equal(f.player.prev(), true)
  assert.equal(f.frame(), 1)
  assert.equal(f.player.state.line, 0)
  assert.equal(f.player.prev(), true)
  assert.equal(f.frame(), 0)
})

test('auto cannot steal a running single-step session', async () => {
  const f = fixture()
  const first = f.player.next()
  await f.player.auto()
  assert.equal(f.driver.runs, 1)
  assert.equal(f.player.state.status, 'stepping')
  f.driver.finish()
  await first
  assert.equal(f.player.state.status, 'ready')
  assert.equal(f.player.state.line, 0)
})

test('pause preserves the active row and auto resumes without leaving busy UI behind', async () => {
  const f = fixture()
  const task = f.player.auto()
  f.player.pause()
  assert.equal(f.player.state.status, 'paused')
  assert.equal(f.driver.paused, true)
  const resumed = f.player.auto()
  assert.equal(f.player.state.status, 'playing')
  assert.equal(f.driver.paused, false)
  f.driver.finish()
  await flush()
  assert.equal(f.driver.runs, 2)
  f.driver.finish()
  await Promise.all([task, resumed])
  assert.equal(f.player.state.status, 'complete')
})

test('next finishes only the paused row rather than restarting auto', async () => {
  const f = fixture()
  const auto = f.player.auto()
  f.player.pause()
  const row = f.player.next()
  f.driver.finish()
  await Promise.all([auto, row])
  assert.equal(f.driver.runs, 1)
  assert.equal(f.player.state.status, 'ready')
  assert.equal(f.player.state.line, 0)
})

test('prev while paused cancels the partial row and restores an atomic frame', async () => {
  const f = fixture()
  const auto = f.player.auto()
  f.setFrame(0.4)
  f.player.pause()
  assert.equal(f.player.prev(), true)
  await auto
  assert.equal(f.frame(), 0)
  assert.deepEqual(f.player.state, { status: 'ready', line: -1, committedLine: -1, total: 2 })
})

test('reset cancels an input transition and keeps later state updates out', async () => {
  const f = fixture()
  const task = f.player.startFresh(() => { f.setFrame(0.2); return 0 })
  f.player.pause()
  f.player.reset()
  await task
  assert.equal(f.frame(), 0)
  assert.equal(f.player.state.status, 'ready')
  const next = f.player.next()
  f.driver.finish()
  await next
  assert.equal(f.player.state.line, 0)
})

test('input animation baseline is semantic, not an interpolated input', async () => {
  const f = fixture()
  const task = f.player.startFresh(() => { f.setFrame(0.2); return 0 })
  f.driver.finish()
  await flush()
  f.player.pause()
  assert.equal(f.player.prev(), true)
  assert.equal(f.frame(), 1)
  assert.equal(f.player.prev(), true)
  assert.equal(f.frame(), 0)
  await task
})

test('refresh cancels stale work and first subsequent row begins at a clean boundary', async () => {
  const f = fixture()
  const old = f.player.auto()
  f.player.refresh(() => f.setFrame(9))
  await old
  assert.equal(f.frame(), 9)
  assert.equal(f.player.state.status, 'ready')
  const next = f.player.next()
  assert.equal(f.frame(), 0)
  f.driver.finish()
  await next
  assert.equal(f.frame(), 1)
})

test('dispose cancels pending work without late notifications', async () => {
  const f = fixture()
  const task = f.player.auto()
  const calls = f.states.length
  f.player.dispose()
  await task
  assert.equal(f.states.length, calls)
  assert.equal(f.driver.job, null)
})
