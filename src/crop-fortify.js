// Engine-only reinforcement for the KataGo feed.
//
// When the player is the attacker and KataGo is the defender, the cropped
// position sent to KataGo gets extra attacker stones along the open/outside
// sides of the crop. A side is "outside" when its border line in the initial
// setup contains no stone at all. The pattern alternates every other point,
// anchored at the outside corner where two adjacent empty sides meet (bottom
// and right empty -> start at bottom-right). It never overwrites an existing
// stone. These stones are not drawn on the board; the board-report SGF shows
// the engine-feed SGF including them.

const codeAt = (x, y) => String.fromCharCode(97 + x) + String.fromCharCode(97 + y)

/**
 * @param {{cols:number, rows:number, occupied?:Iterable<string>}} input
 * @returns {string[]} local SGF coordinates such as "aa" / "fc"
 */
export function outsideFortificationCodes({ cols, rows, occupied = [] }) {
  const used = occupied instanceof Set ? occupied : new Set(occupied || [])
  const seen = new Set()
  const result = []
  const add = (x, y) => {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return
    const code = codeAt(x, y)
    if (used.has(code) || seen.has(code)) return
    seen.add(code)
    result.push(code)
  }

  const colHasStone = (x) => {
    for (let y = 0; y < rows; y += 1) if (used.has(codeAt(x, y))) return true
    return false
  }
  const rowHasStone = (y) => {
    for (let x = 0; x < cols; x += 1) if (used.has(codeAt(x, y))) return true
    return false
  }
  const open = {
    left: !colHasStone(0),
    right: !colHasStone(cols - 1),
    top: !rowHasStone(0),
    bottom: !rowHasStone(rows - 1),
  }

  // Vertical open sides: every other row. Anchor at the bottom outside corner
  // when the bottom side is open, otherwise at the top of the crop.
  const ys = []
  if (open.bottom) for (let y = rows - 1; y >= 0; y -= 2) ys.push(y)
  else for (let y = 0; y < rows; y += 2) ys.push(y)
  if (open.left) for (const y of ys) add(0, y)
  if (open.right) for (const y of ys) add(cols - 1, y)

  // Horizontal open sides: every other column. Anchor at the right outside
  // corner when the right side is open, otherwise at the left of the crop.
  const xs = []
  if (open.right) for (let x = cols - 1; x >= 0; x -= 2) xs.push(x)
  else for (let x = 0; x < cols; x += 2) xs.push(x)
  if (open.top) for (const x of xs) add(x, 0)
  if (open.bottom) for (const x of xs) add(x, rows - 1)

  return result
}
