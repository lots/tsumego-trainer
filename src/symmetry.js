// "4 corners, 8 variations" — the dihedral group D4 of the square Go board.
//
// A problem can be shown in 8 orientations: the original (form 1) plus four
// rotations (incl. 90/180/270) and reflections, mapping the shape to any of the
// four corners. Coordinates below are zero-based (x = column, y = row from top),
// size = board size (19).
//
// Form index (0-based)  mapping (n = size - 1)
//   0  identity            (x, y)
//   1  rotate 90° cw       (n - y, x)
//   2  rotate 180°         (n - x, n - y)
//   3  rotate 270° cw      (y, n - x)
//   4  mirror left-right   (n - x, y)
//   5  mirror top-bottom   (x, n - y)
//   6  transpose           (y, x)
//   7  anti-transpose      (n - y, n - x)
export const FORM_COUNT = 8

// The first form (original orientation) is more likely: 23%. The other 7 forms
// share 77% equally: 11% each.
export const FORM_WEIGHTS = [0.23, 0.11, 0.11, 0.11, 0.11, 0.11, 0.11, 0.11]

// Inverse element for each form (all reflections are self-inverse).
const INVERSE = [0, 3, 2, 1, 4, 5, 6, 7]

const norm = (form) => ((Math.trunc(Number(form) || 0) % FORM_COUNT) + FORM_COUNT) % FORM_COUNT

/**
 * Pick a form using the required probabilities: form index 0 (form 1) 23%,
 * each of forms index 1..7 11%. `rng` must return [0, 1) like Math.random.
 */
export function pickForm(rng = Math.random) {
  const r = rng()
  let acc = 0
  for (let i = 0; i < FORM_WEIGHTS.length; i += 1) {
    acc += FORM_WEIGHTS[i]
    if (r < acc) return i
  }
  return FORM_WEIGHTS.length - 1
}

/** Map a board point from the original orientation to the chosen form. */
export function transformPoint(form, x, y, size) {
  const n = size - 1
  switch (norm(form)) {
    case 1: return [n - y, x]
    case 2: return [n - x, n - y]
    case 3: return [y, n - x]
    case 4: return [n - x, y]
    case 5: return [x, n - y]
    case 6: return [y, x]
    case 7: return [n - y, n - x]
    default: return [x, y]
  }
}

export function invertForm(form) {
  return INVERSE[norm(form)]
}

/** Map a displayed point back to the original SGF coordinates. */
export function inversePoint(form, x, y, size) {
  return transformPoint(invertForm(form), x, y, size)
}

/**
 * Transform an axis-aligned rectangle (e.g. the crop view): the bounding box of
 * the four transformed corners. Rotation swaps its width and height.
 */
export function transformRect(form, rect, size) {
  if (norm(form) === 0) return { ...rect }
  const corners = [
    [rect.x0, rect.y0], [rect.x1, rect.y0], [rect.x0, rect.y1], [rect.x1, rect.y1],
  ].map(([x, y]) => transformPoint(form, x, y, size))
  const xs = corners.map((p) => p[0])
  const ys = corners.map((p) => p[1])
  return {
    x0: Math.min(...xs), x1: Math.max(...xs),
    y0: Math.min(...ys), y1: Math.max(...ys),
  }
}

/** Transform a square signMap (row-major, signMap[y][x]) into display orientation. */
export function transformSignMap(signMap, form, size) {
  if (norm(form) === 0) return signMap
  const out = Array.from({ length: size }, () => new Array(size).fill(0))
  for (let y = 0; y < size; y += 1) {
    const row = signMap[y] || []
    for (let x = 0; x < size; x += 1) {
      const [tx, ty] = transformPoint(form, x, y, size)
      out[ty][tx] = row[x] || 0
    }
  }
  return out
}
