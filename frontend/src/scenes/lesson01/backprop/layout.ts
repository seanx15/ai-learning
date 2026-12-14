import type { KnobNet } from '../../../engine/knobnet'

/**
 * 旋钮的显示位置。KnobNet 把每个旋钮放在连线中点，两层网络里这样放不开：
 * 两节点层中交叉的两条连线落在同一点，两个旋钮和两组权重名完全重叠；
 * 偏置旋钮贴在神经元左上角，权重名的右半截会被神经元圆盖住。
 * 这里只改旋钮画在哪里，不改权重，也不改任何计算；权重名沿用引擎的写法。
 *
 * 引擎没有公开布局入口，下面读取它的私有字段；结构对不上时保持默认布局。
 */
export interface KnobLayout {
  /**
   * 每条连线上旋钮的位置，取连线起点到终点的比例。
   * 顺序与引擎创建连线的顺序一致：每层先列出到第 0 个神经元的各条输入连线，再到第 1 个神经元。
   */
  edges: number[]
  /** 偏置旋钮相对神经元圆心的偏移 */
  bias: { dx: number; dy: number }
}

interface Point {
  x: number
  y: number
}

interface EdgeLike {
  from: Point
  to: Point
  knob: Point
}

interface UnitLike {
  x: number
  y: number
  biasKnob: Point | null
}

/**
 * 两层网络（每层两个神经元）的旋钮布局：每层两条水平连线的旋钮留在中点，
 * 两条交叉连线的旋钮分别放在 0.3 和 0.7 处；偏置旋钮画在圆的左上方（上半层）或左下方（下半层），
 * 上下对称：
 * 权重名带上"层字母 = 序号"之后更长，偏置旋钮要离水平连线上的旋钮远一点，上方的更新量才不会压到权重名。
 */
export const KNOB_LAYOUT: KnobLayout = { edges: [0.5, 0.7, 0.3, 0.5, 0.5, 0.7, 0.3, 0.5], bias: { dx: -94, dy: 46 } }

export function placeKnobs(net: KnobNet, layout: KnobLayout): void {
  const inner = net as unknown as { edges?: EdgeLike[]; units?: UnitLike[][] }
  const { edges, units } = inner
  if (!Array.isArray(edges) || !Array.isArray(units) || edges.length !== layout.edges.length) return
  edges.forEach((e, i) => {
    const t = layout.edges[i]
    e.knob.x = e.from.x + (e.to.x - e.from.x) * t
    e.knob.y = e.from.y + (e.to.y - e.from.y) * t
  })
  for (const layer of units) {
    const mid = layer.length ? (layer[0].y + layer[layer.length - 1].y) / 2 : 0
    for (const u of layer) {
      if (!u.biasKnob) continue
      // 上半层的偏置旋钮在圆的左上方，下半层在左下方：上下对称。
      const above = u.y <= mid
      u.biasKnob.x = u.x + layout.bias.dx
      u.biasKnob.y = u.y + (above ? -1 : 1) * Math.abs(layout.bias.dy)
    }
  }
  net.render()
}
