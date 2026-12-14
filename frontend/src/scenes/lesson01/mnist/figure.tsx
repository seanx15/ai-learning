import { SAMPLES } from './data'
import { Arrow, FONT, Label, MathText, T } from './MathText'

/** 示意图里的输入图：每像素 4×4 个 viewBox 单位，按整像素对齐渲染，相邻像素之间不留缝。 */
const CELL = 4
const TILE = 28 * CELL

/** 输入图取轨迹里的第一张测试图（数字 0），与演示的初始样本是同一张。 */
const INPUT = SAMPLES[0].gray

const INPUT_RECTS = Array.from(INPUT, (v, i) =>
  v === 0 ? null : (
    <rect
      key={i}
      x={(i % 28) * CELL}
      y={Math.floor(i / 28) * CELL}
      width={CELL}
      height={CELL}
      fill={T.fg}
      fillOpacity={v / 255}
    />
  ),
)

const HIDDEN_COUNT = 32
const HIDDEN_COLS = 8
const HIDDEN_ROWS = HIDDEN_COUNT / HIDDEN_COLS
const HIDDEN_R = 6.5
const HIDDEN_PITCH = 19
const OUTPUT_COUNT = 10
const OUTPUT_R = 8.5
const OUTPUT_PITCH = 20

/** 示意图的水平中线：输入图、隐藏层、输出层都落在这条线上。 */
const CY = 140

/**
 * 任务的结构：一张 28×28 的输入图（784 个输入值）→ 32 个隐藏神经元 → 10 个输出神经元，
 * 每个输出神经元对应一个数字。只画结构，不带权重；记号沿用前面已引入的 i、j、k。
 */
export function MnistFigure() {
  const hiddenW = (HIDDEN_COLS - 1) * HIDDEN_PITCH + 2 * HIDDEN_R
  const hiddenH = (HIDDEN_ROWS - 1) * HIDDEN_PITCH + 2 * HIDDEN_R
  const panel = { x: 190, y: CY - 70, w: 172, h: 140 }
  const hiddenX = panel.x + (panel.w - hiddenW) / 2 + HIDDEN_R
  const hiddenY = panel.y + (panel.h - hiddenH) / 2 + HIDDEN_R
  const outputX = 430
  return (
    <svg
      viewBox="0 0 520 300"
      className="w-full max-w-[560px]"
      role="img"
      aria-label="784 个输入值经过 32 个隐藏神经元，到 10 个输出神经元，每个输出神经元对应一个数字"
    >
      {/* 三个部分的标题 */}
      <Label x={76} y={30}>
        输入：28×28 灰度图
      </Label>
      <Label x={276} y={30}>
        隐藏层：32 个神经元
      </Label>
      <Label x={440} y={30}>
        输出层：10 个神经元
      </Label>

      {/* 输入图 */}
      <g transform={`translate(20, ${CY - TILE / 2})`}>
        <rect x={0.5} y={0.5} width={TILE - 1} height={TILE - 1} fill="none" stroke={T.line} strokeWidth={1} />
        <g shapeRendering="crispEdges">{INPUT_RECTS}</g>
      </g>

      <Arrow from={{ x: 140, y: CY }} to={{ x: 184, y: CY }} color={T.pos} />

      {/* 隐藏层：32 个神经元排成 8×4。神经元统一用 --fg 描边、--panel 填充，层次由位置和标签表达。 */}
      <rect x={panel.x} y={panel.y} width={panel.w} height={panel.h} rx={12} fill={T.soft} stroke={T.fg} strokeWidth={1.6} />
      {Array.from({ length: HIDDEN_COUNT }, (_, i) => (
        <circle
          key={i}
          cx={hiddenX + (i % HIDDEN_COLS) * HIDDEN_PITCH}
          cy={hiddenY + Math.floor(i / HIDDEN_COLS) * HIDDEN_PITCH}
          r={HIDDEN_R}
          fill={T.panel}
          stroke={T.fg}
          strokeWidth={1.6}
        />
      ))}

      {/* 层与层之间是可学习的连接：输入→隐藏用 --pos，隐藏→输出用 --neg。 */}
      <Arrow from={{ x: 368, y: CY }} to={{ x: 412, y: CY }} color={T.neg} />

      {/* 输出层：10 个神经元，各对应一个数字 */}
      {Array.from({ length: OUTPUT_COUNT }, (_, k) => {
        const y = CY + (k - (OUTPUT_COUNT - 1) / 2) * OUTPUT_PITCH
        return (
          <g key={k}>
            <circle cx={outputX} cy={y} r={OUTPUT_R} fill={T.panel} stroke={T.fg} strokeWidth={1.8} />
            <text x={outputX + 16} y={y + 4.5} fontSize={13} fill={T.fg} fontFamily={FONT}>
              {k}
            </text>
          </g>
        )
      })}

      {/* 记号：输入 a_{i=1}…a_{i=784}、隐藏神经元 a_{j=1}…a_{j=32}、输出神经元 a_{k=1}…a_{k=10}。
          mathtext 的下标只支持一层，编号直接写在下标里。 */}
      <MathText x={76} y={272} size={18}>
        {'a_{i=1} … a_{i=784}'}
      </MathText>
      <MathText x={276} y={272} size={18}>
        {'a_{j=1} … a_{j=32}'}
      </MathText>
      <MathText x={440} y={272} size={18}>
        {'a_{k=1} … a_{k=10}'}
      </MathText>
    </svg>
  )
}
