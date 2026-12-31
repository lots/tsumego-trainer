// Pure model for the in-app Tsumego author mode.
// The editor holds a small SGF answer tree in memory:
//   { root: {id, move:null, comment, children:[…]}, setup: {B:[{x,y}], W:[{x,y}]},
//     nextId, currentId }
// and serialises it to a normal FF[4] SGF that the existing trainer can judge.
import GoBoard from '@sabaki/go-board'
import sgf from '@sabaki/sgf'
import { buildPuzzle, nodeMove, pointToSgf, classifyComment } from './puzzle-model.js'
import { APP_NAME, APP_VERSION } from './version.js'

export const EDITOR_SIZE = 19
export const EDITOR_SET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/

export function newEditorState() {
  return {
    root: { id: 1, move: null, children: [], comment: '' },
    setup: { B: [], W: [] },
    nextId: 2,
    currentId: 1,
  }
}

export function editorSnapshot(state) {
  return JSON.stringify({ root: state.root, setup: state.setup, nextId: state.nextId, currentId: state.currentId })
}

export function restoreEditorSnapshot(state, snap) {
  const data = JSON.parse(snap)
  state.root = data.root
  state.setup = data.setup
  state.nextId = data.nextId
  state.currentId = data.currentId
  return state
}

export function findPath(root, id) {
  if (!root) return null
  if (root.id === id) return [root]
  for (const child of root.children || []) {
    const p = findPath(child, id)
    if (p) return [root, ...p]
  }
  return null
}

export function editorNode(state, id = state.currentId) {
  const p = findPath(state.root, id)
  return p ? p[p.length - 1] : null
}

export function editorPath(state) {
  return findPath(state.root, state.currentId) || [state.root]
}

/** Replay the current path from the root setup. Returns the board, next turn and problems. */
export function replayEditor(state) {
  const path = editorPath(state)
  let board = GoBoard.fromDimensions(EDITOR_SIZE)
  for (const s of state.setup.B || []) board.set([s.x, s.y], 1)
  for (const s of state.setup.W || []) board.set([s.x, s.y], -1)
  const issues = []
  let turn = 'B'
  let lastMove = null
  for (let i = 1; i < path.length; i += 1) {
    const m = path[i].move
    if (!m) continue
    try {
      const next = board.makeMove(m.color === 'B' ? 1 : -1, [m.x, m.y], {
        preventOverwrite: true, preventSuicide: true, preventKo: false,
      })
      board = next
      lastMove = { ...m }
      turn = m.color === 'B' ? 'W' : 'B'
    } catch (e) {
      issues.push(`move ${i}: ${e.message}`)
      break
    }
  }
  return { board, turn, lastMove, path, issues }
}

const samePoint = (s, x, y) => s.x === x && s.y === y
const removeAt = (list, x, y) => {
  const i = list.findIndex((s) => samePoint(s, x, y))
  if (i >= 0) list.splice(i, 1)
  return i >= 0
}

/**
 * Edit the root setup stones. Tools are 'B', 'W' or 'erase'.
 * Placing the same colour on its own stone removes it (toggle); a stone of the
 * other colour is replaced. Setup mode always operates at the root position.
 */
export function editorSetupClick(state, x, y, tool) {
  if (x < 0 || y < 0 || x >= EDITOR_SIZE || y >= EDITOR_SIZE) return { ok: false, code: 'outOfBoard' }
  if (tool === 'erase') {
    const a = removeAt(state.setup.B, x, y)
    const b = removeAt(state.setup.W, x, y)
    state.currentId = state.root.id
    return { ok: true, changed: a || b }
  }
  const color = tool === 'W' ? 'W' : 'B'
  const own = color === 'B' ? state.setup.B : state.setup.W
  const other = color === 'B' ? state.setup.W : state.setup.B
  state.currentId = state.root.id
  if (removeAt(own, x, y)) return { ok: true, changed: true, removed: true }
  removeAt(other, x, y)
  own.push({ x, y })
  return { ok: true, changed: true }
}

/**
 * In record mode: click an empty point to add the next move as a child of the
 * current node. If a child already exists at that point, navigate to it; play
 * a different move from an earlier node to create a variation.
 */
export function editorPlayClick(state, x, y) {
  if (x < 0 || y < 0 || x >= EDITOR_SIZE || y >= EDITOR_SIZE) return { ok: false, code: 'outOfBoard' }
  const cur = replayEditor(state)
  if (cur.issues.length) return { ok: false, code: 'invalidPosition', detail: cur.issues[0] }
  const node = cur.path[cur.path.length - 1]
  if (classifyComment(node.comment) === 'success') return { ok: false, code: 'afterSuccess' }
  const existing = (node.children || []).find((c) => c.move && c.move.x === x && c.move.y === y && c.move.color === cur.turn)
  if (existing) { state.currentId = existing.id; return { ok: true, navigated: true, id: existing.id } }
  if (cur.board.get([x, y]) !== 0) return { ok: false, code: 'occupied' }
  try {
    cur.board.makeMove(cur.turn === 'B' ? 1 : -1, [x, y], { preventOverwrite: true, preventSuicide: true, preventKo: false })
  } catch (e) {
    return { ok: false, code: 'illegal', detail: e.message }
  }
  const child = { id: state.nextId, move: { color: cur.turn, x, y }, children: [], comment: '' }
  state.nextId += 1
  node.children.push(child)
  state.currentId = child.id
  return { ok: true, created: true, id: child.id }
}

export function editorGo(state, id) {
  if (!findPath(state.root, id)) return false
  state.currentId = id
  return true
}

export function editorBack(state) {
  const path = editorPath(state)
  if (path.length < 2) return false
  state.currentId = path[path.length - 2].id
  return true
}

export function editorFirst(state) {
  state.currentId = state.root.id
}

export function editorNext(state) {
  const node = editorNode(state)
  const child = node && node.children && node.children[0]
  if (!child) return false
  state.currentId = child.id
  return true
}

/** Delete a move node and everything below it. The root cannot be deleted. */
export function editorDeleteNode(state, targetId) {
  if (targetId === state.root.id) return false
  const path = findPath(state.root, targetId)
  if (!path || path.length < 2) return false
  const node = path[path.length - 1]
  const parent = path[path.length - 2]
  const idx = parent.children.indexOf(node)
  if (idx < 0) return false
  parent.children.splice(idx, 1)
  const curPath = findPath(state.root, state.currentId)
  if (!curPath || curPath.includes(node)) state.currentId = parent.id
  return true
}

export function editorMakeMain(state, targetId) {
  const path = findPath(state.root, targetId)
  if (!path || path.length < 2) return false
  const node = path[path.length - 1]
  const parent = path[path.length - 2]
  if (parent.children[0] === node) return false
  parent.children.splice(parent.children.indexOf(node), 1)
  parent.children.unshift(node)
  return true
}

export function editorSetComment(state, id, text) {
  const node = editorNode(state, id)
  if (!node) return false
  node.comment = String(text ?? '')
  return true
}

// English success markers are anchored to the start of the comment; keep the
// rest of the user's explanation when toggling a verdict.
const SUCCESS_PREFIX = /^(?:(?:this is\s+)?also\s+correct|correct)\b[\s.,:;!-]*/i

export function withVerdict(comment, kind) {
  const rest = String(comment ?? '').replace(SUCCESS_PREFIX, '').trimStart()
  if (kind === 'correct') return rest ? `Correct. ${rest}` : 'Correct'
  if (kind === 'also') return rest ? `Also correct. ${rest}` : 'Also correct.'
  return rest
}

export function editorMark(state, id, kind) {
  if (id === state.root.id) return false // the root comment is the task prompt
  if (!['correct', 'also', 'none'].includes(kind)) return false
  const node = editorNode(state, id)
  if (!node) return false
  node.comment = withVerdict(node.comment, kind)
  return true
}

function sgfPoint(x, y) { return pointToSgf(x, y) }

/** Serialise the editor tree to a FF[4] SGF using the trainer's conventions. */
export function serializeEditor(state) {
  const rootData = {
    GM: ['1'], FF: ['4'], CA: ['UTF-8'], SZ: [String(EDITOR_SIZE)], AP: [`${APP_NAME}:${APP_VERSION}`], PL: ['B'],
  }
  const ab = (state.setup.B || []).slice().sort((a, b) => a.y - b.y || a.x - b.x).map((s) => sgfPoint(s.x, s.y))
  const aw = (state.setup.W || []).slice().sort((a, b) => a.y - b.y || a.x - b.x).map((s) => sgfPoint(s.x, s.y))
  if (ab.length) rootData.AB = ab
  if (aw.length) rootData.AW = aw
  if (state.root.comment) rootData.C = [state.root.comment]

  const convert = (n) => {
    const data = {}
    if (n.move) data[n.move.color] = [sgfPoint(n.move.x, n.move.y)]
    if (n.comment) data.C = [n.comment]
    return { data, children: (n.children || []).map(convert) }
  }
  return sgf.stringify({ data: rootData, children: (state.root.children || []).map(convert) })
}

function replayIssues(puzzle) {
  const issues = []
  const start = GoBoard.fromDimensions(puzzle.size)
  for (const s of puzzle.setup) start.set([s.x, s.y], s.color === 'B' ? 1 : -1)
  const seen = new Set()
  ;(function walk(node, board, depth) {
    for (const child of node.children || []) {
      if (seen.has(child)) continue
      seen.add(child)
      const m = nodeMove(child)
      let nb = board
      if (m) {
        try {
          nb = board.makeMove(m.color === 'B' ? 1 : -1, [m.x, m.y], {
            preventOverwrite: true, preventSuicide: true, preventKo: false,
          })
        } catch (e) {
          issues.push(`move ${depth + 1}: ${e.message}`)
          continue
        }
      }
      walk(child, nb, depth + 1)
    }
  })(puzzle.root, start, 0)
  return issues
}

/**
 * Validate the current tree exactly as the importer/trainer would read it.
 * Returns { ok, errors:[{code, detail?}], warnings:[{code, detail?}], sgfText }.
 */
export function validateEditorState(state) {
  const sgfText = serializeEditor(state)
  let puzzle
  try { puzzle = buildPuzzle({ id: 'draft', sgfText }) } catch (e) {
    return { ok: false, errors: [{ code: 'parse', detail: e.message }], warnings: [], sgfText }
  }
  const errors = []
  const warnings = []
  const rootInfo = puzzle.meta.get(puzzle.root)
  if (rootInfo && rootInfo.cls === 'success') errors.push({ code: 'rootSuccess' })
  if (!puzzle.setup.some((s) => s.color === 'B')) errors.push({ code: 'setupBlack' })
  if (!puzzle.setup.some((s) => s.color === 'W')) errors.push({ code: 'setupWhite' })
  if (puzzle.moveNodes === 0) errors.push({ code: 'noMoves' })
  if (puzzle.toPlay !== 'B') errors.push({ code: 'notBlack' })
  const lastMain = puzzle.mainLine[puzzle.mainLine.length - 1]
  if (!puzzle.hasSuccessMarkers) errors.push({ code: 'noSuccess' })
  else if (!lastMain || puzzle.meta.get(lastMain)?.cls !== 'success') errors.push({ code: 'mainNotSuccess' })
  const mainPath = [puzzle.root, ...puzzle.mainLine]
  if (!mainPath.some((n) => (n.children || []).length > 1)) errors.push({ code: 'noBranch' })

  let successWithChildren = false
  let hasWrongBranch = false
  const seen = new Set()
  ;(function walk(n) {
    if (seen.has(n)) return
    seen.add(n)
    const ch = n.children || []
    if (puzzle.meta.get(n)?.cls === 'success' && ch.length) successWithChildren = true
    for (const c of ch) {
      if (puzzle.meta.get(c) && !puzzle.meta.get(c).hasPositive) hasWrongBranch = true
      walk(c)
    }
  })(puzzle.root)
  if (successWithChildren) errors.push({ code: 'successChildren' })
  const illegal = replayIssues(puzzle)
  if (illegal.length) errors.push({ code: 'illegal', detail: illegal[0] })
  if (!hasWrongBranch && errors.length === 0) warnings.push({ code: 'noWrongBranch' })

  return { ok: errors.length === 0, errors, warnings, sgfText, puzzle }
}

/** The suffix of an SGF suggested as the download filename. */
export function editorDownloadName(setId) {
  const safe = String(setId || 'tsumego').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'tsumego'
  return `${safe}-${Date.now()}.sgf`
}
