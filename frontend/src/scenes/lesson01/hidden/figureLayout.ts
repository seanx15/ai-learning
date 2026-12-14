/**
 * 2→2→1 结构图的几何：节点、连线和权重名的位置。渲染在 NetworkFigure.tsx。
 * 权重名放在连线上各自的比例处，并沿法线方向让开一段，免得互相压住或被连线穿过。
 */
export interface Pt {
  x: number
  y: number
}

export interface FigureNode {
  id: string
  /** 数学写法，交给 MathText 排版 */
  label: string
  x: number
  y: number
  r: number
}

export interface FigureEdge {
  from: string
  to: string
  weight: string
  /** 权重名在连线上的位置（起点到终点的比例） */
  t: number
  /** 权重名让在连线的哪一侧：1 是屏幕上的"上方"，-1 是"下方" */
  side: 1 | -1
  /** 权重名离连线的距离；缺省用 LABEL_GAP。陡的连线要离得远一些，否则权重名的远端会压到连线上。 */
  gap?: number
}

/** 偏置：画在神经元旁边的一段虚线短桩加权重名，不画假输入节点。 */
export interface FigureBias {
  /** 挂在哪个神经元上 */
  node: string
  weight: string
  /** 权重名的位置（文字中心，基线在 y 上） */
  x: number
  y: number
  /** 虚线短桩的外端；另一端指向神经元 */
  stub: Pt
}

export const FIGURE_WIDTH = 620
export const FIGURE_HEIGHT = 352
export const NODE_R = 28
/** 权重名离连线的距离 */
const LABEL_GAP = 15

export const NODES: readonly FigureNode[] = [
  // 输入层与隐藏层用同样的两行高度，两列上下对齐。
  { id: 'i1', label: 'a_{i=1}', x: 72, y: 120, r: NODE_R },
  { id: 'i2', label: 'a_{i=2}', x: 72, y: 234, r: NODE_R },
  { id: 'j1', label: 'a_{j=1}', x: 312, y: 120, r: NODE_R },
  { id: 'j2', label: 'a_{j=2}', x: 312, y: 234, r: NODE_R },
  { id: 'k', label: 'a_k', x: 548, y: 177, r: NODE_R },
]

export const EDGES: readonly FigureEdge[] = [
  { from: 'i1', to: 'j1', weight: 'w_{i=1,j=1}', t: 0.75, side: 1 },
  { from: 'i1', to: 'j2', weight: 'w_{i=1,j=2}', t: 0.7, side: -1 },
  { from: 'i2', to: 'j1', weight: 'w_{i=2,j=1}', t: 0.25, side: 1, gap: 30 },
  { from: 'i2', to: 'j2', weight: 'w_{i=2,j=2}', t: 0.5, side: -1 },
  { from: 'j1', to: 'k', weight: 'w_{j=1,k}', t: 0.5, side: 1 },
  { from: 'j2', to: 'k', weight: 'w_{j=2,k}', t: 0.5, side: -1 },
]

/** 偏置权重名挂在神经元的左上方（下半层的 a_{j=2} 挂在左下方，上下对称），短线从名字的角上指向神经元。 */
export const BIASES: readonly FigureBias[] = [
  { node: 'j1', weight: 'w_{i=0,j=1}', x: 232, y: 44, stub: { x: 246, y: 62 } },
  { node: 'j2', weight: 'w_{i=0,j=2}', x: 232, y: 310, stub: { x: 246, y: 292 } },
  { node: 'k', weight: 'w_{j=0,k}', x: 468, y: 101, stub: { x: 482, y: 119 } },
]

const nodeOf = (id: string): FigureNode => {
  const node = NODES.find((n) => n.id === id)
  if (!node) throw new Error(`结构图里没有节点 ${id}`)
  return node
}

const unit = (dx: number, dy: number): Pt => {
  const len = Math.hypot(dx, dy) || 1
  return { x: dx / len, y: dy / len }
}

export interface EdgeGeometry {
  from: Pt
  to: Pt
  label: Pt
}

export function edgeGeometry(edge: FigureEdge): EdgeGeometry {
  const a = nodeOf(edge.from)
  const b = nodeOf(edge.to)
  const fromDir = unit(b.x - a.x, b.y - a.y)
  const from = { x: a.x + fromDir.x * (a.r + 2), y: a.y + fromDir.y * (a.r + 2) }
  const d = unit(b.x - from.x, b.y - from.y)
  // 箭头尖停在节点描边外侧，留一点空隙。
  const to = { x: b.x - d.x * (b.r + 4), y: b.y - d.y * (b.r + 4) }
  const mid = { x: from.x + (to.x - from.x) * edge.t, y: from.y + (to.y - from.y) * edge.t }
  // 屏幕坐标里，向右的连线的"上方"是 (d.y, −d.x)。
  const n = { x: d.y * edge.side, y: -d.x * edge.side }
  const gap = edge.gap ?? LABEL_GAP
  return { from, to, label: { x: mid.x + n.x * gap, y: mid.y + n.y * gap } }
}

/** 偏置虚线的起点：从短桩外端指向神经元圆边。 */
export function biasStub(bias: FigureBias): { from: Pt; to: Pt } {
  const node = nodeOf(bias.node)
  const d = unit(node.x - bias.stub.x, node.y - bias.stub.y)
  return { from: bias.stub, to: { x: node.x - d.x * (node.r + 6), y: node.y - d.y * (node.r + 6) } }
}
