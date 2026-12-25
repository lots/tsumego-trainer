// Integrity checks for the optional local problem set.
// problems/ is gitignored — the public repo ships without a puzzle collection.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import GoBoard from '@sabaki/go-board'
import { buildPuzzle, nodeMove, classifyComment } from '../src/puzzle-model.js'
import { loadData, ROOT, dataTest, gggTest } from './helpers.mjs'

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
    // The first-child main line contains an explicit success marker. Go Game
    // Guru sometimes keeps an explanatory child AFTER the "Correct" node, so
    // the literal last node is not necessarily the success node.
    const successNode = p.mainLine.find((n) => p.meta.get(n).cls === 'success')
    assert.ok(successNode, `${meta.id} main line has a success marker`)
    assert.equal(classifyComment(p.meta.get(successNode).comment), 'success')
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
  assert.ok(manifest.meta.generator)
  assert.equal(manifest.meta.count, manifest.problems.length)
  // seed describes the last import, so sourceFiles is not comparable to the
  // merged dataset's total problem count when --add has been used.
  assert.ok(manifest.meta.seed && Number.isFinite(manifest.meta.seed.sourceFiles))
  assert.ok(manifest.problems.every((p) => p.id && p.file && p.source))
})

gggTest('Go Game Guru set: 3 collections of 140, credited and licence-complete', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'problems', 'manifest.json'), 'utf8'))
  assert.equal(manifest.problems.length, 420)
  assert.deepEqual(
    manifest.meta.collections.map((c) => [c.id, c.count]),
    [['ggg-easy', 140], ['ggg-intermediate', 140], ['ggg-hard', 140]],
  )
  assert.equal(new Set(manifest.problems.map((p) => p.set)).size, 3)
  assert.equal(manifest.problems.filter((p) => p.set === 'ggg-easy').length, 140)
  assert.equal(manifest.problems.filter((p) => p.set === 'ggg-intermediate').length, 140)
  assert.equal(manifest.problems.filter((p) => p.set === 'ggg-hard').length, 140)
  assert.equal(manifest.meta.source.revision, 'eee12b2e39d59dbe81a8b9eaa7d4f103978d9224')
  assert.equal(manifest.meta.license.id, 'CC-BY-NC-SA-4.0')
  assert.match(manifest.meta.credit.attribution, /An Younggil/)
  assert.match(manifest.meta.credit.attribution, /David Ormerod/)
  assert.ok(fs.existsSync(path.join(ROOT, 'problems', manifest.meta.license.file)), 'licence text is present')
  assert.ok(fs.existsSync(path.join(ROOT, 'problems', manifest.meta.credit.attributionFile)), 'attribution is present')
  assert.ok(fs.existsSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md')), 'repo third-party notice is present')
  for (const p of manifest.problems) {
    assert.equal(p.source.url, 'https://gogameguru.com/')
    assert.ok(p.prompt === '' || !/https?:|^Black to play/i.test(p.prompt), `${p.id} prompt cleaned`)
    assert.ok(p.id.startsWith(p.set + '-'), `${p.id} id matches set`)
  }
})
