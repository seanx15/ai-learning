import type { Scene } from '../../../types'
import { NeuronFigure } from '../figures'
import content from './content.md'
import { NeuronDemo, type NeuronHandle } from './demo'

export const neuronScene: Scene<NeuronHandle> = {
  id: 'neuron',
  title: '一个神经元',
  summary: content.intro,
  Demo: NeuronDemo,
  steps: [
    { id: 'mcculloch', era: '1943', title: '第一个神经元模型', body: content['step:mcculloch'], figure: <NeuronFigure /> },
    {
      id: 'andor',
      title: '逻辑与、逻辑或',
      body: content['step:andor'] + content['step:andor-principle'] + content['step:andor-more'],
      demo: true,
      setup: (d) => d.loadPreset('AND'),
    },
  ],
}
