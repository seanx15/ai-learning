import { MathText } from './MathText'
import { BIASES, EDGES, FIGURE_HEIGHT, FIGURE_WIDTH, NODES, biasStub, edgeGeometry, type Pt } from './figureLayout'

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

const CAPTIONS: { x: number; text: string }[] = [
  { x: 72, text: '输入' },
  { x: 312, text: '隐藏层' },
  { x: 548, text: '输出神经元' },
]

/**
 * 2→2→1 的结构图：输入 a_{i=1}、a_{i=2}，隐藏神经元 a_{j=1}、a_{j=2}，输出神经元 a_k，相邻两层全连接。
 * 权重名按"从出发神经元到到达神经元"写成 w_{i=1,j=1}，与演示画布上的标注一致。
 * 偏置不画假输入节点：每个神经元旁边一段虚线短桩加权重名，对应画布上神经元左上角的偏置旋钮。
 * 配色：神经元用 --fg 描边、--panel 填充；权重连线用 --pos/--neg（上排正、下排负）；偏置短桩用 --muted-foreground 虚线。
 */
export function NetworkFigure() {
  // 权重连线按"上排 --pos、下排 --neg"交替取色；EDGES 的顺序正好是 i→j 两行、j→k 两行，奇偶即正负。
  const edges = EDGES.map((edge, i) => ({ edge, geometry: edgeGeometry(edge), tone: i % 2 === 0 ? 'pos' as const : 'neg' as const }))
  return (
    <svg viewBox={`0 0 ${FIGURE_WIDTH} ${FIGURE_HEIGHT}`} className="w-full max-w-[620px]" role="img" aria-label="2→2→1 网络结构：两个输入、两个隐藏神经元、一个输出神经元">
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
        <text key={c.text} x={c.x} y={338} textAnchor="middle" fontSize={16} fill={T.muted} fontFamily={FONT}>
          {c.text}
        </text>
      ))}
    </svg>
  )
}
