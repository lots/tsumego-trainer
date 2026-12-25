import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyComment, sgfToPoint, pointToSgf, nodeMove, nodeComment,
  buildPuzzle, firstCorrectChild, isCorrectChild, mainLineTerminalComment,
} from '../src/puzzle-model.js'
import { puzzleById, loadData, sampleTest } from './helpers.mjs'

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
  // Go Game Guru English markers: "Correct"/"Also correct" succeed, while an
  // "Almost correct ..." near miss must stay a failure — and "mistake" in an
  // explanation of a winning line must not turn it into a failure.
  assert.equal(classifyComment('Correct'), 'success')
  assert.equal(classifyComment('Also correct.'), 'success')
  assert.equal(classifyComment('This is also correct.'), 'success')
  assert.equal(classifyComment("Correct. It's a ko."), 'success')
  assert.equal(classifyComment("Correct. Black's unconditionally alive because White made a mistake with A."), 'success')
  assert.equal(classifyComment("Almost correct, but Black can't atari now, so White lives."), 'failure')
  assert.equal(classifyComment('Almost got it, have another go.'), 'failure')
  assert.equal(classifyComment("It's a ko, but Black can do better."), 'neutral')
})

test('SGF coordinates map to zero-based board points and back', () => {
  assert.deepEqual(sgfToPoint('aa'), [0, 0])
  assert.deepEqual(sgfToPoint('es'), [4, 18])
  assert.equal(pointToSgf(4, 18), 'es')
  assert.equal(sgfToPoint(''), null)
  assert.equal(sgfToPoint(null), null)
})

sampleTest('nodeMove reads B/W moves and ignores setup-only nodes', () => {
  const p = puzzleById('ggg-easy-001')
  const first = p.root.children[0]
  assert.deepEqual(nodeMove(first), { color: 'B', x: 17, y: 18 }) // B[rs]
  assert.equal(nodeMove(p.root), null)
})

sampleTest('problem 1: setup, toPlay, prompt, main line and success marker', () => {
  const p = puzzleById('ggg-easy-001')
  assert.equal(p.size, 19)
  assert.equal(p.toPlay, 'B')
  assert.match(p.prompt, /^Black to play\./)
  assert.ok(p.setup.length >= 14)
  assert.ok(p.setup.some((s) => s.color === 'B') && p.setup.some((s) => s.color === 'W'))
  assert.equal(p.hasSuccessMarkers, true)
  assert.equal(p.solutionKind, 'tree')
  assert.deepEqual(p.mainLine.map((n) => nodeMove(n) && (n.data.B || n.data.W)[0]), ['rs', 'rr', 'ns'])
  assert.equal(nodeComment(p.mainLine.at(-1)), 'Correct')
  assert.match(mainLineTerminalComment(p, p.root), /Correct/)
  assert.equal(p.meta.get(p.mainLine.at(-1)).cls, 'success')
})

sampleTest('the crop view contains the setup stones and every move, with padding inside the board', () => {
  for (const id of ['ggg-easy-001', 'ggg-easy-028', 'ggg-intermediate-001', 'ggg-hard-104', 'ggg-hard-080']) {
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
  for (const id of ['ggg-easy-001', 'ggg-easy-028', 'ggg-easy-030']) {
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
  }

  // Wrong siblings must still be rejected even though they sit next to correct
  // ones. ggg-easy-028 has a node with two correct moves and one refuted move.
  const p = puzzleById('ggg-easy-028')
  let mixed = null
  const seen = new Set()
  ;(function walk(node) {
    if (seen.has(node) || mixed) return
    seen.add(node)
    const good = (node.children || []).filter((c) => isCorrectChild(p, node, c))
    const bad = (node.children || []).filter((c) => !isCorrectChild(p, node, c))
    if (good.length > 1 && bad.length > 0) mixed = { node, good, bad }
    for (const c of node.children || []) walk(c)
  })(p.root)
  assert.ok(mixed, 'a node mixes several correct children with a wrong sibling')
  for (const c of mixed.good) assert.equal(isCorrectChild(p, mixed.node, c), true)
  for (const c of mixed.bad) assert.equal(isCorrectChild(p, mixed.node, c), false)
})

sampleTest('firstCorrectChild follows the main line and is defined for every main-line node', () => {
  const p = puzzleById('ggg-easy-001')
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

sampleTest('all 420 imported problems are well formed', () => {
  assert.equal(loadData().problems.length, 420)
  const p = puzzleById('ggg-intermediate-008') // has trailing text after its success node
  assert.equal(p.hasSuccessMarkers, true)
  assert.equal(p.toPlay, 'B')
  assert.equal(p.solutionKind, 'tree')
})
