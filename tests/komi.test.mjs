import test from 'node:test'
import assert from 'node:assert/strict'
import { komiForCrop, signedKomiForCrop } from '../src/komi.js'

test('komi formula: RoundUp((area / 2) + 0.5)', () => {
  assert.equal(komiForCrop(8, 7), 29) // (56 / 2) + 0.5 = 28.5 → 29
  assert.equal(komiForCrop(9, 6), 28) // 27 + 0.5 = 27.5 → 28
  assert.equal(komiForCrop(6, 9), 28)
  assert.equal(komiForCrop(19, 19), 181) // 180.5 + 0.5 = 181
  assert.equal(komiForCrop(9, 9), 41) // 40.5 + 0.5 = 41
  assert.equal(komiForCrop(1, 1), 1) // 0.5 + 0.5 = 1
})

test('SGF KM is positive when White defends and negative when Black defends', () => {
  assert.equal(signedKomiForCrop(8, 7, 'W'), 29)
  assert.equal(signedKomiForCrop(8, 7, 'B'), -29)
  // unclear role: use the normal SGF convention, positive komi for White
  assert.equal(signedKomiForCrop(8, 7, null), 29)
})
