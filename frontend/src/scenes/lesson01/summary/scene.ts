import type { Scene } from '../../../types'
import content from './content.md'

/** 小结没有步骤：简介、五样零件表和收尾段直接放在第 7 节标题下。 */
export const summaryScene: Scene = {
  id: 'summary',
  title: '小结',
  summary: [content.intro, content.parts, content.recap].join('\n'),
  steps: [],
}
