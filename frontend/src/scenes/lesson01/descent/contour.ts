/**
 * 规则网格上的等高线：marching squares 把 f = level 的点连成线段，再首尾相接成折线。
 * 只做数值计算，不依赖 DOM；SVG 路径由 contourPath 生成。
 */

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface Grid extends Box {
  /** 顶点数：cols × rows */
  cols: number
  rows: number
  dx: number
  dy: number
  /** values[j * cols + i] 是 (x0 + i·dx, y0 + j·dy) 处的函数值 */
  values: Float64Array
}

export interface Segment {
  ax: number
  ay: number
  bx: number
  by: number
}

export type Point = [number, number]

/** 在盒子里取 cols × rows 个采样点。 */
export function sampleGrid(f: (x: number, y: number) => number, box: Box, cols: number, rows: number): Grid {
  if (cols < 2 || rows < 2) throw new RangeError('A grid needs at least two samples per axis')
  const dx = (box.x1 - box.x0) / (cols - 1)
  const dy = (box.y1 - box.y0) / (rows - 1)
  const values = new Float64Array(cols * rows)
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) values[j * cols + i] = f(box.x0 + i * dx, box.y0 + j * dy)
  }
  return { ...box, cols, rows, dx, dy, values }
}

/**
 * 一条边上的交点。总是从坐标较小的角点向较大的角点插值，
 * 相邻两格在同一条边上算出的交点因此逐位相同，折线可以无误差地首尾相接。
 */
function crossing(va: number, vb: number, level: number, a: number, b: number): number {
  const t = (level - va) / (vb - va)
  return a + t * (b - a)
}

/** 16 种格点组合对应的有向线段；约定"函数值大于 level 的一侧在线段左侧"。 */
const CASES: Record<number, [number, number][]> = {
  1: [[0, 3]],
  2: [[1, 0]],
  3: [[1, 3]],
  4: [[2, 1]],
  6: [[2, 0]],
  7: [[2, 3]],
  8: [[3, 2]],
  9: [[0, 2]],
  11: [[1, 2]],
  12: [[3, 1]],
  13: [[0, 1]],
  14: [[3, 0]],
}
/** 鞍点格（两种对角组合）：按格心的值决定两侧是否连通。 */
const SADDLE_CENTER_HIGH: Record<number, [number, number][]> = { 5: [[0, 1], [2, 3]], 10: [[3, 0], [1, 2]] }
const SADDLE_CENTER_LOW: Record<number, [number, number][]> = { 5: [[0, 3], [2, 1]], 10: [[1, 0], [3, 2]] }

/** 提取 f = level 的等高线线段；level 落在采样范围之外时没有线段。 */
export function contourSegments(grid: Grid, level: number): Segment[] {
  const { cols, rows, values } = grid
  const out: Segment[] = []
  for (let j = 0; j < rows - 1; j++) {
    const y0 = grid.y0 + j * grid.dy
    const y1 = grid.y0 + (j + 1) * grid.dy
    for (let i = 0; i < cols - 1; i++) {
      const x0 = grid.x0 + i * grid.dx
      const x1 = grid.x0 + (i + 1) * grid.dx
      const v00 = values[j * cols + i]
      const v10 = values[j * cols + i + 1]
      const v01 = values[(j + 1) * cols + i]
      const v11 = values[(j + 1) * cols + i + 1]
      const index = (v00 > level ? 1 : 0) | (v10 > level ? 2 : 0) | (v11 > level ? 4 : 0) | (v01 > level ? 8 : 0)
      if (index === 0 || index === 15) continue
      let edges: [number, number][]
      if (index === 5 || index === 10) {
        const center = (v00 + v10 + v01 + v11) / 4
        edges = (center > level ? SADDLE_CENTER_HIGH : SADDLE_CENTER_LOW)[index]
      } else {
        edges = CASES[index]
      }
      // 0 下边、1 右边、2 上边、3 左边；每条边只在两端函数值分居 level 两侧时才有交点。
      const at = (edge: number): Point => {
        switch (edge) {
          case 0:
            return [crossing(v00, v10, level, x0, x1), y0]
          case 1:
            return [x1, crossing(v10, v11, level, y0, y1)]
          case 2:
            return [crossing(v01, v11, level, x0, x1), y1]
          default:
            return [x0, crossing(v00, v01, level, y0, y1)]
        }
      }
      for (const [from, to] of edges) {
        const a = at(from)
        const b = at(to)
        // 采样点恰好落在 level 上时，交点会退到格点，两条边给出同一个点；零长线段不画。
        if (a[0] === b[0] && a[1] === b[1]) continue
        out.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1] })
      }
    }
  }
  return out
}

const key = (x: number, y: number) => `${Math.round(x * 1e7)},${Math.round(y * 1e7)}`

/** 把有向线段首尾相接成折线；闭合的等高线得到首尾重合的环。 */
export function joinSegments(segments: Segment[]): Point[][] {
  const starts = new Map<string, number[]>()
  segments.forEach((s, i) => {
    const k = key(s.ax, s.ay)
    const list = starts.get(k)
    if (list) list.push(i)
    else starts.set(k, [i])
  })
  const used = new Uint8Array(segments.length)
  let lines: Point[][] = []
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue
    const first = segments[i]
    const line: Point[] = [[first.ax, first.ay]]
    let cur = i
    for (;;) {
      used[cur] = 1
      const s = segments[cur]
      line.push([s.bx, s.by])
      const next = starts.get(key(s.bx, s.by))?.find((k) => !used[k])
      if (next === undefined) break
      cur = next
    }
    lines.push(line)
  }
  // 顺向串接从任意一段开始，可能从一条开曲线的中间起步；把"止于另一条起点"的两段接起来。
  const opening = new Map<string, number>()
  lines.forEach((line, i) => opening.set(key(line[0][0], line[0][1]), i))
  const merged = new Uint8Array(lines.length)
  for (let i = 0; i < lines.length; i++) {
    if (merged[i]) continue
    for (;;) {
      const end = lines[i].at(-1)!
      const j = opening.get(key(end[0], end[1]))
      if (j === undefined || j === i || merged[j]) break
      merged[j] = 1
      lines[i] = lines[i].concat(lines[j].slice(1))
    }
  }
  lines = lines.filter((_, i) => !merged[i])
  return lines
}

const fmt = (v: number) => String(Math.round(v * 100) / 100)

/**
 * 一条等高线的 SVG 路径数据。map 把网格坐标换成画布坐标（缺省时原样输出），
 * 保留两位小数。
 */
export function contourPath(grid: Grid, level: number, map: (x: number, y: number) => Point = (x, y) => [x, y]): string {
  return joinSegments(contourSegments(grid, level))
    .map((line) =>
      line
        .map(([x, y], i) => {
          const [px, py] = map(x, y)
          return `${i === 0 ? 'M' : 'L'}${fmt(px)} ${fmt(py)}`
        })
        .join(''),
    )
    .join('')
}
