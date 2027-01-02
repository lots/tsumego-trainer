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

/** The colour of a pass node (`B[]` / `W[]`), or null for a comment-only node. */
function nodePassColor(node) {
  const d = (node && node.data) || {}
  for (const color of ['B', 'W']) {
    if (Object.prototype.hasOwnProperty.call(d, color) && d[color][0] === '') return color
  }
  return null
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
    this.mode = 'solving' // 'solving' | 'wrong-line' | 'refuting'
    this.status = 'solving' // 'solving' | 'solved'
    this.mistakes = 0
    this.hintsUsed = 0
    this.revealed = false
    this.solvedBy = null // 'moves' | 'reveal'
    this.solvedComment = ''
    this.refutation = null // { board, moves, comment, wrong }
    this.wrongLine = null // { snapshot } while following a recorded refutation line
    this.lastWrongGuess = null // { x, y, color } transient
    this.answerMoves = [] // numbered answer line after "show answer": [{n,color,x,y,captures}]
    this.answerCaptures = 0 // total captured stones in the shown answer line
    this.engineActive = false // true once the user left the SGF tree and KataGo took over
    // Original-coordinate rectangle of the crop the engine plays on. Engine
    // moves/captures use this rectangle as the board boundary so an artificial
    // crop edge behaves like the edge of KataGo's cropped board.
    this.engineCrop = null
    this.engineResult = null // { winner:'user'|'engine'|'draw', reason, score?, winnerColor?, margin? }
    this.gtpLog = '' // latest GTP command/response transcript for the board report console
  }

  /** Set the crop rectangle (original SGF coordinates) used for engine moves. */
  setEngineCrop(crop) {
    if (!crop) { this.engineCrop = null; return }
    const n = this.puzzle.size
    const x0 = Math.trunc(Number(crop.x0))
    const y0 = Math.trunc(Number(crop.y0))
    const x1 = Math.trunc(Number(crop.x1))
    const y1 = Math.trunc(Number(crop.y1))
    if (![x0, y0, x1, y1].every((v) => Number.isFinite(v)) ||
        x0 < 0 || y0 < 0 || x1 >= n || y1 >= n || x1 < x0 || y1 < y0) {
      this.engineCrop = null
      return
    }
    this.engineCrop = { x0, y0, x1, y1 }
  }

  _cropBoardFrom(board) {
    const c = this.engineCrop
    const w = c.x1 - c.x0 + 1
    const h = c.y1 - c.y0 + 1
    let cropped = GoBoard.fromDimensions(w, h)
    for (let ly = 0; ly < h; ly += 1) {
      for (let lx = 0; lx < w; lx += 1) {
        const v = board.get([c.x0 + lx, c.y0 + ly])
        if (v) cropped = cropped.set([lx, ly], v)
      }
    }
    return cropped
  }

  /**
   * Apply an engine-game move on a cropped copy of the full board (so captures
   * at artificial crop edges match KataGo), then write the crop result back.
   */
  _applyEngineMoveOnCrop(board, color, x, y, opts) {
    const c = this.engineCrop
    if (!c || x < c.x0 || x > c.x1 || y < c.y0 || y > c.y1) {
      throw new Error('move outside engine crop')
    }
    const cropped = this._cropBoardFrom(board)
    const moved = cropped.makeMove(color === 'B' ? 1 : -1, [x - c.x0, y - c.y0], opts)
    const captures = countCaptures(cropped, moved, color === 'B' ? 1 : -1)
    let out = board.clone()
    for (let ly = 0; ly <= c.y1 - c.y0; ly += 1) {
      for (let lx = 0; lx <= c.x1 - c.x0; lx += 1) {
        const v = moved.get([lx, ly])
        if (board.get([c.x0 + lx, c.y0 + ly]) !== v) out = out.set([c.x0 + lx, c.y0 + ly], v)
      }
    }
    return { board: out, captures }
  }

  get isSolved() { return this.status === 'solved' }
  get isRefuting() { return this.mode === 'refuting' }
  get isWrongLine() { return this.mode === 'wrong-line' }
  get engineGameOver() { return !!this.engineResult }
  get displayBoard() { return this.mode === 'refuting' && this.refutation ? this.refutation.board : this.board }
  get clean() { return this.mistakes === 0 && this.hintsUsed === 0 && !this.revealed }

  lastMove() {
    if (this.mode === 'refuting' && this.refutation) {
      const m = this.refutation.moves[this.refutation.moves.length - 1]
      return m ? { ...m } : null
    }
    for (let i = this.history.length - 1; i >= 0; i -= 1) {
      if (this.history[i].move && !this.history[i].move.pass) return { ...this.history[i].move }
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
    } else {
      const passColor = nodePassColor(child)
      if (passColor) {
        this.turn = passColor === 'B' ? 'W' : 'B'
        applied = { color: passColor, pass: true, captures: 0 }
      }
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
    if (this.engineActive) return { type: 'ignored', reason: 'engine-active' }
    if (this.turn !== this.puzzle.toPlay) return { type: 'ignored', reason: 'not-your-turn' }
    if (!this.board.has([x, y])) return { type: 'ignored', reason: 'out-of-board' }

    const color = this.turn
    const sign = color === 'B' ? 1 : -1
    try {
      this.board.makeMove(sign, [x, y], USER_MOVE_OPTS)
    } catch (e) {
      return { type: 'illegal', reason: e.message }
    }

    if (this.mode === 'wrong-line') {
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
      this.lastWrongGuess = null
      this._applyNode(match, true)
      const reply = this._autoReply()
      return this._afterWrongLineMove(reply)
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
      this.lastWrongGuess = null
      // Enter the recorded refutation line. The user plays their own moves;
      // only the opponent's replies are auto-played. The mistake is reported
      // with an X when the line reaches its terminal position.
      const snapshot = this.takeTurnSnapshot()
      this.mode = 'wrong-line'
      this.wrongLine = { snapshot }
      this._applyNode(match, true)
      const reply = this._autoReply()
      return this._afterWrongLineMove(reply)
    }

    this.lastWrongGuess = null
    // Correct answer (possibly one of several). Replaying uses REPLAY_OPTS.
    this._applyNode(match, true)
    if (this._checkSolved()) return { type: 'solved', comment: this.solvedComment, lastMove: this.lastMove() }

    const reply = this._autoReply()
    if (this._checkSolved()) return { type: 'solved', reply, comment: this.solvedComment, lastMove: this.lastMove() }
    return { type: 'correct', reply, lastMove: this.lastMove() }
  }

  /**
   * Check a would-be user move without changing mistakes, history or feedback.
   * The UI uses this to decide whether a move leaves the SGF tree and should be
   * handed over to KataGo. Once engineActive is true every move is off-tree.
   */
  probeUserMove(x, y) {
    if (this.status === 'solved') return { ok: false, type: 'ignored', reason: 'solved' }
    if (this.mode === 'refuting') return { ok: false, type: 'ignored', reason: 'refuting' }
    if (this.engineResult) return { ok: false, type: 'ignored', reason: 'game-over' }
    if (this.engineActive) {
      if (this.turn !== this.puzzle.toPlay) return { ok: false, type: 'ignored', reason: 'not-your-turn' }
      if (!this.board.has([x, y])) return { ok: false, type: 'ignored', reason: 'out-of-board' }
      const c = this.engineCrop
      try {
        if (c && x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) {
          this._cropBoardFrom(this.board).makeMove(this.turn === 'B' ? 1 : -1, [x - c.x0, y - c.y0], USER_MOVE_OPTS)
        } else if (!c) {
          this.board.makeMove(this.turn === 'B' ? 1 : -1, [x, y], USER_MOVE_OPTS)
        }
      } catch (e) {
        return { ok: false, type: 'illegal', reason: e.message }
      }
      return { ok: true, color: this.turn, x, y, match: null, inTree: false, correct: false, engineActive: true }
    }
    if (this.turn !== this.puzzle.toPlay) return { ok: false, type: 'ignored', reason: 'not-your-turn' }
    if (!this.board.has([x, y])) return { ok: false, type: 'ignored', reason: 'out-of-board' }
    const color = this.turn
    try { this.board.makeMove(color === 'B' ? 1 : -1, [x, y], USER_MOVE_OPTS) } catch (e) {
      return { ok: false, type: 'illegal', reason: e.message }
    }
    const node = this.node
    const match = (node.children || []).find((child) => {
      const m = nodeMove(child)
      return m && m.x === x && m.y === y && m.color === color
    }) || null
    return { ok: true, color, x, y, match, inTree: !!match, correct: match ? isCorrectChild(this.puzzle, node, match) : false, engineActive: false }
  }

  /**
   * Lightweight snapshot for the async engine request: the user move is shown
   * immediately, and rolled back only if KataGo cannot answer.
   */
  takeTurnSnapshot() {
    return {
      board: this.board,
      history: this.history.slice(),
      node: this.node,
      turn: this.turn,
      engineActive: this.engineActive,
      engineCrop: this.engineCrop,
      engineResult: this.engineResult,
      mode: this.mode,
      refutation: this.refutation,
      wrongLine: this.wrongLine,
      lastWrongGuess: this.lastWrongGuess,
    }
  }

  restoreTurnSnapshot(snapshot) {
    if (!snapshot) return
    this.board = snapshot.board
    this.history = snapshot.history.slice()
    this.node = snapshot.node
    this.turn = snapshot.turn
    this.engineActive = snapshot.engineActive
    this.engineCrop = snapshot.engineCrop || null
    this.engineResult = snapshot.engineResult
    this.mode = snapshot.mode
    this.refutation = snapshot.refutation
    this.wrongLine = snapshot.wrongLine
    this.lastWrongGuess = snapshot.lastWrongGuess
  }

  /** Apply the user's off-line move immediately (before KataGo replies). */
  applyEngineUserMove(x, y) {
    if (this.engineResult) return { ok: false, reason: 'game-over' }
    const probe = this.probeUserMove(x, y)
    if (!probe.ok) return { ok: false, reason: probe.reason || probe.type }
    const before = this.board
    let after
    let captures = 0
    try {
      if (this.engineCrop) {
        const moved = this._applyEngineMoveOnCrop(before, probe.color, x, y, USER_MOVE_OPTS)
        after = moved.board
        captures = moved.captures
      } else {
        after = before.makeMove(probe.color === 'B' ? 1 : -1, [x, y], USER_MOVE_OPTS)
        captures = countCaptures(before, after, probe.color === 'B' ? 1 : -1)
      }
    } catch (e) {
      return { ok: false, reason: e.message }
    }
    this.board = after
    this.history.push({ node: null, byUser: true, move: { color: probe.color, x, y, captures } })
    this.turn = probe.color === 'B' ? 'W' : 'B'
    this.engineActive = true
    this.mode = 'solving'
    this.refutation = null
    this.wrongLine = null
    this.lastWrongGuess = null
    return { ok: true, color: probe.color, x, y, captures }
  }

  /** Apply KataGo's reply (or pass) after applyEngineUserMove. */
  applyEngineReply(engine) {
    if (!engine || !['B', 'W'].includes(engine.color)) return { ok: false, reason: 'missing-move' }
    if (!this.engineActive) return { ok: false, reason: 'not-engine-game' }
    if (this.engineResult) return { ok: false, reason: 'game-over' }
    if (this.turn !== engine.color) return { ok: false, reason: 'not-engine-turn' }
    const pass = !!engine.pass
    const before = this.board
    let after = before
    let captures = 0
    if (!pass) {
      try {
        if (this.engineCrop) {
          const moved = this._applyEngineMoveOnCrop(before, engine.color, engine.x, engine.y, REPLAY_OPTS)
          after = moved.board
          captures = moved.captures
        } else {
          after = before.makeMove(engine.color === 'B' ? 1 : -1, [engine.x, engine.y], REPLAY_OPTS)
          captures = countCaptures(before, after, engine.color === 'B' ? 1 : -1)
        }
      } catch (e) {
        return { ok: false, reason: e.message, phase: 'engine' }
      }
    }
    this.board = after
    this.history.push({
      node: null, byUser: false,
      move: pass ? { color: engine.color, pass: true, captures: 0 } : { color: engine.color, x: engine.x, y: engine.y, captures },
    })
    this.turn = engine.color === 'B' ? 'W' : 'B'
    this.lastWrongGuess = null
    return { ok: true, captures, pass }
  }

  /** User pass at the end of an engine game (no board change). */
  applyEngineUserPass() {
    if (!this.engineActive) return { ok: false, reason: 'not-engine-game' }
    if (this.engineResult) return { ok: false, reason: 'game-over' }
    if (this.turn !== this.puzzle.toPlay) return { ok: false, reason: 'not-your-turn' }
    const color = this.turn
    this.history.push({ node: null, byUser: true, move: { color, pass: true, captures: 0 } })
    this.turn = color === 'B' ? 'W' : 'B'
    this.lastWrongGuess = null
    return { ok: true, color, pass: true }
  }

  /** Number of consecutive pass moves at the end of the current history. */
  consecutivePasses() {
    let n = 0
    for (let i = this.history.length - 1; i >= 0; i -= 1) {
      const m = this.history[i].move
      if (!m) continue
      if (m.pass) n += 1
      else break
    }
    return n
  }

  recordEngineResult(result) {
    if (!result || !['user', 'engine', 'draw'].includes(result.winner)) return { ok: false, reason: 'invalid-result' }
    if (!this.engineActive) return { ok: false, reason: 'not-engine-game' }
    if (this.engineResult) return { ok: false, reason: 'game-over' }
    this.engineResult = { ...result }
    this.lastWrongGuess = null
    return { ok: true }
  }

  /** Remove engine-confirmed dead stones from the locked final board (display/scoring cleanup). */
  removeDeadStones(points) {
    if (!this.engineResult || !Array.isArray(points)) return 0
    let board = this.board
    let removed = 0
    for (const p of points) {
      if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.y)) continue
      if (!board.has([p.x, p.y]) || board.get([p.x, p.y]) === 0) continue
      board = board.set([p.x, p.y], 0)
      removed += 1
    }
    this.board = board
    if (removed) this.engineResult.deadRemoved = (this.engineResult.deadRemoved || 0) + removed
    return removed
  }

  /**
   * Commit one user move plus KataGo's reply (or pass) atomically. Kept as a
   * convenience for tests; the interactive flow applies the user move first so
   * the board shows it while KataGo is thinking, and calls applyEngineReply later.
   */
  applyEngineExchange({ user, engine } = {}) {
    if (!user || !engine) return { ok: false, reason: 'missing-move' }
    if (this.status === 'solved' || this.mode === 'refuting') return { ok: false, reason: 'not-solving' }
    if (this.turn !== this.puzzle.toPlay || user.color !== this.puzzle.toPlay) return { ok: false, reason: 'not-your-turn' }
    if (engine.color !== (user.color === 'B' ? 'W' : 'B')) return { ok: false, reason: 'wrong-engine-colour' }
    const snapshot = this.takeTurnSnapshot()
    const userResult = this.applyEngineUserMove(user.x, user.y)
    if (!userResult.ok) { this.restoreTurnSnapshot(snapshot); return { ok: false, reason: userResult.reason } }
    const reply = this.applyEngineReply(engine)
    if (!reply.ok) {
      this.restoreTurnSnapshot(snapshot)
      return { ok: false, reason: reply.reason, phase: 'engine' }
    }
    return { ok: true, userCaptures: userResult.captures, engineCaptures: reply.captures, pass: reply.pass }
  }

  /** Continue an interactive refutation line after a user move + auto reply. */
  _afterWrongLineMove(reply) {
    if (!(this.node.children || []).length) return this._finishWrongLine()
    return { type: 'wrong-line', reply, lastMove: this.lastMove() }
  }

  /** The recorded refutation has reached its terminal position: report the X now. */
  _finishWrongLine() {
    const wl = this.wrongLine
    if (!wl) return { type: 'wrong', reason: 'refuted', comment: '' }
    const base = wl.snapshot.history.length
    const moves = []
    let comment = ''
    for (let i = base; i < this.history.length; i += 1) {
      const h = this.history[i]
      if (h.move) moves.push({ ...h.move })
      const c = h.node ? nodeComment(h.node) : ''
      if (c) comment = c
    }
    this.refutation = {
      board: this.board,
      moves,
      comment,
      wrong: moves.length ? { x: moves[0].x, y: moves[0].y, color: moves[0].color } : null,
      snapshot: wl.snapshot,
    }
    this.mistakes += 1
    this.mode = 'refuting'
    this.wrongLine = null
    return { type: 'wrong', reason: 'refuted', comment, lastMove: this.lastMove() }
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
    if (this.refutation && this.refutation.snapshot) this.restoreTurnSnapshot(this.refutation.snapshot)
    this.mode = 'solving'
    this.refutation = null
    this.wrongLine = null
    this.lastWrongGuess = null
    return true
  }

  /** Undo back to the previous user decision (pops opponent reply + user move). */
  undo() {
    if (this.status !== 'solving' || this.mode !== 'solving') return false
    if (this.engineResult) return false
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
    let engineActive = false
    for (const h of this.history) {
      if (h.move) {
        if (!h.move.pass) {
          const enginePhase = engineActive || !h.node
          board = enginePhase && this.engineCrop
            ? this._applyEngineMoveOnCrop(board, h.move.color, h.move.x, h.move.y, REPLAY_OPTS).board
            : playRecorded(board, h.move)
        }
        turn = h.move.color === 'B' ? 'W' : 'B'
      }
      if (h.node) node = h.node
      else engineActive = true
    }
    this.board = board
    this.node = node
    this.turn = turn
    this.engineActive = engineActive
  }

  /** Highlight the next expected correct move. Returns {x,y} or null. */
  hint() {
    if (this.status !== 'solving' || this.mode !== 'solving' || this.engineActive) return null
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
    if (this.status !== 'solving' || this.mode !== 'solving' || this.engineActive) return null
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
      if (applied && !applied.pass) {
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
