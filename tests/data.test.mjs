// Integrity checks for the optional local problem set.
// problems/ is gitignored — the public repo ships without a puzzle collection.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import GoBoard from '@sabaki/go-board'
import { buildPuzzle, nodeMove, classifyComment } from '../src/puzzle-model.js'
import { loadData, ROOT, dataTest } from './helpers.mjs'

function replayIssues(puzzle) {
  const issues = []
  let start = GoBoard.fromDimensions(puzzle.size)
  for (const s of puzzle.setup) start = start.set([s.x, s.y], s.color === 'B' ? 1 : -1)
  const seen = new Set()
  ;(function walk(node, board) {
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
          issues.push(`${m.color}[${m.x},${m.y}] ${e.message}`)
          continue
        }
      }
      walk(child, nb)
    }
  })(puzzle.root, start)
  return issues
}

dataTest('manifest and generated data agree; every embedded SGF has a file', () => {
  const data = loadData()
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'problems', 'manifest.json'), 'utf8'))
  assert.ok(data.problems.length > 0, 'the local set is not empty')
  assert.equal(data.problems.length, manifest.problems.length)
  assert.deepEqual(data.problems.map((p) => p.id), manifest.problems.map((p) => p.id))
  assert.equal(new Set(data.problems.map((p) => p.id)).size, data.problems.length, 'unique problem ids')
  for (const p of data.problems) {
    assert.ok(p.sha1, `${p.id} records a sha1`)
    const file = path.join(ROOT, 'problems', p.file)
    assert.ok(fs.existsSync(file), `${p.id} file exists`)
    const txt = fs.readFileSync(file, 'utf8')
    assert.equal(crypto.createHash('sha1').update(data.sgf[p.id]).digest('hex'), p.sha1, `${p.id} sha1`)
    assert.equal(data.sgf[p.id].replace(/\n+$/, ''), txt.replace(/\n+$/, ''), `${p.id} embedded SGF matches file`)
  }
})

dataTest('every problem parses, is black-to-play, has setup stones and a branching success tree', () => {
  const data = loadData()
  for (const meta of data.problems) {
    const p = buildPuzzle({ id: meta.id, sgfText: data.sgf[meta.id] })
    assert.equal(p.toPlay, 'B', meta.id)
    assert.ok(p.setup.some((s) => s.color === 'B') && p.setup.some((s) => s.color === 'W'), `${meta.id} setup`)
    assert.equal(p.hasSuccessMarkers, true, meta.id)
    assert.equal(p.solutionKind, 'tree', meta.id)
    assert.ok(p.branchNodes >= 1, meta.id)
    assert.ok(p.moveNodes >= 3, meta.id)
    assert.equal(typeof p.prompt, 'string', meta.id) // some source problems have no comment at the root
    // Main line terminates in an explicit success comment.
    const last = p.mainLine[p.mainLine.length - 1]
    assert.equal(p.meta.get(last).cls, 'success', `${meta.id} main line success`)
    assert.equal(classifyComment(p.meta.get(last).comment), 'success')
    // No illegal moves anywhere in the tree.
    const issues = replayIssues(p)
    assert.deepEqual(issues, [], `${meta.id}: legal solution tree`)
    // Every node with a move alternates colours along the first-child path.
    let node = p.root
    let prev = null
    while (node.children && node.children.length) {
      node = node.children[0]
      const m = nodeMove(node)
      if (m) {
        assert.notEqual(m.color, prev, `${meta.id} alternating colours`)
        prev = m.color
      }
    }
  }
})

dataTest('all solution main lines are solvable and reference the recorded final comment', () => {
  const data = loadData()
  for (const meta of data.problems) {
    const p = buildPuzzle({ id: meta.id, sgfText: data.sgf[meta.id] })
    let node = p.root
    let steps = 0
    while (node.children && node.children.length && !p.meta.get(node).cls?.startsWith('success')) {
      steps += 1
      assert.ok(steps < 100)
      node = node.children[0]
    }
    assert.equal(p.meta.get(node).cls, 'success', `${meta.id} ends on success`)
  }
})

dataTest('manifest metadata agrees with the files', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'problems', 'manifest.json'), 'utf8'))
  assert.equal(manifest.meta.generator, 'tools/import.mjs')
  assert.equal(manifest.meta.count, manifest.problems.length)
  assert.ok(manifest.meta.seed && manifest.meta.seed.sourceFiles >= manifest.problems.length)
  assert.ok(manifest.problems.every((p) => p.id && p.file && p.source))
})
