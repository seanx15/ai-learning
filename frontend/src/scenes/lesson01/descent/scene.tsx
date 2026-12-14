import type { Scene } from '../../../types'
import { DESCENT_CODE, DESCENT_CODE_META } from './code'
import content from './content.md'
import { DescentDemo, type DescentHandle } from './demo'
import { DescentFigure } from './figure'
import { SigmoidFigure } from './SigmoidFigure'

export const descentScene: Scene<DescentHandle> = {
  id: 'descent',
  title: '平方误差与梯度下降',
  summary: content.intro,
  // 代码只展示一步更新怎么写；动画推进的是下降的步数，不按代码行，所以不挂单步控制条。
  code: { ...DESCENT_CODE_META, code: DESCENT_CODE },
  codeStatic: true,
  Demo: DescentDemo,
  steps: [
    {
      id: 'loss',
      era: '1847',
      title: '平方误差与最速下降',
      body: content['step:loss'] + content['step:loss-descent'],
      figures: [<DescentFigure />, <SigmoidFigure />],
    },
    {
      id: 'lms',
      era: '1960',
      title: 'Widrow 与 Hoff：把误差降到最低',
      body: content['step:lms'] + content['step:lms-demo'],
      demo: true,
    },
  ],
}
