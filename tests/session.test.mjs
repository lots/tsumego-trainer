import test from 'node:test'
import assert from 'node:assert/strict'
import { nodeMove, firstCorrectChild, isCorrectChild, buildPuzzle } from '../src/puzzle-model.js'
import { PuzzleSession } from '../src/session.js'
import { puzzleById, loadData, sampleTest } from './helpers.mjs'

function solveMainLine(session, { preferAlt = null } = {}) {
  const p = session.puzzle
  let guard = 0
  let usedAlt = false
  while (!session.isSolved) {
    guard += 1
    assert.ok(guard < 80, 'solve loop terminates')
    const node = session.node
    const correct = (node.children || []).filter((c) => isCorrectChild(p, node, c))
    assert.ok(correct.length > 0, 'a correct child exists at the user decision node')
    let child = correct[0]
    if (preferAlt && preferAlt(node, correct) && correct.length > 1) { child = correct[correct.length - 1]; usedAlt = true }
    const m = nodeMove(child)
    assert.equal(m.color, p.toPlay)
    const res = session.tryMove(m.x, m.y)
    assert.ok(res.type === 'correct' || res.type === 'solved', `unexpected ${res.type} ${res.reason || ''}`)
  }
  return usedAlt
}

function followWrongLine(session) {
  let guard = 0
  let last = null
  while (session.isWrongLine) {
    guard += 1
    assert.ok(guard < 80, 'wrong-line loop terminates')
    const child = (session.node.children || [])[0]
    const m = child ? nodeMove(child) : null
    assert.ok(m && m.color === session.puzzle.toPlay, 'the next refutation move is for the user to play')
    last = session.tryMove(m.x, m.y)
    if (last.type === 'wrong') break
    assert.equal(last.type, 'wrong-line')
  }
  return last
}

sampleTest('solving the main line reaches the recorded success comment', () => {
  for (const id of ['ggg-easy-001', 'ggg-easy-028', 'ggg-intermediate-001', 'ggg-intermediate-008', 'ggg-hard-104']) {
    const p = puzzleById(id)
    const s = new PuzzleSession(p)
    assert.equal(s.status, 'solving')
    assert.equal(s.turn, 'B')
    solveMainLine(s)
    assert.equal(s.isSolved, true, id)
    assert.equal(s.mistakes, 0, id)
    assert.equal(s.clean, true, id)
    assert.equal(s.solvedBy, 'moves', id)
    assert.match(s.solvedComment, /Correct/i, id)
    // no further moves accepted
    const r = s.tryMove(0, 0)
    assert.equal(r.type, 'ignored')
  }
})

sampleTest('problem 1 auto-plays the opponent reply and ends with Correct', () => {
  const p = puzzleById('ggg-easy-001')
  const s = new PuzzleSession(p)
  // main line: B rs, W rr, B ns
  let r = s.tryMove(17, 18)
  assert.equal(r.type, 'correct')
  assert.deepEqual(r.reply, { color: 'W', x: 17, y: 17, captures: 0 })
  assert.equal(s.history.length, 2)
  r = s.tryMove(13, 18)
  assert.equal(r.type, 'solved')
  assert.equal(s.isSolved, true)
  assert.equal(s.solvedComment, 'Correct')
  assert.equal(s.history.length, 3)
})

sampleTest('a recorded wrong branch continues interactively and shows the X only at the end', () => {
  const p = puzzleById('ggg-easy-002')
  const s = new PuzzleSession(p)
  const startBoard = s.board.signMap.map((row) => row.join(',')).join(';')
  // B rr is the wrong move whose refutation ends with an explanatory comment.
  const wrong = p.root.children.find((c) => {
    const m = nodeMove(c)
    return m && m.x === 17 && m.y === 17
  })
  assert.ok(wrong)
  const wm = nodeMove(wrong)
  const first = s.tryMove(wm.x, wm.y)
  assert.equal(first.type, 'wrong-line')
  assert.equal(s.mistakes, 0, 'the mistake is only counted when the refutation line ends')
  assert.equal(s.isRefuting, false)
  assert.equal(s.isWrongLine, true)
  assert.equal(s.refutation, null)
  assert.equal(s.displayBoard, s.board)
  assert.equal(s.lastWrongGuess, null, 'no X is shown while the refutation line is still being played')
  assert.ok(s.history.length > 0)
  assert.notEqual(s.board.signMap.map((row) => row.join(',')).join(';'), startBoard)
  assert.equal(s.hint(), null, 'no hint while following a refutation line')
  assert.equal(s.reveal(), null, 'no reveal while following a refutation line')
  const last = followWrongLine(s)
  assert.equal(last.type, 'wrong')
  assert.equal(last.reason, 'refuted')
  assert.equal(s.isRefuting, true)
  assert.equal(s.isWrongLine, false)
  assert.equal(s.mistakes, 1)
  assert.equal(s.clean, false)
  assert.ok(s.refutation.moves.length >= 1)
  assert.ok(s.refutation.comment.length > 0)
  // The X/retry controls appear only now; retry restores the position before
  // the wrong move and keeps the mistake count.
  assert.equal(s.retry(), true)
  assert.equal(s.isRefuting, false)
  assert.equal(s.refutation, null)
  assert.equal(s.mistakes, 1)
  assert.equal(s.history.length, 0)
  assert.equal(s.board.signMap.map((row) => row.join(',')).join(';'), startBoard)
  solveMainLine(s)
  assert.equal(s.isSolved, true)
  assert.deepEqual(s.tryMove(17, 18), { type: 'ignored', reason: 'solved' })
})

sampleTest('a move that is not in the tree is rejected without changing the board', () => {
  const p = puzzleById('ggg-easy-002')
  const s = new PuzzleSession(p)
  const childMoves = new Set((p.root.children || []).map((c) => nodeMove(c)).filter(Boolean).map((m) => `${m.x},${m.y}`))
  let tried = null
  for (let y = 0; y < p.size && !tried; y += 1) {
    for (let x = 0; x < p.size && !tried; x += 1) {
      if (s.board.get([x, y]) !== 0) continue
      if (childMoves.has(`${x},${y}`)) continue
      const before = s.board.signMap.map((row) => row.join(';')).join(';')
      const r = s.tryMove(x, y)
      if (r.type === 'wrong' && r.reason === 'off-tree') {
        tried = { x, y }
        assert.equal(s.history.length, 0)
        assert.equal(s.mistakes, 1)
        assert.equal(s.isRefuting, false)
        assert.deepEqual(s.lastWrongGuess, { x, y, color: 'B' })
        assert.equal(s.board.signMap.map((row) => row.join(';')).join(';'), before)
        assert.equal(s.clean, false)
      }
    }
  }
  assert.ok(tried, 'found an off-tree empty point')
  // still solvable afterwards
  solveMainLine(s)
  assert.equal(s.isSolved, true)
})

sampleTest('occupied points are illegal moves and do not count as mistakes', () => {
  const p = puzzleById('ggg-easy-001')
  const s = new PuzzleSession(p)
  const stone = p.setup[0]
  const r = s.tryMove(stone.x, stone.y)
  assert.equal(r.type, 'illegal')
  assert.match(r.reason, /Overwrite/i)
  assert.equal(s.mistakes, 0)
  assert.equal(s.history.length, 0)
})

sampleTest('hint highlights the next main-line move and increments the hint counter', () => {
  const p = puzzleById('ggg-easy-001')
  const s = new PuzzleSession(p)
  const hint = s.hint()
  assert.deepEqual(hint, { x: 17, y: 18 })
  assert.equal(s.hintsUsed, 1)
  assert.equal(s.clean, false)
  // the hint is the move that works
  const r = s.tryMove(hint.x, hint.y)
  assert.equal(r.type, 'correct')
  const next = s.hint()
  assert.deepEqual(next, { x: 13, y: 18 })
  assert.equal(s.hintsUsed, 2)
})

sampleTest('undo pops the last user decision together with the auto reply', () => {
  const p = puzzleById('ggg-easy-028')
  const s = new PuzzleSession(p)
  assert.equal(s.undo(), false)
  s.tryMove(18, 17) // B sr, W rs auto
  assert.equal(s.history.length, 2)
  s.tryMove(17, 14) // B ro, W qs auto
  assert.equal(s.history.length, 4)
  assert.equal(s.undo(), true)
  assert.equal(s.history.length, 2)
  assert.equal(s.undo(), true)
  assert.equal(s.history.length, 0)
  assert.equal(s.board.signMap.map((row) => row.join(';')).join(';'), s.rootBoard.signMap.map((row) => row.join(';')).join(';'))
  assert.equal(s.turn, 'B')
  // undo is disabled after solving
  solveMainLine(s)
  assert.equal(s.undo(), false)
})

sampleTest('show answer plays the full main line and marks the session as revealed', () => {
  const p = puzzleById('ggg-intermediate-001')
  const s = new PuzzleSession(p)
  const r = s.reveal()
  assert.ok(r && typeof r.comment === 'string')
  assert.equal(s.isSolved, true)
  assert.equal(s.revealed, true)
  assert.equal(s.solvedBy, 'reveal')
  assert.equal(s.history.length, 7)
  assert.deepEqual(s.history.map((h) => h.move && `${h.move.color}${h.move.x},${h.move.y}`), [
    'B12,17', 'W12,16', 'B11,16', 'W11,17', 'B12,15', 'W12,18', 'B13,18',
  ])
  assert.match(s.solvedComment, /Correct/i)
  assert.equal(s.clean, false)
  assert.equal(s.tryMove(0, 0).type, 'ignored')
  // numbered answer overlay: 1..7 in order, with per-move captures
  assert.equal(r.moves.length, 7)
  assert.deepEqual(r.moves.map((m) => m.n), [1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(r.moves.map((m) => `${m.color}${m.x},${m.y}`), [
    'B12,17', 'W12,16', 'B11,16', 'W11,17', 'B12,15', 'W12,18', 'B13,18',
  ])
  assert.equal(r.moves[5].captures, 1, 'move 6 (W 12,18) captures one stone')
  assert.equal(r.moves.filter((m) => m.captures > 0).length, 1)
  assert.equal(r.captures, 1)
  assert.equal(s.answerCaptures, 1)
  assert.equal(s.answerMoves, r.moves)
})

sampleTest('show answer counts captures per move and in total (hard-104: three capture moves, 4 stones)', () => {
  const p = puzzleById('ggg-hard-104')
  const s = new PuzzleSession(p)
  const r = s.reveal()
  assert.equal(r.captures, 4)
  assert.equal(s.answerCaptures, 4)
  const capMoves = r.moves.filter((m) => m.captures > 0).map((m) => [m.n, m.color, m.captures])
  assert.deepEqual(capMoves, [[4, 'W', 1], [5, 'B', 1], [7, 'B', 2]])
  assert.equal(r.moves.length, 9)
  assert.equal(r.moves.every((m, i) => m.n === i + 1), true)
  // no captures in a line → total 0
  const plain = new PuzzleSession(puzzleById('ggg-easy-002'))
  const pr = plain.reveal()
  assert.equal(pr.captures, 0)
  assert.equal(pr.moves.every((m) => m.captures === 0), true)
})

sampleTest('show answer numbers the complete main line even after partial progress', () => {
  const p = puzzleById('ggg-intermediate-001')
  const fresh = new PuzzleSession(p)
  const r0 = fresh.reveal()
  const s = new PuzzleSession(p)
  s.tryMove(12, 17) // user move 1 (auto reply follows)
  s.tryMove(11, 16) // user move 2
  assert.equal(s.history.length, 4)
  const r = s.reveal()
  assert.equal(r.moves.length, 7, 'canonical answer always starts from move 1')
  assert.deepEqual(r.moves.map((m) => `${m.color}${m.x},${m.y}`), r0.moves.map((m) => `${m.color}${m.x},${m.y}`))
  assert.equal(r.moves[0].n, 1)
  assert.equal(s.history.length, 7)
  assert.equal(s.answerCaptures, 1)
  assert.equal(s.isSolved, true)
  assert.equal(s.solvedBy, 'reveal')
  assert.equal(s.board.signMap.flat().join(','), fresh.board.signMap.flat().join(','), 'board matches the canonical final position')
})

sampleTest('reveal is unavailable during a wrong-line refutation, then works after retry; reset clears the overlay', () => {
  const p = puzzleById('ggg-easy-002')
  const s = new PuzzleSession(p)
  const wrong = p.root.children.find((c) => !p.meta.get(c).hasPositive)
  const wm = nodeMove(wrong)
  assert.equal(s.tryMove(wm.x, wm.y).type, 'wrong')
  if (s.isWrongLine) {
    assert.equal(s.reveal(), null, 'no reveal while the refutation is still being played')
    followWrongLine(s)
  }
  assert.equal(s.isRefuting, true)
  assert.equal(s.reveal(), null, 'no reveal in the finished refutation')
  assert.equal(s.retry(), true)
  const r = s.reveal()
  assert.ok(r && r.moves.length > 0)
  assert.equal(s.reveal(), null, 'no second reveal after solving')
  s.reset()
  assert.deepEqual(s.answerMoves, [])
  assert.equal(s.answerCaptures, 0)
})

sampleTest('alternative correct answers are accepted by the session (easy 001, 028; intermediate 001)', () => {
  for (const id of ['ggg-easy-001', 'ggg-easy-028', 'ggg-intermediate-001']) {
    const p = puzzleById(id)
    const s = new PuzzleSession(p)
    let usedAlt = false
    for (let guard = 0; guard < 60 && !s.isSolved; guard += 1) {
      const node = s.node
      const correct = (node.children || []).filter((c) => isCorrectChild(p, node, c))
      assert.ok(correct.length > 0)
      let pick = correct[0]
      if (!usedAlt && correct.length > 1) { pick = correct[correct.length - 1]; usedAlt = true }
      const m = nodeMove(pick)
      const res = s.tryMove(m.x, m.y)
      assert.ok(res.type === 'correct' || res.type === 'solved', `${id}: alternative line accepted (${res.type})`)
    }
    assert.equal(usedAlt, true, `${id}: actually took an alternative correct move`)
    assert.equal(s.isSolved, true, `${id}: alternative line solves the puzzle`)
    assert.equal(s.mistakes, 0, id)
  }
})

sampleTest('rejecting one wrong branch then solving still works on every seed problem', () => {
  const d = loadData()
  let checked = 0
  for (const p0 of d.problems) {
    const p = puzzleById(p0.id)
    const s = new PuzzleSession(p)
    const wrong = (p.root.children || []).find((c) => {
      const m = nodeMove(c)
      return m && m.color === p.toPlay && !p.meta.get(c).hasPositive
    })
    if (wrong) {
      const wm = nodeMove(wrong)
      const r = s.tryMove(wm.x, wm.y)
      assert.ok(r.type === 'wrong' || r.type === 'wrong-line', p0.id)
      if (s.isWrongLine) followWrongLine(s)
      assert.equal(s.isRefuting, true, p0.id)
      assert.equal(s.retry(), true, p0.id)
    }
    solveMainLine(s)
    assert.equal(s.isSolved, true, `${p0.id} solvable after a wrong branch`)
    checked += 1
  }
  assert.equal(checked, 420)
})

test('engine continuation: off-tree moves are probed, applied atomically with a KataGo reply, and undone', () => {
  const p = buildPuzzle({
    id: 'engine-test',
    sgfText: '(;FF[4]GM[1]CA[UTF-8]SZ[9]AB[aa][ab]AW[ba][bb]PL[B](;B[ee]C[Correct])(;B[ff]C[Wrong]))',
  })
  const s = new PuzzleSession(p)
  // A move outside the recorded children is detected without mutating the session.
  let probe = s.probeUserMove(8, 8)
  assert.equal(probe.ok, true)
  assert.equal(probe.inTree, false)
  assert.equal(s.history.length, 0)
  assert.equal(s.mistakes, 0)
  // Commit the user move plus the engine's reply in one transaction.
  const applied = s.applyEngineExchange({ user: { color: 'B', x: 8, y: 8 }, engine: { color: 'W', x: 7, y: 7 } })
  assert.equal(applied.ok, true)
  assert.equal(s.engineActive, true)
  assert.equal(s.turn, 'B')
  assert.equal(s.board.get([8, 8]), 1)
  assert.equal(s.board.get([7, 7]), -1)
  assert.equal(s.history.length, 2)
  assert.equal(s.mistakes, 0)
  // Once out of the tree every later move is handled by the engine path.
  probe = s.probeUserMove(0, 8)
  assert.equal(probe.ok, true)
  assert.equal(probe.inTree, false)
  assert.equal(s.tryMove(0, 8).type, 'ignored')
  assert.equal(s.hint(), null)
  assert.equal(s.reveal(), null)
  // Undo removes both the engine reply and the user deviation, returning to the tree.
  assert.equal(s.undo(), true)
  assert.equal(s.engineActive, false)
  assert.equal(s.history.length, 0)
  assert.equal(s.board.get([8, 8]), 0)
  assert.equal(s.node, p.root)
  assert.ok(s.hint())
})

test('engine continuation supports a KataGo pass and rebuilds it on undo', () => {
  const p = buildPuzzle({
    id: 'engine-pass-test',
    sgfText: '(;FF[4]GM[1]CA[UTF-8]SZ[9]AB[aa]AW[bb]PL[B](;B[ee]C[Correct]))',
  })
  const s = new PuzzleSession(p)
  const r = s.applyEngineExchange({ user: { color: 'B', x: 8, y: 8 }, engine: { color: 'W', pass: true } })
  assert.equal(r.ok, true)
  assert.equal(r.pass, true)
  assert.equal(s.turn, 'B')
  assert.equal(s.history.length, 2)
  assert.equal(s.history[1].move.pass, true)
  assert.equal(s.board.get([8, 8]), 1)
  assert.equal(s.undo(), true)
  assert.equal(s.engineActive, false)
  assert.equal(s.board.get([8, 8]), 0)
})

test('engine game can show the user move first, then apply the reply or roll back', () => {
  const p = buildPuzzle({
    id: 'engine-sequential-test',
    sgfText: '(;FF[4]GM[1]CA[UTF-8]SZ[9]AB[aa]AW[bb]PL[B](;B[ee]C[Correct]))',
  })
  const s = new PuzzleSession(p)
  const snap = s.takeTurnSnapshot()
  const user = s.applyEngineUserMove(8, 8)
  assert.equal(user.ok, true)
  assert.equal(s.engineActive, true)
  assert.equal(s.turn, 'W')
  assert.equal(s.history.length, 1)
  assert.equal(s.board.get([8, 8]), 1)
  assert.equal(s.applyEngineReply({ color: 'W', x: 7, y: 7 }).ok, true)
  assert.equal(s.turn, 'B')
  assert.equal(s.history.length, 2)
  assert.equal(s.applyEngineReply({ color: 'W', x: 6, y: 6 }).ok, false)

  const s2 = new PuzzleSession(p)
  const snap2 = s2.takeTurnSnapshot()
  assert.equal(s2.applyEngineUserMove(8, 8).ok, true)
  s2.restoreTurnSnapshot(snap2)
  assert.equal(s2.engineActive, false)
  assert.equal(s2.turn, 'B')
  assert.equal(s2.history.length, 0)
  assert.equal(s2.board.get([8, 8]), 0)
  assert.equal(s2.node, p.root)
  assert.ok(s2.hint())
})

test('engine moves capture with the crop boundary as the edge, not the full board edge', () => {
  // White at (3,2) is on the crop's top edge (crop starts at y=2). On the full
  // 9x9 board it has a liberty at (3,1); on the engine's 3x3 crop it does not.
  const p = buildPuzzle({
    id: 'engine-crop-edge-test',
    sgfText: '(;FF[4]GM[1]CA[UTF-8]SZ[9]AB[cc][ec]AW[dc]PL[B](;B[ee]C[Correct]))',
  })
  // Without crop bounds the full-board rule applies and nothing is captured.
  const full = new PuzzleSession(p)
  const fullUser = full.applyEngineUserMove(3, 3)
  assert.equal(fullUser.ok, true)
  assert.equal(fullUser.captures, 0)
  assert.equal(full.board.get([3, 2]), -1)

  const s = new PuzzleSession(p)
  s.setEngineCrop({ x0: 2, y0: 2, x1: 4, y1: 4 })
  const user = s.applyEngineUserMove(3, 3)
  assert.equal(user.ok, true)
  assert.equal(user.captures, 1)
  assert.equal(s.board.get([3, 2]), 0)
  assert.equal(s.board.get([3, 3]), 1)
  assert.equal(s.board.get([3, 1]), 0, 'points outside the crop are not modified')

  // Undo rebuilds the engine history with the same cropped boundaries.
  assert.equal(s.applyEngineReply({ color: 'W', pass: true }).ok, true)
  assert.equal(s.applyEngineUserMove(4, 3).ok, true)
  assert.equal(s.applyEngineReply({ color: 'W', pass: true }).ok, true)
  assert.equal(s.undo(), true)
  assert.equal(s.engineActive, true)
  assert.equal(s.history.length, 2)
  assert.equal(s.board.get([3, 2]), 0)
  assert.equal(s.board.get([4, 3]), 0)
})

test('an off-tree move from an active wrong-line refutation can hand over to KataGo', () => {
  const p = buildPuzzle({
    id: 'engine-wrong-line-test',
    sgfText: '(;FF[4]GM[1]CA[UTF-8]SZ[9]AB[aa]AW[bb]PL[B](;B[ee]C[Correct])(;B[ff];W[gg];B[hh]C[Wrong]))',
  })
  const s = new PuzzleSession(p)
  const wrong = s.tryMove(5, 5)
  assert.equal(wrong.type, 'wrong-line')
  assert.equal(s.isWrongLine, true)
  assert.equal(s.turn, 'B')
  const probe = s.probeUserMove(0, 8)
  assert.equal(probe.ok, true)
  assert.equal(probe.inTree, false)
  assert.equal(s.applyEngineUserMove(0, 8).ok, true)
  assert.equal(s.engineActive, true)
  assert.equal(s.isWrongLine, false)
  assert.equal(s.isRefuting, false)
  assert.equal(s.mode, 'solving')
  assert.equal(s.applyEngineReply({ color: 'W', pass: true }).ok, true)
  assert.equal(s.turn, 'B')
  assert.equal(s.engineActive, true)
})

test('two consecutive engine-game passes record the final result and block further play', () => {
  const p = buildPuzzle({
    id: 'engine-result-test',
    sgfText: '(;FF[4]GM[1]CA[UTF-8]SZ[9]AB[aa]AW[bb]PL[B](;B[ee]C[Correct]))',
  })
  const s = new PuzzleSession(p)
  const first = s.applyEngineExchange({ user: { color: 'B', x: 8, y: 8 }, engine: { color: 'W', pass: true } })
  assert.equal(first.ok, true)
  assert.equal(s.consecutivePasses(), 1)
  assert.equal(s.applyEngineUserPass().ok, true)
  assert.equal(s.consecutivePasses(), 2)
  assert.equal(s.engineResult, null)
  assert.equal(s.recordEngineResult({ winner: 'user', reason: 'passes', score: 'B+2.5', winnerColor: 'B', margin: 2.5 }).ok, true)
  assert.equal(s.engineGameOver, true)
  assert.equal(s.engineResult.winner, 'user')
  assert.equal(s.engineResult.score, 'B+2.5')
  assert.equal(s.removeDeadStones([{ x: 8, y: 8 }]), 1)
  assert.equal(s.board.get([8, 8]), 0)
  assert.equal(s.engineResult.deadRemoved, 1)
  assert.equal(s.probeUserMove(0, 8).ok, false)
  assert.equal(s.applyEngineUserPass().ok, false)
  assert.equal(s.applyEngineReply({ color: 'B', pass: true }).ok, false)
  assert.equal(s.undo(), false)
  assert.equal(s.recordEngineResult({ winner: 'engine', reason: 'user-resign' }).ok, false)
})
