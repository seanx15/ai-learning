import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Check, Play, X } from 'lucide-react'
import katex from 'katex'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Surface3D, ViewSwitch } from '../../../charts/Surface3D'
import { KnobNet, readPalette, WMIN, WMAX, type NetState, type Snap, type UnitInfo } from '../../../engine/knobnet'
import { forward, step, type Params } from '../../../engine/models'
import { PlaybackController, type PlaybackState } from '../../../playback/PlaybackController'
import type { DemoHandle, DemoProps } from '../../../types'
import { DemoCard, DemoCards, SpaceLegend } from '../../../ui/DemoCards'
import { ActivationPanel } from './ActivationPanel'
import { InputSpacePlot, type PlotPoint } from './InputSpacePlot'

const COMBOS: [number, number][] = [[0, 0], [0, 1], [1, 0], [1, 1]]
const LINES = 2
const INITIAL_PLAYBACK: PlaybackState = { status: 'ready', line: -1, committedLine: -1, total: LINES }
const IDLE_UNIT: UnitInfo = { label: 'y', activation: 'step', inShown: 0, inKnown: false, aShown: 0, aKnown: false }
/** 输入空间卡片右上角的分界直线方程，与正文记号一致：输入 x₁、x₂，权重 w₁、w₂，偏置权重 w₀。 */
const BOUNDARY_TEX = katex.renderToString('w_1 x_1 + w_2 x_2 + w_0 = 0', { throwOnError: false })

/** 下方三栏：激活函数、输入空间图、真值表。最小栏宽 210px，栏宽不足时自动换行。 */
const BOTTOM_MIN = 210
const TRUTH_FONT = 'clamp(13px, 1.7cqi, 18px)'
/** 真值表单元格：左右只留 2px，窄卡片下六列数字仍放得下。 */
const CELL = 'px-0.5 py-1' 

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** 预设：权重取 1、1，偏置取 b。 */
export type PresetName = 'AND' | 'OR'
const PRESETS: Record<PresetName, number> = { AND: -1.5, OR: -0.5 }
/** 两个预设的目标输出，顺序与 COMBOS 一致。 */
const TARGETS: Record<PresetName, number[]> = { AND: [0, 0, 0, 1], OR: [0, 1, 1, 1] }
const HEADERS = ['x₁', 'x₂', 'in', 'y', '目标']

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

/** 真值表第一列：这一行是否与目标相符。 */
function Mark({ ok }: { ok: boolean }) {
  const Icon = ok ? Check : X
  return (
    <>
      <Icon className={cx('mx-auto size-[1.1em]', ok ? 'text-pos' : 'text-neg')} strokeWidth={3} aria-hidden />
      <span className="sr-only">{ok ? '与目标相符' : '与目标不符'}</span>
    </>
  )
}

export interface NeuronHandle extends DemoHandle {
  /** 载入预设权重 */
  loadPreset(name: PresetName): void
  setWeights(w1: number, w2: number, b: number): void
  setInput(i: number, v: number): void
  /** 从头播放一遍前向计算动画 */
  play(): void
}

interface View {
  weights: [number, number, number]
  points: (PlotPoint & { sum: number; target: number })[]
  current: [number, number]
}

function describe(p: Params, x: number[], target: PresetName): View {
  const [w1, w2] = p.W[0]
  const b = p.b[0][0]
  const targets = TARGETS[target]
  return {
    weights: [w1, w2, b], current: [x[0], x[1]],
    points: COMBOS.map(([x1, x2], i) => {
      const sum = w1 * x1 + w2 * x2 + b
      const out = step(sum)
      return { x1, x2, sum, out, target: targets[i], mismatch: out !== targets[i] }
    }),
  }
}

const bounded = (v: number) => clamp(v, WMIN, WMAX)
const fmt = (v: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(2)

/** 计算、播放控制和绘制分别管理；画布上的旋钮、开关和预设按钮走同一组参数更新入口。 */
export const NeuronDemo = forwardRef<NeuronHandle, DemoProps>(function NeuronDemo({ onPlayback, speed, theme }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const netRef = useRef<KnobNet | null>(null)
  const controllerRef = useRef<PlaybackController<NetState> | null>(null)
  const params = useRef<Params>({ sizes: [2, 1], W: [Float64Array.from([1, 1])], b: [Float64Array.from([-0.5])] })
  const inputs = useRef<number[]>([1, 0])
  const inputMotion = useRef(false)
  const callback = useRef(onPlayback)
  callback.current = onPlayback
  /** 当前载入的预设；手动改了权重后清空。 */
  const [active, setActive] = useState<PresetName | null>(null)
  /**
   * 真值表和输入空间图按最近载入的预设标出目标；手动改权重后目标仍是它，用来看哪些输入跑偏了。
   * 用 ref 而不是 state：画布回调、播放控制器和预设按钮都会调用 updateView，
   * 其中画布回调和控制器在挂载时只创建一次，state 闭包会读到旧目标。
   */
  const targetRef = useRef<PresetName>('OR')
  const [view, setView] = useState(() => describe(params.current, inputs.current, targetRef.current))
  /** 引擎跟踪的神经元状态，驱动下方常驻的激活函数面板。 */
  const [unit, setUnit] = useState<UnitInfo>(IDLE_UNIT)
  /** 输入空间卡片：平面视图（默认）还是三维视图。 */
  const [view3d, setView3d] = useState(false)
  const graphId = useId()

  const snapshot = (): Snap => {
    const c = forward(params.current, inputs.current, step)
    return { x: inputs.current.slice(), in: c.in, a: c.a }
  }

  const updateView = () => setView(describe(params.current, inputs.current, targetRef.current))

  const refresh = () => {
    const net = netRef.current
    if (!net) return
    inputMotion.current = false
    controllerRef.current?.refresh(() => {
      net.setWeights(params.current.W, params.current.b)
      net.setInputs(inputs.current)
      net.showLive(snapshot())
      updateView()
    })
  }

  const setWeights = (w1: number, w2: number, b: number) => {
    if (![w1, w2, b].every(Number.isFinite)) return
    params.current.W[0].set([bounded(w1), bounded(w2)])
    params.current.b[0][0] = bounded(b)
    // 手动改了权重，就不再对应任何预设。
    setActive(null)
    refresh()
  }

  const loadPreset = (name: PresetName) => {
    setActive(name)
    targetRef.current = name
    params.current.W[0].set([1, 1])
    params.current.b[0][0] = PRESETS[name]
    refresh()
  }

  const setInput = (i: number, value: number) => {
    const net = netRef.current
    const controller = controllerRef.current
    if (!net || !controller) return
    const from = net.snapshot().inputs
    inputs.current[i] = value >= 0.5 ? 1 : 0
    inputMotion.current = true
    updateView()
    void controller.startFresh(() => {
      net.setWeights(params.current.W, params.current.b)
      net.setInputs(inputs.current)
      net.showPending()
      // 回退边界使用目标输入；动画起始帧保留上一个开关位置。
      const baseline = net.snapshot()
      net.restore({ ...baseline, inputs: from })
      return baseline
    })
  }

  /** 从头播放一遍前向计算：加权和、激活函数两步。 */
  const play = () => {
    const controller = controllerRef.current
    if (!controller) return
    controller.reset()
    void controller.auto()
  }

  useImperativeHandle(ref, () => ({
    reset: () => controllerRef.current?.reset(),
    next: () => controllerRef.current?.next() ?? Promise.resolve(false),
    prev: () => controllerRef.current?.prev() ?? false,
    auto: () => controllerRef.current?.auto() ?? Promise.resolve(),
    stop: () => controllerRef.current?.pause(),
    state: () => controllerRef.current?.state ?? INITIAL_PLAYBACK,
    line: () => controllerRef.current?.state.line ?? -1,
    lines: () => LINES,
    loadPreset,
    setWeights,
    setInput,
    play,
  }))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const net = new KnobNet(canvas, {
      width: 480, height: 310, top: 50, bottom: 62,
      // 偏置画成神经元自带的旋钮（左上角），名字仍是 w_0。
      sizes: [2, 1], activation: 'step', biasNode: false, weightNames: 'from',
      biasKnobOffset: { dx: -70, dy: -89 },
      inputLabels: ['x₁', 'x₂'], unitLabels: [['y']],
      showWeights: true,
      // 加权和由下方的激活函数卡片给出，画布上不再重复标注。
      showUnitIn: false,
      trackUnit: { layer: 0, index: 0 },
      onTrackUnit: setUnit,
      onWeights: () => {
        const w = net.readWeights()
        params.current.W = w.W
        params.current.b = w.b
        // 手动改了权重，就不再对应任何预设；目标仍是最近载入的预设。
        setActive(null)
        refresh()
      },
      onInput: setInput,
    })
    netRef.current = net
    const controller = new PlaybackController<NetState>({
      driver: net.anim,
      total: LINES,
      prepare: () => {
        inputMotion.current = false
        net.setWeights(params.current.W, params.current.b)
        net.setInputs(inputs.current)
        net.showPending()
        updateView()
      },
      capture: () => net.snapshot(),
      restore: frame => {
        net.restore(frame)
        inputs.current = frame.inputValues.slice()
        const p = net.readWeights()
        params.current.W = p.W
        params.current.b = p.b
        updateView()
      },
      phases: row => {
        const s = snapshot()
        if (row === 0) return [...(inputMotion.current ? net.phasesInput(s) : []), ...net.phasesSum(0, s)]
        return net.phasesAct(0, s)
      },
      onChange: state => {
        callback.current?.(state)
      },
    })
    controllerRef.current = controller
    // 保留只读测试入口；应用本身不通过它管理状态。
    ;(canvas as HTMLCanvasElement & { __net?: KnobNet }).__net = net
    refresh()
    return () => {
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
        <ButtonGroup aria-label="预设">
          {(['AND', 'OR'] as const).map(name => (
            <Button
              key={name}
              type="button"
              variant={active === name ? 'default' : 'outline'}
              size="sm"
              data-preset={name}
              onClick={() => loadPreset(name)}
              aria-pressed={active === name}
            >
              载入 {name}
            </Button>
          ))}
        </ButtonGroup>
        <Button type="button" variant="outline" size="sm" onClick={play} aria-label="播放前向计算动画" title="播放前向计算动画">
          <Play className="size-4" aria-hidden />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">拖动旋钮可调节权重，旋钮下方标出当前取值；点击画布上的开关可切换输入的 0 / 1。</p>
      <div className="min-w-0">
        <canvas ref={canvasRef} className="w-full" role="img" aria-label="神经元模型：拖动旋钮调节权重，点击输入开关切换 0 或 1" />
      </div>
      {/* 激活函数、输入空间图和真值表都在画布下方，互不遮挡；三张卡片共用同一套 Card 槽位与最大化按钮。 */}
      <DemoCards minColumn={BOTTOM_MIN}>
        <ActivationPanel key="activation" info={unit} theme={theme} id={graphId} />
        <DemoCard
          key="input-space"
          cardKey="input-space"
          title="输入空间"
          description={<span dangerouslySetInnerHTML={{ __html: BOUNDARY_TEX }} />}
          footer={<SpaceLegend plane={view3d} />}
        >
          <div className="relative min-h-0 flex-1">
            {view3d ? (
  <Surface3D
    kind="step"
    labels={{ x: 'x_{1}', y: 'x_{2}' }}
    ariaLabel="输入空间的三维视图：横轴 x₁、x₂，曲面高度为当前函数值，样本点的高度为目标值"
    value={(a1, a2) => view.weights[0] * a1 + view.weights[1] * a2 + view.weights[2]}
                points={view.points.map((p) => ({ a1: p.x1, a2: p.x2, target: p.target, mismatch: p.mismatch, current: p.x1 === view.current[0] && p.x2 === view.current[1] }))}
              />
            ) : (
              <InputSpacePlot w1={view.weights[0]} w2={view.weights[1]} b={view.weights[2]} points={view.points} current={view.current} />
            )}
            <ViewSwitch pressed={view3d} onPressedChange={setView3d} />
          </div>
        </DemoCard>
        <DemoCard
          key="truth-table"
          cardKey="truth-table"
          title="真值表"
          description="四种输入组合"
          /* 表格比图表密：左右只留 2px（保持原来撑满卡片的效果），窄卡片里六列仍放得下；
             Table 自带一个可横向滚动的包装 div，让它占满剩余高度，表格才能继续铺满卡片。 */
          contentClassName="px-0.5 [&>[data-slot=table-container]]:h-full"
        >
          <Table className="truth h-full w-full table-fixed border-collapse text-center tabular-nums" style={{ fontSize: TRUTH_FONT }}>
            <TableCaption className="sr-only">四种输入组合在当前权重下的加权和、输出与目标</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className={`${CELL} w-[1.5em] px-0`}>
                  <span className="sr-only">是否与目标相符</span>
                </TableHead>
                {HEADERS.map((h) => (
                  <TableHead key={h} scope="col" className={`${CELL} h-auto text-center font-normal text-muted-foreground`}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            {/* 不符的行整行浅底、输出标成强调色；当前样本的行在单元格上着色，两种标记互不覆盖。 */}
            <TableBody>{view.points.map((p, i) => {
              const current = p.x1 === view.current[0] && p.x2 === view.current[1]
              return (
                <TableRow key={i} data-mismatch={p.mismatch} data-current={current ? true : undefined}
                  className="data-[mismatch=true]:bg-neg/10 data-[mismatch=true]:hover:bg-neg/10">
                  <TableCell className={`${CELL} px-0`}><Mark ok={!p.mismatch} /></TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10')}>{p.x1}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10')}>{p.x2}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10', 'text-muted-foreground')}>{fmt(p.sum)}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10', p.mismatch && 'font-semibold text-neg')}>{p.out}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10', 'text-muted-foreground')}>{p.target}</TableCell>
                </TableRow>
              )
            })}</TableBody>
          </Table>
        </DemoCard>
      </DemoCards>
    </div>
  )
})
