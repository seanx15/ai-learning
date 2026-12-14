/**
 * 感知机学习规则的播放会话：训练进度、说明文字和播放控制器的接线都在这里，不依赖 React。
 * 画布由外层给（KnobNet，或测试里的假画布），会话只通过 NetLike 这组方法驱动它。
 */
import type { Anim, Phase } from '../../../engine/anim'
import type { NetState, Snap } from '../../../engine/knobnet'
import { forward, step, type Params } from '../../../engine/models'
import { PlaybackController, type PlaybackState } from '../../../playback/PlaybackController'
import { COMBOS, MAX_STEPS, applyRule, initialParams, planSteps, rowsOf, targetsOf, type PresetName, type Row } from './rule'

/** 画布下方的说明文字：只记数据和状态，排版在 notes.ts。 */
export type Note =
  | { kind: 'idle'; wrong: number }
  | { kind: 'sample'; step: number; x: [number, number]; target: number }
  | { kind: 'verdict'; step: number; x: [number, number]; out: number; wrong: boolean }
  | { kind: 'done'; steps: number; wrong: number }
  | { kind: 'probe-start'; x: [number, number] }
  | { kind: 'probe'; x: [number, number]; target: number; out: number; wrong: boolean }

/** 真值表、输入空间图用到的数据。 */
export interface View {
  rows: Row[]
  /** 输出神经元的两个权重和偏置 */
  weights: [number, number, number]
  current: [number, number]
}

/** 播放控制器的一帧：画布状态加上训练进度。回退时两者一起恢复。 */
export interface Frame {
  net: NetState
  /** 下一个要处理的样本在 COMBOS 里的下标 */
  cursor: number
  /** 这次训练已经处理过的样本数 */
  steps: number
  /** 当前显示的输入 */
  inputs: number[]
  note: Note
}

/** 会话用到的画布能力，KnobNet 全部满足。 */
export interface NetLike {
  readonly anim: Anim
  setWeights(W: Float64Array[], b: Float64Array[]): void
  setInputs(x: ArrayLike<number>): void
  showPending(): void
  showLive(snap: Snap): void
  snapshot(): NetState
  restore(frame: NetState): void
  readWeights(): { W: Float64Array[]; b: Float64Array[] }
  phasesInput(snap: Snap): Phase[]
  phasesSum(l: number, snap: Snap): Phase[]
  phasesAct(l: number, snap: Snap): Phase[]
  phasesGrad(l: number, snap: Snap): Phase[]
  phasesUpdate(snap: Snap): Phase[]
}

export interface SessionHooks {
  onView(view: View): void
  onNote(note: Note): void
  onPreset(name: PresetName): void
  /** 播放状态变了；total 是这次运行计划执行的行数，随训练计划变化。 */
  onPlayback?(state: PlaybackState, total: number): void
}

function viewOf(p: Params, name: PresetName, x: number[]): View {
  return {
    rows: rowsOf(p, name),
    weights: [p.W[0][0], p.W[0][1], p.b[0][0]],
    current: [x[0], x[1]],
  }
}

/** 会话刚创建、还没运行时的画面数据。 */
export function initialView(): View {
  return viewOf(initialParams(), 'AND', [COMBOS[0][0], COMBOS[0][1]])
}

export interface Session {
  readonly controller: PlaybackController<Frame>
  /** 载入预设：设定目标，并恢复初始权重 */
  loadPreset(name: PresetName): void
  /** 回到当前预设的初始权重和第一个样本，尚未执行 */
  reset(): void
  /** 从预设的初始权重开始，播放一遍学习过程 */
  play(): void
  /** 点击输入开关：切换输入，只播一遍前向计算 */
  setInput(i: number, value: number): void
  /** 拖动旋钮后调用：权重随手改，训练从第一个样本重新算起 */
  weightsChanged(): void
  state(): PlaybackState
  line(): number
  /** 这次运行计划执行的行数：一行是一个样本 */
  lines(): number
  /** 训练进度，供测试核对；界面不读它 */
  progress(): { cursor: number; steps: number; mode: 'train' | 'probe' }
}

export function createSession(net: NetLike, hooks: SessionHooks): Session {
  let params: Params = initialParams()
  let preset: PresetName = 'AND'
  /** 训练进度：下一个样本的下标，以及这次训练已处理的样本数。点击开关的查看不改变它们。 */
  let cursor = 0
  let steps = 0
  let inputs: number[] = [COMBOS[0][0], COMBOS[0][1]]
  /** train：按样本顺序学习；probe：点击开关后只播一遍前向计算 */
  let mode: 'train' | 'probe' = 'train'
  let total = MAX_STEPS
  let inputMotion = false
  let note: Note = { kind: 'idle', wrong: 0 }

  const rows = (): Row[] => rowsOf(params, preset)
  const wrongRows = (): number => rows().filter((row) => row.mismatch).length
  const publishView = () => hooks.onView(viewOf(params, preset, inputs))
  const showNote = (next: Note) => {
    note = next
    hooks.onNote(next)
  }
  /** 这次运行要执行多少行：训练按计划，查看输入只播一遍前向。 */
  const replan = () => {
    total = mode === 'probe' ? 1 : planSteps(params, preset, cursor, steps)
    options.total = total
  }

  const snapshot = (): Snap => {
    const cache = forward(params, inputs, step)
    return { x: inputs.slice(), in: cache.in, a: cache.a }
  }

  /** 直接显示当前权重下的计算结果（载入预设、重置、拖动旋钮时用）。 */
  const showLive = () => {
    net.setWeights(params.W, params.b)
    net.setInputs(inputs)
    net.showLive(snapshot())
    publishView()
    showNote({ kind: 'idle', wrong: wrongRows() })
  }

  const reset = () => {
    mode = 'train'
    inputMotion = false
    params = initialParams()
    cursor = 0
    steps = 0
    inputs = [COMBOS[0][0], COMBOS[0][1]]
    replan()
    controller.refresh(showLive)
  }

  const loadPreset = (name: PresetName) => {
    preset = name
    hooks.onPreset(name)
    reset()
  }

  const play = () => {
    reset()
    controller.reset()
    void controller.auto()
  }

  const setInput = (i: number, value: number) => {
    const from = net.snapshot().inputs
    inputs[i] = value >= 0.5 ? 1 : 0
    mode = 'probe'
    inputMotion = true
    replan()
    publishView()
    showNote({ kind: 'probe-start', x: [inputs[0], inputs[1]] })
    void controller.startFresh(() => {
      net.setWeights(params.W, params.b)
      net.setInputs(inputs)
      net.showPending()
      // 回退边界使用目标输入；动画起始帧保留上一个开关位置。
      const baseline = net.snapshot()
      net.restore({ ...baseline, inputs: from })
      return { net: baseline, cursor, steps, inputs: inputs.slice(), note }
    })
  }

  const weightsChanged = () => {
    const w = net.readWeights()
    params = { sizes: [2, 1], W: w.W, b: w.b }
    mode = 'train'
    cursor = 0
    steps = 0
    replan()
    controller.refresh(showLive)
  }

  /** 一行执行完：把画布上的权重和训练进度记下来。动画被取消时不会走到这里。 */
  const commitLine = () => {
    const w = net.readWeights()
    params = { sizes: [2, 1], W: w.W, b: w.b }
    if (mode !== 'train') return
    const [x1, x2] = COMBOS[cursor]
    inputs = [x1, x2]
    cursor = (cursor + 1) % COMBOS.length
    steps += 1
  }

  const prepare = () => {
    mode = 'train'
    inputMotion = false
    replan()
    net.setWeights(params.W, params.b)
    net.setInputs(inputs)
    net.showPending()
    publishView()
    showNote({ kind: 'idle', wrong: wrongRows() })
  }

  const capture = (): Frame => ({ net: net.snapshot(), cursor, steps, inputs: inputs.slice(), note })

  const restore = (frame: Frame) => {
    net.restore(frame.net)
    const w = net.readWeights()
    params = { sizes: [2, 1], W: w.W, b: w.b }
    cursor = frame.cursor
    steps = frame.steps
    inputs = frame.inputs.slice()
    publishView()
    showNote(frame.note)
  }

  /** 一行：一个样本的前向计算、与目标比较，不符时亮出更新量并转动旋钮。 */
  const phases = (): Phase[] => {
    const probe = mode === 'probe'
    const x: [number, number] = probe ? [inputs[0], inputs[1]] : [COMBOS[cursor][0], COMBOS[cursor][1]]
    const target = targetsOf(preset)[COMBOS.findIndex(([a1, a2]) => a1 === x[0] && a2 === x[1])]
    const cache = forward(params, x, step)
    const out = cache.a[0][0]
    const snap: Snap = { x: [x[0], x[1]], in: cache.in, a: cache.a }
    const list: Phase[] = []
    if (inputMotion || inputs[0] !== x[0] || inputs[1] !== x[1]) list.push(...net.phasesInput(snap))
    list.push(...net.phasesSum(0, snap), ...net.phasesAct(0, snap))
    if (probe) {
      list.push({ dur: 0, begin: () => showNote({ kind: 'probe', x, target, out, wrong: out !== target }) })
    } else {
      const step = steps + 1
      showNote({ kind: 'sample', step, x, target })
      const next = applyRule(params, x, target)
      const changed = next.W[0].some((v, i) => v !== params.W[0][i]) || next.b[0][0] !== params.b[0][0]
      list.push({ dur: 0, begin: () => showNote({ kind: 'verdict', step, x, out, wrong: changed }) })
      if (changed) {
        const updated: Snap = { ...snap, W: next.W, b: next.b }
        list.push(...net.phasesGrad(0, updated), ...net.phasesUpdate(updated))
      }
    }
    list.push({ dur: 0, end: () => { commitLine(); publishView() } })
    return list
  }

  const onChange = (state: PlaybackState) => {
    hooks.onPlayback?.(state, total)
    if (state.status !== 'complete' || mode !== 'train') return
    showNote({ kind: 'done', steps, wrong: wrongRows() })
  }

  // 总行数随训练计划变化：prepare 和 replan 把它写回这个选项对象，控制器每执行一行都重新读。
  const options = { driver: net.anim, total: MAX_STEPS, prepare, capture, restore, phases, onChange }
  const controller = new PlaybackController<Frame>(options)

  reset()

  return {
    controller,
    loadPreset,
    reset,
    play,
    setInput,
    weightsChanged,
    state: () => ({ ...controller.state, total }),
    line: () => controller.state.line,
    lines: () => total,
    progress: () => ({ cursor, steps, mode }),
  }
}
