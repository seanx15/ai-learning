import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import type { PlaybackState, PlaybackStatus } from '../../../playback/PlaybackController'
import type { DemoHandle, DemoProps } from '../../../types'
import { CurveCard } from './Curves'
import {
  LAST_REPLAY,
  LOSS_WINDOW,
  REPLAY,
  REPLAY_ACC,
  REPLAY_EPOCH,
  REPLAY_LOSS,
  REPLAY_LOSS_SMOOTH,
  REPLAY_STEPS,
  SAMPLES,
  SNAPSHOTS,
  TRACE,
} from './data'
import { NetworkView } from './NetworkView'
import { ReadoutCard } from './ReadoutCard'
import { TraceReplay } from './replay'
import { SamplePicker } from './SamplePicker'
import { evaluate } from './trace'
import { DemoCards } from '../../../ui/DemoCards'

const INITIAL_PLAYBACK: PlaybackState = { status: 'ready', line: -1, committedLine: -1, total: REPLAY }
const LOSS_MAX = 0.6
const LOSS_TICKS = [0, 0.2, 0.4, 0.6]
const ACC_TICKS = [0, 0.5, 1]
const fmt = (v: number, digits: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(digits)

interface View {
  index: number
  sample: number
  status: PlaybackStatus
}

export interface MnistHandle extends DemoHandle {
  /** 切到第 index 张测试图 */
  setSample(index: number): void
  /** 跳到指定快照（0..99） */
  seek(index: number): void
  /** 播放 / 暂停 */
  play(): void
  /** 当前快照位置（0..99） */
  index(): number
  /** 当前快照序号（0..99，与位置相同） */
  snapshot(): number
}

/**
 * 回放 100 张完整权重快照：一次前向（输入图、第一层权重图、隐藏输出、输出条）在上，
 * 下方是训练损失、累计训练准确率、读数三张卡片；源码在演示之后（scene.tsx 的 after 槽位）。
 */
export const MnistDemo = forwardRef<MnistHandle, DemoProps>(function MnistDemo({ onPlayback, theme }, ref) {
  const rootRef = useRef<HTMLDivElement>(null)
  const replayRef = useRef<TraceReplay | null>(null)
  /** 当前测试样本；快照位置和播放状态在 TraceReplay 里。 */
  const sampleRef = useRef(0)
  const callback = useRef(onPlayback)
  callback.current = onPlayback
  const [view, setView] = useState<View>({ index: 0, sample: 0, status: 'ready' })

  const sync = () => {
    const replay = replayRef.current
    const state = replay?.state
    setView({ index: replay?.index ?? 0, sample: sampleRef.current, status: state?.status ?? 'ready' })
  }

  const setSample = (index: number) => {
    if (!Number.isInteger(index) || index < 0 || index >= SAMPLES.length || index === sampleRef.current) return
    sampleRef.current = index
    // 换样本会取消正在进行的自动播放，快照位置不动。
    replayRef.current?.hold()
  }

  useImperativeHandle(ref, () => ({
    reset: () => replayRef.current?.reset(),
    // 逐行/逐张步进已经删除；保留 DemoHandle 的空实现。
    next: () => Promise.resolve(false),
    prev: () => false,
    auto: () => replayRef.current?.auto() ?? Promise.resolve(),
    stop: () => replayRef.current?.stop(),
    state: () => replayRef.current?.state ?? INITIAL_PLAYBACK,
    line: () => -1,
    lines: () => 0,
    setSample,
    seek: (index: number) => replayRef.current?.seek(index),
    play: () => replayRef.current?.play(),
    index: () => replayRef.current?.index ?? 0,
    snapshot: () => replayRef.current?.index ?? 0,
  }))

  useEffect(() => {
    const replay = new TraceReplay()
    replay.onChange(() => {
      sync()
      callback.current?.(replay.state)
    })
    replayRef.current = replay
    replay.reset()
    return () => {
      replay.dispose()
      replayRef.current = null
    }
    // 回放状态机只在挂载/卸载时创建释放，动态值都从 refs 读取。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 保留只读测试入口；应用本身不通过它管理状态。
  useEffect(() => {
    const el = rootRef.current as (HTMLDivElement & { __mnist?: unknown }) | null
    if (!el) return
    const current = () => {
      const sample = SAMPLES[sampleRef.current]
      const index = replayRef.current?.index ?? 0
      const r = evaluate(SNAPSHOTS.at(index), sample.x, sample.label)
      return {
        index,
        snapshot: index,
        sample: sampleRef.current,
        predict: r.predict,
        target: r.target,
        loss: r.loss,
        hidden: Array.from(r.hidden),
        out: Array.from(r.out),
      }
    }
    el.__mnist = {
      steps: REPLAY,
      traceSteps: TRACE.steps.length,
      replaySteps: REPLAY_STEPS.slice(),
      replayEpoch: REPLAY_EPOCH.slice(),
      replayAcc: REPLAY_ACC.slice(),
      replayLoss: REPLAY_LOSS.slice(),
      replayLossSmooth: Array.from(REPLAY_LOSS_SMOOTH),
      state: () => replayRef.current?.state ?? INITIAL_PLAYBACK,
      current,
      weights: (index: number, layer = 0) => Array.from(SNAPSHOTS.at(index).W[layer]),
    }
    return () => {
      delete el.__mnist
    }
  }, [])

  const result = useMemo(
    () => evaluate(SNAPSHOTS.at(view.index), SAMPLES[view.sample].x, SAMPLES[view.sample].label),
    [view.index, view.sample],
  )
  const running = view.status === 'playing'

  // 演示自身就是尺寸容器：cqi 以演示宽度为基准，不依赖外层是否声明了容器。
  return (
    <div
      ref={rootRef}
      className="flex min-w-0 flex-col gap-3"
      style={{ containerType: 'inline-size' }}
      data-mnist-index={view.index}
      data-mnist-snapshot={view.index}
      data-mnist-sample={view.sample}
      data-mnist-predict={result.predict}
      data-mnist-target={result.target}
      data-mnist-loss={result.loss.toFixed(6)}
      data-mnist-status={view.status}
    >
      <div className="flex flex-wrap items-center gap-2" data-demo-controls>
        {/* 播放/暂停是切换态，进行中用原生 default；重置回到第一张；不再有步进、速度、下一快照。 */}
        <Button
          type="button"
          variant={running ? 'default' : 'outline'}
          size="sm"
          onClick={() => replayRef.current?.play()}
          aria-label="播放前向计算动画"
          aria-pressed={running}
          title={running ? '暂停' : '播放'}
        >
          {running ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => replayRef.current?.reset()}
          title="回到第一张快照"
        >
          重置
        </Button>
        <SamplePicker value={view.sample} onChange={setSample} theme={theme} />
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
          <span data-readout="snapshot" data-mnist-state="snapshot">快照 {view.index + 1} / {REPLAY}</span>
          <span aria-hidden>·</span>
          <span data-readout="epoch">轮次 {REPLAY_EPOCH[view.index]}</span>
          <span aria-hidden>·</span>
          <span data-readout="acc">累计准确率 {REPLAY_ACC[view.index].toFixed(4)}</span>
        </div>
      </div>
      {/* 快照滑块：内部 0..99，显示为 1..100；每一张都是一张完整权重快照。 */}
      <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground" data-mnist-slider>
        <span className="shrink-0 whitespace-nowrap">快照</span>
        <Slider
          value={[view.index]}
          min={0}
          max={LAST_REPLAY}
          step={1}
          onValueChange={(v) => replayRef.current?.seek(Array.isArray(v) ? v[0] : v)}
          aria-label="快照"
          className="min-w-0 flex-1"
        />
        <span className="min-w-[4.5rem] shrink-0 whitespace-nowrap text-right tabular-nums" data-slider-readout>
          {view.index + 1} / {REPLAY}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        点播放依次看 100 张快照；拖动滑块跳到任意一张；换一张测试图，看预测怎样随权重变化。第一层权重图也跟着当前快照更新。
      </p>

      <NetworkView
        sample={view.sample}
        snapshot={view.index}
        theme={theme}
        hidden={result.hidden}
        out={result.out}
        predict={result.predict}
        target={result.target}
        loss={result.loss}
      />

      {/* 下方三张卡片：等大正方形，栏宽不足时换行；共用同一套 Card 槽位与最大化按钮。 */}
      <DemoCards minColumn={300}>
        <CurveCard
          key="curve-loss"
          name="loss"
          title="训练损失"
          note={`滑动平均（${LOSS_WINDOW} 个快照）· ${fmt(REPLAY_LOSS_SMOOTH[view.index], 4)}`}
          label="训练损失随快照变化的曲线"
          values={REPLAY_LOSS_SMOOTH}
          index={view.index}
          yMax={LOSS_MAX}
          yTicks={LOSS_TICKS}
          format={(v) => fmt(v, 1)}
          valueFormat={(v) => fmt(v, 3)}
        />
        <CurveCard
          key="curve-acc"
          name="acc"
          title="累计训练准确率"
          note={fmt(REPLAY_ACC[view.index], 4)}
          label="累计训练准确率随快照变化的曲线"
          values={REPLAY_ACC}
          index={view.index}
          yMax={1}
          yTicks={ACC_TICKS}
          format={(v) => fmt(v, 1)}
          valueFormat={(v) => fmt(v, 4)}
        />
        <ReadoutCard
          key="readout"
          index={view.index}
          sample={view.sample}
          sampleLoss={result.loss}
          predict={result.predict}
        />
      </DemoCards>
    </div>
  )
})
