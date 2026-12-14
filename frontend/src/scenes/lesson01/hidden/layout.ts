import type { KnobNet } from '../../../engine/knobnet'

/**
 * 旋钮的显示位置。KnobNet 把每个旋钮放在连线中点，2→2→1 的网络里这样放不开：
 * a_{i=2}→a_{j=1} 与 a_{i=1}→a_{j=2} 的中点重合，两个旋钮和两组权重名完全重叠，其中一个权重拖不到。
 * 偏置是每个神经元自带的旋钮：隐藏层两个神经元的偏置旋钮放在各自圆的左上方，
 * 输出神经元的偏置旋钮放在它的正上方，免得权重名压到连线或别的文字。
 * 这里只改旋钮画在哪里，不改权重，也不改任何计算。
 *
 * 引擎没有公开布局入口，下面读取它的私有字段；结构对不上时保持默认布局。
 */
const FRACTIONS: Record<string, number> = {
  'a_{i=1}→a_{j=1}': 0.5,
  'a_{i=2}→a_{j=1}': 0.3,
  'a_{i=1}→a_{j=2}': 0.7,
  'a_{i=2}→a_{j=2}': 0.5,
  'a_{j=1}→a_k': 0.35,
  'a_{j=2}→a_k': 0.35,
}

/** 偏置旋钮相对神经元圆心的偏移。 */
const BIAS_OFFSET: Record<string, { x: number; y: number }> = {
  'a_{j=1}': { x: -90, y: -60 },
  'a_{j=2}': { x: -90, y: 60 },
  a_k: { x: -60, y: -108 },
}

interface Point {
  x: number
  y: number
}

interface NodeLike extends Point {
  label: string
  kind: string
}

interface EdgeLike {
  from: NodeLike
  to: NodeLike
  knob: Point
}

interface UnitLike extends Point {
  label: string
  biasKnob: Point | null
}

/** 2→2→1 的连线数：输入层到隐藏层 4 条，隐藏层到输出层 2 条。 */
const EDGE_COUNT = 6

export function placeKnobs(net: KnobNet): void {
  const { edges, units } = net as unknown as { edges?: EdgeLike[]; units?: UnitLike[][] }
  if (!Array.isArray(edges) || !Array.isArray(units) || edges.length !== EDGE_COUNT) return
  let moved = 0
  for (const e of edges) {
    const t = FRACTIONS[`${e.from.label}→${e.to.label}`]
    if (t === undefined) continue
    e.knob.x = e.from.x + (e.to.x - e.from.x) * t
    e.knob.y = e.from.y + (e.to.y - e.from.y) * t
    moved += 1
  }
  for (const layer of units) {
    for (const u of layer) {
      const offset = BIAS_OFFSET[u.label]
      if (!offset || !u.biasKnob) continue
      u.biasKnob.x = u.x + offset.x
      u.biasKnob.y = u.y + offset.y
    }
  }
  // 六条连线都认出来才重画；否则保持引擎的默认布局。
  if (moved === Object.keys(FRACTIONS).length) net.render()
}




