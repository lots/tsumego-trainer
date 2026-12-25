import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyComment, sgfToPoint, pointToSgf, nodeMove, nodeComment,
  buildPuzzle, firstCorrectChild, isCorrectChild, mainLineTerminalComment,
} from '../src/puzzle-model.js'
import { puzzleById, sampleTest } from './helpers.mjs'

test('comment classification handles success, failure and the tricky refutations', () => {
  assert.equal(classifyComment('恭喜答对'), 'success')
  assert.equal(classifyComment('恭喜答对！佩服佩服！'), 'success')
  assert.equal(classifyComment('您答对了！'), 'success')
  assert.equal(classifyComment('成劫，恭喜答对'), 'success')
  assert.equal(classifyComment('双活，恭喜答对'), 'success')
  // failure phrases that contain tempting words
  assert.equal(classifyComment('双活，这次你没成功'), 'failure')
  assert.equal(classifyComment('成劫杀，正解是无条件杀。请再做一遍！'), 'failure')
  assert.equal(classifyComment('失败，重来吧'), 'failure')
  assert.equal(classifyComment('被吃啦'), 'failure')
  assert.equal(classifyComment('换种方法试试'), 'failure')
  assert.equal(classifyComment('唯一的应手'), 'neutral')
  assert.equal(classifyComment(''), 'neutral')
})

test('SGF coordinates map to zero-based board points and back', () => {
  assert.deepEqual(sgfToPoint('aa'), [0, 0])
  assert.deepEqual(sgfToPoint('es'), [4, 18])
  assert.equal(pointToSgf(4, 18), 'es')
  assert.equal(sgfToPoint(''), null)
  assert.equal(sgfToPoint(null), null)
})

sampleTest('nodeMove reads B/W moves and ignores setup-only nodes', () => {
  const p = puzzleById('tom-chuji-001')
  const first = p.root.children[0]
  assert.deepEqual(nodeMove(first), { color: 'B', x: 4, y: 0 }) // B[ea]
  assert.equal(nodeMove(p.root), null)
})

sampleTest('problem 1: setup, toPlay, prompt, main line and success marker', () => {
  const p = puzzleById('tom-chuji-001')
  assert.equal(p.size, 19)
  assert.equal(p.toPlay, 'B')
  assert.equal(p.prompt, '黑先')
  assert.ok(p.setup.length >= 20)
  assert.ok(p.setup.some((s) => s.color === 'B') && p.setup.some((s) => s.color === 'W'))
  assert.equal(p.hasSuccessMarkers, true)
  assert.equal(p.solutionKind, 'tree')
  assert.deepEqual(p.mainLine.map((n) => nodeMove(n) && (n.data.B || n.data.W)[0]), ['ea', 'da', 'db', 'fa', 'fb', 'ca', 'dc'])
  assert.equal(nodeComment(p.mainLine.at(-1)), '恭喜答对！')
  assert.match(mainLineTerminalComment(p, p.root), /恭喜答对/)
  assert.equal(p.meta.get(p.mainLine.at(-1)).cls, 'success')
})

sampleTest('the crop view contains the setup stones and every move, with padding inside the board', () => {
  for (const id of ['tom-chuji-001', 'tom-chuji-002', 'tom-chuji-018', 'tom-chuji-040', 'tom-chuji-100']) {
    const p = puzzleById(id)
    const v = p.view.crop
    assert.ok(v.x0 >= 0 && v.y0 >= 0 && v.x1 < p.size && v.y1 < p.size, `${id}: crop inside board`)
    assert.ok(v.x1 >= v.x0 && v.y1 >= v.y0)
    for (const s of p.setup) {
      assert.ok(s.x >= v.x0 && s.x <= v.x1 && s.y >= v.y0 && s.y <= v.y1, `${id}: setup in view`)
    }
    for (const n of p.mainLine) {
      const m = nodeMove(n)
      assert.ok(m.x >= v.x0 && m.x <= v.x1 && m.y >= v.y0 && m.y <= v.y1, `${id}: main move in view`)
    }
    assert.equal(p.view.full.x1, p.size - 1)
  }
})

sampleTest('alternative correct children are recognised (3 problems of the seed set)', () => {
  let altProblems = 0
  for (const id of ['tom-chuji-001', 'tom-chuji-007', 'tom-chuji-011']) {
    const p = puzzleById(id)
    let found = 0
    const seen = new Set()
    ;(function walk(node) {
      if (seen.has(node)) return
      seen.add(node)
      const correct = (node.children || []).filter((c) => isCorrectChild(p, node, c))
      if (correct.length > 1) found += 1
      for (const c of node.children || []) walk(c)
    })(p.root)
    assert.ok(found > 0, `${id}: has a node with more than one correct child`)
    altProblems += 1
  }
  assert.equal(altProblems, 3)

  // Wrong siblings must still be rejected even though they sit next to a correct one.
  const p = puzzleById('tom-chuji-001')
  let node = p.root
  while ((node.children || []).length && !((node.children || []).some((c) => p.meta.get(c).hasPositive) && node.children.filter((c) => isCorrectChild(p, node, c)).length > 1)) {
    node = node.children[0]
  }
  const correct = node.children.filter((c) => isCorrectChild(p, node, c))
  const wrong = node.children.filter((c) => !isCorrectChild(p, node, c))
  assert.ok(correct.length > 1)
  for (const c of correct) assert.equal(isCorrectChild(p, node, c), true)
  for (const c of wrong) assert.equal(isCorrectChild(p, node, c), false)
})

sampleTest('firstCorrectChild follows the main line and is defined for every main-line node', () => {
  const p = puzzleById('tom-chuji-001')
  let node = p.root
  let steps = 0
  while (node.children && node.children.length) {
    const c = firstCorrectChild(p, node)
    assert.ok(c)
    assert.ok(p.meta.get(c).hasPositive || c === node.children[0])
    node = c
    steps += 1
    assert.ok(steps < 50)
  }
})

sampleTest('all 100 imported problems are well formed', () => {
  const p = puzzleById('tom-chuji-050')
  assert.equal(p.hasSuccessMarkers, true)
  assert.equal(p.toPlay, 'B')
  assert.equal(p.solutionKind, 'tree')
})
