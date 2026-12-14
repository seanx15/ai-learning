import test from 'node:test'
import assert from 'node:assert/strict'
import { DEPTH, HALF_W, HEIGHT, ORIGIN, PLANE_Z, VIEW, Z_SCALE, boundaryEndpointsAttr, boundarySegment, meshData, meshToWorld, project, smoothPatches, stepPatches } from './surfaceGeometry.ts'

const step = (z) => (z > 0 ? 1 : 0)
const svgPoints = (patch) => patch.verts.map(([u, v, z]) => project(u, v, z))

/** 多边形面积（鞋带公式）。 */
const area = (pts) => {
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const { x: x1, y: y1 } = pts[i]
    const { x: x2, y: y2 } = pts[(i + 1) % pts.length]
    s += x1 * y2 - x2 * y1
  }
  return Math.abs(s) / 2
}

test('projection puts the front corner at the origin and raises the value upward', () => {
  assert.deepEqual(project(0, 0, 0), ORIGIN)
  // a₁ 伸向右上方，a₂ 伸向左上方，函数值向上抬。
  const right = project(1, 0, 0)
  const left = project(0, 1, 0)
  const back = project(1, 1, 0)
  assert.ok(right.x > ORIGIN.x && right.y < ORIGIN.y)
  assert.ok(left.x < ORIGIN.x && left.y < ORIGIN.y)
  assert.deepEqual([back.x, back.y], [ORIGIN.x, ORIGIN.y - 2 * DEPTH])
  assert.equal(project(0, 0, 1).y, ORIGIN.y - HEIGHT)
  assert.equal(project(0, 0, 1).x, ORIGIN.x)
  assert.ok(Math.abs(right.x - ORIGIN.x - HALF_W) < 1e-9)
})

test('smooth patches cover the grid, stay on the canvas, and are ordered far to near', () => {
  const n = 12
  const patches = smoothPatches((a1, a2) => step(a1 + a2 - 1), -0.5, 1.5, n)
  assert.equal(patches.length, n * n)
  for (let i = 1; i < patches.length; i++) assert.ok(patches[i - 1].depth >= patches[i].depth, `第 ${i} 片应由远到近排列`)
  // 最先画的是最远的后角，最后画的是最近的前角。
  assert.equal(patches[0].depth, (2 * n - 1) / n)
  assert.equal(patches.at(-1).depth, 1 / n)
  for (const patch of patches) {
    assert.equal(patch.verts.length, 4)
    for (const { x, y } of svgPoints(patch)) assert.ok(x >= 0 && x <= VIEW && y >= 0 && y <= VIEW, `顶点 ${x},${y} 在画布内`)
  }
})

test('patch values follow the function and are clamped to 0..1', () => {
  const flat = smoothPatches(() => 0.4, -0.5, 1.5, 6)
  assert.ok(flat.every((p) => Math.abs(p.value - 0.4) < 1e-12))
  const cliff = smoothPatches((a1, a2) => step(a1 + a2 - 1), -0.5, 1.5, 24)
  const values = new Set(cliff.map((p) => p.value))
  assert.ok(values.has(0) && values.has(1), '阶跃函数同时有 0 和 1 的小片')
  const ramp = smoothPatches((a1, a2) => a1 + a2, -0.5, 1.5, 8)
  assert.ok(ramp.every((p) => p.value >= 0 && p.value <= 1), '超出范围的函数值被夹到 0..1')
  for (const p of ramp) for (const [, , z] of p.verts) assert.ok(z >= 0 && z <= 1, '顶点高度被夹到 0..1')
})

test('step patches split the plane exactly along the zero line of the pre-activation', () => {
  const n = 20
  const { ground, walls, plateau } = stepPatches((a1, a2) => a1 + a2 - 1, -0.5, 1.5, n)
  assert.ok(ground.every((p) => p.value === 0 && p.verts.every(([, , z]) => z === 0)))
  assert.ok(plateau.every((p) => p.value === 1 && p.verts.every(([, , z]) => z === 1)))
  // 加权和是线性的，分界线在每个格子里被精确切开：a₁ + a₂ = 1 是正方形 [-0.5, 1.5]² 的对角线，平台占一半。
  const base = area(svgPoints({ verts: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }))
  const low = ground.reduce((s, p) => s + area(svgPoints(p)), 0)
  const high = plateau.reduce((s, p) => s + area(svgPoints(p)), 0)
  assert.ok(Math.abs(high / base - 0.5) < 1e-6, `平台占比 ${high / base}`)
  // 底面只铺函数值为 0 的那一半，平台下面不铺：两半加起来正好是整块底面，没有重叠也没有缺口。
  assert.ok(Math.abs(low / base - 0.5) < 1e-6, `底面占比 ${low / base}`)
  assert.ok(Math.abs((low + high) / base - 1) < 1e-6, `底面 + 平台占比 ${(low + high) / base}`)
  // 崖壁只出现在被分界线穿过的格子里，且按由远到近排列。
  assert.ok(walls.length > 0 && walls.length < n * n)
  assert.ok(walls.every((p) => p.value === 0.5))
  for (let i = 1; i < walls.length; i++) assert.ok(walls[i - 1].depth >= walls[i].depth)
  // 崖壁是竖直的：下边在底面，上边是下边抬高一个高度。
  for (const wall of walls) {
    const [a, b, c, d] = wall.verts
    assert.equal(a[2], 0)
    assert.equal(b[2], 0)
    assert.equal(c[2], 1)
    assert.equal(d[2], 1)
    assert.deepEqual([c[0], c[1]], [b[0], b[1]])
    assert.deepEqual([d[0], d[1]], [a[0], a[1]])
  }
})

test('step patches with no zero crossing are a single flat level', () => {
  const all = stepPatches(() => 1, -0.5, 1.5, 6)
  assert.equal(all.walls.length, 0)
  assert.equal(all.plateau.length, 36)
  assert.equal(all.ground.length, 0, '整格都是平台时底面不铺')
  const none = stepPatches(() => -1, -0.5, 1.5, 6)
  assert.equal(none.walls.length, 0)
  assert.equal(none.plateau.length, 0)
  assert.equal(none.ground.length, 36, '整格函数值为 0 时底面铺满')
})

test('mesh data fans each convex patch into triangles and keeps its edges as lines', () => {
  const quad = { verts: [[0, 0, 0], [1, 0, 0], [1, 1, 1], [0, 1, 1]], depth: 1, value: 0.5 }
  const tri = { verts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], depth: 0.5, value: 0.25 }
  const data = meshData([quad, tri])
  // 四边形 → 2 个三角形、4 条边；三角形 → 1 个三角形、3 条边。
  assert.equal(data.triangles.length, 3 * 9)
  assert.equal(data.lines.length, 7 * 6)
  assert.deepEqual([...data.values], [0.5, 0.5, 0.25])
  // 第一个三角形是 (0,0,0) (1,0,0) (1,1,1)。
  assert.deepEqual([...data.triangles.slice(0, 9)], [0, 0, 0, 1, 0, 0, 1, 1, 1])
})

test('mesh vertices are mapped into the scene coordinates used by the axes, ground grid and markers', () => {
  // 单位坐标：底面是 [0,1]²、函数值 0 到 1；场景坐标：底面中心在原点、函数值乘 Z_SCALE。
  const mapped = [...meshToWorld(new Float32Array([0, 0, 0, 1, 1, 1]))]
  assert.deepEqual(mapped.slice(0, 5), [-0.5, -0.5, 0, 0.5, 0.5])
  assert.ok(Math.abs(mapped[5] - Z_SCALE) < 1e-6, `高度 ${mapped[5]} 应为 Z_SCALE`)
})

test('step walls carry no mesh lines: the cliff face would otherwise be a field of vertical hairlines', () => {
  const { ground, walls, plateau } = stepPatches((a1, a2) => a1 + a2 - 1, -0.5, 1.5, 8)
  assert.ok(walls.length > 0, '有崖壁')
  assert.ok(walls.every((p) => p.wire === false), '崖壁不画网格线')
  assert.ok(ground.every((p) => p.wire !== false) && plateau.every((p) => p.wire !== false), '底面和平台照常画网格线')
  const full = meshData([...ground, ...walls, ...plateau])
  const flat = meshData([...ground, ...plateau])
  assert.equal(full.lines.length, flat.lines.length, '崖壁不贡献线段')
  assert.ok(full.triangles.length > flat.triangles.length, '崖壁仍然有三角形')
})

test('the 0.5 plane cuts a step surface along its zero line, clipped to the input square', () => {
  // 加权和 a₁ + a₂ − 1 在 [-0.5, 1.5]² 上的零线是 (1.5, -0.5) 到 (-0.5, 1.5) 的对角线，也是二维视图里的分界线。
  const segment = boundarySegment((a1, a2) => a1 + a2 - 1, 'step', -0.5, 1.5)
  assert.ok(segment, '有交线')
  const [a, b] = segment
  assert.ok(Math.abs(a[0] + a[1] - 1) < 1e-6 && Math.abs(b[0] + b[1] - 1) < 1e-6, '两端点都在 a₁ + a₂ = 1 上')
  const sorted = [a, b].sort((p, q) => p[0] - q[0])
  assert.ok(Math.abs(sorted[0][0] + 0.5) < 1e-6 && Math.abs(sorted[0][1] - 1.5) < 1e-6)
  assert.ok(Math.abs(sorted[1][0] - 1.5) < 1e-6 && Math.abs(sorted[1][1] + 0.5) < 1e-6)
  assert.equal(PLANE_Z, 0.5)
})

test('the 0.5 plane cuts a smooth sigmoid surface at g(in) = 0.5, and moves with the weights', () => {
  const sigmoid = (z) => 1 / (1 + Math.exp(-z))
  const segment = boundarySegment((a1, a2) => sigmoid(a1 + 0.5 * a2), 'smooth', -1, 2)
  assert.ok(segment, '有交线')
  for (const [a1, a2] of segment) {
    assert.ok(Math.abs(sigmoid(a1 + 0.5 * a2) - 0.5) < 1e-6, `交线上的点 (${a1}, ${a2}) 函数值为 0.5`)
    assert.ok(a1 >= -1 - 1e-6 && a1 <= 2 + 1e-6 && a2 >= -1 - 1e-6 && a2 <= 2 + 1e-6, '端点在取值范围内')
  }
  const moved = boundarySegment((a1, a2) => sigmoid(2 * a1 - a2 + 0.3), 'smooth', -1, 2)
  assert.ok(moved && boundaryEndpointsAttr(moved) !== boundaryEndpointsAttr(segment), '权重改变后交线位置/方向跟着变')
})

test('a boundary outside the input square has no segment', () => {
  assert.equal(boundarySegment((a1, a2) => a1 + a2 + 10, 'step', -0.5, 1.5), null)
  assert.equal(boundaryEndpointsAttr(null), '')
})
