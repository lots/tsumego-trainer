import test from 'node:test'
import assert from 'node:assert/strict'
import { nodeMove, firstCorrectChild, isCorrectChild } from '../src/puzzle-model.js'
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

sampleTest('solving the main line reaches the recorded success comment', () => {
  for (const id of ['tom-chuji-001', 'tom-chuji-002', 'tom-chuji-003', 'tom-chuji-050', 'tom-chuji-100']) {
    const p = puzzleById(id)
    const s = new PuzzleSession(p)
    assert.equal(s.status, 'solving')
    assert.equal(s.turn, 'B')
    solveMainLine(s)
    assert.equal(s.isSolved, true, id)
    assert.equal(s.mistakes, 0, id)
    assert.equal(s.clean, true, id)
    assert.equal(s.solvedBy, 'moves', id)
    assert.match(s.solvedComment, /恭喜|答对|佩服/, id)
    // no further moves accepted
    const r = s.tryMove(0, 0)
    assert.equal(r.type, 'ignored')
  }
})

sampleTest('problem 1 auto-plays the opponent replies and ends with 恭喜答对', () => {
  const p = puzzleById('tom-chuji-001')
  const s = new PuzzleSession(p)
  // main line: B ea, W da, B db, W fa, B fb, W ca, B dc
  let r = s.tryMove(4, 0)
  assert.equal(r.type, 'correct')
  assert.deepEqual(r.reply, { color: 'W', x: 3, y: 0, captures: 0 })
  assert.equal(s.history.length, 2)
  r = s.tryMove(3, 1)
  assert.equal(r.type, 'correct')
  assert.deepEqual(r.reply, { color: 'W', x: 5, y: 0, captures: 1 }) // W[fa] captures one stone
  r = s.tryMove(5, 1)
  assert.equal(r.type, 'correct')
  assert.deepEqual(r.reply, { color: 'W', x: 2, y: 0, captures: 0 })
  r = s.tryMove(3, 2)
  assert.equal(r.type, 'solved')
  assert.equal(s.isSolved, true)
  assert.equal(s.solvedComment, '恭喜答对！')
  assert.equal(s.history.length, 7)
})

sampleTest('a wrong branch enters refutation mode with the terminal comment, and retry restores everything', () => {
  const p = puzzleById('tom-chuji-001')
  const s = new PuzzleSession(p)
  const startBoard = s.board.signMap.map((row) => row.join(',')).join(';')
  const wrong = p.root.children.find((c) => !p.meta.get(c).hasPositive)
  assert.ok(wrong)
  const wm = nodeMove(wrong)
  const r = s.tryMove(wm.x, wm.y)
  assert.equal(r.type, 'wrong')
  assert.equal(r.reason, 'refuted')
  assert.equal(s.mistakes, 1)
  assert.equal(s.isRefuting, true)
  assert.ok(s.refutation.moves.length >= 1)
  assert.ok(s.refutation.comment.length > 0)
  assert.equal(s.displayBoard !== s.board, true)
  // board shown during refutation differs from the untouched solving position
  assert.notEqual(s.displayBoard.signMap.map((row) => row.join(';')).join(';'), startBoard)
  // further moves are ignored while refuting
  assert.equal(s.tryMove(4, 0).type, 'ignored')
  // retry: back to the original position, mistake count kept
  assert.equal(s.retry(), true)
  assert.equal(s.isRefuting, false)
  assert.equal(s.refutation, null)
  assert.equal(s.mistakes, 1)
  assert.equal(s.history.length, 0)
  assert.equal(s.board.signMap.map((row) => row.join(',')).join(';'), startBoard)
  assert.equal(s.clean, false)
  // now the right answer is accepted
  solveMainLine(s)
  assert.equal(s.isSolved, true)
  assert.deepEqual(s.tryMove(4, 0), { type: 'ignored', reason: 'solved' })
})

sampleTest('a move that is not in the tree is rejected without changing the board', () => {
  const p = puzzleById('tom-chuji-002')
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
  const p = puzzleById('tom-chuji-001')
  const s = new PuzzleSession(p)
  const stone = p.setup[0]
  const r = s.tryMove(stone.x, stone.y)
  assert.equal(r.type, 'illegal')
  assert.match(r.reason, /Overwrite/i)
  assert.equal(s.mistakes, 0)
  assert.equal(s.history.length, 0)
})

sampleTest('hint highlights the next main-line move and increments the hint counter', () => {
  const p = puzzleById('tom-chuji-001')
  const s = new PuzzleSession(p)
  const hint = s.hint()
  assert.deepEqual(hint, { x: 4, y: 0 })
  assert.equal(s.hintsUsed, 1)
  assert.equal(s.clean, false)
  // the hint is the move that works
  const r = s.tryMove(hint.x, hint.y)
  assert.equal(r.type, 'correct')
  const next = s.hint()
  assert.deepEqual(next, { x: 3, y: 1 })
  assert.equal(s.hintsUsed, 2)
})

sampleTest('undo pops the last user decision together with the auto reply', () => {
  const p = puzzleById('tom-chuji-001')
  const s = new PuzzleSession(p)
  assert.equal(s.undo(), false)
  s.tryMove(4, 0) // B ea, W da auto
  assert.equal(s.history.length, 2)
  s.tryMove(3, 1) // B db, W fa auto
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
  const p = puzzleById('tom-chuji-001')
  const s = new PuzzleSession(p)
  const r = s.reveal()
  assert.ok(r && typeof r.comment === 'string')
  assert.equal(s.isSolved, true)
  assert.equal(s.revealed, true)
  assert.equal(s.solvedBy, 'reveal')
  assert.equal(s.history.length, 7)
  assert.deepEqual(s.history.map((h) => h.move && `${h.move.color}${h.move.x},${h.move.y}`), [
    'B4,0', 'W3,0', 'B3,1', 'W5,0', 'B5,1', 'W2,0', 'B3,2',
  ])
  assert.match(s.solvedComment, /恭喜答对/)
  assert.equal(s.clean, false)
  assert.equal(s.tryMove(0, 0).type, 'ignored')
  // numbered answer overlay: 1..7 in order, with per-move captures
  assert.equal(r.moves.length, 7)
  assert.deepEqual(r.moves.map((m) => m.n), [1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(r.moves.map((m) => `${m.color}${m.x},${m.y}`), [
    'B4,0', 'W3,0', 'B3,1', 'W5,0', 'B5,1', 'W2,0', 'B3,2',
  ])
  assert.equal(r.moves[3].captures, 1, 'move 4 (W fa) captures one stone')
  assert.equal(r.moves.filter((m) => m.captures > 0).length, 1)
  assert.equal(r.captures, 1)
  assert.equal(s.answerCaptures, 1)
  assert.equal(s.answerMoves, r.moves)
})

sampleTest('show answer counts captures per move and in total (010: three capture moves, 6 stones)', () => {
  const p = puzzleById('tom-chuji-010')
  const s = new PuzzleSession(p)
  const r = s.reveal()
  assert.equal(r.captures, 6)
  assert.equal(s.answerCaptures, 6)
  const capMoves = r.moves.filter((m) => m.captures > 0).map((m) => [m.n, m.color, m.captures])
  assert.deepEqual(capMoves, [[4, 'W', 1], [6, 'W', 1], [7, 'B', 4]])
  assert.equal(r.moves.length, 7)
  assert.equal(r.moves.every((m, i) => m.n === i + 1), true)
  // no captures in a line → total 0
  const plain = new PuzzleSession(puzzleById('tom-chuji-002'))
  const pr = plain.reveal()
  assert.equal(pr.captures, 0)
  assert.equal(pr.moves.every((m) => m.captures === 0), true)
})

sampleTest('show answer numbers the complete main line even after partial progress', () => {
  const p = puzzleById('tom-chuji-001')
  const fresh = new PuzzleSession(p)
  const r0 = fresh.reveal()
  const s = new PuzzleSession(p)
  s.tryMove(4, 0) // user move 1 (auto reply follows)
  s.tryMove(3, 1) // user move 2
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

sampleTest('reveal is unavailable while refuting or after solving; reset clears the answer overlay', () => {
  const p = puzzleById('tom-chuji-002')
  const s = new PuzzleSession(p)
  const wrong = p.root.children.find((c) => !p.meta.get(c).hasPositive)
  const wm = nodeMove(wrong)
  assert.equal(s.tryMove(wm.x, wm.y).type, 'wrong')
  assert.equal(s.reveal(), null, 'no reveal during refutation')
  s.retry()
  const r = s.reveal()
  assert.ok(r && r.moves.length > 0)
  assert.equal(s.reveal(), null, 'no second reveal after solving')
  s.reset()
  assert.deepEqual(s.answerMoves, [])
  assert.equal(s.answerCaptures, 0)
})

sampleTest('alternative correct answers are accepted by the session (001, 007, 011)', () => {
  for (const id of ['tom-chuji-001', 'tom-chuji-007', 'tom-chuji-011']) {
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

sampleTest('refuting one move then solving another still works on every seed problem', () => {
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
      assert.equal(r.type, 'wrong', p0.id)
      assert.equal(s.isRefuting, true, p0.id)
      assert.equal(s.retry(), true, p0.id)
    }
    solveMainLine(s)
    assert.equal(s.isSolved, true, `${p0.id} solvable after a wrong move + retry`)
    checked += 1
  }
  assert.equal(checked, 100)
})
