// Interactive puzzle session: board state, answer judging, refutations, hints.
// Pure logic (no DOM) so it can be unit-tested in Node.
import GoBoard from '@sabaki/go-board'
import {
  nodeMove, nodeComment, isCorrectChild, firstCorrectChild,
} from './puzzle-model.js'

const USER_MOVE_OPTS = { preventOverwrite: true, preventSuicide: true, preventKo: true }
const REPLAY_OPTS = { preventOverwrite: true, preventSuicide: true, preventKo: false }

function setupBoard(puzzle) {
  let board = GoBoard.fromDimensions(puzzle.size)
  for (const s of puzzle.setup) board = board.set([s.x, s.y], s.color === 'B' ? 1 : -1)
  return board
}

function playRecorded(board, move) {
  return board.makeMove(move.color === 'B' ? 1 : -1, [move.x, move.y], REPLAY_OPTS)
}

/** Number of opponent stones removed by the move that turned `before` into `after`. */
function countCaptures(before, after, moverSign) {
  let n = 0
  const b = before.signMap
  const a = after.signMap
  for (let y = 0; y < b.length; y += 1) {
    const rowB = b[y]
    const rowA = a[y]
    for (let x = 0; x < rowB.length; x += 1) {
      if (rowB[x] === -moverSign && rowA[x] === 0) n += 1
    }
  }
  return n
}

export class PuzzleSession {
  constructor(puzzle) {
    this.puzzle = puzzle
    this.reset()
  }

  reset() {
    this.rootBoard = setupBoard(this.puzzle)
    this.board = this.rootBoard
    this.node = this.puzzle.root
    this.history = [] // [{ node, byUser, move }]
    this.turn = this.puzzle.toPlay
    this.mode = 'solving' // 'solving' | 'refuting'
    this.status = 'solving' // 'solving' | 'solved'
    this.mistakes = 0
    this.hintsUsed = 0
    this.revealed = false
    this.solvedBy = null // 'moves' | 'reveal'
    this.solvedComment = ''
    this.refutation = null // { board, moves, comment, wrong }
    this.lastWrongGuess = null // { x, y, color } transient
    this.answerMoves = [] // numbered answer line after "show answer": [{n,color,x,y,captures}]
    this.answerCaptures = 0 // total captured stones in the shown answer line
  }

  get isSolved() { return this.status === 'solved' }
  get isRefuting() { return this.mode === 'refuting' }
  get displayBoard() { return this.mode === 'refuting' && this.refutation ? this.refutation.board : this.board }
  get clean() { return this.mistakes === 0 && this.hintsUsed === 0 && !this.revealed }

  lastMove() {
    if (this.mode === 'refuting' && this.refutation) {
      const m = this.refutation.moves[this.refutation.moves.length - 1]
      return m ? { ...m } : null
    }
    for (let i = this.history.length - 1; i >= 0; i -= 1) {
      if (this.history[i].move) return { ...this.history[i].move }
    }
    return null
  }

  _applyNode(child, byUser) {
    const m = nodeMove(child)
    let applied = null
    if (m) {
      const before = this.board
      const after = playRecorded(before, m)
      const captures = countCaptures(before, after, m.color === 'B' ? 1 : -1)
      this.board = after
      this.turn = m.color === 'B' ? 'W' : 'B'
      applied = { ...m, captures }
    }
    this.node = child
    this.history.push({ node: child, byUser: !!byUser, move: applied })
    return applied
  }

  _finish(by = 'moves') {
    this.status = 'solved'
    this.mode = 'solving'
    this.refutation = null
    this.solvedBy = by
    let comment = nodeComment(this.node)
    if (!comment) {
      for (let i = this.history.length - 1; i >= 0; i -= 1) {
        const c = nodeComment(this.history[i].node)
        if (c) { comment = c; break }
      }
    }
    this.solvedComment = comment
  }

  _checkSolved() {
    const info = this.puzzle.meta.get(this.node)
    if (info && info.cls === 'success') { this._finish(); return true }
    const children = this.node.children || []
    if (!children.length && this.history.some((h) => h.move)) { this._finish(); return true }
    return false
  }

  /** Auto-play the opponent's expected reply (first-child line) while it's their turn. */
  _autoReply() {
    let reply = null
    for (let guard = 0; guard < 50; guard += 1) {
      const children = this.node.children || []
      if (!children.length) break
      const child = children[0]
      const m = nodeMove(child)
      if (!m) { this._applyNode(child, false); continue } // comment/pass node
      if (m.color === this.puzzle.toPlay) break // next decision is the user's
      if (m.color !== this.turn) break
      const applied = this._applyNode(child, false)
      reply = applied ? { ...applied } : null
      break
    }
    return reply
  }

  /**
   * Try a move for the side the user plays (the puzzle's toPlay colour).
   * Returns { type: 'illegal'|'wrong'|'correct'|'solved'|'ignored', ... }
   */
  tryMove(x, y) {
    if (this.status === 'solved') return { type: 'ignored', reason: 'solved' }
    if (this.mode === 'refuting') return { type: 'ignored', reason: 'refuting' }
    if (this.turn !== this.puzzle.toPlay) return { type: 'ignored', reason: 'not-your-turn' }
    if (!this.board.has([x, y])) return { type: 'ignored', reason: 'out-of-board' }

    const color = this.turn
    const sign = color === 'B' ? 1 : -1
    try {
      this.board.makeMove(sign, [x, y], USER_MOVE_OPTS)
    } catch (e) {
      return { type: 'illegal', reason: e.message }
    }

    const node = this.node
    const match = (node.children || []).find((child) => {
      const m = nodeMove(child)
      return m && m.x === x && m.y === y && m.color === color
    })

    if (!match) {
      this.mistakes += 1
      this.lastWrongGuess = { x, y, color }
      return { type: 'wrong', reason: 'off-tree' }
    }

    if (!isCorrectChild(this.puzzle, node, match)) {
      this.mistakes += 1
      this.lastWrongGuess = { x, y, color }
      this._startRefutation(match)
      return { type: 'wrong', reason: 'refuted' }
    }

    this.lastWrongGuess = null
    // Correct answer (possibly one of several). Replaying uses REPLAY_OPTS.
    this._applyNode(match, true)
    if (this._checkSolved()) return { type: 'solved', comment: this.solvedComment, lastMove: this.lastMove() }

    const reply = this._autoReply()
    if (this._checkSolved()) return { type: 'solved', reply, comment: this.solvedComment, lastMove: this.lastMove() }
    return { type: 'correct', reply, lastMove: this.lastMove() }
  }

  _startRefutation(wrongChild) {
    this.mode = 'refuting'
    let node = wrongChild
    let board = this.board
    const moves = []
    let comment = ''
    try {
      const first = nodeMove(node)
      if (first) {
        board = playRecorded(board, first)
        moves.push({ ...first })
      }
      const c0 = nodeComment(node)
      if (c0) comment = c0
      const seen = new Set()
      while (node && node.children && node.children.length && !seen.has(node)) {
        seen.add(node)
        node = node.children[0]
        const m = nodeMove(node)
        if (m) {
          board = playRecorded(board, m) // may throw if data is odd; handled below
          moves.push({ ...m })
        }
        const c = nodeComment(node)
        if (c) comment = c
      }
    } catch (e) {
      // Keep whatever refutation we managed to replay; the UI will still show it.
    }
    this.refutation = {
      board,
      moves,
      comment,
      wrong: moves.length ? { x: moves[0].x, y: moves[0].y, color: moves[0].color } : null,
    }
  }

  /** Leave refutation ("try again"): the position before the wrong move is restored. */
  retry() {
    this.lastWrongGuess = null
    if (this.mode !== 'refuting') return false
    this.mode = 'solving'
    this.refutation = null
    return true
  }

  /** Undo back to the previous user decision (pops opponent reply + user move). */
  undo() {
    if (this.status !== 'solving' || this.mode !== 'solving') return false
    if (!this.history.length) return false
    let removedUser = false
    while (this.history.length) {
      const h = this.history.pop()
      if (h.byUser) { removedUser = true; break }
    }
    this._rebuild()
    return removedUser
  }

  _rebuild() {
    let board = this.rootBoard
    let node = this.puzzle.root
    let turn = this.puzzle.toPlay
    for (const h of this.history) {
      if (h.move) {
        board = playRecorded(board, h.move)
        turn = h.move.color === 'B' ? 'W' : 'B'
      }
      node = h.node
    }
    this.board = board
    this.node = node
    this.turn = turn
  }

  /** Highlight the next expected correct move. Returns {x,y} or null. */
  hint() {
    if (this.status !== 'solving' || this.mode !== 'solving') return null
    const child = firstCorrectChild(this.puzzle, this.node)
    if (!child) return null
    const m = nodeMove(child)
    if (!m) return null
    this.hintsUsed += 1
    return { x: m.x, y: m.y }
  }

  /**
   * Show the answer: replay the recorded main line from the initial position,
   * numbering every move (1..N) and counting captured stones per move. The
   * canonical main line is used even if the user had already played some
   * correct moves, so the answer diagram always has a complete move order.
   */
  reveal() {
    if (this.status !== 'solving' || this.mode !== 'solving') return null
    this.board = this.rootBoard
    this.node = this.puzzle.root
    this.turn = this.puzzle.toPlay
    this.history = []
    this.answerMoves = []
    let guard = 0
    while (guard < 300) {
      guard += 1
      const child = firstCorrectChild(this.puzzle, this.node)
      if (!child) break
      const m = nodeMove(child)
      const byUser = !!m && m.color === this.puzzle.toPlay
      const applied = this._applyNode(child, byUser)
      if (applied) {
        this.answerMoves.push({
          n: this.answerMoves.length + 1,
          color: applied.color, x: applied.x, y: applied.y,
          captures: applied.captures || 0,
        })
      }
      if (this.puzzle.meta.get(this.node)?.cls === 'success') break
      if (!(this.node.children || []).length) break
      if (m && m.color === this.puzzle.toPlay) {
        // after the user's move, continue into the opponent reply too
        const reply = this._autoReply()
        if (reply) {
          this.answerMoves.push({
            n: this.answerMoves.length + 1,
            color: reply.color, x: reply.x, y: reply.y,
            captures: reply.captures || 0,
          })
        }
        if (reply && this.puzzle.meta.get(this.node)?.cls === 'success') break
      }
    }
    this.answerCaptures = this.answerMoves.reduce((sum, mv) => sum + (mv.captures || 0), 0)
    this._finish('reveal')
    this.revealed = true
    return { comment: this.solvedComment, moves: this.answerMoves, captures: this.answerCaptures }
  }
}
