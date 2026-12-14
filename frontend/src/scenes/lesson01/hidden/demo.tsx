import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Check, Play, X } from 'lucide-react'
import katex from 'katex'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Surface3D, ViewSwitch } from '../../../charts/Surface3D'
import type { Phase } from '../../../engine/anim'
import { KnobNet, readPalette, type NetState, type Snap, type UnitInfo } from '../../../engine/knobnet'
import { forward, step, type Params } from '../../../engine/models'
import { PlaybackController, type PlaybackState } from '../../../playback/PlaybackController'
import type { DemoHandle, DemoProps } from '../../../types'
import { CardFormula, DemoCard, DemoCards, SpaceLegend } from '../../../ui/DemoCards'
import { ActivationPanel } from '../neuron/ActivationPanel'
import { HiddenSpacePlot } from './HiddenSpacePlot'
import { InputSpacePlot } from './InputSpacePlot'
import { placeKnobs } from './layout'
import { PRESET_LABEL, computeView, isOn, preActivationAt, presetParams, type PresetName } from './presets'

const LINES = 5
const INITIAL_PLAYBACK: PlaybackState = { status: 'ready', line: -1, committedLine: -1, total: LINES }
const IDLE_UNIT: UnitInfo = { label: 'a_k', activation: 'step', inShown: 0, inKnown: false, aShown: 0, aKnown: false }

/** 下方四栏：激活函数、输入空间、隐藏表示、真值表。最小栏宽 250px，栏宽不足时自动换行。 */
const BOTTOM_MIN = 250
/** 七列的真值表比单神经元演示的四列窄一档字号，单元格左右也收紧一些：表头带"层字母 = 序号"之后更宽。 */
const TRUTH_FONT = 'clamp(10px, 1.3cqi, 13px)'
const CELL = 'px-0.5 py-1' 
/** 隐藏表示卡片右上角的分界直线方程：输出神经元 a_k 在隐藏表示上的分界。 */
const BOUNDARY_TEX = katex.renderToString('w_{j=1,k} a_{j=1} + w_{j=2,k} a_{j=2} + w_{j=0,k} = 0', { throwOnError: false })
/** 真值表表头：神经元的六列用公式排版（a_{i=1}、a_{j=1}、in_k、a_k）。 */
const HEADERS: { key: string; html: string }[] = [
  { key: 'i1', html: katex.renderToString('a_{i=1}', { throwOnError: false }) },
  { key: 'i2', html: katex.renderToString('a_{i=2}', { throwOnError: false }) },
  { key: 'j1', html: katex.renderToString('a_{j=1}', { throwOnError: false }) },
  { key: 'j2', html: katex.renderToString('a_{j=2}', { throwOnError: false }) },
  { key: 'in_k', html: katex.renderToString('in_k', { throwOnError: false }) },
  { key: 'a_k', html: katex.renderToString('a_k', { throwOnError: false }) },
  { key: '目标', html: '目标' },
]

const fmt = (v: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(2)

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

/** 前向计算的五行：输入、隐藏层加权和、隐藏层输出、输出层加权和、输出层输出。 */
const PHASES: ((net: KnobNet, snap: Snap) => Phase[])[] = [
  (net, snap) => net.phasesInput(snap),
  (net, snap) => net.phasesSum(0, snap),
  (net, snap) => net.phasesAct(0, snap),
  (net, snap) => net.phasesSum(1, snap),
  (net, snap) => net.phasesAct(1, snap),
]

export interface HiddenHandle extends DemoHandle {
  /** 载入预设权重 */
  loadPreset(name: PresetName): void
  setInput(i: number, v: number): void
  /** 从头播放一遍前向计算动画 */
  play(): void
}

/** 计算、播放控制和绘制分别管理；画布上的旋钮、开关和预设按钮走同一组参数更新入口。 */
export const HiddenDemo = forwardRef<HiddenHandle, DemoProps>(function HiddenDemo({ onPlayback, speed, theme }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const netRef = useRef<KnobNet | null>(null)
  const controllerRef = useRef<PlaybackController<NetState> | null>(null)
  const params = useRef<Params>(presetParams('xor'))
  const inputs = useRef<number[]>([1, 0])
  const callback = useRef(onPlayback)
  callback.current = onPlayback
  /** 当前载入的预设；手动改了权重后清空。 */
  const [active, setActive] = useState<PresetName | null>('xor')
  /** 输入空间卡片：平面视图（默认）还是三维视图。 */
  const [view3d, setView3d] = useState(false)
  const [view, setView] = useState(() => computeView(params.current, inputs.current))
  /** 引擎跟踪的输出神经元状态，驱动下方常驻的激活函数面板。 */
  const [unit, setUnit] = useState<UnitInfo>(IDLE_UNIT)
  const graphId = useId()

  const snapshot = (): Snap => {
    const c = forward(params.current, inputs.current, step)
    return { x: inputs.current.slice(), in: c.in, a: c.a }
  }

  const updateView = () => setView(computeView(params.current, inputs.current))

  const refresh = () => {
    const net = netRef.current
    if (!net) return
    controllerRef.current?.refresh(() => {
      net.setWeights(params.current.W, params.current.b)
      net.setInputs(inputs.current)
      net.showLive(snapshot())
      updateView()
    })
  }

  const loadPreset = (name: PresetName) => {
    setActive(name)
    params.current = presetParams(name)
    refresh()
  }

  const setInput = (i: number, value: number) => {
    const net = netRef.current
    const controller = controllerRef.current
    if (!net || !controller) return
    const from = net.snapshot().inputs
    inputs.current[i] = value >= 0.5 ? 1 : 0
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

  /** 从头播放一遍前向计算：输入、两层的加权和与输出，共五行。 */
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
    setInput,
    play,
  }))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const net = new KnobNet(canvas, {
      // 上下都留出空间：a_{j=1} 的偏置旋钮在隐藏层圆的上方（偏移 -60），悬停时旋钮会放大并在上方弹出取值框，
      // 顶部至少留 116 才放得下（旋钮圆 + 取值框不越出画布顶边）；底部对称地留出 a_{j=2} 的偏置旋钮和标签。
      width: 780, height: 470, padX: 80, top: 116, bottom: 112,
      sizes: [2, 2, 1], activation: 'step', biasNode: false, biasIds: ['i=0', 'j=0'],
      inputLabels: ['a_{i=1}', 'a_{i=2}'], unitLabels: [['a_{j=1}', 'a_{j=2}'], ['a_k']],
      unitRadius: 34,
      showWeights: true,
      // 加权和由下方的激活函数卡片给出，画布上不再重复标注。
      showUnitIn: false,
      trackUnit: { layer: 1, index: 0 },
      onTrackUnit: setUnit,
      onUnitClick: (layer, index) => net.setTrackUnit(layer, index),
      onWeights: () => {
        const w = net.readWeights()
        params.current = { sizes: [2, 2, 1], W: w.W, b: w.b }
        // 手动改了权重，就不再对应任何预设。
        setActive(null)
        refresh()
      },
      onInput: setInput,
    })
    // 两层网络里有两个旋钮的中点重合、两个落在不合适的位置；只挪位置，其余仍由引擎负责。
    placeKnobs(net)
    netRef.current = net
    const controller = new PlaybackController<NetState>({
      driver: net.anim,
      total: LINES,
      prepare: () => {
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
        params.current = { sizes: [2, 2, 1], W: p.W, b: p.b }
        updateView()
      },
      phases: row => PHASES[row](net, snapshot()),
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
          {(['xor', 'initial'] as const).map(name => (
            <Button
              key={name}
              type="button"
              variant={active === name ? 'default' : 'outline'}
              size="sm"
              data-preset={name}
              onClick={() => loadPreset(name)}
              aria-pressed={active === name}
            >
              载入{PRESET_LABEL[name]}
            </Button>
          ))}
        </ButtonGroup>
        <Button type="button" variant="outline" size="sm" onClick={play} aria-label="播放前向计算动画" title="播放前向计算动画">
          <Play className="size-4" aria-hidden />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">默认载入异或；点「载入初始」可看两个隐藏神经元都算逻辑或的情形。点播放可看一遍前向计算；拖动旋钮改权重，点输入开关切换 0 / 1，点击神经元可查看它的激活函数；切到三维视图可看输出区域的立体形状。</p>
      <div className="min-w-0">
        {/* 交互提示写在画布上方（不用原生 title，避免悬停时浮层盖住网络图）。 */}
        <canvas ref={canvasRef} className="w-full" role="img" aria-label="2→2→1 网络：拖动旋钮调节权重，点击输入开关切换 0 或 1，点击神经元查看它的激活函数" />
      </div>
      {/* 激活函数、输入空间、隐藏表示和真值表都在画布下方，互不遮挡；四张卡片共用同一套 Card 槽位与最大化按钮。 */}
      <DemoCards minColumn={BOTTOM_MIN}>
        <ActivationPanel key="activation" info={unit} theme={theme} id={graphId} />
        <DemoCard
          key="input-space"
          cardKey="input-space"
          title="输入空间"
          description="区域：当前输出 ≥ 0.5"
          footer={<SpaceLegend plane={view3d} />}
        >
          <div className="relative min-h-0 flex-1">
            {view3d ? (
  <Surface3D
    kind="step"
    labels={{ x: 'a_{i=1}', y: 'a_{i=2}' }}
    ariaLabel="输入空间的三维视图：横轴 a_{i=1}、a_{i=2}，曲面高度为当前函数值，样本点的高度为目标值"
    value={(a1, a2) => preActivationAt(view.W, view.b, a1, a2)}
                points={view.points.map((p) => ({ a1: p.x1, a2: p.x2, target: p.target, mismatch: isOn(p.out) !== isOn(p.target), current: p.x1 === view.current[0] && p.x2 === view.current[1] }))}
              />
            ) : (
              <InputSpacePlot W={view.W} b={view.b} points={view.points.map((p) => ({ x1: p.x1, x2: p.x2, out: p.out, target: p.target, mismatch: isOn(p.out) !== isOn(p.target) }))} current={view.current} />
            )}
            <ViewSwitch pressed={view3d} onPressedChange={setView3d} />
          </div>
        </DemoCard>
        <DemoCard
          key="hidden-space"
          cardKey="hidden-space"
          title="隐藏表示"
          description="输出神经元的分界"
          footer={<CardFormula html={BOUNDARY_TEX} className="text-[10px]" />}
        >
          <HiddenSpacePlot w1={view.W[1][0]} w2={view.W[1][1]} b={view.b[1][0]} points={view.points} current={view.current} />
        </DemoCard>
        <DemoCard
          key="truth-table"
          cardKey="truth-table"
          title="真值表"
          description="四种输入组合"
          /* 表格比图表密：左右只留 2px（保持原来撑满卡片的效果），八列在窄卡片里仍放得下；
             Table 自带一个可横向滚动的包装 div，让它占满剩余高度，表格才能继续铺满卡片。 */
          contentClassName="px-0.5 [&>[data-slot=table-container]]:h-full"
        >
          <Table className="truth h-full w-full border-collapse text-center tabular-nums" style={{ fontSize: TRUTH_FONT }}>
            <TableCaption className="sr-only">四种输入组合在当前权重下的隐藏层输出、输出神经元的加权和与输出</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className={`${CELL} w-[1.4em] px-0`}>
                  <span className="sr-only">是否与目标相符</span>
                </TableHead>
                {HEADERS.map(h => (
                  <TableHead key={h.key} scope="col" className={`${CELL} h-auto text-center font-normal text-muted-foreground`} dangerouslySetInnerHTML={{ __html: h.html }} />
                ))}
              </TableRow>
            </TableHeader>
            {/* 不符的行整行浅底、输出标成强调色；当前样本的行在单元格上着色，两种标记互不覆盖。 */}
            <TableBody>{view.points.map((p, i) => {
              const mismatch = isOn(p.out) !== isOn(p.target)
              const current = p.x1 === view.current[0] && p.x2 === view.current[1]
              return (
                <TableRow key={i} data-mismatch={mismatch} data-current={current ? true : undefined}
                  className="data-[mismatch=true]:bg-neg/10 data-[mismatch=true]:hover:bg-neg/10">
                  <TableCell className={`${CELL} px-0`}><Mark ok={!mismatch} /></TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10')}>{p.x1}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10')}>{p.x2}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10')}>{fmt(p.h1)}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10')}>{fmt(p.h2)}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10', 'text-muted-foreground')}>{fmt(p.sum)}</TableCell>
                  <TableCell className={cx(CELL, current && 'bg-pos/10', isOn(p.out) && 'text-pos font-medium', mismatch && 'font-semibold text-neg')}>{fmt(p.out)}</TableCell>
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
