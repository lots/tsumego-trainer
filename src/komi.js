// Komi for the generated cropped-view SGF.
//
// The attacker gives komi to the defender:
//   komi = crop area - number of initial setup stones (AB + AW, both colours)
// The count is taken from the visible cropped setup BEFORE any engine-only
// hidden reinforcement stones are added.
// SGF's KM is normally the points White receives. So when the defender is
// Black and the attacker is White, the value is negative (White gives Black
// the komi); when the defender is White it is positive. If the inferred role
// is unclear, the normal positive (White receives) convention is used.

export function komiForCrop(cols, rows, initialStones = 0) {
  const area = cols * rows
  const stones = Number(initialStones)
  const clamped = Number.isFinite(stones) ? Math.max(0, Math.min(area, Math.trunc(stones))) : 0
  return area - clamped
}

export function signedKomiForCrop(cols, rows, defender, initialStones = 0) {
  const komi = komiForCrop(cols, rows, initialStones)
  return defender === 'B' ? -komi : komi
}
