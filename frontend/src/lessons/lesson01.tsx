import type { Lesson } from '../types'
import { DigitsFigure } from '../scenes/lesson01/figures'
import { backpropScene } from '../scenes/lesson01/backprop/scene'
import { descentScene } from '../scenes/lesson01/descent/scene'
import { hiddenScene } from '../scenes/lesson01/hidden/scene'
import { mnistScene } from '../scenes/lesson01/mnist/scene'
import { neuronScene } from '../scenes/lesson01/neuron/scene'
import content from '../scenes/lesson01/neuron/content.md'
import { perceptronScene } from '../scenes/lesson01/perceptron/scene'
import { summaryScene } from '../scenes/lesson01/summary/scene'

export const lesson01: Lesson = {
  id: '01',
  series: '从神经元到大模型',
  title: '神经网络怎么学会认数字',
  // 整次分享的目标放在第一节之前，不属于任何一节。
  intro: {
    id: 'goal',
    title: '识别手写数字',
    body: content['course-intro'],
    figure: <DigitsFigure />,
    outro: content['course-outro'],
  },
  // 顺序按时间与逻辑展开：M-P 神经元会算不会学 → 感知机让权重从样本里学出来（Mark I）→ 单层学不会异或，
  // 于是引入隐藏层与隐藏表示 → 平方误差与梯度下降、反向传播 → MNIST 上的 MLP → 小结。
  scenes: [neuronScene, perceptronScene, hiddenScene, descentScene, backpropScene, mnistScene, summaryScene],
}
