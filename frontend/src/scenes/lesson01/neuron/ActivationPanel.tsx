import { useEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import { ActivationPlot, activationValue } from '../../../charts/ActivationPlot'
import { unitIndexOf, type UnitInfo } from '../../../engine/knobnet'
import { texSubscripts, unicodeSubscripts } from '../../../engine/mathtext'
import type { Theme } from '../../../theme'
import { CardFormula, DemoCard } from '../../../ui/DemoCards'

const FORMULAS = {
  step: 'g(z) = \\begin{cases} 1, & z > 0 \\\\ 0, & z \\le 0 \\end{cases}',
  sigmoid: 'g(z) = \\dfrac{1}{1 + e^{-z}}',
}
const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
const colors = () => ({ curve: cssVar('--k-on'), point: cssVar('--k-pos') })
const fmt = (v: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(2)

/**
 * 激活函数的详细图像：下方方形卡片之一，与其它小框卡片共用 DemoCard 的 Card 槽位：
 * 头部是标题与当前读数，主体是图表，底栏是分段公式。宽度跟随所在栏，图表占满标题与底栏之外的区域。
 * 图表实例与每帧的数值更新分开管理。
 */
export function ActivationPanel({ info, theme, id }: { info: UnitInfo; theme: Theme; id: string }) {
  const plotRef = useRef<HTMLDivElement>(null)
  const adapter = useRef<ActivationPlot | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const formula = useMemo(() => katex.renderToString(FORMULAS[info.activation], { throwOnError: false }), [info.activation])
  const actual = activationValue(info.activation, info.inShown)
  // 容器尺寸量出来之前不建图；之后尺寸变化只重排，不重建实例。
  const ready = size.width >= 60 && size.height >= 60
  // 记号跟着被跟踪的神经元走：按它的编号排版（a_j → a_j = g(in_j)，a_{j1} → a_{j1} = g(in_{j1})）。
  // 标签是不带编号的符号时（y），加权和与输出都不带下标：y = g(in)。
  const indexed = info.label.startsWith('a_')
  const index = unitIndexOf(info.label)
  const tex = texSubscripts(index)
  const uni = indexed ? unicodeSubscripts(index) : ''
  const title = indexed ? `a_{${tex}} = g(in_{${tex}})` : `${info.label} = g(in)`
  const value = info.activation === 'step' ? actual : actual.toFixed(4)

  useEffect(() => {
    const el = plotRef.current
    if (!el) return
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!plotRef.current || !ready) return
    const plot = new ActivationPlot(plotRef.current, info.activation, size, colors(), `in${uni}`)
    adapter.current = plot
    return () => {
      plot.dispose()
      if (adapter.current === plot) adapter.current = null
    }
    // 数值和尺寸的更新由下面的 effect 处理，不创建新实例。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.activation, info.label, ready])

  useEffect(() => {
    adapter.current?.update(info.inKnown ? info.inShown : null, size, colors())
  }, [info.inKnown, info.inShown, theme, size])

  return (
    <DemoCard
      cardKey="activation"
      id={id}
      className="activation-panel"
      title={
        <>
          激活函数{' '}
          <span dangerouslySetInnerHTML={{ __html: katex.renderToString(title, { throwOnError: false }) }} />
        </>
      }
      description={
        <span className="tabular-nums" data-activation-readout>
          {info.inKnown ? `in${uni} = ${fmt(info.inShown)}　${indexed ? `a${uni}` : info.label} = ${value}` : `in${uni} = ?`}
        </span>
      }
      footer={<CardFormula html={formula} />}
    >
      <div ref={plotRef} className="activation-plot min-h-0 flex-1" aria-hidden="true" />
      <span className="sr-only">{info.inKnown ? `输入 ${info.inShown}，函数值 ${actual}` : '尚未执行加权求和'}</span>
    </DemoCard>
  )
}
