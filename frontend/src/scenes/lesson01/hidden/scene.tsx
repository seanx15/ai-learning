import type { Scene } from '../../../types'
import content from './content.md'
import { HiddenDemo, type HiddenHandle } from './demo'
import { HiddenLayerFigure, Mark1WiringFigure } from './figures'
import { NetworkFigure } from './NetworkFigure'

/**
 * 隐藏层：把上一节的 Mark I 抽象成输入—隐藏—输出三层 → 一个具体的 2→2→1 网络 → 隐藏表示演示。
 */
export const hiddenScene: Scene<HiddenHandle> = {
  id: 'hidden',
  title: '隐藏层',
  summary: content.intro,
  Demo: HiddenDemo,
  steps: [
    {
      id: 'hidden-layer',
      title: '联想神经元就是隐藏层',
      // 行尾的行内公式会超出正文列不到 1px（实测：w_{j,k} 的下标 vlist 超出 0.77px，MathML 分支超出 0.25px），
      // 正文外再包一层裁掉横向溢出，并留 1px 余量让这部分不被裁到。
      body: `<div class="overflow-x-clip pr-px">${content['step:hidden-layer']}</div>`,
      figure: (
        <div className="flex w-full flex-col items-center gap-8">
          <Mark1WiringFigure />
          <HiddenLayerFigure />
        </div>
      ),
    },
    {
      id: 'why',
      title: '一个带隐藏层的网络',
      body: content['step:why'],
      figure: <NetworkFigure />,
    },
    {
      id: 'repr',
      title: '隐藏表示',
      body: content['step:repr'],
      demo: true,
      setup: (d) => d.loadPreset('xor'),
    },
  ],
}
