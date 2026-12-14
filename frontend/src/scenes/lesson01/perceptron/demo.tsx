import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Check, Play, X } from 'lucide-react'
import katex from 'katex'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Surface3D, ViewSwitch } from '../../../charts/Surface3D'
import { KnobNet, readPalette, type UnitInfo } from '../../../engine/knobnet'
import type { PlaybackState } from '../../../playback/PlaybackController'
import type { DemoHandle, DemoProps } from '../../../types'
import { DemoCard, DemoCards, SpaceLegend } from '../../../ui/DemoCards'
import { ActivationPanel } from '../neuron/ActivationPanel'
import { InputSpacePlot, type PlotPoint } from './InputSpacePlot'
import { describeNote } from './notes'
import { MAX_STEPS, type PresetName } from './rule'
import { createSession, initialView, type Note, type Session, type View } from './session'

/** 输出神经元的画布标签。 */
const UNIT = 'y'
const INITIAL_PLAYBACK: PlaybackState = { status: 'ready', line: -1, committedLine: -1, total: MAX_STEPS }
const IDLE_UNIT: UnitInfo = { label: UNIT, activation: 'step', inShown: 0, inKnown: false, aShown: 0, aKnown: false }
/** 输入空间卡片里的分界直线方程，与画布上的权重标注一致：w₁x₁ + w₂x₂ + w₀ = 0。 */
const BOUNDARY_TEX = katex.renderToString('w_1 x_1 + w_2 x_2 + w_0 = 0', { throwOnError: false })

/** 下方三栏：激活函数、输入空间图、真值表。最小栏宽 210px，栏宽不足时自动换行。 */
const BOTTOM_MIN = 210
const TRUTH_FONT = 'clamp(13px, 1.7cqi, 18px)'
/** 真值表单元格：左右只留 2px，窄卡片下六列数字仍放得下。 */
const CELL = 'px-0.5 py-1' 
const HEAD = `${CELL} h-auto text-center font-normal text-muted-foreground`
const PRESETS: { name: PresetName; label: string }[] = [
  { name: 'AND', label: '与' },
  { name: 'XOR', label: '异或' },
]
/** 真值表表头：与画布和激活函数卡片用同一套记号。 */
const HEADERS = ['x₁', 'x₂', 'in', 'y', '目标']

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')
const fmt = (v: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(2)

export interface PerceptronHandle extends DemoHandle {
  /** 载入预设：设定目标，并恢复初始权重 */
  loadPreset(name: PresetName): void
  /** 从预设的初始权重开始，播放一遍学习过程 */
  play(): void
}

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

/**
 * 感知机学习规则：逐个样本做前向计算，与目标比较，不符时调整权重。
 * 训练进度和播放控制都在 session.ts 里；这里只负责画布、按钮和三张卡片。
 */
export const PerceptronDemo = forwardRef<PerceptronHandle, DemoProps>(function PerceptronDemo({ onPlayback, speed, theme }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const netRef = useRef<KnobNet | null>(null)
  const sessionRef = useRef<Session | null>(null)
  const callback = useRef(onPlayback)
  callback.current = onPlayback
  /** 当前载入的预设 */
  const [active, setActive] = useState<PresetName>('AND')
  const [view, setView] = useState<View>(initialView)
  /** 引擎跟踪的神经元状态，驱动下方常驻的激活函数面板。 */
  const [unit, setUnit] = useState<UnitInfo>(IDLE_UNIT)
  const [noteState, setNoteState] = useState<Note>({ kind: 'idle', wrong: 0 })
  /** 输入空间卡片：平面视图（默认）还是三维视图。 */
  const [view3d, setView3d] = useState(false)
  const graphId = useId()
  const note = describeNote(noteState)

  const handle = useRef<PerceptronHandle>(null!)
  if (!handle.current) {
    handle.current = {
      reset: () => sessionRef.current?.reset(),
      next: () => sessionRef.current?.controller.next() ?? Promise.resolve(false),
      prev: () => sessionRef.current?.controller.prev() ?? false,
      auto: () => sessionRef.current?.controller.auto() ?? Promise.resolve(),
      stop: () => sessionRef.current?.controller.pause(),
      state: () => sessionRef.current?.state() ?? INITIAL_PLAYBACK,
      line: () => sessionRef.current?.line() ?? -1,
      lines: () => sessionRef.current?.lines() ?? MAX_STEPS,
      loadPreset: (name) => sessionRef.current?.loadPreset(name),
      play: () => sessionRef.current?.play(),
    }
  }
  useImperativeHandle(ref, () => handle.current)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const net = new KnobNet(canvas, {
      width: 480, height: 310, top: 50, bottom: 62,
      // 偏置画成神经元自带的旋钮（左上角），名字仍是 w_0。
      sizes: [2, 1], activation: 'step', biasNode: false, weightNames: 'from',
      biasKnobOffset: { dx: -70, dy: -89 },
      inputLabels: ['x₁', 'x₂'], unitLabels: [[UNIT]],
      showWeights: true,
      // 加权和由下方的激活函数卡片给出，画布上不再重复标注。
      showUnitIn: false,
      trackUnit: { layer: 0, index: 0 },
      onTrackUnit: setUnit,
      onWeights: () => sessionRef.current?.weightsChanged(),
      onInput: (i, value) => sessionRef.current?.setInput(i, value),
    })
    netRef.current = net
    const session = createSession(net, {
      onView: setView,
      onNote: setNoteState,
      onPreset: setActive,
      onPlayback: (state, total) => callback.current?.({ ...state, total }),
    })
    sessionRef.current = session
    // 保留只读测试入口；应用本身不通过它管理状态。
    const entry = canvas as HTMLCanvasElement & { __net?: KnobNet; __demo?: PerceptronHandle }
    entry.__net = net
    entry.__demo = handle.current
    return () => {
      session.controller.dispose()
      net.destroy()
      sessionRef.current = null
      netRef.current = null
      delete entry.__net
      delete entry.__demo
    }
    // 图形实例只在挂载/卸载时创建释放，动态值都从 refs 读取。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { netRef.current?.anim.setSpeed(speed) }, [speed])
  useEffect(() => { netRef.current?.setPalette(readPalette()) }, [theme])

  const points: PlotPoint[] = view.rows.map((row) => ({ x1: row.x1, x2: row.x2, out: row.out, target: row.target, mismatch: row.mismatch }))

  // 演示自身就是尺寸容器：cqi 以演示宽度为基准，不依赖外层是否声明了容器。
  return (
    <div className="flex min-w-0 flex-col gap-3" style={{ containerType: 'inline-size' }}>
      <div className="flex flex-wrap items-center gap-2" data-demo-controls>
        <ButtonGroup aria-label="预设">
          {PRESETS.map(({ name, label }) => (
            <Button
              key={name}
              type="button"
              variant={active === name ? 'default' : 'outline'}
              size="sm"
              data-preset={name}
              onClick={() => handle.current.loadPreset(name)}
              aria-pressed={active === name}
            >
              载入 {label}
            </Button>
          ))}
        </ButtonGroup>
        <Button type="button" variant="outline" size="sm" onClick={() => handle.current.play()} aria-label="播放前向计算动画" title="播放前向计算动画">
          <Play className="size-4" aria-hidden />
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => handle.current.reset()}>
          重置
        </Button>
      </div>
      <div className="min-w-0">
        <canvas ref={canvasRef} className="w-full" role="img" aria-label="神经元模型：旋钮标出权重，点击输入开关切换 0 或 1" />
      </div>
      <p className="min-h-5 text-xs text-muted-foreground [&_b]:font-semibold" data-note-tone={note.tone} dangerouslySetInnerHTML={{ __html: note.html }} />
      {/* 激活函数、输入空间图和真值表都在画布下方，互不遮挡；三张卡片共用同一套 Card 槽位与最大化按钮。 */}
      <DemoCards minColumn={BOTTOM_MIN}>
        {/* 共享的激活函数卡片：记号跟着被跟踪的神经元走（y → y = g(in)）。 */}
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
                points={points.map((p) => ({ a1: p.x1, a2: p.x2, target: p.target, mismatch: p.mismatch, current: p.x1 === view.current[0] && p.x2 === view.current[1] }))}
              />
            ) : (
              <InputSpacePlot w1={view.weights[0]} w2={view.weights[1]} b={view.weights[2]} points={points} current={view.current} />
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
                <TableHead scope="col" className={`${HEAD} w-[1.5em] px-0`}>
                  <span className="sr-only">是否与目标相符</span>
                </TableHead>
                {HEADERS.map((header) => (
                  <TableHead key={header} scope="col" className={HEAD}>{header}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            {/* 不符的行整行浅底、输出与目标标成次要色里的强调；当前样本的行在单元格上着色，两种标记互不覆盖。 */}
            <TableBody>
              {view.rows.map((row, i) => {
                const current = row.x1 === view.current[0] && row.x2 === view.current[1]
                return (
                  <TableRow key={i} data-mismatch={row.mismatch} data-current={current ? true : undefined}
                    className="data-[mismatch=true]:bg-neg/10 data-[mismatch=true]:hover:bg-neg/10">
                    <TableCell className={cx(CELL, 'px-0')}>
                      <Mark ok={!row.mismatch} />
                    </TableCell>
                    <TableCell className={cx(CELL, current && 'bg-pos/10')}>{row.x1}</TableCell>
                    <TableCell className={cx(CELL, current && 'bg-pos/10')}>{row.x2}</TableCell>
                    <TableCell className={cx(CELL, current && 'bg-pos/10', 'text-muted-foreground')}>{fmt(row.in)}</TableCell>
                    <TableCell className={cx(CELL, current && 'bg-pos/10', row.mismatch && 'font-semibold text-neg')}>{row.out}</TableCell>
                    <TableCell className={cx(CELL, current && 'bg-pos/10', 'text-muted-foreground')}>{row.target}</TableCell>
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
