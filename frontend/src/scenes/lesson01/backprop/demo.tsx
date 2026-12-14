import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Check, Play, RotateCcw, X } from 'lucide-react'
import katex from 'katex'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Phase } from '../../../engine/anim'
import { KnobNet, readPalette, type NetState, type Snap, type UnitInfo } from '../../../engine/knobnet'
import type { Params } from '../../../engine/models'
import { forward, sigmoid } from '../../../engine/models'
import { PlaybackController, type PlaybackState } from '../../../playback/PlaybackController'
import type { DemoHandle, DemoProps } from '../../../types'
import { DemoCard, DemoCards, SpaceLegend } from '../../../ui/DemoCards'
import { ActivationPanel } from '../neuron/ActivationPanel'
import { DeltaPanel } from './DeltaPanel'
import { LossPanel } from './LossPanel'
import { OutputSpace } from './OutputSpace'
import { KNOB_LAYOUT, placeKnobs } from './layout'
import { DEFAULT_SAMPLE, INITIAL, LINE, LINES, SAMPLES, cloneParams, describe, lossAfter, sampleLoss, stepSnapshot, type StepValues } from './model'

const INITIAL_PLAYBACK: PlaybackState = { status: 'ready', line: -1, committedLine: -1, total: LINES }
const IDLE_UNIT: UnitInfo = { label: 'a_{k=1}', activation: 'sigmoid', inShown: 0, inKnown: false, aShown: 0, aKnown: false }

/**
 * 下方卡片：激活函数、误差与修正误差、损失、两张输入空间、真值表。
 * 最小栏宽 250px（和隐藏表示、梯度下降一致）：窄屏下层叠而不是压成 210px，
 * 激活函数卡的长标题（a_{k=1} = g(in_{k=1})）不会被迫换行挤掉图表高度。
 */
const BOTTOM_MIN = 250
const TRUTH_FONT = 'clamp(12px, 1.7cqi, 17px)'
/** 真值表单元格：左右只留 2px，窄卡片下六列数字仍放得下。 */
const CELL = 'px-0.5 py-1' 
/** 真值表表头：输入 a_{i=1}、a_{i=2}，输出 a_{k=1}、a_{k=2}，末列是目标（进位、本位和）。 */
const TRUTH_HEADERS = [
  { key: 'i1', html: katex.renderToString('a_{i=1}', { throwOnError: false }) },
  { key: 'i2', html: katex.renderToString('a_{i=2}', { throwOnError: false }) },
  { key: 'k1', html: katex.renderToString('a_{k=1}', { throwOnError: false }) },
  { key: 'k2', html: katex.renderToString('a_{k=2}', { throwOnError: false }) },
  { key: 'target', html: '目标' },
]

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

/** 真值表第一列：这一行的两个输出是否都与目标相符。 */
function Mark({ ok }: { ok: boolean }) {
  const Icon = ok ? Check : X
  return (
    <>
      <Icon className={cx('mx-auto size-[1.1em]', ok ? 'text-pos' : 'text-neg')} strokeWidth={3} aria-hidden />
      <span className="sr-only">{ok ? '与目标相符' : '与目标不符'}</span>
    </>
  )
}

/**
 * 代码面板的每一行对应一段动画：绑定当前样本的输入、前向四行、损失、输出层修正误差、回流、
 * 隐藏层修正误差、两层各自的修正量、更新。一次训练步只用当前样本，没有循环和累加。
 */
const PHASES: ((net: KnobNet, snap: Snap, after: number) => Phase[])[] = [
  // 0 定义函数：把输入开关拨到当前样本的 a_i
  (net, snap) => net.phasesInput(snap),
  // 1 in_j = a_i @ W_j + W_0j
  (net, snap) => net.phasesSum(0, snap),
  // 2 a_j = sigmoid(in_j)
  (net, snap) => net.phasesAct(0, snap),
  // 3 in_k = a_j @ W_k + W_0k
  (net, snap) => net.phasesSum(1, snap),
  // 4 a_k = sigmoid(in_k)
  (net, snap) => net.phasesAct(1, snap),
  // 5 E = 0.5 * ((t - a_k) ** 2).sum()
  (net, snap) => net.phasesLoss(snap),
  // 6 d_k = (t - a_k) * a_k * (1 - a_k)
  (net, snap) => net.phasesDelta(1, snap),
  // 7 back = d_k @ W_k.T
  (net, snap) => net.phasesProp(1, snap),
  // 8 d_j = back * a_j * (1 - a_j)
  (net, snap) => net.phasesDelta(0, snap),
  // 9 dW_j、dW_0j：隐藏层权重与偏置上的更新量
  (net, snap) => net.phasesGrad(0, snap),
  // 10 dW_k、dW_0k：输出层权重与偏置上的更新量
  (net, snap) => net.phasesGrad(1, snap),
  // 11 更新全部参数；旋钮转到新值之后，损失表跟着变到当前样本更新后的 E。
  (net, snap, after) => [...net.phasesUpdate(snap), ...net.phasesLoss({ ...snap, loss: after })],
]

interface View {
  sample: number
  /** 当前样本这一步算出来的量（用更新前的权重），卡片和画布上的 Δ、Err 一致 */
  step: StepValues
  /** 当前权重下当前样本的损失 E */
  loss: number
  /** 每个完成步之后当前样本的损失；第 0 项是开始训练前的损失 */
  history: number[]
  line: number
  /** 当前权重：两张输入空间卡片要按它算输出区域 */
  weights: Params
}

export interface BackpropHandle extends DemoHandle {
  /** 切换当前样本 */
  setSample(index: number): void
  /** 恢复初始权重 */
  resetWeights(): void
  /** 从头播放一遍训练步 */
  play(): void
}

/** 计算、播放控制和绘制分别管理；画布上的旋钮、开关和样本按钮走同一组参数更新入口。 */
export const BackpropDemo = forwardRef<BackpropHandle, DemoProps>(function BackpropDemo({ onPlayback, speed, theme, code }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const netRef = useRef<KnobNet | null>(null)
  const controllerRef = useRef<PlaybackController<NetState> | null>(null)
  const params = useRef<Params>(cloneParams(INITIAL))
  /** 这一步开始时的权重；最后一行更新参数后，卡片仍显示这一步算出的量。 */
  const stepParams = useRef<Params>(cloneParams(INITIAL))
  const sampleRef = useRef(DEFAULT_SAMPLE)
  const historyRef = useRef<number[]>([sampleLoss(INITIAL, SAMPLES[DEFAULT_SAMPLE])])
  const callback = useRef(onPlayback)
  callback.current = onPlayback
  const [view, setView] = useState<View>(() => ({
    sample: DEFAULT_SAMPLE,
    step: describe(INITIAL, SAMPLES[DEFAULT_SAMPLE]),
    loss: sampleLoss(INITIAL, SAMPLES[DEFAULT_SAMPLE]),
    history: historyRef.current.slice(),
    line: -1,
    weights: { sizes: INITIAL.sizes, W: INITIAL.W.map((w) => w.slice()), b: INITIAL.b.map((b) => b.slice()) },
  }))
  /** 引擎跟踪的输出神经元状态，驱动下方常驻的激活函数面板。 */
  const [unit, setUnit] = useState<UnitInfo>(IDLE_UNIT)
  /** 自动训练开关；用 ref 让播放回调读到最新值。 */
  const [autoTrain, setAutoTrain] = useState(false)
  const autoTrainRef = useRef(false)
  const autoTimer = useRef<number | null>(null)
  /** 自动训练时卡片按"最后一行执行完"显示；逐行播放时为空。 */
  const lineOverride = useRef<number | null>(null)
  const graphId = useId()

  const updateView = () => {
    const sample = sampleRef.current
    setView({
      sample,
      step: describe(stepParams.current, SAMPLES[sample]),
      loss: sampleLoss(params.current, SAMPLES[sample]),
      history: historyRef.current.slice(),
      line: lineOverride.current ?? controllerRef.current?.state.line ?? -1,
      weights: { sizes: INITIAL.sizes, W: params.current.W.map((w) => w.slice()), b: params.current.b.map((b) => b.slice()) },
    })
  }

  /** 改权重之后，损失曲线从当前样本在新权重下的损失重新开始；换样本保留已完成步数。 */
  const beginHistory = () => {
    historyRef.current = [sampleLoss(params.current, SAMPLES[sampleRef.current])]
  }

  /** 参数变更后直接展示新结果；下一次单步从第一行重新演示。 */
  const refresh = () => {
    const net = netRef.current
    if (!net) return
    // 回到"尚未执行"画面：自动训练留下的行号覆盖一并清掉，卡片不该再显示成已算出。
    lineOverride.current = null
    controllerRef.current?.refresh(() => {
      const sample = SAMPLES[sampleRef.current]
      stepParams.current = params.current
      const snap = stepSnapshot(params.current, sample)
      net.setWeights(params.current.W, params.current.b)
      net.setInputs(sample.x)
      net.showLive(snap)
      // 直接展示结果时，损失表也直接显示当前样本的损失。
      net.restore({ ...net.snapshot(), lossShown: snap.loss ?? 0 })
      updateView()
    })
  }

  const setSample = (index: number) => {
    if (index < 0 || index >= SAMPLES.length || index === sampleRef.current) return
    sampleRef.current = index
    netRef.current?.setInputs(SAMPLES[index].x)
    // 自动训练中换样本：快速训练循环下一步就会用新样本，这里不动。
    if (autoTrainRef.current) {
      updateView()
      return
    }
    // 先拨开关再 reset：reset 的 prepare 会保留当前开关位置，点一下就能看到 0/1 的改变，
    // 起始画面和回退边界也都用新样本的输入。
    controllerRef.current?.reset()
  }

  const resetWeights = () => {
    params.current = cloneParams(INITIAL)
    beginHistory()
    refresh()
  }

  const play = () => {
    const controller = controllerRef.current
    if (!controller) return
    lineOverride.current = null
    controller.reset()
    void controller.auto()
  }

  /**
   * 自动训练的一步：不逐行播动画，直接用当前样本算出新权重和更新后的 E，
   * 再用一段短动画把旋钮转过去、损失表降到新值，然后切到下一个样本继续——连起来看损失怎么下降。
   * 每一步只更新当前样本一次，没有对其它样本的累加。
   */
  const fastStep = () => {
    const net = netRef.current
    if (!net || autoTimer.current !== null) return
    const sample = SAMPLES[sampleRef.current]
    const snap = stepSnapshot(params.current, sample)
    const after = lossAfter(snap, sample)
    stepParams.current = params.current
    params.current = { sizes: INITIAL.sizes, W: snap.W!, b: snap.b! }
    // 曲线记录这一步所用样本更新后的 E；与损失卡片的读数一致。
    historyRef.current = [...historyRef.current, after]
    // 卡片直接显示这一步算出的量（相当于逐行播到最后一行）。
    lineOverride.current = LINES - 1
    net.setInputs(sample.x)
    net.showLive({ ...snap, x: sample.x })
    updateView()
    void net.anim.run([...net.phasesUpdate(snap), ...net.phasesLoss({ ...snap, loss: after })]).then(() => {
      if (!autoTrainRef.current) return
      autoTimer.current = window.setTimeout(() => {
        autoTimer.current = null
        if (!autoTrainRef.current) return
        sampleRef.current = (sampleRef.current + 1) % SAMPLES.length
        net.setInputs(SAMPLES[sampleRef.current].x)
        lineOverride.current = null
        fastStep()
      }, 60)
    })
  }

  /** 自动训练：连续做逐样本更新，每步用当前样本更新一次并换到下一个样本；再点一下停止。 */
  const toggleAuto = () => {
    const next = !autoTrainRef.current
    autoTrainRef.current = next
    setAutoTrain(next)
    if (autoTimer.current !== null) {
      window.clearTimeout(autoTimer.current)
      autoTimer.current = null
    }
    // 自动训练时不逐行播动画，直接快进把旋钮转到新值、损失表降到新值（一步约 0.25 秒）。
    netRef.current?.anim.setSpeed(next ? Math.max(speed, 5) : speed)
    if (next) {
      // 停掉逐行动画，进入快速训练。
      controllerRef.current?.pause()
      fastStep()
    }
  }

  useImperativeHandle(ref, () => ({
    reset: () => controllerRef.current?.reset(),
    next: () => controllerRef.current?.next() ?? Promise.resolve(false),
    prev: () => {
      const controller = controllerRef.current
      if (!controller) return false
      const before = controller.state
      const ok = controller.prev()
      // 最后一行已提交时回退，这一步的损失记录一并撤销。
      if (ok && before.status === 'complete') historyRef.current = historyRef.current.slice(0, -1)
      if (ok) updateView()
      return ok
    },
    auto: () => controllerRef.current?.auto() ?? Promise.resolve(),
    stop: () => controllerRef.current?.pause(),
    state: () => controllerRef.current?.state ?? INITIAL_PLAYBACK,
    line: () => controllerRef.current?.state.line ?? -1,
    lines: () => LINES,
    setSample,
    resetWeights,
    play,
  }))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const net = new KnobNet(canvas, {
      // 下半层的偏置旋钮画在圆的左下方，底部多留一点空间。
      width: 900, height: 480, padX: 100, top: 120, bottom: 110,
      sizes: INITIAL.sizes, activation: 'sigmoid',
      // 偏置是每个神经元左上角的旋钮：隐藏层的偏置写作 w_{i=0,j}，输出层的偏置写作 w_{j=0,k}。
      biasNode: false, biasIds: ['i=0', 'j=0'],
      inputLabels: ['a_{i=1}', 'a_{i=2}'], unitLabels: [['a_{j=1}', 'a_{j=2}'], ['a_{k=1}', 'a_{k=2}']],
      showWeights: true,
      // 加权和由下方的激活函数卡片给出，画布上不再重复标注。
      showUnitIn: false,
      loss: true, lossMax: 0.6,
      trackUnit: { layer: 1, index: 0 },
      onTrackUnit: setUnit,
      // 点画布上任一神经元：下方的激活函数图像跟着换。
      onUnitClick: (layer, index) => net.setTrackUnit(layer, index),
      onWeights: () => {
        const w = net.readWeights()
        params.current = { sizes: INITIAL.sizes, W: w.W, b: w.b }
        beginHistory()
        refresh()
      },
      onInput: (i, v) => {
        const x = SAMPLES[sampleRef.current].x.slice()
        x[i] = v >= 0.5 ? 1 : 0
        setSample(SAMPLES.findIndex((s) => s.x[0] === x[0] && s.x[1] === x[1]))
      },
    })
    placeKnobs(net, KNOB_LAYOUT)
    netRef.current = net
    const controller = new PlaybackController<NetState>({
      driver: net.anim,
      total: LINES,
      prepare: () => {
        lineOverride.current = null
        const from = net.snapshot().inputs
        const sample = SAMPLES[sampleRef.current]
        stepParams.current = params.current
        net.setWeights(params.current.W, params.current.b)
        net.setInputs(sample.x)
        net.showPending()
        // 第一行把开关拨到样本值；起始画面保留上一个位置，回退时不会停在滑动中途。
        net.restore({ ...net.snapshot(), inputs: from, lossShown: 0 })
        updateView()
      },
      capture: () => net.snapshot(),
      restore: (frame) => {
        // 回退到控制器保存的帧：自动训练留下的行号覆盖不再适用。
        lineOverride.current = null
        net.restore(frame)
        const w = net.readWeights()
        params.current = { sizes: INITIAL.sizes, W: w.W, b: w.b }
        stepParams.current = params.current
        updateView()
      },
      phases: (row) => {
        // 一次训练步的快照始终按这一步开始时的权重和当前样本算；更新只在最后一行发生。
        const sample = SAMPLES[sampleRef.current]
        const snap = stepSnapshot(stepParams.current, sample)
        return PHASES[row](net, snap, lossAfter(snap, sample))
      },
      onChange: (state) => {
        // 控制器驱动的逐行/连续播放接管画面：自动训练留下的行号覆盖不再适用。
        if (state.status === 'stepping' || state.status === 'playing') lineOverride.current = null
        // 自动训练停下后直接点「下一行」：控制器沿用之前的 prepared 状态、不会重新 prepare，
        // 这一步要从当前权重（自动训练后的权重）起算，卡片与快照才和画布一致。
        if ((state.status === 'stepping' || state.status === 'playing') && state.line === 0) stepParams.current = params.current
        if (state.status === 'complete') {
          // 最后一行执行完，画布上的权重就是这一步的新权重。
          const w = net.readWeights()
          params.current = { sizes: INITIAL.sizes, W: w.W, b: w.b }
          // 曲线记下这一步所用样本更新后的 E，与损失卡片读数一致。
          historyRef.current = [...historyRef.current, sampleLoss(params.current, SAMPLES[sampleRef.current])]
        }
        updateView()
        callback.current?.(state)
      },
    })
    controllerRef.current = controller
    // 保留只读测试入口；应用本身不通过它管理状态。
    ;(canvas as HTMLCanvasElement & { __net?: KnobNet }).__net = net
    // 开关一开始就在当前样本的位置；换样本之后，第一行才把它们拨过去。
    net.setInputs(SAMPLES[DEFAULT_SAMPLE].x)
    controller.reset()
    return () => {
      if (autoTimer.current !== null) {
        window.clearTimeout(autoTimer.current)
        autoTimer.current = null
      }
      controller.dispose()
      net.destroy()
      controllerRef.current = null
      netRef.current = null
      delete (canvas as HTMLCanvasElement & { __net?: KnobNet }).__net
    }
    // 图形实例只在挂载/卸载时创建释放，动态值都从 refs 读取。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { netRef.current?.anim.setSpeed(speed) }, [speed])
  useEffect(() => { netRef.current?.setPalette(readPalette()) }, [theme])

  // 演示自身就是尺寸容器：cqi 以演示宽度为基准，不依赖外层是否声明了容器。
  return (
    <div className="flex min-w-0 flex-col gap-3" style={{ containerType: 'inline-size' }}>
      <div className="flex flex-wrap items-center gap-2" data-demo-controls>
        {SAMPLES.map((s, i) => (
          <Button
            key={i}
            type="button"
            variant={view.sample === i ? 'default' : 'outline'}
            size="sm"
            data-sample={i}
            aria-pressed={view.sample === i}
            onClick={() => setSample(i)}
          >
            样本 {i + 1}：({s.x[0]}, {s.x[1]}) → ({s.t[0]}, {s.t[1]})
          </Button>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={play} aria-label="从头播放一遍训练步" title="从头播放一遍训练步">
          <Play className="size-4" aria-hidden />
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={resetWeights} aria-label="恢复初始权重" title="恢复初始权重">
          <RotateCcw className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-demo-controls>
        {/* 手点太慢：打开后连续训练，一步完成自动换到下一个样本。 */}
        <Button type="button" variant={autoTrain ? 'default' : 'outline'} size="sm" aria-pressed={autoTrain} onClick={toggleAuto}>
          {autoTrain ? '停止训练' : '自动训练'}
        </Button>
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">拖动旋钮可调节权重，旋钮下方标出当前取值；点击画布上的开关或样本按钮切换当前样本；点击神经元查看它的激活函数。下方控制条逐行执行一次训练步——一次只用当前样本的 a_i 与 t 做前向、反向并更新一次参数；损失卡片里的 E 是当前样本的损失，曲线记录每步更新后当前样本的损失；"自动训练"不逐行播动画，直接按当前样本逐个快速更新，每步换一个样本演示。</p>
      </div>
      <div className="min-w-0">
        {/* 交互提示写在画布上方：不挂原生 title（悬停浮层会盖住网络图），aria-label 保留给读屏。 */}
        <canvas ref={canvasRef} className="w-full" role="img" aria-label="两层网络：拖动旋钮调节权重，点击输入开关切换当前样本，点击神经元查看它的激活函数" />
      </div>
      {/* 单步控制条 + 代码面板放在画布与下方 6 张卡片之间，逐行播放时和高亮的代码行同屏。 */}
      {code}
      {/* 激活函数、误差与修正误差、损失、两张输入空间图和真值表都在画布下方，互不遮挡；
          六张卡片共用同一套 Card 槽位与最大化按钮，同一时间只最大化一张。 */}
      <DemoCards minColumn={BOTTOM_MIN} maxColumns={3}>
        <ActivationPanel key="activation" info={unit} theme={theme} id={graphId} />
        <DeltaPanel key="delta" step={view.step} line={view.line} />
        <LossPanel key="loss" loss={view.loss} known={view.line >= LINE.loss} history={view.history} />
        {/* 每个输出神经元在输入空间里的输出区域：训练时区域朝目标形状变化，学习效果一眼可见。 */}
        {[0, 1].map((k) => (
          <DemoCard
            key={`output-space-${k + 1}`}
            cardKey={`output-space-${k + 1}`}
            data-output-space={k === 0 ? 'k=1' : 'k=2'}
            title="输入空间"
            description={<span dangerouslySetInnerHTML={{ __html: katex.renderToString(`a_{k=${k + 1}}`, { throwOnError: false }) }} />}
            footer={<SpaceLegend />}
          >
            <OutputSpace
              label={`a_{k=${k + 1}}`}
              value={(a1, a2) => forward(view.weights, [a1, a2], sigmoid).a[1][k]}
              samples={SAMPLES.map((s) => ({ a1: s.x[0], a2: s.x[1], target: s.t[k] }))}
              current={SAMPLES[view.sample].x}
            />
          </DemoCard>
        ))}
        <DemoCard
          key="truth-table"
          cardKey="truth-table"
          title="真值表"
          description="四种输入组合"
          /* 表格比图表密：左右只留 2px（保持原来撑满卡片的效果），六列在窄卡片里仍放得下；
             Table 自带一个可横向滚动的包装 div，让它占满剩余高度，表格才能继续铺满卡片。 */
          contentClassName="px-0.5 [&>[data-slot=table-container]]:h-full"
        >
          <Table className="truth h-full w-full table-fixed border-collapse text-center tabular-nums" style={{ fontSize: TRUTH_FONT }}>
            <TableCaption className="sr-only">四种输入组合在当前权重下的两个输出与目标</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className={`${CELL} w-[1.5em] px-0`}>
                  <span className="sr-only">是否与目标相符</span>
                </TableHead>
                {TRUTH_HEADERS.map((h) => (
                  <TableHead key={h.key} scope="col" className={`${CELL} h-auto text-center font-normal text-muted-foreground`} dangerouslySetInnerHTML={{ __html: h.html }} />
                ))}
              </TableRow>
            </TableHeader>
            {/* 任一输出与目标不符就整行浅底、不符的输出标成强调色，和输入空间卡片里的红圈一一对应。 */}
            <TableBody>
              {SAMPLES.map((s, i) => {
                const out = forward(view.weights, s.x, sigmoid).a[1]
                const bad = [0, 1].filter((k) => (out[k] >= 0.5) !== (s.t[k] >= 0.5))
                const mismatch = bad.length > 0
                const current = view.sample === i
                return (
                  <TableRow key={i} data-mismatch={mismatch} data-current={current ? true : undefined} className="data-[mismatch=true]:bg-neg/10 data-[mismatch=true]:hover:bg-neg/10">
                    <TableCell className={`${CELL} px-0`}><Mark ok={!mismatch} /></TableCell>
                    <TableCell className={cx(CELL, current && 'bg-pos/10')}>{s.x[0]}</TableCell>
                    <TableCell className={cx(CELL, current && 'bg-pos/10')}>{s.x[1]}</TableCell>
                    {[0, 1].map((k) => (
                      <TableCell key={k} className={cx(CELL, current && 'bg-pos/10', bad.includes(k) && 'font-semibold text-neg')}>
                        {out[k] >= 0.5 ? 1 : 0}
                      </TableCell>
                    ))}
                    <TableCell className={cx(CELL, current && 'bg-pos/10', 'text-muted-foreground')}>{`${s.t[0]}, ${s.t[1]}`}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </DemoCard>
      </DemoCards>
    </div>
  )
})
