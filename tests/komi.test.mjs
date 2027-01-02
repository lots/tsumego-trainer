import test from 'node:test'
import assert from 'node:assert/strict'
import { komiForCrop, signedKomiForCrop } from '../src/komi.js'

test('komi formula: crop area - number of initial visible stones', () => {
  // The three reference crops (initial/base stones before hidden reinforcement).
  assert.equal(komiForCrop(6, 9, 16), 38) // 54 - 16
  assert.equal(komiForCrop(8, 7, 18), 38) // 56 - 18
  assert.equal(komiForCrop(8, 7, 16), 40) // 56 - 16
  assert.equal(komiForCrop(9, 6, 20), 34) // 54 - 20
  assert.equal(komiForCrop(19, 19, 40), 321)
  assert.equal(komiForCrop(9, 9, 0), 81)
  assert.equal(komiForCrop(1, 1, 1), 0)
})

test('SGF KM is positive when White defends and negative when Black defends', () => {
  assert.equal(signedKomiForCrop(8, 7, 'W', 18), 38)
  assert.equal(signedKomiForCrop(8, 7, 'B', 18), -38)
  assert.equal(signedKomiForCrop(6, 9, 'W', 16), 38)
  assert.equal(signedKomiForCrop(8, 7, 'W', 16), 40)
  // unclear role: use the normal SGF convention, positive komi for White
  assert.equal(signedKomiForCrop(8, 7, null, 18), 38)
})
