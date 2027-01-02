import test from 'node:test'
import assert from 'node:assert/strict'
import { outsideFortificationCodes } from '../src/crop-fortify.js'

test('left and bottom are the open sides: alternate from the bottom-left outside corner', () => {
  // Base stones touch the top and right borders, like reference sample 1/2.
  assert.deepEqual(
    outsideFortificationCodes({ cols: 6, rows: 9, occupied: ['ca', 'fc'] }),
    ['ai', 'ag', 'ae', 'ac', 'aa', 'ci', 'ei'],
  )
  assert.deepEqual(
    outsideFortificationCodes({ cols: 8, rows: 7, occupied: ['ca', 'hb'] }),
    ['ag', 'ae', 'ac', 'aa', 'cg', 'eg', 'gg'],
  )
})

test('left and top are the open sides: alternate from the top-left outside corner', () => {
  assert.deepEqual(
    outsideFortificationCodes({ cols: 8, rows: 7, occupied: ['hd', 'dg'] }),
    ['aa', 'ac', 'ae', 'ag', 'ca', 'ea', 'ga'],
  )
})

test('right and bottom are the open sides: alternate from the bottom-right outside corner', () => {
  // Issue 02 shape: stones touch the top and left borders; right/bottom are open.
  assert.deepEqual(
    outsideFortificationCodes({ cols: 6, rows: 9, occupied: ['aa', 'ca'] }),
    ['fi', 'fg', 'fe', 'fc', 'fa', 'di', 'bi'],
  )
})

test('occupied points are skipped and a side with any base stone is not an outside side', () => {
  // All four borders carry a base stone -> nothing added.
  assert.deepEqual(
    outsideFortificationCodes({ cols: 5, rows: 5, occupied: ['aa', 'ea', 'ce'] }),
    [],
  )
  // Only the top is open; left, right and bottom are occupied.
  assert.deepEqual(
    outsideFortificationCodes({ cols: 5, rows: 5, occupied: ['ab', 'ec', 'ce'] }),
    ['aa', 'ca', 'ea'],
  )
})

test('all four sides open anchors at bottom-right and de-duplicates the corners', () => {
  assert.deepEqual(
    outsideFortificationCodes({ cols: 5, rows: 7 }),
    ['ag', 'ae', 'ac', 'aa', 'eg', 'ee', 'ec', 'ea', 'ca', 'cg'],
  )
})
