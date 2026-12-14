import type { Scene } from '../../../types'
import { BackpropFigure } from '../figures'
import { BACKPROP_CODE, BACKPROP_CODE_META } from './code'
import content from './content.md'
import { BackpropDemo, type BackpropHandle } from './demo'
import { BackpropNetworkFigure } from './NetworkFigure'

export const backpropScene: Scene<BackpropHandle> = {
  id: 'backprop',
  title: '反向传播',
  summary: content.intro,
  code: { ...BACKPROP_CODE_META, code: BACKPROP_CODE },
  // 逐行播放时代码与画布同屏：DebugBar + 代码面板插在画布与 6 张小卡之间。
  codeInside: true,
  Demo: BackpropDemo,
  steps: [
    { id: 'stuck', era: '1970 年代', title: '多层网络为什么难学', body: content['step:stuck'], figure: <BackpropFigure /> },
    {
      id: 'bp',
      era: '1986',
      title: '误差沿连线回流',
      body: content['step:bp-people'] + content['step:bp-model'] + content['step:bp-delta'] + content['step:bp-use'],
      // 推导里的符号在网络的什么位置：这张图是演示画布的简化版，放在推导和演示之间。
      figure: <BackpropNetworkFigure />,
      demo: true,
    },
  ],
}
