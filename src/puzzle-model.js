// SGF -> puzzle model.
// Interprets the answer-tree conventions of the bundled collections:
//   * tom 棋圣道场: root comments like 黑先; branches are wrong answers (with
//     refutation lines and comments such as 被吃啦); every correct line ends in a
//     success phrase (恭喜答对 / 您答对了 / 佩服 ...).
//   * Go Game Guru Weekly Go Problems: English leaves marked "Correct" /
//     "Also correct" / "This is also correct."; "Almost correct ..." is a
//     near miss and must NOT be read as success.
// In both, a success marker may sit at an internal node: the trainer finishes
// there, and any trailing explanation below it is not part of the solution.
// The classifier is deliberately conservative: a success marker must not also
// contain a failure word ("失败", "重来", "Almost correct", ...).
import sgf from '@sabaki/sgf'

export const SUCCESS_RE = /恭喜|答对|佩服|^(?:(?:this is\s+)?also\s+correct|correct)\b/i
export const FAILURE_RE = /失败|没成功|不成功|未成功|重来|再做|再想|换种|换一种|不对|不行|错了|被吃|自杀|^almost\s+correct\b|^almost\s+got\s+it\b|have another go|^wrong\b|^incorrect\b|\bnot correct\b|try again/i

export function classifyComment(comment) {
  if (!comment) return 'neutral'
  if (SUCCESS_RE.test(comment) && !FAILURE_RE.test(comment)) return 'success'
  if (FAILURE_RE.test(comment)) return 'failure'
  return 'neutral'
}

export function nodeComment(node) {
  return ((node && node.data && node.data.C) || []).join(' ').trim()
}

export function sgfToPoint(raw) {
  if (typeof raw !== 'string' || raw.length < 2) return null
  const x = raw.charCodeAt(0) - 97
  const y = raw.charCodeAt(1) - 97
  if (x < 0 || y < 0) return null
  return [x, y]
}

export function pointToSgf(x, y) {
  return String.fromCharCode(97 + x) + String.fromCharCode(97 + y)
}

/** Returns {color:'B'|'W', x, y} for a move node, or null for non-move / pass nodes. */
export function nodeMove(node) {
  const d = (node && node.data) || {}
  for (const color of ['B', 'W']) {
    if (!Object.prototype.hasOwnProperty.call(d, color)) continue
    const raw = d[color][0]
    if (!raw) return null // pass in FF[4] is an empty value
    const p = sgfToPoint(raw)
    if (p) return { color, x: p[0], y: p[1] }
    return null
  }
  return null
}

export function parseSgf(text) {
  return sgf.parse(text)
}

/**
 * Build the runtime puzzle model.
 * @param {{id?:string, sgfText:string}} arg
 */
export function buildPuzzle({ id = '', sgfText }) {
  const text = String(sgfText).replace(/^\uFEFF/, '')
  const trees = parseSgf(text)
  if (trees.length !== 1) throw new Error(`expected exactly one game tree, got ${trees.length}`)
  const root = trees[0]
  const size = parseInt((root.data && root.data.SZ && root.data.SZ[0]) || '19', 10) || 19

  const setup = []
  for (const [prop, color] of [['AB', 'B'], ['AW', 'W']]) {
    for (const raw of (root.data && root.data[prop]) || []) {
      const p = sgfToPoint(raw)
      if (p) setup.push({ color, x: p[0], y: p[1] })
    }
  }

  const meta = new WeakMap()
  const allPoints = setup.map((s) => [s.x, s.y])
  let moveNodes = 0

  ;(function walk(node) {
    const comment = nodeComment(node)
    const cls = classifyComment(comment)
    const move = nodeMove(node)
    let hasPositive = cls === 'success'
    for (const child of node.children || []) {
      if (walk(child)) hasPositive = true
    }
    meta.set(node, {
      comment,
      cls,
      positive: cls === 'success',
      hasPositive,
      move,
    })
    if (move) {
      moveNodes += 1
      allPoints.push([move.x, move.y])
    }
    return hasPositive
  })(root)

  // Main line = first-child chain.
  const mainLine = []
  let n = root
  while (n.children && n.children.length) {
    n = n.children[0]
    mainLine.push(n)
  }
  const firstMove = mainLine.map((x) => meta.get(x).move).find(Boolean)
  let toPlay = firstMove ? firstMove.color : null
  if (!toPlay) {
    if (/白先/.test(nodeComment(root))) toPlay = 'W'
    else toPlay = 'B'
  }

  // Nodes where more than one child leads to success (alternative correct answers).
  let alternativeNodes = 0
  let branchNodes = 0
  const seen = new Set()
  ;(function scan(node) {
    if (seen.has(node)) return
    seen.add(node)
    const children = node.children || []
    if (children.length > 1) branchNodes += 1
    if (children.filter((c) => meta.get(c) && meta.get(c).hasPositive).length > 1) alternativeNodes += 1
    for (const c of children) scan(c)
  })(root)

  // Bounding box of every point that can matter (setup + all moves in all branches).
  let minX = size - 1, maxX = 0, minY = size - 1, maxY = 0
  for (const [x, y] of allPoints) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  if (!allPoints.length) { minX = minY = 0; maxX = maxY = size - 1 }
  const spanX = maxX - minX + 1
  const spanY = maxY - minY + 1
  const pad = Math.max(spanX, spanY) <= 7 ? 2 : 1
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  const crop = {
    x0: clamp(minX - pad, 0, size - 1),
    x1: clamp(maxX + pad, 0, size - 1),
    y0: clamp(minY - pad, 0, size - 1),
    y1: clamp(maxY + pad, 0, size - 1),
  }
  const full = { x0: 0, x1: size - 1, y0: 0, y1: size - 1 }

  const lastNode = mainLine.length ? mainLine[mainLine.length - 1] : root
  const rootComment = nodeComment(root)

  return {
    id,
    sgfText: text,
    size,
    setup,
    root,
    meta,
    mainLine,
    toPlay,
    prompt: rootComment,
    view: { crop, full },
    hasSuccessMarkers: !!(meta.get(root) && meta.get(root).hasPositive),
    mainLineComment: meta.get(lastNode) ? meta.get(lastNode).comment : '',
    moveNodes,
    branchNodes,
    alternativeNodes,
    solutionKind: branchNodes > 0 ? 'tree' : 'line',
  }
}

/** The first child that leads to success (the main answer at this node). */
export function firstCorrectChild(puzzle, node) {
  const children = (node && node.children) || []
  for (const child of children) {
    const m = puzzle.meta.get(child)
    if (m && m.hasPositive) return child
  }
  return children.length ? children[0] : null
}

/** Is `child` a correct answer for the user at `node`? */
export function isCorrectChild(puzzle, node, child) {
  if (!child) return false
  const children = (node && node.children) || []
  if (puzzle.hasSuccessMarkers) {
    const m = puzzle.meta.get(child)
    if (m && m.hasPositive) return true
    // Defensive fallback: an expected-path node with no success-marked
    // descendant at all (e.g. hand-written test SGFs): only the first child.
    const anySuccess = children.some((c) => puzzle.meta.get(c) && puzzle.meta.get(c).hasPositive)
    return !anySuccess && child === children[0]
  }
  return child === children[0]
}

/** Comment of the last meaningful node on the first-child chain from `node`. */
export function mainLineTerminalComment(puzzle, node) {
  let n = node
  let comment = nodeComment(n)
  const seen = new Set()
  while (n && n.children && n.children.length && !seen.has(n)) {
    seen.add(n)
    n = n.children[0]
    const c = nodeComment(n)
    if (c) comment = c
  }
  return comment
}
