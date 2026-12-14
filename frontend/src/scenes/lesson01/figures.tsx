import { useId } from 'react'
import { MAIN_FONT, MATH_FONT, tokenize } from '../../engine/mathtext'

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

/** 线条粗细（viewBox 单位）：主信号线与节点描边、坐标轴等辅助线。 */
const W_SIGNAL = 2.8
const W_AUX = 1.6

type Pt = { x: number; y: number }

/** 连线的语义色：结构/信号流向用主文字色，权重正负用正例/反例色，固定或随机的连接用次级文字色。 */
type ArrowTone = 'fg' | 'pos' | 'neg' | 'muted'

const TONE_COLOR: Record<ArrowTone, string> = {
  fg: T.fg,
  pos: T.pos,
  neg: T.neg,
  muted: T.muted,
}

/**
 * 带箭头的连线：从 from 指向 to，线身与箭头同色，和背景保持足够对比。
 * dashed 用于固定或随机的连接：线身换成虚线并收细，箭头沿用同一支。
 */
function SignalArrow({
  from,
  to,
  tone = 'fg',
  dashed = false,
}: {
  from: Pt
  to: Pt
  tone?: ArrowTone
  dashed?: boolean
}) {
  const color = TONE_COLOR[tone]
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
        strokeWidth={dashed ? 2.2 : W_SIGNAL}
        strokeDasharray={dashed ? '6 5' : undefined}
      />
      <polygon
        points={`${to.x},${to.y} ${bx - uy * half},${by + ux * half} ${bx + uy * half},${by - ux * half}`}
        fill={color}
      />
    </g>
  )
}

/**
 * SVG 里的数学文本：与页面公式、演示画布用同一套排版规则——
 * 变量斜体（KaTeX_Math），数字和标点正体（KaTeX_Main），下标 0.7 倍字号并下移。
 */
function MathText({
  x,
  y,
  children,
  size = 21,
  color = T.fg,
  weight = 600,
  anchor = 'middle',
  halo = false,
}: {
  x: number
  y: number
  children: string
  size?: number
  color?: string
  weight?: number
  anchor?: 'start' | 'middle' | 'end'
  /** 文字下垫一层底色描边，避免连线从字上穿过。 */
  halo?: boolean
}) {
  const runs = tokenize(children)
  const offset = (r: (typeof runs)[number]) => (r.script === -1 ? size * 0.2 : r.script === 1 ? -size * 0.36 : 0)
  let prev = 0
  let gap = 0
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontSize={size}
      fontWeight={weight}
      fill={color}
      stroke={halo ? T.panel : undefined}
      strokeWidth={halo ? 5 : undefined}
      strokeLinejoin={halo ? 'round' : undefined}
      paintOrder={halo ? 'stroke' : undefined}
    >
      {runs.map((r, i) => {
        gap += r.gap * size
        if (!r.text) return null
        const dy = offset(r) - prev
        prev = offset(r)
        const dx = gap
        gap = 0
        return (
          <tspan
            key={i}
            dx={dx}
            dy={dy}
            fontSize={r.script ? size * 0.7 : size}
            fontFamily={r.italic ? MATH_FONT : MAIN_FONT}
          >
            {r.text}
          </tspan>
        )
      })}
    </text>
  )
}

/**
 * 神经元模型：输入加权求和（Σ），再过激活函数 g，得到输出 a。
 * 信号方向 a → Σ → g → a 用箭头标出；a₀ = 1 是假输入，画成虚线标签。
 * 这张图只讲结构，不带下标 i、j：那套记号到开始写公式时再引入。
 * 配色：输入/Σ/g/输出等结构与信号箭头用 --fg，权重箭头用 --pos，激活函数曲线用 --neg。
 */
export function NeuronFigure() {
  const cy = 108
  const sum = { x: 208, y: cy, r: 36 }
  const act = { x: 292, y: cy - 42, w: 80, h: 84 }
  const out = { x: 432, y: cy, r: 21 }
  const inputX = 46
  const inputR = 21
  const chip = { x: 10, w: 72, h: 36 }
  const inputs = [
    { y: cy - 68, label: 'a_{0} = 1', weight: 'w_{0}', bias: true },
    { y: cy, label: 'a_{1}', weight: 'w_{1}', bias: false },
    { y: cy + 68, label: 'a_{2}', weight: 'w_{2}', bias: false },
  ]
  const links = inputs.map((inp) => {
    const from = { x: inp.bias ? chip.x + chip.w : inputX + inputR, y: inp.y }
    const dx = sum.x - from.x
    const dy = sum.y - from.y
    const len = Math.hypot(dx, dy)
    const ux = dx / len
    const uy = dy / len
    // 箭头尖停在节点描边外侧，留一点空隙。
    const to = { x: sum.x - ux * (sum.r + 4), y: sum.y - uy * (sum.r + 4) }
    // 权重标在连线中点的外侧：上面两条在线上方，最下面一条在线下方。
    const side = inp.y > sum.y ? 1 : -1
    const label = {
      x: (from.x + to.x) / 2 - side * uy * 21,
      y: (from.y + to.y) / 2 + side * ux * 21,
    }
    return { from, to, label }
  })
  return (
    <svg viewBox="0 0 464 248" className="w-full max-w-[520px]" role="img" aria-label="神经元模型">
      {links.map((l, i) => (
        <SignalArrow key={`in${i}`} from={l.from} to={l.to} tone="pos" />
      ))}
      <SignalArrow from={{ x: sum.x + sum.r, y: cy }} to={{ x: act.x - 4, y: cy }} />
      <SignalArrow from={{ x: act.x + act.w, y: cy }} to={{ x: out.x - out.r - 4, y: cy }} />
      {inputs.map((inp, i) => (
        <g key={i}>
          {inp.bias ? (
            <rect
              x={chip.x}
              y={inp.y - chip.h / 2}
              width={chip.w}
              height={chip.h}
              rx={chip.h / 2}
              fill={T.panel}
              stroke={T.fg}
              strokeWidth={W_SIGNAL}
              strokeDasharray="6 4"
            />
          ) : (
            <circle cx={inputX} cy={inp.y} r={inputR} fill={T.panel} stroke={T.fg} strokeWidth={W_SIGNAL} />
          )}
          <MathText x={inputX} y={inp.y + 7} size={21}>
            {inp.label}
          </MathText>
          {/* 底色描边垫在文字下面，连线不会从字上穿过。 */}
          <MathText x={links[i].label.x} y={links[i].label.y + 7} size={19} weight={400} halo>
            {inp.weight}
          </MathText>
        </g>
      ))}
      <circle cx={sum.x} cy={sum.y} r={sum.r} fill={T.soft} stroke={T.fg} strokeWidth={W_SIGNAL} />
      <text x={sum.x} y={sum.y + 14} textAnchor="middle" fontSize={40} fill={T.fg} fontFamily={MAIN_FONT}>
        Σ
      </text>
      <MathText x={(sum.x + sum.r + act.x - 4) / 2} y={cy - 11} size={19} weight={400}>
        in
      </MathText>
      <rect x={act.x} y={act.y} width={act.w} height={act.h} rx={12} fill={T.soft} stroke={T.fg} strokeWidth={W_SIGNAL} />
      <MathText x={act.x + act.w / 2} y={act.y + 25} size={21}>
        g
      </MathText>
      {/* 硬阈值：加权和过 0 之前输出 0，之后输出 1。 */}
      {/* 坐标参考线只作参照：主文字色降低不透明度，不再和背景同色。 */}
      <path
        d={`M${act.x + 16} ${act.y + 34} V${act.y + 74} H${act.x + 66}`}
        fill="none"
        stroke={T.fg}
        strokeWidth={W_AUX}
        opacity={0.35}
      />
      <path
        d={`M${act.x + 16} ${act.y + 65} H${act.x + 41} V${act.y + 45} H${act.x + 66}`}
        fill="none"
        stroke={T.neg}
        strokeWidth={W_SIGNAL}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={out.x} cy={out.y} r={out.r} fill={T.panel} stroke={T.fg} strokeWidth={W_SIGNAL} />
      <MathText x={out.x} y={out.y + 7} size={21}>
        a
      </MathText>
      <text x={232} y={232} textAnchor="middle" fontSize={18} fill={T.muted} fontFamily={FONT}>
        先求加权和，再经激活函数
      </text>
    </svg>
  )
}

/** 异或：四个点线性不可分。正类（输出 1）用实心 --pos 圆点，负类（输出 0）用空心 --neg 圆点。 */
export function XorFigure() {
  const sx = (v: number) => 50 + v * 200
  const sy = (v: number) => 250 - v * 200
  const pts: [number, number, number][] = [
    [0, 0, 0],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 0],
  ]
  return (
    <svg viewBox="0 0 300 300" className="w-full max-w-[300px]" role="img" aria-label="异或线性不可分">
      {/* 画区域框只作参照：主文字色降低不透明度，网格线仍用 --border。 */}
      <rect x={50} y={50} width={200} height={200} fill="none" stroke={T.fg} strokeWidth={W_AUX} opacity={0.35} />
      {[0, 1].map((v) => (
        <g key={v}>
          <line x1={sx(v)} y1={50} x2={sx(v)} y2={250} stroke={T.line} strokeWidth={W_AUX} />
          <line x1={50} y1={sy(v)} x2={250} y2={sy(v)} stroke={T.line} strokeWidth={W_AUX} />
          <text x={sx(v)} y={270} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
            {v}
          </text>
          <text x={38} y={sy(v) + 4} textAnchor="end" fontSize={12} fill={T.muted} fontFamily={FONT}>
            {v}
          </text>
        </g>
      ))}
      {/* 输入用 x，坐标轴标记也用公式排版。 */}
      <MathText x={150} y={292} size={13} weight={400}>
        {'x_{1}'}
      </MathText>
      <g transform="rotate(-90 18 150)">
        <MathText x={18} y={150} size={13} weight={400}>
          {'x_{2}'}
        </MathText>
      </g>
      <line x1={50} y1={100} x2={250} y2={200} stroke={T.neg} strokeWidth={2.4} strokeDasharray="6 5" />
      {pts.map(([a, b, cls]) => (
        <circle key={`${a}${b}`} cx={sx(a)} cy={sy(b)} r={9} fill={cls ? T.pos : T.panel} stroke={cls ? T.pos : T.neg} strokeWidth={2.4} />
      ))}
    </svg>
  )
}

/**
 * Mark I 感知机原理：卡片图案 → 感光板（光电管）→ 随机连线的联想神经元
 * → 电位器阵列（可调权重）→ 反应神经元（指示灯）。信号从左往右走。
 */
export function MarkIFigure() {
  // 整张图以 y = 108 为水平对称轴：卡片、感光板、联想神经元、电位器、反应神经元都落在这条轴上。
  const cy = [68, 108, 148]
  const cell = 12
  const gap = 3
  const gx = 112
  const gy = 65
  const gridRight = gx + 6 * cell + 5 * gap
  const rowY = (r: number) => gy + r * (cell + gap) + cell / 2
  // 四个组件各占一栏，栏与栏之间用竖直虚线隔开；标题和说明都按栏居中。
  const unitX = 291
  const blockX = 378
  const knobX = [398, 418, 438]
  const knobY = [74, 108, 142]
  const responseX = 560
  const lampX = 586
  // 标题和说明对准组件本身：感光板对网格，电位器对电位器框，反应神经元对反应神经元圆。
  const lane = { grid: 155, unit: unitX, knob: blockX + 40, response: responseX }
  const dividers = [226, 356, 480]
  // 卡片上是字母 C（与上面的照片一致）：光落在这些格子上
  const litCells = new Set(['1,1', '1,2', '1,3', '1,4', '2,1', '3,1', '4,1', '4,2', '4,3', '4,4'])
  // 随机、固定的有线连接：光电管行 → 联想神经元
  const randomWires = [0, 1, 2, 3, 4, 5].map((r) => ({ from: rowY(r), to: cy[r % 3] }))
  const knobAngle = [-70, 15, 80, 40, -30, 65, -55, 5, 50]
  return (
    <svg viewBox="0 0 680 270" className="w-full max-w-[680px]" role="img" aria-label="Mark I 感知机原理">
      {/* 分栏虚线：画在最底层，连线从上面跨过。 */}
      {dividers.map((x) => (
        <line key={`d${x}`} x1={x} y1={26} x2={x} y2={204} stroke={T.line} strokeWidth={1.6} strokeDasharray="4 4" />
      ))}
      {/* 卡片上的图案：正方形卡片，字母 C */}
      <rect x={12} y={74} width={68} height={68} rx={4} fill={T.panel} stroke={T.fg} strokeWidth={W_AUX} />
      <path d="M58.86 92.68 A20 20 0 1 0 58.86 123.32" fill="none" stroke={T.fg} strokeWidth={6} strokeLinecap="round" />
      <text x={46} y={170} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
        卡片上的图案
      </text>
      <SignalArrow from={{ x: 84, y: 108 }} to={{ x: 106, y: 108 }} />

      {/* 感光板 */}
      <text x={lane.grid} y={40} textAnchor="middle" fontSize={16} fontWeight={600} fill={T.fg} fontFamily={FONT}>
        感光板 S · 20×20
      </text>
      {Array.from({ length: 36 }, (_, i) => {
        const r = Math.floor(i / 6)
        const c = i % 6
        return (
          <rect
            key={i}
            x={gx + c * (cell + gap)}
            y={gy + r * (cell + gap)}
            width={cell}
            height={cell}
            rx={2}
            fill={litCells.has(`${r},${c}`) ? T.fg : T.soft}
            stroke={litCells.has(`${r},${c}`) ? T.fg : T.muted}
            strokeWidth={1.2}
          />
        )
      })}
      <text x={lane.grid} y={190} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
        400 个光电管
      </text>

      {/* 随机固定的连线：用虚线表示固定/随机，线色用 --pos/--neg 交替（它们也代表连接权重），
          和后面可学习的实线箭头一样用蓝/橙，只靠虚实区分。 */}
      {randomWires.map((w, i) => (
        <SignalArrow key={`rw${i}`} from={{ x: gridRight + 2, y: w.from }} to={{ x: unitX - 20, y: w.to }} tone={i % 2 === 0 ? 'pos' : 'neg'} dashed />
      ))}

      {/* 联想神经元 */}
      <text x={lane.unit} y={40} textAnchor="middle" fontSize={16} fontWeight={600} fill={T.fg} fontFamily={FONT}>
        联想神经元 A
      </text>
      {cy.map((y, i) => (
        <g key={`a${i}`}>
          <circle cx={unitX} cy={y} r={18} fill={T.panel} stroke={T.fg} strokeWidth={W_SIGNAL} />
          <SignalArrow from={{ x: unitX + 18, y }} to={{ x: blockX - 2, y: knobY[i] }} tone={i % 2 === 0 ? 'pos' : 'neg'} />
        </g>
      ))}
      <text x={lane.unit} y={190} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
        512 个，随机连线
      </text>

      {/* 电位器阵列：可调权重 */}
      <text x={lane.knob} y={40} textAnchor="middle" fontSize={16} fontWeight={600} fill={T.fg} fontFamily={FONT}>
        电位器 = 权重
      </text>
      <rect x={blockX} y={48} width={80} height={120} rx={10} fill={T.soft} stroke={T.fg} strokeWidth={W_SIGNAL} />
      {knobY.map((y, i) =>
        knobX.map((x, j) => {
          const a = (knobAngle[i * 3 + j] * Math.PI) / 180
          return (
            <g key={`k${i}${j}`}>
              <circle cx={x} cy={y} r={7} fill={T.panel} stroke={T.fg} strokeWidth={2} />
              {/* 旋钮指针的正负用正例/反例色：向右偏是正权重，向左偏是负权重。 */}
              <line
                x1={x}
                y1={y}
                x2={x + Math.sin(a) * 5.5}
                y2={y - Math.cos(a) * 5.5}
                stroke={knobAngle[i * 3 + j] >= 0 ? T.pos : T.neg}
                strokeWidth={2.4}
                strokeLinecap="round"
              />
            </g>
          )
        }),
      )}
      <text x={lane.knob} y={190} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
        马达驱动
      </text>

      {/* 反应神经元与指示灯 */}
      <text x={lane.response} y={40} textAnchor="middle" fontSize={16} fontWeight={600} fill={T.fg} fontFamily={FONT}>
        反应神经元 R
      </text>
      {cy.map((y, i) => (
        <g key={`r${i}`}>
          <SignalArrow from={{ x: blockX + 82, y: knobY[i] }} to={{ x: responseX - 20, y }} tone={i % 2 === 0 ? 'neg' : 'pos'} />
          <circle cx={responseX} cy={y} r={18} fill={T.panel} stroke={T.fg} strokeWidth={W_SIGNAL} />
          {/* 输出灯：点亮的那个用 --fg（暗色白、浅色黑），未亮的用 --muted 填充、--muted-foreground 描边。 */}
          <circle cx={lampX} cy={y} r={7} fill={i === 0 ? T.fg : T.soft} stroke={i === 0 ? T.fg : T.muted} strokeWidth={2} />
        </g>
      ))}
      <text x={lane.response} y={190} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
        8 个，各对应一种图案
      </text>
      <SignalArrow from={{ x: lampX + 12, y: 68 }} to={{ x: lampX + 40, y: 68 }} />
      <text x={lampX + 46} y={74} fontSize={16} fontWeight={600} fill={T.fg} fontFamily={FONT}>
        输出
      </text>

      <text x={340} y={246} textAnchor="middle" fontSize={15} fill={T.muted} fontFamily={FONT}>
        学习：判定错误时，马达增强通向正确答案的连接，减弱通向错误答案的连接
      </text>
    </svg>
  )
}

/** 反向传播：误差从输出层沿连接传回隐藏层。 */
export function BackpropFigure() {
  const arrow = useId()
  const cols = [80, 260, 440]
  const ys = [85, 165]
  const nodes = cols.flatMap((x) => ys.map((y) => ({ x, y })))
  const edges: { from: number; to: number; tone: 'pos' | 'neg' }[] = []
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
    // 前向连线是可学习的权重：上排用 --pos、下排用 --neg（输入→隐藏按到达行、隐藏→输出按出发行）。
    const tone = b === 0 ? 'pos' : 'neg'
    edges.push({ from: a, to: 2 + b, tone }, { from: 2 + b, to: 4 + a, tone })
  }
  return (
    <svg viewBox="0 0 520 240" className="w-full max-w-[520px]" role="img" aria-label="反向传播示意">
      <defs>
        <marker id={arrow} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={T.neg} />
        </marker>
      </defs>
      {/* 前向通路：可学习的权重用 --pos/--neg 交替、降低不透明度，让误差回流的蓝色虚线成为画面重点。 */}
      {edges.map((e, i) => (
        <line key={i} x1={nodes[e.from].x} y1={nodes[e.from].y} x2={nodes[e.to].x} y2={nodes[e.to].y} stroke={TONE_COLOR[e.tone]} strokeWidth={W_AUX} opacity={0.5} />
      ))}
      {/* 误差回流：反例/误差语义用 --neg，虚线带箭头，与实线前向通路分开。 */}
      {edges.map((e, i) => {
        const from = nodes[e.to]
        const to = nodes[e.from]
        const mx = (from.x + to.x) / 2
        const my = (from.y + to.y) / 2 - 16
        return (
          <path
            key={`b${i}`}
            d={`M${from.x - 20} ${from.y} Q${mx} ${my} ${to.x + 20} ${to.y}`}
            fill="none"
            stroke={T.neg}
            strokeWidth={2.2}
            strokeDasharray="5 4"
            markerEnd={`url(#${arrow})`}
          />
        )
      })}
      {nodes.map((n, i) => (
        <g key={i}>
          {/* 前向连线画到圆心，节点用不透明底色盖住圆内的线身，只露出 --fg 的描边。 */}
          <circle cx={n.x} cy={n.y} r={18} fill={T.panel} stroke={T.fg} strokeWidth={2} />
          <text x={n.x} y={n.y + 5} textAnchor="middle" fontSize={13} fontWeight={600} fill={T.fg} fontFamily={FONT}>
            {i + 1}
          </text>
        </g>
      ))}
      <text x={80} y={40} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
        输入
      </text>
      <text x={260} y={40} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
        隐藏层
      </text>
      <text x={440} y={40} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
        输出
      </text>
      <text x={260} y={225} textAnchor="middle" fontSize={12} fill={T.muted} fontFamily={FONT}>
        虚线：误差按连接强度从输出层传回隐藏层
      </text>
    </svg>
  )
}

/**
 * MNIST 训练集里的四张真实样本，顺序为 1、2、1、4。
 * 每张是 28×28 的灰度图（0–255），原样保留笔画中心的深色和边缘的抗锯齿过渡。
 * 两个 1 出自不同的人：一个带起笔和底座，一个只有一道起笔。
 * 来源与授权见 assets/CREDITS.md。
 */
const DIGITS: { label: string; pixels: number[][] }[] = [
  { label: '1', pixels: [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,93,218,255,85,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,125,252,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,69,251,253,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,127,240,253,253,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,128,249,253,253,253,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,128,249,253,180,62,197,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,128,249,253,143,8,0,189,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,228,253,186,31,0,0,189,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,47,51,8,0,0,0,189,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,189,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,16,204,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,52,240,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,189,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,189,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,189,253,253,84,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,189,253,253,102,10,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,189,253,253,253,91,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,52,143,143,225,253,253,253,166,12,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,136,252,253,253,253,253,253,252,154,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,135,253,253,226,123,123,108,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  ] },
  { label: '2', pixels: [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,29,85,86,197,86,85,86,85,57,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,169,168,197,251,253,251,253,251,253,251,225,168,114,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,29,197,255,253,255,253,254,253,254,196,198,253,254,253,254,84,0,0,0,0,0],
    [0,0,0,0,0,0,0,28,196,253,251,84,83,84,83,84,28,28,196,253,251,253,83,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,29,197,254,253,226,56,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,197,251,253,138,56,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,29,197,254,253,226,56,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,197,251,253,251,56,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,29,197,254,253,226,56,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,114,197,251,253,251,56,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,29,197,254,253,169,56,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,114,197,251,253,138,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,29,197,254,253,169,56,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,197,251,253,138,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,169,254,253,169,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,168,253,251,56,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,169,254,253,57,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,168,253,251,225,168,169,168,57,168,114,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,254,253,254,253,254,253,254,253,254,196,169,56,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,84,196,253,251,253,251,253,138,84,28,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  ] },
  { label: '1', pixels: [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,128,255,191,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,128,255,255,255,255,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,128,255,255,255,255,255,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,255,255,255,128,255,255,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,128,255,255,191,64,64,255,255,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,64,255,255,255,64,0,191,255,128,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,64,255,255,255,191,0,0,255,255,128,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,255,255,255,191,0,0,0,255,255,64,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,128,255,191,0,0,0,0,255,255,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,128,0,0,0,0,0,255,191,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,255,128,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,255,128,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,255,255,128,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,128,255,255,128,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,128,255,255,128,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,128,255,255,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,191,255,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,255,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,128,255,64,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,64,191,64,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  ] },
  { label: '4', pixels: [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,189,190,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,143,247,153,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,136,247,242,86,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,192,252,187,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,62,185,18,0,0,0,0,89,236,217,47,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,216,253,60,0,0,0,0,212,255,81,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,206,252,68,0,0,0,48,242,253,89,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,131,251,212,21,0,0,11,167,252,197,5,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,29,232,247,63,0,0,0,153,252,226,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,45,219,252,143,0,0,0,116,249,252,103,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,4,96,253,255,253,200,122,7,25,201,250,158,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,92,252,252,253,217,252,252,200,227,252,231,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,87,251,247,231,65,48,189,252,252,253,252,251,227,35,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,190,221,98,0,0,0,42,196,252,253,252,252,162,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,111,29,0,0,0,0,62,239,252,86,42,42,14,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,15,148,253,218,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,121,252,231,28,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,31,221,251,129,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,218,252,160,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,122,252,82,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  ] },
]

/** 手写数字：四张 28×28 的灰度图，灰度用 --fg 加透明度表示，深浅主题都自适应。 */
export function DigitsFigure() {
  // 像素边长取整数 4：按最大宽度 512px 显示时每个像素正好是 4×4 个屏幕像素，
  // 相邻的半透明像素之间不会出现抗锯齿缝隙。
  const cell = 4
  const tile = 28 * cell
  const gap = 16
  const margin = 8
  return (
    // viewBox 宽 512 = 两侧各 8 + 4 张 112 + 3 个 16；高 150 = 8 + 112 + 标签 30。
    <svg
      viewBox="0 0 512 150"
      className="w-full max-w-[512px]"
      role="img"
      aria-label="四张 28×28 灰度手写数字图，依次是 1、2、1、4"
    >
      {DIGITS.map((digit, k) => (
        <g key={k} transform={`translate(${margin + k * (tile + gap)}, ${margin})`}>
          {/* 图的边界：每张样本是一张 28×28 的图。 */}
          <rect x={0.5} y={0.5} width={tile - 1} height={tile - 1} fill="none" stroke={T.line} strokeWidth={1} />
          {/* 像素按整像素对齐渲染，半透明的边缘像素之间不留缝。 */}
          <g shapeRendering="crispEdges">
            {digit.pixels.flatMap((row, r) =>
              row.map((v, c) =>
                v === 0 ? null : (
                  <rect
                    key={`${r}-${c}`}
                    x={c * cell}
                    y={r * cell}
                    width={cell}
                    height={cell}
                    fill={T.fg}
                    fillOpacity={v / 255}
                  />
                ),
              ),
            )}
          </g>
          <text x={tile / 2} y={tile + 20} textAnchor="middle" fontSize={13} fill={T.muted} fontFamily={FONT}>
            {digit.label}
          </text>
        </g>
      ))}
    </svg>
  )
}

/** 这几样零件，大模型同样在用。 */
export function PartsFigure() {
  const parts = ['线性层', '激活函数', '损失函数', '梯度下降', '反向传播']
  return (
    <div className="flex w-full max-w-[560px] flex-col items-center gap-4">
      <div className="flex flex-wrap justify-center gap-2">
        {parts.map((p) => (
          <div key={p} className="rounded-md border border-line bg-soft px-3 py-2 text-sm">
            {p}
          </div>
        ))}
      </div>
      <div className="text-muted-foreground">↓</div>
      <div className="rounded-md border border-highlight bg-highlight/10 px-4 py-2 text-sm text-highlight">Transformer · GPT</div>
    </div>
  )
}
