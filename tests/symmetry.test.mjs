import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FORM_COUNT, FORM_WEIGHTS, pickForm, transformPoint, inversePoint,
  transformRect, transformSignMap,
} from '../src/symmetry.js'
import { boardGeometry } from '../src/board-svg.js'
import { nodeMove } from '../src/puzzle-model.js'
import { loadData, puzzleById, dataTest, sampleTest } from './helpers.mjs'

const SIZE = 19
const ALL = []
for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) ALL.push([x, y])
const CORNERS = [[0, 0], [18, 0], [0, 18], [18, 18]]

test('8 forms with weights 23% (form 1) + 7 × 11% = 100%', () => {
  assert.equal(FORM_COUNT, 8)
  assert.equal(FORM_WEIGHTS.length, 8)
  assert.ok(Math.abs(FORM_WEIGHTS.reduce((a, b) => a + b, 0) - 1) < 1e-9)
  assert.ok(Math.abs(FORM_WEIGHTS[0] - 0.23) < 1e-12)
  for (const w of FORM_WEIGHTS.slice(1)) assert.ok(Math.abs(w - 0.11) < 1e-12)
})

test('the 8 forms are distinct bijections; corners map to corners; inverses round-trip', () => {
  const signatures = new Set()
  for (let f = 0; f < 8; f += 1) {
    const seen = new Set()
    for (const [x, y] of ALL) {
      const [tx, ty] = transformPoint(f, x, y, SIZE)
      assert.ok(tx >= 0 && tx < SIZE && ty >= 0 && ty < SIZE)
      seen.add(ty * SIZE + tx)
      assert.deepEqual(inversePoint(f, tx, ty, SIZE), [x, y], `inversePoint round trip (form ${f})`)
      const [bx, by] = inversePoint(f, tx, ty, SIZE)
      assert.deepEqual(transformPoint(f, bx, by, SIZE), [tx, ty])
    }
    assert.equal(seen.size, SIZE * SIZE, `form ${f} is a bijection`)
    // corners → corners (always exactly the 4 corners)
    const cornerSet = new Set(CORNERS.map(([x, y]) => transformPoint(f, x, y, SIZE).join(',')))
    assert.deepEqual([...cornerSet].sort(), CORNERS.map((p) => p.join(',')).sort())
    // signature of a few asymmetric points distinguishes the 8 maps
    signatures.add([[0, 0], [1, 0], [0, 1], [2, 5], [7, 3], [18, 18]]
      .map(([x, y]) => transformPoint(f, x, y, SIZE).join(',')).join(';'))
  }
  assert.equal(signatures.size, 8, 'the eight forms are all different maps')
  // form 0 = original orientation
  for (const [x, y] of ALL) assert.deepEqual(transformPoint(0, x, y, SIZE), [x, y])
})

test('pickForm respects the 23% / 11% buckets', () => {
  const cases = [
    [0.0, 0], [0.1, 0], [0.229, 0],
    [0.23, 1], [0.3, 1],
    [0.34, 2], [0.44, 2],
    [0.45, 3], [0.55, 3],
    [0.56, 4], [0.66, 4],
    [0.67, 5], [0.77, 5],
    [0.78, 6], [0.88, 6],
    [0.89, 7], [0.99, 7],
  ]
  for (const [r, expected] of cases) assert.equal(pickForm(() => r), expected, `rng=${r}`)
})

test('pickForm distribution over 100k samples is ≈23% form 1 and ≈11% others', () => {
  let seed = 123456789
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const N = 100000
  const counts = new Array(8).fill(0)
  for (let i = 0; i < N; i += 1) counts[pickForm(rng)] += 1
  assert.ok(Math.abs(counts[0] / N - 0.23) < 0.01, `form 1 ~23%: ${counts[0] / N}`)
  for (let i = 1; i < 8; i += 1) assert.ok(Math.abs(counts[i] / N - 0.11) < 0.008, `form ${i + 1} ~11%: ${counts[i] / N}`)
  assert.equal(counts.reduce((a, b) => a + b, 0), N)
})

dataTest('crop view follows the orientation and still contains every stone and move (every problem × 8)', () => {
  const data = loadData()
  for (const meta of data.problems) {
    const p = puzzleById(meta.id)
    const pts = p.setup.map((s) => [s.x, s.y])
    ;(function walk(node) {
      const m = nodeMove(node)
      if (m) pts.push([m.x, m.y])
      for (const c of node.children || []) walk(c)
    })(p.root)
    const base = p.view.crop
    for (let f = 0; f < 8; f += 1) {
      const v = transformRect(f, base, p.size)
      assert.ok(v.x0 >= 0 && v.y0 >= 0 && v.x1 < p.size && v.y1 < p.size, `${meta.id} form ${f + 1} in bounds`)
      assert.ok(v.x1 >= v.x0 && v.y1 >= v.y0)
      for (const [x, y] of pts) {
        const [tx, ty] = transformPoint(f, x, y, p.size)
        assert.ok(tx >= v.x0 && tx <= v.x1 && ty >= v.y0 && ty <= v.y1, `${meta.id} form ${f + 1}: transformed point in crop`)
      }
      const geom = boardGeometry(p, 'crop', f)
      assert.equal(geom.x0, v.x0)
      assert.equal(geom.y0, v.y0)
      assert.equal(geom.cols, v.x1 - v.x0 + 1)
      assert.equal(geom.rows, v.y1 - v.y0 + 1)
      // full board view is unaffected by the form
      const full = boardGeometry(p, 'full', f)
      assert.deepEqual([full.x0, full.y0, full.cols, full.rows], [0, 0, 19, 19])
    }
    // form 1 leaves the crop exactly as computed from the SGF data
    assert.deepEqual(boardGeometry(p, 'crop', 0).cols, base.x1 - base.x0 + 1)
  }
})

sampleTest('transformSignMap moves every stone to its transformed point and keeps counts', () => {
  const p = puzzleById('tom-chuji-001')
  const base = Array.from({ length: p.size }, () => new Array(p.size).fill(0))
  for (const s of p.setup) base[s.y][s.x] = s.color === 'B' ? 1 : -1
  const baseCount = base.flat().filter((v) => v !== 0).length
  for (let f = 0; f < 8; f += 1) {
    const tm = transformSignMap(base, f, p.size)
    assert.equal(tm.flat().filter((v) => v !== 0).length, baseCount)
    for (const s of p.setup) {
      const [tx, ty] = transformPoint(f, s.x, s.y, p.size)
      assert.equal(tm[ty][tx], s.color === 'B' ? 1 : -1, `form ${f + 1}: stone ${s.x},${s.y}`)
    }
  }
})
