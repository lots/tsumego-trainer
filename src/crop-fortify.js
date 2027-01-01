// Engine-only reinforcement for the KataGo feed.
//
// When the player is the attacker and KataGo is the defender, the cropped
// position sent to KataGo gets extra attacker stones along the real board
// edges that are visible in the crop. They are never shown on the board or in
// the board-report SGF. The pattern alternates every other point, starting at
// a real board corner when the crop contains one, and never overwrites an
// existing stone.

/**
 * @param {{size:number, x0:number, y0:number, cols:number, rows:number,
 *          occupied?:Iterable<string>}} input
 * @returns {string[]} local SGF coordinates such as "aa" / "ci"
 */
export function outsideFortificationCodes({ size, x0, y0, cols, rows, occupied = [] }) {
  const used = occupied instanceof Set ? occupied : new Set(occupied || [])
  const seen = new Set()
  const result = []
  const add = (x, y) => {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return
    const code = String.fromCharCode(97 + x) + String.fromCharCode(97 + y)
    if (used.has(code) || seen.has(code)) return
    seen.add(code)
    result.push(code)
  }

  const atLeft = x0 === 0
  const atRight = x0 + cols - 1 === size - 1
  const atTop = y0 === 0
  const atBottom = y0 + rows - 1 === size - 1

  // Vertical sides: every other row, anchored at the bottom board corner when
  // the crop includes it, otherwise at the top of the crop.
  const ys = []
  if (atBottom) for (let y = rows - 1; y >= 0; y -= 2) ys.push(y)
  else for (let y = 0; y < rows; y += 2) ys.push(y)
  if (atLeft) for (const y of ys) add(0, y)
  if (atRight) for (const y of ys) add(cols - 1, y)

  // Horizontal sides: every other column, anchored at the right board corner
  // when the crop includes it, otherwise at the left of the crop.
  const xs = []
  if (atRight) for (let x = cols - 1; x >= 0; x -= 2) xs.push(x)
  else for (let x = 0; x < cols; x += 2) xs.push(x)
  if (atTop) for (const x of xs) add(x, 0)
  if (atBottom) for (const x of xs) add(x, rows - 1)

  return result
}
