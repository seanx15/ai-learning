import type { Scene } from '../../../types'
import content from './content.md'
import { MnistDemo, type MnistHandle } from './demo'
import { MnistFigure } from './figure'
import { SourceCode } from './SourceCode'

export const mnistScene: Scene<MnistHandle> = {
  id: 'mnist',
  title: 'MNIST 上的 MLP',
  summary: content.intro,
  Demo: MnistDemo,
  steps: [
    {
      id: 'history',
      era: '1989',
      title: '从手写邮编到今天的大模型',
      body: content['step:history'],
      figure: <MnistFigure />,
    },
    {
      id: 'replay',
      title: '回放一次训练',
      body: content['step:replay'],
      demo: true,
      // 源码直接跟在回放演示下方：官方 Tabs + CodeBlock，不再有独立的「读懂代码」步骤。
      after: <SourceCode />,
    },
  ],
}
