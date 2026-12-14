import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { Theme } from '../../../theme'
import { readColor } from './colors'
import { SAMPLES, type Sample } from './data'

/** 一张 28×28 的灰度图：底色取 --panel，笔画取 --fg 的透明度，深浅主题都清晰。 */
function DigitCanvas({ sample, theme, className }: { sample: Sample; theme: Theme; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.globalAlpha = 1
    ctx.fillStyle = readColor('--panel')
    ctx.fillRect(0, 0, 28, 28)
    ctx.fillStyle = readColor('--fg')
    for (let i = 0; i < sample.gray.length; i++) {
      const v = sample.gray[i]
      if (!v) continue
      ctx.globalAlpha = v / 255
      ctx.fillRect(i % 28, Math.floor(i / 28), 1, 1)
    }
    ctx.globalAlpha = 1
  }, [sample, theme])
  return <canvas ref={ref} width={28} height={28} className={className} aria-hidden />
}

interface Props {
  /** 当前测试样本的下标 */
  value: number
  onChange: (index: number) => void
  theme: Theme
}

/** 测试样本选择：10 张测试图各一个小按钮。 */
export function SamplePicker({ value, onChange, theme }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="测试样本">
      {SAMPLES.map((s, i) => {
        const label = `测试样本 ${i + 1}（数字 ${s.label}）`
        return (
          <Button
            key={i}
            type="button"
            variant={value === i ? 'default' : 'outline'}
            size="sm"
            aria-pressed={value === i}
            data-sample={i}
            aria-label={label}
            title={label}
            onClick={() => onChange(i)}
          >
            <DigitCanvas sample={s} theme={theme} className="size-7 [image-rendering:pixelated]" />
          </Button>
        )
      })}
    </div>
  )
}
