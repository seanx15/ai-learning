import mark1Wiring from '../../../assets/mark1-wiring.jpg'
import { MathText } from './MathText'

const FONT = 'var(--font-sans)'
const T = {
  fg: 'var(--fg)',
  muted: 'var(--muted-foreground)',
  line: 'var(--line)',
  soft: 'var(--soft)',
  panel: 'var(--panel)',
  pos: 'var(--pos)',
  neg: 'var(--neg)',
}

/** 线条粗细（viewBox 单位）：主信号线与节点描边、辅助线。 */
const W_SIGNAL = 2.8
const W_AUX = 1.6

type Pt = { x: number; y: number }

/**
 * 带箭头的连线：从 from 指向 to。fixed 的连线是固定或随机的连接，用 --muted-foreground 的虚线并收细；
 * 可学习的权重连线用 --pos/--neg（由 tone 指定），线身与箭头同色。
 */
function SignalArrow({ from, to, fixed = false, tone = 'pos' }: { from: Pt; to: Pt; fixed?: boolean; tone?: 'pos' | 'neg' }) {
  const color = fixed ? T.muted : tone === 'neg' ? T.neg : T.pos
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy)
  const ux = dx / len
  const uy = dy / len
  const head = 13
  const half = 6.5
  const bx = to.x - ux * head
  const by = to.y - uy * head
  return (
    <g>
      <line
        x1={from.x}
        y1={from.y}
        x2={bx + ux * 2}
        y2={by + uy * 2}
        stroke={color}
        strokeWidth={fixed ? 2.2 : W_SIGNAL}
        strokeDasharray={fixed ? '6 5' : undefined}
      />
      <polygon
        points={`${to.x},${to.y} ${bx - uy * half},${by + ux * half} ${bx + uy * half},${by - ux * half}`}
        fill={color}
      />
    </g>
  )
}

/** 权重旋钮：圆盘加一根指针，与 Mark I 原理图和演示画布上的旋钮一致；指针向右偏是 --pos，向左偏是 --neg。 */
function Knob({ x, y, angle }: { x: number; y: number; angle: number }) {
  const a = (angle * Math.PI) / 180
  const tone = angle >= 0 ? T.pos : T.neg
  return (
    <g>
      <circle cx={x} cy={y} r={8} fill={T.panel} stroke={T.fg} strokeWidth={2} />
      <line x1={x} y1={y} x2={x + Math.sin(a) * 6} y2={y - Math.cos(a) * 6} stroke={tone} strokeWidth={2.4} strokeLinecap="round" />
    </g>
  )
}

/**
 * Mark I 内部的照片：缠绕的线束是随机且固定的连接，右侧成排的电位器是可学习的权重。
 * 照片来源与授权见 assets/CREDITS.md。
 */
export function Mark1WiringFigure() {
  return (
    <figure className="flex w-full max-w-[340px] flex-col items-center gap-2">
      <img
        src={mark1Wiring}
        alt="Mark I 感知机内部：中间是缠绕的线束，右侧是成排的电位器"
        width={1119}
        height={1400}
        className="h-auto w-full rounded-md border border-line"
      />
      <figcaption className="text-center text-xs leading-relaxed text-muted-foreground">
        Mark I 内部：中间缠绕的线束是光电管到联想神经元的随机连接，固定后不再改变；右侧成排的电位器是联想神经元到反应神经元的权重，由马达驱动。
      </figcaption>
    </figure>
  )
}

/** 一条连线的几何：从 from 圆周出发，箭头尖停在 to 圆周外侧留一点空隙；mid 是旋钮位置。 */
function wire(from: Pt, fromR: number, to: Pt, toR: number) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy)
  const ux = dx / len
  const uy = dy / len
  const start = { x: from.x + ux * fromR, y: from.y + uy * fromR }
  const end = { x: to.x - ux * (toR + 4), y: to.y - uy * (toR + 4) }
  return { start, end, mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }, ux, uy }
}

/** 权重标在连线中点的外侧：side 为 1 标在线上方，为 -1 标在线下方。 */
function labelPos(w: ReturnType<typeof wire>, side: 1 | -1, size: number, dist = 24) {
  const x = w.mid.x + side * w.uy * dist
  const y = w.mid.y - side * w.ux * dist
  return { x, y: y + size * 0.35 }
}

/**
 * 单层网络与带隐藏层的网络对比：
 * 左：输入直接指向输出神经元，连线都是可学习的权重。
 * 右：输入先经固定或随机的连接到隐藏神经元，再由可学习的权重到输出神经元。
 * 每一层都画两个节点加一串省略号：输入、隐藏层、输出都可以不止两个神经元。
 * 左图按单层网络的记号（输入 a_i、输出 a_j），右图按本节的三层记号（输入 a_i、隐藏 a_j、输出 a_k）。
 * 配色：神经元统一 --fg 描边、--panel 填充；可学习连线与旋钮指针用 --pos/--neg；固定/随机连线用 --muted-foreground 虚线。
 */
export function HiddenLayerFigure() {
  const R = 23
  const viewW = 800
  const panelW = viewW / 2
  const rows = [96, 166]
  const dots = [196, 204, 212]
  const cols = [40, 152, 264]
  const labelSize = 16
  const layerY = 246
  const captionY = 274

  /** 一层里的节点圆：统一 --fg 描边、--panel 填充，层次由位置和文字标签表达。 */
  const node = (x: number, y: number, label: string) => (
    <g>
      <circle cx={x} cy={y} r={R} fill={T.panel} stroke={T.fg} strokeWidth={W_SIGNAL} />
      <MathText x={x} y={y + 6} size={15}>
        {label}
      </MathText>
    </g>
  )
  /** 一列节点下面的省略号：这一层还有更多神经元，图中只画两个。 */
  const more = (x: number) => dots.map((y) => <circle key={y} cx={x} cy={y} r={2.2} fill={T.fg} />)
  const link = (key: string, a: Pt, b: Pt, fixed = false, tone: 'pos' | 'neg' = 'pos') => {
    const w = wire(a, R, b, R)
    return <SignalArrow key={key} from={w.start} to={w.end} fixed={fixed} tone={tone} />
  }
  const knob = (key: string, a: Pt, b: Pt, angle: number) => {
    const w = wire(a, R, b, R)
    return <Knob key={key} x={w.mid.x} y={w.mid.y} angle={angle} />
  }
  const weight = (key: string, a: Pt, b: Pt, side: 1 | -1, text: string) => {
    const w = wire(a, R, b, R)
    const p = labelPos(w, side, labelSize, 20)
    return (
      <MathText key={key} x={p.x} y={p.y} size={labelSize} weight={400} halo>
        {text}
      </MathText>
    )
  }

  // 一组节点（输入列到输出列）在各自栏里居中；两栏的列位置相同，便于对照。
  const groupLeft = cols[0] - R
  const groupRight = cols[2] + R
  const shift = (panelW - (groupRight - groupLeft)) / 2 - groupLeft
  const at = (panel: number, x: number) => panel * panelW + shift + x

  return (
    <svg viewBox={`0 0 ${viewW} 350`} className="w-full" role="img" aria-label="单层网络与带隐藏层的网络对比">
      <line x1={panelW} y1={14} x2={panelW} y2={300} stroke={T.line} strokeWidth={W_AUX} strokeDasharray="4 4" />

      {[0, 1].map((panel) => (
        <g key={panel}>
          <text x={panel * panelW + panelW / 2} y={30} textAnchor="middle" fontSize={16} fontWeight={600} fill={T.fg} fontFamily={FONT}>
            {panel === 0 ? '单层' : '带隐藏层'}
          </text>

          {/* 连线画在最底层，旋钮和节点盖在上面。右图的输入到隐藏层是固定或随机的连接（虚线）。 */}
          {panel === 0
            ? rows.flatMap((yi, i) => rows.map((yj, j) => link(`l${i}${j}`, { x: at(0, cols[0]), y: yi }, { x: at(0, cols[2]), y: yj }, false, i === 0 ? 'neg' : 'pos')))
            : rows.flatMap((yi, i) => [
                ...rows.map((yj, j) => link(`f${i}${j}`, { x: at(1, cols[0]), y: yi }, { x: at(1, cols[1]), y: yj }, true)),
                ...rows.map((yk, k) => link(`s${i}${k}`, { x: at(1, cols[1]), y: yi }, { x: at(1, cols[2]), y: yk }, false, i === 0 ? 'pos' : 'neg')),
              ])}

          {panel === 0 ? (
            <>
              {knob('kL0', { x: at(0, cols[0]), y: rows[0] }, { x: at(0, cols[2]), y: rows[0] }, -35)}
              {knob('kL1', { x: at(0, cols[0]), y: rows[1] }, { x: at(0, cols[2]), y: rows[1] }, 35)}
              {weight('wL0', { x: at(0, cols[0]), y: rows[0] }, { x: at(0, cols[2]), y: rows[0] }, 1, 'w_{i=1,j}')}
              {weight('wL1', { x: at(0, cols[0]), y: rows[1] }, { x: at(0, cols[2]), y: rows[1] }, -1, 'w_{i=2,j}')}
            </>
          ) : (
            <>
              {knob('kR0', { x: at(1, cols[0]), y: rows[0] }, { x: at(1, cols[1]), y: rows[0] }, -50)}
              {knob('kR1', { x: at(1, cols[0]), y: rows[1] }, { x: at(1, cols[1]), y: rows[1] }, 50)}
              {knob('kR2', { x: at(1, cols[1]), y: rows[0] }, { x: at(1, cols[2]), y: rows[0] }, 15)}
              {knob('kR3', { x: at(1, cols[1]), y: rows[1] }, { x: at(1, cols[2]), y: rows[1] }, -15)}
              {weight('wR0', { x: at(1, cols[0]), y: rows[0] }, { x: at(1, cols[1]), y: rows[0] }, 1, 'w_{i=1,j}')}
              {weight('wR1', { x: at(1, cols[1]), y: rows[0] }, { x: at(1, cols[2]), y: rows[0] }, 1, 'w_{j,k}')}
            </>
          )}

          {rows.map((y, i) => (
            <g key={`in-${panel}-${i}`}>{node(at(panel, cols[0]), y, `a_{i=${i + 1}}`)}</g>
          ))}
          {panel === 1
            ? rows.map((y, i) => <g key={`hid-${i}`}>{node(at(1, cols[1]), y, `a_{j=${i + 1}}`)}</g>)
            : null}
          {rows.map((y, i) => (
            <g key={`out-${panel}-${i}`}>
              {node(at(panel, cols[2]), y, panel === 0 ? `a_{j=${i + 1}}` : `a_{k=${i + 1}}`)}
            </g>
          ))}

          {panel === 0
            ? [more(at(0, cols[0])), more(at(0, cols[2]))]
            : [more(at(1, cols[0])), more(at(1, cols[1])), more(at(1, cols[2]))]}

          <text x={at(panel, cols[0])} y={layerY} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
            输入
          </text>
          {panel === 1 && (
            <text x={at(1, cols[1])} y={layerY} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
              隐藏神经元
            </text>
          )}
          <text x={at(panel, cols[2])} y={layerY} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
            输出神经元
          </text>

          {panel === 0 ? (
            <text x={panelW / 2} y={captionY} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
              输出神经元直接在输入上划分
            </text>
          ) : (
            <>
              <text x={panelW + panelW / 2} y={captionY - 10} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
                隐藏层把输入换成新的表示，
              </text>
              <text x={panelW + panelW / 2} y={captionY + 8} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
                输出层在这种新表示上划分
              </text>
            </>
          )}
        </g>
      ))}

      {/* 图例：旋钮指针与可学习连线用 --pos/--neg，实线表示可学习，虚线表示固定或随机（--muted-foreground）。 */}
      <Knob x={232} y={324} angle={-35} />
      <text x={248} y={328.5} fontSize={13} fill={T.muted} fontFamily={FONT}>
        权重
      </text>
      <line x1={286} y1={324} x2={300} y2={324} stroke={T.pos} strokeWidth={W_SIGNAL} />
      <line x1={304} y1={324} x2={318} y2={324} stroke={T.neg} strokeWidth={W_SIGNAL} />
      <text x={326} y={328.5} fontSize={13} fill={T.muted} fontFamily={FONT}>
        可学习的连接
      </text>
      <line x1={436} y1={324} x2={464} y2={324} stroke={T.muted} strokeWidth={2.2} strokeDasharray="6 5" />
      <text x={472} y={328.5} fontSize={13} fill={T.muted} fontFamily={FONT}>
        固定或随机的连接
      </text>
    </svg>
  )
}
