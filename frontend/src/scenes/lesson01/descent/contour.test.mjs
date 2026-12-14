import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contourPath, contourSegments, joinSegments, sampleGrid } from './contour.ts'

const bowl = (x, y) => (x - 1) ** 2 + (y - 2) ** 2
// 盒子错开 0.03，使网格顶点不恰好落在圆上（顶点恰在 level 上是 marching squares 的退化情形）。
const BOX = { x0: -2.03, y0: -1.03, x1: 4.07, y1: 5.07 }
const GRID = sampleGrid(bowl, BOX, 61, 61)
const near = (a, b, eps) => Math.abs(a - b) <= eps
/** 点 p 在有向线段 a→b 的哪一侧：正数在左，负数在右。 */
const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
const endpoints = (s) => [[s.ax, s.ay], [s.bx, s.by]]

test('a grid samples the box corners and stores values row by row', () => {
  const grid = sampleGrid((x, y) => x + 10 * y, { x0: -1, y0: 2, x1: 3, y1: 4 }, 5, 3)
  assert.equal(grid.values.length, 15)
  assert.equal(grid.values[0], -1 + 20)
  assert.equal(grid.values[4], 3 + 20)
  assert.equal(grid.values[10], -1 + 40)
  assert.equal(grid.values[14], 3 + 40)
  assert.throws(() => sampleGrid(bowl, { x0: 0, y0: 0, x1: 1, y1: 1 }, 1, 4), RangeError)
})

test('bowl segments lie on the level set with the high side on the left', () => {
  const segments = contourSegments(GRID, 1)
  assert.ok(segments.length > 40)
  for (const s of segments) {
    const mx = (s.ax + s.bx) / 2
    const my = (s.ay + s.by) / 2
    assert.ok(near(bowl(mx, my), 1, 0.01), `midpoint ${mx},${my}`)
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay)
    assert.ok(len > 1e-9)
    const nx = -(s.by - s.ay) / len
    const ny = (s.bx - s.ax) / len
    assert.ok(bowl(mx + nx * 0.02, my + ny * 0.02) > 1)
    assert.ok(bowl(mx - nx * 0.02, my - ny * 0.02) < 1)
  }
})

test('a closed contour joins into a single loop that returns to its first point', () => {
  const segments = contourSegments(GRID, 1)
  const lines = joinSegments(segments)
  assert.equal(lines.length, 1)
  const [loop] = lines
  assert.equal(loop.length, segments.length + 1)
  assert.deepEqual(loop[0], loop.at(-1))
  for (const [x, y] of loop) assert.ok(near(bowl(x, y), 1, 0.01))
  // 环按顺时针方向走：圆内（函数值小的一侧）在右，圆外在左。
  const area = loop.slice(0, -1).reduce((s, [x, y], i) => {
    const [nx, ny] = loop[i + 1]
    return s + (x * ny - nx * y) / 2
  }, 0)
  assert.ok(area < 0)
})

test('nested levels give one loop each, and a level outside the range gives none', () => {
  assert.equal(joinSegments(contourSegments(GRID, 0.5)).length, 1)
  assert.equal(joinSegments(contourSegments(GRID, 4)).length, 1)
  const low = Math.min(...GRID.values)
  const high = Math.max(...GRID.values)
  assert.ok(low > 0 && high < 30)
  assert.deepEqual(contourSegments(GRID, low - 0.001), [])
  assert.deepEqual(contourSegments(GRID, high + 1), [])
})

test('a plane gives one open line across the box, parallel to the level line', () => {
  const plane = (x, y) => x + 2 * y
  const grid = sampleGrid(plane, { x0: 0, y0: 0, x1: 4, y1: 4 }, 5, 5)
  const segments = contourSegments(grid, 1)
  assert.equal(segments.length, 1)
  const [s] = segments
  assert.deepEqual([s.ax, s.ay, s.bx, s.by], [0, 0.5, 1, 0])
  // 方向 (2, −1) 的叉积为零
  assert.ok(near((s.bx - s.ax) * -1 - (s.by - s.ay) * 2, 0, 1e-12))
  const lines = joinSegments(segments)
  assert.equal(lines.length, 1)
  assert.equal(lines[0].length, 2)
})

test('a sampling point exactly on the level produces no zero-length segment', () => {
  const plane = (x, y) => x + 2 * y
  const segments = contourSegments(sampleGrid(plane, { x0: 0, y0: 0, x1: 4, y1: 4 }, 5, 5), 3)
  // 顶点 (1,1) 的函数值恰为 3
  assert.ok(segments.length > 0)
  for (const s of segments) assert.ok(Math.hypot(s.bx - s.ax, s.by - s.ay) > 1e-9)
  assert.equal(joinSegments(segments).length, 1)
})

test('a saddle cell resolves into two segments that keep the high side on the left', () => {
  const box = { x0: -0.5, y0: -0.5, x1: 0.5, y1: 0.5 }
  const BL = [-0.5, -0.5]
  const BR = [0.5, -0.5]
  const TL = [-0.5, 0.5]
  const TR = [0.5, 0.5]
  const C = [0, 0]
  // 格心恰在 level 上：按"格心不高"处理，两个高角各自被切掉。
  const low = contourSegments(sampleGrid((x, y) => x * y, box, 2, 2), 0)
  assert.equal(low.length, 2)
  for (const s of low) {
    const [a, b] = endpoints(s)
    assert.ok(near(a[0] * a[1], 0, 1e-12) && near(b[0] * b[1], 0, 1e-12))
  }
  assert.ok(side(endpoints(low[0])[0], endpoints(low[0])[1], BL) > 0)
  assert.ok(side(endpoints(low[1])[0], endpoints(low[1])[1], TR) > 0)
  // 格心高于 level：两个高角经格心连通，低角被切掉。
  const high = contourSegments(sampleGrid((x, y) => x * y + 0.1, box, 2, 2), 0)
  assert.equal(high.length, 2)
  for (const s of high) {
    const [a, b] = endpoints(s)
    assert.ok(near(a[0] * a[1], -0.1, 1e-12) && near(b[0] * b[1], -0.1, 1e-12))
    assert.ok(side(a, b, C) > 0)
    assert.ok(side(a, b, BR) < 0 || side(a, b, TL) < 0)
  }
  // 另一种对角组合。
  const other = contourSegments(sampleGrid((x, y) => -x * y, box, 2, 2), 0)
  assert.equal(other.length, 2)
  assert.ok(side(endpoints(other[0])[0], endpoints(other[0])[1], BR) > 0)
  assert.ok(side(endpoints(other[1])[0], endpoints(other[1])[1], TL) > 0)
})

test('contourPath draws every joined line in mapped coordinates', () => {
  const lines = joinSegments(contourSegments(GRID, 1))
  const map = (x, y) => [10 * x + 5, 100 - 10 * y]
  const d = contourPath(GRID, 1, map)
  assert.equal(d.split('M').length - 1, lines.length)
  const drawn = d.match(/-?\d+(\.\d+)?/g).map(Number)
  const expected = lines.flat().flatMap(([x, y]) => map(x, y).map((v) => Math.round(v * 100) / 100))
  assert.deepEqual(drawn, expected)
  assert.equal(contourPath(GRID, Math.max(...GRID.values) + 1), '')
})
