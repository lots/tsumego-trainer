import test from 'node:test'
import assert from 'node:assert/strict'
import { outsideFortificationCodes } from '../src/crop-fortify.js'

test('bottom-left crop: every other point along the left and bottom real board edges', () => {
  assert.deepEqual(
    outsideFortificationCodes({ size: 19, x0: 0, y0: 10, cols: 6, rows: 9 }),
    ['ai', 'ag', 'ae', 'ac', 'aa', 'ci', 'ei'],
  )
  assert.deepEqual(
    outsideFortificationCodes({ size: 19, x0: 0, y0: 12, cols: 8, rows: 7 }),
    ['ag', 'ae', 'ac', 'aa', 'cg', 'eg', 'gg'],
  )
})

test('top-left crop: every other point along the left and top real board edges', () => {
  assert.deepEqual(
    outsideFortificationCodes({ size: 19, x0: 0, y0: 0, cols: 8, rows: 7 }),
    ['aa', 'ac', 'ae', 'ag', 'ca', 'ea', 'ga'],
  )
})

test('right corners anchor the horizontal alternation at the right board corner', () => {
  assert.deepEqual(
    outsideFortificationCodes({ size: 19, x0: 11, y0: 0, cols: 8, rows: 7 }),
    ['ha', 'hc', 'he', 'hg', 'fa', 'da', 'ba'],
  )
  assert.deepEqual(
    outsideFortificationCodes({ size: 19, x0: 13, y0: 10, cols: 6, rows: 9 }),
    ['fi', 'fg', 'fe', 'fc', 'fa', 'di', 'bi'],
  )
})

test('no real board edge adds nothing; occupied points are skipped; side-only crops alternate from the top', () => {
  assert.deepEqual(outsideFortificationCodes({ size: 19, x0: 5, y0: 5, cols: 8, rows: 7 }), [])
  assert.deepEqual(
    outsideFortificationCodes({ size: 19, x0: 0, y0: 10, cols: 6, rows: 9, occupied: ['aa', 'ci', 'ad'] }),
    ['ai', 'ag', 'ae', 'ac', 'ei'],
  )
  assert.deepEqual(
    outsideFortificationCodes({ size: 19, x0: 0, y0: 5, cols: 6, rows: 6 }),
    ['aa', 'ac', 'ae'],
  )
})
