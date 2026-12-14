import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react'
import { Check, Pause, Play, X } from 'lucide-react'
import katex from 'katex'
import { Anim, type Phase } from '../../../engine/anim'
import { forward, sigmoid, type Params } from '../../../engine/models'
import { KnobNet, readPalette } from '../../../engine/knobnet'
import { PlaybackController, type PlaybackState } from '../../../playback/PlaybackController'
import type { DemoHandle, DemoProps } from '../../../types'
import { Surface3D, ViewSwitch } from '../../../charts/Surface3D'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Slider } from '@/components/ui/slider'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DemoCard, DemoCards, SpaceLegend } from '../../../ui/DemoCards'
import { ContourPlot } from './ContourPlot'
import { InputSpace } from './InputSpace'
import { LossCurve } from './LossCurve'
import { LossSurface3D } from './LossSurface3D'
import {
  BIAS,
  LR_DEFAULT,
  LR_MAX,
  LR_MIN,
  SAMPLES,
  START,
  TOTAL_STEPS,
  descend,
  directionAt,
  evaluate,
  lrFromSlider,
  paramsAt,
  planStep,
  roundLr,
  sliderFromLr,
} from './trajectory'

/** 一步迭代分两段：修正量伸出，再沿它滑到新位置。 */
const ARROW_MS = 110
const MOVE_MS = 170
const INITIAL_PLAYBACK: PlaybackState = { status: 'ready', line: -1, committedLine: -1, total: TOTAL_STEPS }
// 方形卡片的最小边长放大一些：真值表六列在窄卡片里放不下，会挤出横向滚动条。
const BOTTOM_MIN = 250
const TRUTH_FONT = 'clamp(11px, 1.5cqi, 15px)'
/** 真值表单元格：左右只留 2px，和表格主体 2px 的留白一致。 */
const CELL = 'px-0.5 py-1' 
const TRUTH_HEADERS = [
  { key: 'x1', html: katex.renderToString('x_1', { throwOnError: false }) },
  { key: 'x2', html: katex.renderToString('x_2', { throwOnError: false }) },
  { key: 'in', html: katex.renderToString('in', { throwOnError: false }) },
  { key: 'y', html: katex.renderToString('y', { throwOnError: false }) },
  { key: 'target', html: 't' },
]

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

const tex = (src: string) => katex.renderToString(src, { throwOnError: false })
const TEX = {
  eta: tex('\\eta'),
  w1: tex('w_1'),
  w2: tex('w_2'),
  w0: tex('w_0'),
  E: tex('E'),
  step: tex('\\eta\\,\\Delta w_i'),
  unit: tex('y = g(in)'),
  boundary: tex('w_1 x_1 + w_2 x_2 + w_0 = 0'),
  fixed: tex('w_0 = -1.5'),
}

/** 负数用数学减号；四舍五入后为零时不带符号。 */
const fmt = (v: number, digits = 3) => {
  const s = Math.abs(v).toFixed(digits)
  return Number(s) === 0 ? s : (v < 0 ? '−' : '') + s
}

/** 回退与重置只需要权重、轨迹长度和损失长度。 */
interface Frame {
  W: [number, number]
  trail: number
  losses: number
}

interface View {
  w1: number
  w2: number
  E: number
  /** 已提交的步数 */
  step: number
  trail: number[][]
  losses: number[]
  arrow: { from: [number, number]; dir: [number, number]; grow: number }
  /** 动画进行中的损失点；静止时为 null */
  live: { t: number; E: number } | null
}

/** 静止画面：箭头从当前点指向下一步的修正量。 */
function restView(p: Params, trail: number[][], losses: number[]): View {
  const { E } = evaluate(p)
  const w1 = p.W[0][0]
  const w2 = p.W[0][1]
  const dir = directionAt(w1, w2)
  return {
    w1,
    w2,
    E,
    step: trail.length - 1,
    trail,
    losses,
    arrow: { from: [w1, w2], dir, grow: 1 },
    live: null,
  }
}

export interface DescentHandle extends DemoHandle {
  /** 设定学习率，限制在演示的取值范围内 */
  setLearningRate(lr: number): void
}

function LegendItem({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <li>
      <Badge
        variant="outline"
        className="h-auto items-start justify-start gap-2 whitespace-normal px-2 py-1 text-left text-xs font-normal text-muted-foreground"
      >
        <span className="mt-0.5 flex h-4 w-7 shrink-0 items-center justify-center" aria-hidden>
          <svg viewBox="0 0 28 16" className="h-4 w-7">
            {swatch}
          </svg>
        </span>
        <span className="min-w-0">{children}</span>
      </Badge>
    </li>
  )
}

const C = 'var(--fg)'

/**
 * 平方误差与梯度下降的交互演示：等高线主图在上，下方五张方形卡片。
 * 计算、播放控制和绘制分开：迭代走 engine/models.ts，逐帧播放走 PlaybackController。
 */
export const DescentDemo = forwardRef<DescentHandle, DemoProps>(function DescentDemo({ onPlayback, speed, theme }, ref) {
  const controllerRef = useRef<PlaybackController<Frame> | null>(null)
  const animRef = useRef<Anim | null>(null)
  const netRef = useRef<KnobNet | null>(null)
  const netCanvas = useRef<HTMLCanvasElement>(null)
  /** 神经元画布上的输入组合：点开关切换，用来看当前权重下这个输入的输出。 */
  const [inputs, setInputs] = useState<[number, number]>([1, 1])
  // 初始状态只算一次；之后的每一步由播放控制器推进。
  const [initial] = useState(() => {
    const p = paramsAt(START[0], START[1])
    return { p, trail: [[START[0], START[1]]], losses: [evaluate(p).E] }
  })
  const params = useRef<Params>(initial.p)
  const trail = useRef<number[][]>(initial.trail)
  const losses = useRef<number[]>(initial.losses)
  const lrRef = useRef(LR_DEFAULT)
  const callback = useRef(onPlayback)
  callback.current = onPlayback
  const [lr, setLr] = useState(LR_DEFAULT)
  const [status, setStatus] = useState<PlaybackState['status']>('ready')
  const [view, setView] = useState<View>(() => restView(initial.p, initial.trail, initial.losses))
/** 输入空间卡片默认显示二维平面：先看分界线，再切三维看函数值曲面与 0.5 平面。 */
const [view3d, setView3d] = useState(false)
  /** 主图默认二维等高线；可切到三维损失曲面。 */
  const [main3d, setMain3d] = useState(false)

  const setLearningRate = (value: number) => {
    if (!Number.isFinite(value)) return
    const next = roundLr(Math.min(LR_MAX, Math.max(LR_MIN, value)))
    lrRef.current = next
    setLr(next)
  }

  const onSlider = (value: number | readonly number[]) => {
    const position = Array.isArray(value) ? value[0] : (value as number)
    setLearningRate(lrFromSlider(position))
  }

  const busy = status === 'playing' || status === 'stepping'
  const onPlay = () => {
    const controller = controllerRef.current
    if (!controller) return
    const now = controller.state.status
    if (now === 'playing' || now === 'stepping') controller.pause()
    else {
      if (now === 'complete') controller.reset()
      void controller.auto()
    }
  }

  useImperativeHandle(ref, () => ({
    reset: () => controllerRef.current?.reset(),
    next: () => controllerRef.current?.next() ?? Promise.resolve(false),
    prev: () => controllerRef.current?.prev() ?? false,
    auto: () => controllerRef.current?.auto() ?? Promise.resolve(),
    stop: () => controllerRef.current?.pause(),
    state: () => controllerRef.current?.state ?? INITIAL_PLAYBACK,
    line: () => controllerRef.current?.state.line ?? -1,
    lines: () => TOTAL_STEPS,
    setLearningRate,
  }))

  useEffect(() => {
    /** 一步迭代的动画：先伸出修正量，再沿它滑到落点；参数只在动画结束时提交。 */
    const stepPhases = (): Phase[] => {
      const p = params.current
      const rate = lrRef.current
      const { from, dir, to, E, E1 } = planStep(p, rate)
      // 已提交的步数，也是最后一个已提交点在轨迹里的下标；这一步的落点排在它后面。
      const committed = trail.current.length - 1
      const base = {
        step: committed,
        trail: trail.current.slice(),
        losses: losses.current.slice(),
        arrow: { from, dir, grow: 1 },
      }
      return [
        {
          dur: ARROW_MS,
          update: (e) =>
            setView({
              ...base,
              w1: from[0],
              w2: from[1],
              E,
              arrow: { from, dir, grow: e },
              live: null,
            }),
        },
        {
          dur: MOVE_MS,
          update: (e) => {
            const Ee = E + (E1 - E) * e
            setView({
              ...base,
              w1: from[0] + (to[0] - from[0]) * e,
              w2: from[1] + (to[1] - from[1]) * e,
              E: Ee,
              live: { t: committed + e, E: Ee },
            })
          },
          end: () => {
            descend(p, rate)
            trail.current = [...trail.current, to]
            losses.current = [...losses.current, E1]
            setView(restView(p, trail.current, losses.current))
          },
        },
      ]
    }

    const anim = new Anim()
    const controller = new PlaybackController<Frame>({
      driver: anim,
      total: TOTAL_STEPS,
      prepare: () => {
        params.current = paramsAt(START[0], START[1])
        trail.current = [[START[0], START[1]]]
        losses.current = [evaluate(params.current).E]
        setView(restView(params.current, trail.current, losses.current))
      },
      capture: () => ({
        W: [params.current.W[0][0], params.current.W[0][1]],
        trail: trail.current.length,
        losses: losses.current.length,
      }),
      restore: (frame) => {
        params.current = paramsAt(frame.W[0], frame.W[1])
        trail.current = trail.current.slice(0, frame.trail)
        losses.current = losses.current.slice(0, frame.losses)
        setView(restView(params.current, trail.current, losses.current))
      },
      phases: () => stepPhases(),
      onChange: (state) => {
        setStatus(state.status)
        callback.current?.(state)
      },
    })
    animRef.current = anim
    controllerRef.current = controller
    return () => {
      controller.dispose()
      anim.stop()
      controllerRef.current = null
      animRef.current = null
    }
  }, [])

  useEffect(() => {
    animRef.current?.setSpeed(speed)
  }, [speed])

  // 神经元画布：w1、w2 由播放动画驱动（旋钮随下山轨迹转动），偏置固定、不画旋钮。
  useEffect(() => {
    const canvas = netCanvas.current
    if (!canvas) return
    const net = new KnobNet(canvas, {
      width: 300, height: 216, padX: 40, top: 36, bottom: 58, sizes: [2, 1], activation: 'sigmoid',
      // 卡片主体比按宽度缩放的画布矮：按父容器高度等比缩小，保证底部输入与标签完整可见。
      fitToParent: true,
      interactive: false, showBias: false,
      biasNode: false, weightNames: 'from',
      inputLabels: ['x₁', 'x₂'], unitLabels: [['y']],
      showWeights: true, inLabel: 'in',
      onInput: (i, v) => setInputs((prev) => (i === 0 ? [v, prev[1]] : [prev[0], v])),
    })
    netRef.current = net
    ;(canvas as HTMLCanvasElement & { __net?: KnobNet }).__net = net
    return () => {
      net.destroy()
      netRef.current = null
      delete (canvas as HTMLCanvasElement & { __net?: KnobNet }).__net
    }
  }, [])

  // 每一帧都把当前权重和输入交给画布：旋钮跟着轨迹转，神经元的加权和与输出同步更新。
  useEffect(() => {
    const net = netRef.current
    if (!net) return
    const p = paramsAt(view.w1, view.w2)
    net.setWeights(p.W, p.b)
    net.setInputs(inputs)
    net.showLive({ ...forward(p, inputs, sigmoid), x: inputs })
  }, [view.w1, view.w2, inputs])

  useEffect(() => {
    netRef.current?.setPalette(readPalette())
  }, [theme])

  return (
    <div className="flex min-w-0 flex-col gap-3" style={{ containerType: 'inline-size' }}>
      <div className="flex flex-wrap items-center gap-2" data-demo-controls>
        {/* 播放/暂停是切换态，用原生 default 表示进行中；步进与重置留在同一组。 */}
        <Button variant={busy ? 'default' : 'outline'} size="sm" onClick={onPlay} aria-label="播放前向计算动画" aria-pressed={busy} title={busy ? '暂停' : '播放'}>
          {busy ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        </Button>
        <ButtonGroup aria-label="步进与重置">
          <Button variant="outline" size="sm" onClick={() => void controllerRef.current?.next()}>
            步进
          </Button>
          <Button variant="outline" size="sm" onClick={() => controllerRef.current?.reset()}>
            重置
          </Button>
        </ButtonGroup>
        <div className="flex min-w-[240px] flex-1 items-center gap-3 sm:max-w-sm">
          <span className="shrink-0 text-sm">
            学习率 <span dangerouslySetInnerHTML={{ __html: TEX.eta }} /> ={' '}
            <span className="font-medium tabular-nums" data-descent-lr>
              {String(lr)}
            </span>
          </span>
          <Slider
            value={[sliderFromLr(lr)]}
            min={0}
            max={100}
            step={0.5}
            onValueChange={onSlider}
            aria-label="学习率"
            className="min-w-[120px] flex-1"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        点播放或步进，权重沿修正量移向谷底；重置回到起点。学习率滑块为对数刻度，从 {LR_MIN} 到 {LR_MAX}，可对比不同步长。神经元卡片里偏置固定{' '}
<span dangerouslySetInnerHTML={{ __html: TEX.fixed }} />，旋钮随训练转动；点击输入开关可切换 0 / 1，看当前权重对这个输入的输出。输入空间默认显示二维平面，可点右下角「三维」看函数值曲面（图中含函数值 = 0.5 的平面，它与曲面的交线就是二维视图里的分界线）；主图右下角可切到三维损失曲面。
      </p>

      {/* 主图：二维等高线或三维损失曲面在左，图例在右；栏宽不足时图例换到下方。 */}
      <div className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-3" data-descent-main-view={main3d ? '3d' : '2d'}>
        <div className="relative min-w-[280px] max-w-[410px]" style={{ flex: '2 1 320px' }} data-loss-plot>
          {main3d ? (
            <LossSurface3D trail={view.trail} point={[view.w1, view.w2]} />
          ) : (
            <ContourPlot trail={view.trail} point={[view.w1, view.w2]} arrow={view.arrow} lr={lr} />
          )}
          {/* 与输入空间卡片的 ViewSwitch 同款：底部右下角，文字「三维」，按下态表示当前是三维。 */}
          <Button
            type="button"
            size="xs"
            variant={main3d ? 'default' : 'outline'}
            aria-pressed={main3d}
            title={main3d ? '切回二维等高线' : '切到三维损失曲面'}
            onClick={() => setMain3d((v) => !v)}
            className="absolute right-1 bottom-1"
            data-loss-3d-switch
          >
            三维
          </Button>
        </div>
        <ul data-descent-legend={main3d ? '3d' : '2d'} className="flex min-w-[200px] flex-col gap-2.5 text-xs leading-relaxed text-muted-foreground" style={{ flex: '1 1 200px' }}>
          {main3d ? (
            <>
              <LegendItem
                swatch={
                  <polygon points="2,12 9,5 16,8 24,4 26,12" fill="var(--pos)" fillOpacity={0.35} stroke="var(--pos)" strokeWidth={1.2} />
                }
              >
                损失曲面：固定 <span dangerouslySetInnerHTML={{ __html: TEX.fixed }} /> 时{' '}
                <span dangerouslySetInnerHTML={{ __html: TEX.E }} />(<span dangerouslySetInnerHTML={{ __html: TEX.w1 }} />,{' '}
                <span dangerouslySetInnerHTML={{ __html: TEX.w2 }} />) 的高度（纵向已放大）
              </LegendItem>
              <LegendItem
                swatch={
                  <>
                    <line x1={1} y1={5} x2={27} y2={5} stroke="var(--muted-foreground)" strokeWidth={1.7} />
                    <line x1={1} y1={11} x2={27} y2={11} stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.5} />
                  </>
                }
              >
                等高线：曲面上 <span dangerouslySetInnerHTML={{ __html: TEX.E }} /> 相等的点（相邻两条相差 0.05）
              </LegendItem>
              <LegendItem
                swatch={
                  <>
                    <line x1={2} y1={10} x2={26} y2={6} stroke="var(--neg)" strokeWidth={2.2} />
                    <circle cx={6} cy={9} r={2.4} fill="var(--neg)" />
                    <circle cx={14} cy={8} r={2.4} fill="var(--neg)" />
                    <circle cx={22} cy={7} r={2.4} fill="var(--neg)" />
                  </>
                }
              >
                下山轨迹：每一步的 (<span dangerouslySetInnerHTML={{ __html: TEX.w1 }} />,{' '}
                <span dangerouslySetInnerHTML={{ __html: TEX.w2 }} />) 连线，画在曲面上
              </LegendItem>
              <LegendItem swatch={<circle cx={14} cy={8} r={5} fill="var(--panel)" stroke="var(--neg)" strokeWidth={2} />}>
                起点
              </LegendItem>
              <LegendItem swatch={<circle cx={14} cy={8} r={6} fill="var(--neg)" />}>当前位置</LegendItem>
              <LegendItem
                swatch={
                  <g stroke={C} strokeWidth={1.6} strokeLinecap="round">
                    <line x1={10} y1={4} x2={18} y2={12} />
                    <line x1={10} y1={12} x2={18} y2={4} />
                  </g>
                }
              >
                谷底：<span dangerouslySetInnerHTML={{ __html: TEX.E }} /> 的最小点 (1, 1)
              </LegendItem>
              <li className="flex items-start gap-2">
                <span className="h-4 w-7 shrink-0" aria-hidden />
                <span>方向键也可旋转，+ / - 缩放，0 复位；图内左下角有操作提示。</span>
              </li>
            </>
          ) : (
            <>
              <LegendItem
                swatch={
                  <>
                    <line x1={1} y1={5} x2={27} y2={5} stroke="var(--muted-foreground)" strokeWidth={1.7} />
                    <line x1={1} y1={11} x2={27} y2={11} stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.5} />
                  </>
                }
              >
                等高线：<span dangerouslySetInnerHTML={{ __html: TEX.E }} /> 相等的点，相邻两条相差 0.05
              </LegendItem>
              <LegendItem
                swatch={
                  <g stroke={C} strokeWidth={1.6} strokeLinecap="round">
                    <line x1={10} y1={4} x2={18} y2={12} />
                    <line x1={10} y1={12} x2={18} y2={4} />
                  </g>
                }
              >
                谷底：<span dangerouslySetInnerHTML={{ __html: TEX.E }} /> 的最小点
              </LegendItem>
              <LegendItem swatch={<circle cx={14} cy={8} r={5} fill="var(--panel)" stroke="var(--neg)" strokeWidth={2} />}>
                起点
              </LegendItem>
              <LegendItem
                swatch={
                  <>
                    <line x1={2} y1={8} x2={26} y2={8} stroke="var(--neg)" strokeWidth={2.2} />
                    <circle cx={6} cy={8} r={2.4} fill="var(--neg)" />
                    <circle cx={14} cy={8} r={2.4} fill="var(--neg)" />
                    <circle cx={22} cy={8} r={2.4} fill="var(--neg)" />
                  </>
                }
              >
                下山轨迹：每一步一个点
              </LegendItem>
              <LegendItem swatch={<circle cx={14} cy={8} r={6} fill="var(--pos)" />}>当前位置</LegendItem>
              <LegendItem
                swatch={
                  <>
                    <line x1={2} y1={8} x2={18} y2={8} stroke="var(--pos)" strokeWidth={2.6} strokeLinecap="round" />
                    <polygon points="26,8 17,3.5 17,12.5" fill="var(--pos)" />
                  </>
                }
              >
                修正量（修正方向）：箭头指向下一步，长度随步长 <span dangerouslySetInnerHTML={{ __html: TEX.step }} /> 变化
              </LegendItem>
              <li className="flex items-start gap-2">
                <span className="h-4 w-7 shrink-0" aria-hidden />
                <span>
                  偏置固定 <span dangerouslySetInnerHTML={{ __html: TEX.fixed }} />，只更新{' '}
                  <span dangerouslySetInnerHTML={{ __html: TEX.w1 }} /> 与 <span dangerouslySetInnerHTML={{ __html: TEX.w2 }} />
                </span>
              </li>
            </>
          )}
        </ul>
      </div>

      {/* 神经元、损失曲线、参数读数、输入空间、真值表：五张等大的方形卡片，栏宽不足时换行；
          共用同一套 Card 槽位与最大化按钮，同一时间只最大化一张。 */}
      <DemoCards minColumn={BOTTOM_MIN}>
        <DemoCard
          key="neuron"
          cardKey="neuron"
          data-descent-net
          title="神经元"
          description={<span dangerouslySetInnerHTML={{ __html: TEX.unit }} />}
          /* 画布固定 300×216 逻辑比例，按卡片主体高度等比缩小居中（KnobNet 的 fitToParent），保证底部输入与标签完整可见；底栏省掉，说明并入演示提示。 */
          contentClassName="overflow-hidden"
        >
          <div className="flex h-full min-h-0 flex-1 items-center justify-center">
            <canvas
              ref={netCanvas}
              className="block"
              role="img"
              aria-label="一个 sigmoid 神经元：输入 x₁、x₂，输出 y；两条带旋钮的权重连线；训练时旋钮随权重一起转动；点击输入开关切换 0 / 1"
            />
          </div>
        </DemoCard>

        <DemoCard
          key="loss"
          cardKey="loss"
          title="损失"
          description={
            <span className="tabular-nums" data-descent-loss>
              E = {fmt(view.E, 4)}
            </span>
          }
        >
          <LossCurve losses={view.losses} live={view.live} />
        </DemoCard>

        <DemoCard
          key="params"
          cardKey="params"
          title="当前参数"
          description="目标：逻辑与"
          contentClassName="justify-center"
        >
          <Table>
            <TableBody>
              {[
                { label: TEX.w1, value: fmt(view.w1), test: 'w1' },
                { label: TEX.w2, value: fmt(view.w2), test: 'w2' },
                { label: TEX.w0, value: `${fmt(BIAS)}（固定）`, test: 'w0' },
                { label: TEX.E, value: fmt(view.E, 4), test: 'e' },
              ].map((row) => (
                <TableRow key={row.test}>
                  <TableHead scope="row" className="h-8 py-1 font-normal">
                    <span dangerouslySetInnerHTML={{ __html: row.label }} />
                  </TableHead>
                  <TableCell className="h-8 py-1 text-right tabular-nums" data-descent-readout={row.test}>
                    {row.value}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableHead scope="row" className="h-8 py-1 font-normal">
                  步数
                </TableHead>
                <TableCell className="h-8 py-1 text-right tabular-nums" data-descent-readout="step">
                  {view.step} / {TOTAL_STEPS}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </DemoCard>

        <DemoCard
          key="input-space"
          cardKey="input-space"
          title="输入空间"
          description={<span dangerouslySetInnerHTML={{ __html: TEX.boundary }} />}
          footer={<SpaceLegend current={false} plane={view3d} />}
        >
          <div className="relative min-h-0 flex-1">
            {view3d ? (
              <Surface3D
                kind="smooth"
                labels={{ x: 'x_{1}', y: 'x_{2}' }}
                ariaLabel="输入空间的三维视图：横轴 x₁、x₂，曲面高度为当前函数值，样本点的高度为目标值"
                value={(x1, x2) => sigmoid(view.w1 * x1 + view.w2 * x2 + BIAS)}
                lo={-3}
                hi={4}
                points={SAMPLES.map(([x1, x2, t]) => {
                  const value = sigmoid(view.w1 * x1 + view.w2 * x2 + BIAS)
                  return { a1: x1, a2: x2, target: t, mismatch: (value >= 0.5) !== (t === 1) }
                })}
              />
            ) : (
              <InputSpace w1={view.w1} w2={view.w2} b={BIAS} />
            )}
            <ViewSwitch pressed={view3d} onPressedChange={setView3d} />
          </div>
        </DemoCard>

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
            <TableCaption className="sr-only">四种输入组合在当前权重下的加权和、输出与目标</TableCaption>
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
            {/* 与目标不符的行整行浅底、输出标成强调色，和输入空间图例里的红圈一一对应。 */}
            <TableBody>
              {SAMPLES.map(([x1, x2, t], i) => {
                const sum = view.w1 * x1 + view.w2 * x2 + BIAS
                const out = sigmoid(sum)
                const on = out >= 0.5
                const mismatch = on !== (t === 1)
                return (
                  <TableRow key={i} data-mismatch={mismatch} className="data-[mismatch=true]:bg-neg/10 data-[mismatch=true]:hover:bg-neg/10">
                    <TableCell className={`${CELL} px-0`}><Mark ok={!mismatch} /></TableCell>
                    <TableCell className={CELL}>{x1}</TableCell>
                    <TableCell className={CELL}>{x2}</TableCell>
                    <TableCell className={`${CELL} text-muted-foreground`}>{fmt(sum, 2)}</TableCell>
                    <TableCell className={`${CELL} ${mismatch ? 'font-semibold text-neg' : on ? 'text-pos font-medium' : ''}`}>{fmt(out, 2)}</TableCell>
                    <TableCell className={`${CELL} text-muted-foreground`}>{t}</TableCell>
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
