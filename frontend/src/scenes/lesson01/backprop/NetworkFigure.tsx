import { MathText } from '../hidden/MathText'

/**
 * 2→2→2 的结构图（反向传播一节用）：输入 a_{i=1}、a_{i=2}，隐藏神经元 a_{j=1}、a_{j=2}，
 * 输出神经元 a_{k=1}、a_{k=2}，相邻两层全连接。和演示画布是同一个网络，只是去掉了旋钮和开关，
 * 把推导里用到的符号（a_i、a_j、a_k、w_{i,j}、w_{j,k}、偏置）标在它们实际所在的位置上。
 * 偏置不画假输入节点：每个神经元旁边一段虚线短桩加权重名，对应画布上神经元左上角的偏置旋钮。
 */

const FONT = 'var(--font-sans)'
const T = {
  fg: 'var(--fg)',
  muted: 'var(--muted-foreground)',
  panel: 'var(--panel)',
  pos: 'var(--pos)',
  neg: 'var(--neg)',
}

/** 线条粗细（viewBox 单位）：主信号线与节点描边。 */
const W_SIGNAL = 2.8

interface Pt {
  x: number
  y: number
}

interface Node {
  id: string
  label: string
  x: number
  y: number
  r: number
}

interface Edge {
  from: string
  to: string
  weight: string
  /** 权重名在连线上的位置（起点到终点的比例） */
  t: number
  /** 权重名让在连线的哪一侧：1 是屏幕上的"上方"，-1 是"下方" */
  side: 1 | -1
  gap?: number
}

interface Bias {
  node: string
  weight: string
  x: number
  y: number
  stub: Pt
}

const WIDTH = 760
const HEIGHT = 420
const R = 28
/** 权重名离连线的距离 */
const GAP = 15

const NODES: Node[] = [
  // 输入层、隐藏层、输出层都用同样的两行高度，三列上下对齐。
  { id: 'i1', label: 'a_{i=1}', x: 72, y: 150, r: R },
  { id: 'i2', label: 'a_{i=2}', x: 72, y: 285, r: R },
  { id: 'j1', label: 'a_{j=1}', x: 352, y: 150, r: R },
  { id: 'j2', label: 'a_{j=2}', x: 352, y: 285, r: R },
  { id: 'k1', label: 'a_{k=1}', x: 636, y: 150, r: R },
  { id: 'k2', label: 'a_{k=2}', x: 636, y: 285, r: R },
]

const EDGES: Edge[] = [
  { from: 'i1', to: 'j1', weight: 'w_{i=1,j=1}', t: 0.75, side: 1 },
  { from: 'i1', to: 'j2', weight: 'w_{i=1,j=2}', t: 0.7, side: -1 },
  { from: 'i2', to: 'j1', weight: 'w_{i=2,j=1}', t: 0.25, side: 1, gap: 30 },
  { from: 'i2', to: 'j2', weight: 'w_{i=2,j=2}', t: 0.5, side: -1 },
  { from: 'j1', to: 'k1', weight: 'w_{j=1,k=1}', t: 0.5, side: 1 },
  { from: 'j1', to: 'k2', weight: 'w_{j=1,k=2}', t: 0.3, side: 1 },
  { from: 'j2', to: 'k1', weight: 'w_{j=2,k=1}', t: 0.7, side: -1 },
  { from: 'j2', to: 'k2', weight: 'w_{j=2,k=2}', t: 0.5, side: -1 },
]

/** 偏置权重名挂在神经元的左上方（下半层挂在左下方，上下对称），短线从名字的角上指向神经元。 */
const BIASES: Bias[] = [
  { node: 'j1', weight: 'w_{i=0,j=1}', x: 268, y: 78, stub: { x: 282, y: 96 } },
  { node: 'j2', weight: 'w_{i=0,j=2}', x: 268, y: 360, stub: { x: 282, y: 342 } },
  { node: 'k1', weight: 'w_{j=0,k=1}', x: 552, y: 78, stub: { x: 566, y: 96 } },
  { node: 'k2', weight: 'w_{j=0,k=2}', x: 552, y: 360, stub: { x: 566, y: 342 } },
]

const CAPTIONS: { x: number; text: string }[] = [
  { x: 72, text: '输入' },
  { x: 352, text: '隐藏层' },
  { x: 636, text: '输出神经元' },
]

const nodeOf = (id: string): Node => {
  const node = NODES.find((n) => n.id === id)
  if (!node) throw new Error(`结构图里没有节点 ${id}`)
  return node
}

const unit = (dx: number, dy: number): Pt => {
  const len = Math.hypot(dx, dy) || 1
  return { x: dx / len, y: dy / len }
}

interface EdgeGeometry {
  from: Pt
  to: Pt
  label: Pt
}

function edgeGeometry(edge: Edge): EdgeGeometry {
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
  const gap = edge.gap ?? GAP
  return { from, to, label: { x: mid.x + n.x * gap, y: mid.y + n.y * gap } }
}

/** 偏置虚线的起点：从短桩外端指向神经元圆边。 */
function biasStub(bias: Bias): { from: Pt; to: Pt } {
  const node = nodeOf(bias.node)
  const d = unit(node.x - bias.stub.x, node.y - bias.stub.y)
  return { from: bias.stub, to: { x: node.x - d.x * (node.r + 6), y: node.y - d.y * (node.r + 6) } }
}

/** 带箭头的连线：从 from 指向 to。线身与箭头都用权重正负色（--pos/--neg）标出。 */
function SignalArrow({ from, to, tone = 'pos' }: { from: Pt; to: Pt; tone?: 'pos' | 'neg' }) {
  const color = tone === 'neg' ? T.neg : T.pos
  const head = 13
  const half = 6.5
  const len = Math.hypot(to.x - from.x, to.y - from.y)
  const ux = (to.x - from.x) / len
  const uy = (to.y - from.y) / len
  const bx = to.x - ux * head
  const by = to.y - uy * head
  return (
    <g>
      <line x1={from.x} y1={from.y} x2={bx + ux * 2} y2={by + uy * 2} stroke={color} strokeWidth={W_SIGNAL} />
      <polygon points={`${to.x},${to.y} ${bx - uy * half},${by + ux * half} ${bx + uy * half},${by - ux * half}`} fill={color} />
    </g>
  )
}

/** 结构图：把推导里的符号标在它们实际所在的位置上。 */
export function BackpropNetworkFigure() {
  // 权重连线：输入→隐藏按到达行取正负（上排 --pos、下排 --neg），隐藏→输出按出发行取正负。
  const toneOf = (edge: Edge): 'pos' | 'neg' => (edge.from.startsWith('i') ? (edge.to === 'j1' ? 'pos' : 'neg') : edge.from === 'j1' ? 'pos' : 'neg')
  const edges = EDGES.map((edge) => ({ edge, geometry: edgeGeometry(edge), tone: toneOf(edge) }))
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full max-w-[780px]" role="img" aria-label="2→2→2 网络结构：两个输入、两个隐藏神经元、两个输出神经元">
      {edges.map(({ edge, geometry, tone }) => (
        <SignalArrow key={edge.weight} from={geometry.from} to={geometry.to} tone={tone} />
      ))}
      {BIASES.map((bias) => {
        const stub = biasStub(bias)
        return (
          <g key={bias.weight}>
            {/* 偏置是固定在 1 的输入，不参与连线；短桩用次级文字色，与可学习的权重连线分开。 */}
            <line x1={stub.from.x} y1={stub.from.y} x2={stub.to.x} y2={stub.to.y} stroke={T.muted} strokeWidth={W_SIGNAL * 0.62} strokeDasharray="5 4" />
            <circle cx={stub.from.x} cy={stub.from.y} r={7} fill={T.panel} stroke={T.muted} strokeWidth={W_SIGNAL * 0.62} />
          </g>
        )
      })}
      {NODES.map((node) => (
        <circle
          key={node.id}
          cx={node.x}
          cy={node.y}
          r={node.r}
          fill={T.panel}
          stroke={T.fg}
          strokeWidth={W_SIGNAL}
        />
      ))}
      {NODES.map((node) => (
        <MathText key={`label-${node.id}`} x={node.x} y={node.y + 6} size={18}>
          {node.label}
        </MathText>
      ))}
      {/* 底色描边垫在文字下面，连线不会从字上穿过。 */}
      {edges.map(({ edge, geometry }) => (
        <MathText key={`weight-${edge.weight}`} x={geometry.label.x} y={geometry.label.y + 6} size={17} weight={400} halo>
          {edge.weight}
        </MathText>
      ))}
      {BIASES.map((bias) => (
        <MathText key={`bias-${bias.weight}`} x={bias.x} y={bias.y} size={17} weight={400} halo>
          {bias.weight}
        </MathText>
      ))}
      {CAPTIONS.map((c) => (
        <text key={c.text} x={c.x} y={400} textAnchor="middle" fontSize={16} fill={T.muted} fontFamily={FONT}>
          {c.text}
        </text>
      ))}
    </svg>
  )
}
