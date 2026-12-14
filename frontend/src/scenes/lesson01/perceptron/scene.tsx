import type { Scene } from '../../../types'
import { XorFigure } from '../figures'
import content from './content.md'
import { PerceptronDemo, type PerceptronHandle } from './demo'
import { Mark1PhotoFigure } from './figures'

/**
 * 感知机：从会算到会学。
 * 步骤 1（1958）：Mark I 与感知机学习规则——权重从样本里学，错了就改；步骤 2（1969）：《Perceptrons》指出单层感知机学不会异或，把问题交给隐藏层。
 */
export const perceptronScene: Scene<PerceptronHandle> = {
  id: 'perceptron',
  title: '感知机：从会算到会学',
  summary: content.intro,
  Demo: PerceptronDemo,
  steps: [
    {
      id: 'rule',
      era: '1958',
      title: '感知机与 Mark I',
      // 正文里用 <div data-step-figure></div> 占位：Mark I 的照片与原理图插在三层结构之后、学习规则之前。
      body: content['step:mark1'] + content['step:rule'] + content['step:rule-presets'],
      figure: <Mark1PhotoFigure />,
      demo: true,
      // 演示下方以一句引语收尾，引出下一步的异或。
      outro: content['step:rule-outro'],
      setup: (d) => d.loadPreset('AND'),
    },
    {
      id: 'book',
      era: '1969',
      title: '异或',
      // 先讲异或与线性不可分，再插 XorFigure，最后收束到单层感知机的极限并引出隐藏层。
      body: content['step:book'],
      figure: <XorFigure />,
      demo: true,
      setup: (d) => d.loadPreset('XOR'),
    },
  ],
}
