import { useMemo } from 'react'
import { Pause, Play, RotateCcw, StepBack, StepForward } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ButtonGroup, ButtonGroupSeparator } from '@/components/ui/button-group'
import { Slider } from '@/components/ui/slider'
import type { PlaybackState } from '../playback/PlaybackController'

interface Props {
  state: PlaybackState
  speed: number
  onSpeed: (v: number) => void
  onReset: () => void
  onPrev: () => void
  onNext: () => void
  onAuto: () => void
}

/** 单步执行控制条：按代码行推进或回退。 */
export function DebugBar(p: Props) {
  const { status, line, total } = p.state
  const running = status === 'playing' || status === 'stepping'
  const atStart = line < 0
  const atEnd = status === 'complete' || total === 0
  // 单值滑块：shadcn 的 Slider 按数组长度渲染滑块手柄，传数组才会只渲染一个。
  const speed = useMemo(() => [p.speed], [p.speed])
  return (
    <div className="flex flex-wrap items-center gap-2" data-demo-controls data-debugbar>
      <ButtonGroup aria-label="单步执行控制">
        <Button type="button" variant="outline" size="sm" onClick={p.onReset}>
          <RotateCcw className="size-4" />
          重置
        </Button>
        <ButtonGroupSeparator />
        <Button type="button" variant="outline" size="sm" onClick={p.onPrev} disabled={atStart || running}>
          <StepBack className="size-4" />
          上一行
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={p.onNext} disabled={atEnd || running}>
          <StepForward className="size-4" />
          {status === 'paused' ? '完成当前行' : '下一行'}
        </Button>
      </ButtonGroup>
      <Button
        type="button"
        variant={status === 'playing' ? 'default' : 'outline'}
        size="sm"
        aria-pressed={status === 'playing'}
        onClick={p.onAuto}
        disabled={atEnd || status === 'stepping'}
      >
        {status === 'playing' ? <Pause className="size-4" /> : <Play className="size-4" />}
        {status === 'playing' ? '暂停' : status === 'paused' ? '继续执行' : '自动执行'}
      </Button>
      <div className="ml-auto flex items-center gap-3 text-sm text-muted-foreground">
        <span>速度</span>
        <Slider
          value={speed}
          onValueChange={(v) => p.onSpeed(Array.isArray(v) ? v[0] : v)}
          min={0.25}
          max={3}
          step={0.25}
          aria-label="动画速度"
          className="data-[orientation=horizontal]:w-28"
        />
        <span className="w-10 tabular-nums">{p.speed.toFixed(2)}×</span>
        <span className="tabular-nums" aria-live="polite" role="status">
          {status === 'paused' ? '已暂停 · ' : ''}行 {Math.max(line + 1, 0)} / {total}
        </span>
      </div>
    </div>
  )
}
