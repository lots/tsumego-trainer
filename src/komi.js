// Komi for the generated cropped-view SGF.
//
// The attacker gives komi to the defender:
//   komi = RoundUp((board area / 2) + 0.5)
// SGF's KM is normally the points White receives. So when the defender is
// Black and the attacker is White, the value is negative (White gives Black
// the komi); when the defender is White it is positive. If the inferred role
// is unclear, the normal positive (White receives) convention is used.

export function komiForCrop(cols, rows) {
  return Math.ceil((cols * rows) / 2 + 0.5)
}

export function signedKomiForCrop(cols, rows, defender) {
  const komi = komiForCrop(cols, rows)
  return defender === 'B' ? -komi : komi
}
