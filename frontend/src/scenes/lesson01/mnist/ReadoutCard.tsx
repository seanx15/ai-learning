import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { cn } from 'cn'
import { DemoCard } from '../../../ui/DemoCards'
import { REPLAY, REPLAY_ACC, REPLAY_EPOCH, REPLAY_STEPS, SAMPLES, TRACE } from './data'

interface Props {
  /** 当前快照下标（0..99）；界面显示为 1..100 */
  index: number
  /** 当前测试样本的下标 */
  sample: number
  /** 这个测试样本在当前权重下的平方误差 */
  sampleLoss: number
  predict: number
}

/** 快照进度条上的 10 个装饰刻度（每 10 张一个）。 */
const PROGRESS_TICKS = Array.from({ length: 10 }, (_, i) => (i + 1) * 10)

/** 读数卡片：快照进度条 + 训练指标网格 + 预测/目标判定；每张快照都有完整权重。 */
export function ReadoutCard({ index, sample, sampleLoss, predict }: Props) {
  const record = TRACE.steps[index]
  const target = SAMPLES[sample].label
  const correct = predict === target
  const progress = (index + 1) / REPLAY
  const metrics: [string, string, string][] = [
    ['训练步', `${REPLAY_STEPS[index]}`, 'step'],
    ['轮次', `${REPLAY_EPOCH[index]}`, 'epoch'],
    ['累计训练准确率', REPLAY_ACC[index].toFixed(4), 'acc'],
    ['本步训练损失', record.loss.toFixed(6), 'train-loss'],
    ['样本平方误差', sampleLoss.toFixed(4), 'sample-loss'],
  ]
  return (
    <DemoCard cardKey="readout" title="读数" description="当前快照" contentClassName="justify-center">
      {/* 最大化时仍保持舒适宽度：内容居中，不随方形卡无限拉宽。 */}
      <div className="mx-auto flex w-full min-w-0 max-w-[22rem] flex-col gap-1.5">
        {/* 快照进度：最上面一行，快照编号放大；下面一条进度条 + 每 10 张一个刻度。 */}
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs leading-4 text-muted-foreground">快照</span>
            <span data-card-readout="snapshot" className="text-lg leading-none font-semibold tabular-nums">
              {index + 1} / {REPLAY}
            </span>
          </div>
          <div className="relative h-2.5">
            <div
              role="progressbar"
              aria-label="快照进度"
              aria-valuemin={0}
              aria-valuemax={REPLAY}
              aria-valuenow={index + 1}
              aria-valuetext={`快照 ${index + 1} / ${REPLAY}`}
              data-readout-progress
              className="absolute inset-x-0 top-0 h-1.5 overflow-hidden rounded-full bg-soft"
            >
              <div className="h-full rounded-full bg-pos" style={{ width: `${progress * 100}%` }} />
            </div>
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-1" data-readout-ticks>
              {PROGRESS_TICKS.map((position) => (
                <span
                  key={position}
                  data-readout-tick={position}
                  className="absolute top-0 h-1 w-px -translate-x-1/2 rounded-full bg-line"
                  style={{ left: `${position}%` }}
                />
              ))}
            </div>
          </div>
        </div>
        <Separator />
        {/* 训练指标：2 列；每格标签在上、读数在下。 */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2" data-readout-metrics>
          {metrics.map(([label, value, id]) => (
            <div key={id} className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[11px] leading-tight text-muted-foreground">{label}</span>
              <span data-card-readout={id} className="text-sm leading-5 font-medium tabular-nums">
                {value}
              </span>
            </div>
          ))}
        </div>
        <Separator />
        {/* 判定行：预测/目标左右分色，右侧徽章给出相符/不符。 */}
        <div
          className="flex items-center justify-between gap-2 rounded-lg bg-soft/60 px-2.5 py-1"
          data-readout-verdict-row
        >
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 text-[11px] leading-tight text-muted-foreground">预测 / 目标</span>
            <span data-card-readout="predict" className="text-sm leading-5 font-semibold tabular-nums"><span className={correct ? 'text-target' : 'text-destructive'}>{predict}</span>{' / '}<span>{target}</span></span>
          </div>
          <Badge
            variant={correct ? 'outline' : 'destructive'}
            data-readout-verdict={correct ? 'match' : 'mismatch'}
            className={cn('h-5 shrink-0 px-2 text-[11px]', correct && 'border-target/40 bg-target/10 text-target')}
          >
            {correct ? '相符' : '不符'}
          </Badge>
        </div>
      </div>
    </DemoCard>
  )
}
