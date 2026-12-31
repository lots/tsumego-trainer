import test from 'node:test'
import assert from 'node:assert/strict'
import {
  newEditorState, editorSetupClick, editorPlayClick, editorGo, editorBack, editorDeleteNode,
  editorMakeMain, editorSetComment, editorMark, withVerdict, serializeEditor, validateEditorState,
  replayEditor, editorSnapshot, restoreEditorSnapshot, editorPath,
} from '../src/editor-model.js'
import { buildPuzzle } from '../src/puzzle-model.js'

function baseState() {
  const s = newEditorState()
  for (const [x, y, tool] of [[3, 3, 'B'], [3, 4, 'B'], [15, 15, 'W'], [15, 16, 'W']]) {
    assert.equal(editorSetupClick(s, x, y, tool).ok, true)
  }
  editorSetComment(s, s.root.id, 'Black to play.')
  return s
}

/** A valid tree: main B jj / W kk / B ll (Correct), an alternative B kk (Also correct), a wrong root branch. */
function validState() {
  const s = baseState()
  editorPlayClick(s, 9, 9) // B jj
  editorPlayClick(s, 10, 10) // W kk
  editorPlayClick(s, 11, 11) // B ll
  editorMark(s, s.currentId, 'correct')
  editorBack(s)
  editorBack(s) // current = B jj
  editorPlayClick(s, 11, 11) // W ll
  editorPlayClick(s, 10, 10) // B kk
  editorMark(s, s.currentId, 'also')
  editorGo(s, s.root.id)
  editorPlayClick(s, 10, 10) // B kk (wrong first move)
  editorPlayClick(s, 9, 9) // W jj
  editorPlayClick(s, 12, 12) // B mm
  editorSetComment(s, s.currentId, 'Black is dead.')
  editorGo(s, s.root.id)
  return s
}

test('setup stones: place, replace, toggle and erase', () => {
  const s = newEditorState()
  editorSetupClick(s, 3, 3, 'B')
  editorSetupClick(s, 15, 15, 'W')
  editorSetupClick(s, 3, 3, 'W') // replace black with white
  assert.deepEqual(s.setup.B, [])
  assert.deepEqual(s.setup.W.slice().sort((a, b) => a.y - b.y || a.x - b.x), [{ x: 3, y: 3 }, { x: 15, y: 15 }])
  editorSetupClick(s, 3, 3, 'W') // toggle off
  assert.deepEqual(s.setup.W, [{ x: 15, y: 15 }])
  editorSetupClick(s, 15, 15, 'erase')
  assert.deepEqual(s.setup.W, [])
  const b = replayEditor(s).board
  assert.equal(b.get([3, 3]), 0)
  assert.equal(s.currentId, s.root.id)
})

test('record moves, create variations, navigate and edit the tree', () => {
  const s = baseState()
  assert.equal(editorPlayClick(s, 9, 9).created, true) // B
  assert.equal(editorPlayClick(s, 10, 10).created, true) // W
  // clicking an already existing child moves to it instead of duplicating
  editorBack(s)
  const before = s.root.children[0].children.length
  const nav = editorPlayClick(s, 10, 10)
  assert.equal(nav.navigated, true)
  assert.equal(s.root.children[0].children.length, before)
  editorBack(s)
  assert.equal(editorPath(s).length, 2)
  // a different move at the same position creates a sibling variation
  assert.equal(editorPlayClick(s, 11, 11).created, true)
  assert.equal(s.root.children[0].children.length, 2)
  const secondChild = s.root.children[0].children[1]
  assert.equal(editorMakeMain(s, secondChild.id), true)
  assert.equal(s.root.children[0].children[0].id, secondChild.id)
  // deleting a subtree while inside it moves the cursor to its parent
  assert.equal(editorDeleteNode(s, s.currentId), true)
  assert.equal(s.currentId, s.root.children[0].id)
  assert.equal(s.root.children[0].children.length, 1)
  // undo / redo snapshots restore the tree
  const snap = editorSnapshot(s)
  editorPlayClick(s, 12, 12)
  assert.equal(editorPath(s).length, 3)
  restoreEditorSnapshot(s, snap)
  assert.equal(editorPath(s).length, 2)
})

test('withVerdict toggles the English success prefix without losing the comment', () => {
  assert.equal(withVerdict('Wins.', 'correct'), 'Correct. Wins.')
  assert.equal(withVerdict('Correct. Wins.', 'also'), 'Also correct. Wins.')
  assert.equal(withVerdict('Also correct. Wins.', 'correct'), 'Correct. Wins.')
  assert.equal(withVerdict('Also correct. Wins.', 'none'), 'Wins.')
  assert.equal(withVerdict('', 'correct'), 'Correct')
  assert.equal(withVerdict('Correct.', 'none'), '')
  const s = baseState()
  editorPlayClick(s, 9, 9)
  editorPlayClick(s, 10, 10)
  editorPlayClick(s, 11, 11)
  assert.equal(editorMark(s, s.currentId, 'correct'), true)
  assert.equal(editorMark(s, s.root.id, 'correct'), false)
})

test('the editor serialises to a trainer-compatible FF[4] SGF and validates', () => {
  const s = validState()
  const validated = validateEditorState(s)
  assert.deepEqual(validated.errors, [])
  assert.equal(validated.ok, true)
  const p = buildPuzzle({ id: 'draft', sgfText: validated.sgfText })
  assert.equal(p.size, 19)
  assert.equal(p.toPlay, 'B')
  assert.equal(p.hasSuccessMarkers, true)
  assert.equal(p.solutionKind, 'tree')
  assert.equal(p.mainLine.length, 3)
  assert.equal(p.prompt, 'Black to play.')
  assert.ok(p.branchNodes >= 2)
  assert.match(validated.sgfText, /FF\[4\]/)
  assert.match(validated.sgfText, /CA\[UTF-8\]/)
  assert.match(validated.sgfText, /PL\[B\]/)
  // main line is the first-child chain: B jj, W kk, B ll
  assert.deepEqual(p.mainLine.map((n) => (n.data.B || n.data.W)[0]), ['jj', 'kk', 'll'])
  assert.equal(p.meta.get(p.mainLine.at(-1)).cls, 'success')
  // alternative correct child exists after B jj
  const afterJ = p.root.children[0]
  assert.equal((afterJ.children || []).length, 2)
  assert.equal(afterJ.children.filter((c) => p.meta.get(c).hasPositive).length, 2)
  assert.equal(validated.warnings.length, 0)
})

test('validation reports missing setup, success, branch and illegally marked nodes', () => {
  const s = validState()
  // removing the Correct marker breaks the main line
  const n = validState()
  editorGo(n, n.root.children[0].children[0].children[0].id)
  editorMark(n, n.currentId, 'none')
  assert.ok(validateEditorState(n).errors.some((e) => e.code === 'mainNotSuccess'))

  // marking an internal node correct (it still has moves below) is invalid
  const internal = validState()
  const j = internal.root.children[0]
  editorMark(internal, j.children[0].id, 'correct') // W kk has child B ll
  assert.ok(validateEditorState(internal).errors.some((e) => e.code === 'successChildren'))

  // no setup stones
  const noSetup = validState()
  noSetup.setup.B = []
  assert.ok(validateEditorState(noSetup).errors.some((e) => e.code === 'setupBlack'))

  // a success marker in the root prompt makes every child “correct”
  const root = validState()
  root.root.comment = 'Correct'
  assert.ok(validateEditorState(root).errors.some((e) => e.code === 'rootSuccess'))

  // single line with no branching is rejected
  const line = baseState()
  editorPlayClick(line, 9, 9)
  editorPlayClick(line, 10, 10)
  editorPlayClick(line, 11, 11)
  editorMark(line, line.currentId, 'correct')
  assert.ok(validateEditorState(line).errors.some((e) => e.code === 'noBranch'))

  // no success at all
  const none = baseState()
  editorPlayClick(none, 9, 9)
  assert.ok(validateEditorState(none).errors.some((e) => e.code === 'noSuccess'))

  // an occupied point cannot become a move
  const occ = baseState()
  assert.equal(editorPlayClick(occ, 3, 3).code, 'occupied')
  // and the root can never be a correct answer
  assert.equal(editorMark(s, s.root.id, 'correct'), false)
})
