import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildImportedCollection, decodeSgfBytes, convertToAnswerLineSgf, classifySgfForApp,
  analyseSgfForApp, parseTaskInfo, suggestSetId, mergeTaxonomies, SET_ID_RE,
} from '../src/collection-core.js'
import { buildPuzzle, nodeMove } from '../src/puzzle-model.js'
import { PuzzleSession } from '../src/session.js'

const utf8 = (s) => new TextEncoder().encode(s)
const GBK_PROMPT = 'BA DA CF C8 B0 D7 CB C0 A3 A8 B8 DF BC B6 A3 A9' // 黑先白死（高级）
const gbkWithPrompt = (before, hex, after) => new Uint8Array([
  ...utf8(before),
  ...hex.trim().split(/\s+/).map((h) => parseInt(h, 16)),
  ...utf8(after),
])
const BIG5_TEXT = 'B6 C2 A5 FD B2 62 AC A1' // 黑先淨活
const big5WithText = (before, hex, after) => new Uint8Array([
  ...utf8(before),
  ...hex.trim().split(/\s+/).map((h) => parseInt(h, 16)),
  ...utf8(after),
])

// All SGFs below use empty points for moves: AB[aa][bb] / AW[cc][dd] etc.
const SGF = {
  whiteSuccess: '(;SZ[19]AB[aa][bb]AW[cc][dd]C[白先活（中级）];W[ee];B[ff]C[Correct])',
  branchSuccess: '(;SZ[19]AB[aa][bb]AW[cc][dd]C[黑先白死（中级）];B[ee](;W[ff];B[gg]C[Also correct])(;W[gg];B[ff]C[Correct]))',
  blackNoSuccess: '(;SZ[19]AB[aa][bb]AW[cc][dd]C[黑先劫（初级）];B[ee];W[ff])',
  whiteNoSuccess: '(;SZ[19]AB[aa][bb]AW[cc][dd]C[白先活（初级）];W[ee];B[ff])',
  loose: '(;SZ[19]AB[aa][bb]AW[cc][dd]C[黑先劫（高级）];B[ee]C[Correct])',
  illegal: '(;SZ[19]AB[aa][bb]AW[cc][dd]C[黑先];B[ee];W[aa]C[Correct])',
  noSetup: '(;SZ[19]AB[aa][bb]C[黑先];B[ee];W[ff]C[Correct])',
}

function fixtureFiles() {
  return [
    { rel: 'chapters/01、破眼（装倒扑）的手筋/0007.sgf', bytes: gbkWithPrompt('(;SZ[19]AB[cc][dd]AW[aa][bb]C[', GBK_PROMPT, '];B[ee];W[ff])') },
    { rel: 'loose.sgf', bytes: utf8(SGF.loose) },
    { rel: 'theme-one/0001.sgf', bytes: utf8(SGF.whiteSuccess) },
    { rel: 'theme-one/0002.sgf', bytes: utf8(SGF.branchSuccess) },
    { rel: 'theme-one/0003.sgf', bytes: utf8(SGF.blackNoSuccess) },
    { rel: 'theme-one/0004.sgf', bytes: utf8(SGF.whiteNoSuccess) },
    { rel: 'theme-two/0005.sgf', bytes: utf8(SGF.whiteNoSuccess) },
    { rel: 'bad/0001.sgf', bytes: utf8(SGF.illegal) },
    { rel: 'bad/0002.sgf', bytes: utf8(SGF.noSetup) },
  ]
}

test('decodeSgfBytes: UTF-8 first, GB18030 fallback (Chinese prompt stays readable)', () => {
  assert.equal(decodeSgfBytes(utf8('(;C[你好])')).encoding, 'utf-8')
  const g = gbkWithPrompt('(;C[', GBK_PROMPT, '])')
  const d = decodeSgfBytes(g)
  assert.equal(d.encoding, 'gb18030')
  assert.ok(d.text.includes('黑先白死（高级）'))
})

test('decodeSgfBytes honours CA[big5] (MultiGo exports) instead of mojibake via GB18030', () => {
  const bytes = big5WithText('(;CA[big5]SZ[19]AB[aa][bb]AW[cc][dd]C[', BIG5_TEXT, '];B[ee];W[ff])')
  const d = decodeSgfBytes(bytes)
  assert.equal(d.encoding, 'big5')
  assert.ok(d.text.includes('C[黑先淨活]'))
  const r = buildImportedCollection({ setId: 'big5', setTitle: 'Big5 test', profile: 'answer-line', files: [{ rel: 'set/0001.sgf', bytes }] })
  assert.equal(r.stats.accepted, 1)
  assert.equal(r.collection.problems[0].prompt, '黑先淨活')
})

test('parseTaskInfo reads task/level from prompt (or GN) and ignores non-task comments', () => {
  assert.deepEqual(parseTaskInfo('黑先白死（高级）', ''), { side: 'B', task: '白死', level: '高级', text: '黑先白死（高级）' })
  assert.deepEqual(parseTaskInfo('围棋死活词典', '白先活（初级）'), { side: 'W', task: '活', level: '初级', text: '白先活（初级）' })
  assert.equal(parseTaskInfo('围棋死活词典', ''), null)
  assert.equal(parseTaskInfo('', ''), null)
})

test('strict profile accepts success-marked trees, White-to-play and one-line SGFs', () => {
  const r = buildImportedCollection({ setId: 'test', setTitle: 'Test set', profile: 'strict', files: fixtureFiles() })
  assert.equal(r.stats.files, 9)
  assert.equal(r.stats.accepted, 3)
  assert.equal(r.stats.whiteToPlay, 1)
  assert.deepEqual(r.stats.skipped, { parse: 0, noSuccess: 4, noSetup: 1, illegal: 1, convert: 0, encoding: 0, other: 0 })
  const rels = r.collection.problems.map((p) => p.source.file)
  assert.deepEqual(rels, ['loose.sgf', 'theme-one/0001.sgf', 'theme-one/0002.sgf'])
  const white = r.collection.problems.find((p) => p.source.file === 'theme-one/0001.sgf')
  assert.equal(white.toPlay, 'W')
  assert.equal(white.solutionKind, 'line')
  assert.ok(white.tags.includes('side-white') && white.tags.includes('goal-live') && white.tags.includes('level-intermediate'))
  const tree = r.collection.problems.find((p) => p.source.file === 'theme-one/0002.sgf')
  assert.equal(tree.solutionKind, 'tree')
  assert.equal(tree.primaryTag?.startsWith('test-theme-'), true)
})

test('answer-line profile converts answer-only books: main line + Correct, both colours, tags from folders', () => {
  const r = buildImportedCollection({ setId: 'test', setTitle: 'Test set', profile: 'answer-line', files: fixtureFiles() })
  assert.equal(r.stats.files, 9)
  assert.equal(r.stats.accepted, 7)
  assert.equal(r.stats.whiteToPlay, 3)
  assert.equal(r.stats.convertedAnswerLines, 7)
  assert.equal(r.stats.linear, 7)
  assert.equal(r.stats.themeTags, 3)
  assert.equal(r.stats.skipped.noSuccess, 0)
  assert.equal(r.stats.skipped.illegal, 1)
  assert.equal(r.stats.skipped.noSetup, 1)

  // folder order (natural): chapters/…, theme-one, theme-two
  const tax = r.collection.taxonomy
  const themes = tax.tags.filter((t) => t.facet === 'theme')
  assert.deepEqual(themes.map((t) => [t.id, t.labels.zh, t.sourceFolder]), [
    ['test-theme-01', '破眼（装倒扑）的手筋', 'chapters/01、破眼（装倒扑）的手筋'],
    ['test-theme-02', 'theme-one', 'theme-one'],
    ['test-theme-03', 'theme-two', 'theme-two'],
  ])
  assert.ok(tax.tags.some((t) => t.id === 'side-black' && t.facet === 'side'))
  assert.ok(tax.tags.some((t) => t.id === 'goal-kill-white' && t.facet === 'goal'))
  assert.ok(tax.tags.some((t) => t.id === 'level-advanced' && t.facet === 'difficulty'))

  // accepted order by relative path → chapters file, loose, then theme-one files, then theme-two
  const probs = r.collection.problems
  assert.deepEqual(probs.map((p) => p.id), ['test-001', 'test-002', 'test-003', 'test-004', 'test-005', 'test-006', 'test-007'])
  assert.deepEqual(probs.map((p) => p.source.file), [
    'chapters/01、破眼（装倒扑）的手筋/0007.sgf', 'loose.sgf',
    'theme-one/0001.sgf', 'theme-one/0002.sgf', 'theme-one/0003.sgf', 'theme-one/0004.sgf', 'theme-two/0005.sgf',
  ])
  const gbk = probs[0]
  assert.equal(gbk.toPlay, 'B')
  assert.equal(gbk.prompt, '黑先白死（高级）') // decoded + taken from the GBK prompt
  assert.equal(gbk.primaryTag, 'test-theme-01')
  assert.deepEqual(gbk.tags, ['test-theme-01', 'side-black', 'goal-kill-white', 'level-advanced'])
  assert.equal(r.stats.encodings.gb18030, 1)

  const loose = probs[1]
  assert.equal(loose.primaryTag, undefined)
  assert.equal(loose.tags.includes('side-black'), true)
  assert.equal(loose.tags.includes('goal-ko'), true)
  assert.equal(loose.tags.includes('level-advanced'), true)
  assert.equal(loose.prompt, '黑先劫（高级）')

  const white = probs.find((p) => p.source.file === 'theme-two/0005.sgf')
  assert.equal(white.toPlay, 'W')
  assert.equal(white.primaryTag, 'test-theme-03')
  assert.ok(white.tags.includes('side-white') && white.tags.includes('goal-live') && white.tags.includes('level-beginner'))

  // every tag referenced exists in the taxonomy, primaryTag ∈ tags
  const ids = new Set(tax.tags.map((t) => t.id))
  for (const p of probs) {
    for (const id of p.tags) assert.ok(ids.has(id), `unknown tag ${id}`)
    if (p.primaryTag) assert.ok(p.tags.includes(p.primaryTag))
  }
  // all stored SGFs parse and are accepted by the shared classifier
  for (const p of probs) {
    assert.equal(r.collection.sgf[p.id] !== undefined, true)
    assert.equal(classifySgfForApp(r.collection.sgf[p.id]).ok, true, p.id)
  }
  // ids are stable on a second conversion
  const again = buildImportedCollection({ setId: 'test', setTitle: 'Test set', profile: 'answer-line', files: fixtureFiles() })
  assert.deepEqual(again.collection.problems.map((p) => p.id), probs.map((p) => p.id))
})

test('answer-line conversion drops branches and keeps a terminal success marker', () => {
  const converted = convertToAnswerLineSgf(SGF.branchSuccess)
  const p = buildPuzzle({ id: 'x', sgfText: converted })
  assert.equal(p.branchNodes, 0)
  assert.equal(p.solutionKind, 'line')
  const last = p.mainLine[p.mainLine.length - 1]
  assert.equal(p.meta.get(last).cls, 'success')
  assert.equal(p.meta.get(last).comment, 'Also correct')
  // original variations are gone
  assert.equal(p.mainLine.filter((n) => nodeMove(n)).length, 3)
  // the original (strict) tree is untouched
  const original = buildPuzzle({ id: 'y', sgfText: SGF.branchSuccess })
  assert.equal(original.branchNodes, 1)
})

test('converted line ending on an opponent move is solved after the auto-reply', () => {
  const converted = convertToAnswerLineSgf(SGF.blackNoSuccess)
  const p = buildPuzzle({ id: 'x', sgfText: converted })
  const s = new PuzzleSession(p)
  const first = nodeMove(p.mainLine[0])
  const r = s.tryMove(first.x, first.y)
  assert.equal(r.type, 'solved')
  assert.equal(s.isSolved, true)
})

test('answer-line conversion keeps a neutral terminal comment after the Correct marker', () => {
  const sgfText = '(;SZ[19]AB[aa][bb]AW[cc][dd]C[黑先];B[ee];W[ff]C[万年劫])'
  const converted = convertToAnswerLineSgf(sgfText)
  const p = buildPuzzle({ id: 'x', sgfText: converted })
  const last = p.mainLine[p.mainLine.length - 1]
  assert.equal(p.meta.get(last).comment, 'Correct\n万年劫')
  assert.equal(p.meta.get(last).cls, 'success')
  assert.equal(classifySgfForApp(converted).ok, true)
  // a conflicting failure comment is not kept
  const failed = convertToAnswerLineSgf('(;SZ[19]AB[aa][bb]AW[cc][dd];B[ee];W[ff]C[失败])')
  const pf = buildPuzzle({ id: 'y', sgfText: failed })
  assert.equal(pf.meta.get(pf.mainLine[pf.mainLine.length - 1]).comment, 'Correct')
})

test('classifySgfForApp no longer rejects White-to-play or linear trees, but still needs a success marker', () => {
  assert.equal(classifySgfForApp(SGF.whiteSuccess).ok, true)
  assert.equal(classifySgfForApp(SGF.branchSuccess).ok, true)
  assert.equal(classifySgfForApp(SGF.blackNoSuccess).ok, false)
  assert.equal(classifySgfForApp(SGF.blackNoSuccess).codes[0], 'noSuccess')
  assert.equal(classifySgfForApp(SGF.illegal).codes[0], 'illegal')
  assert.equal(classifySgfForApp(SGF.noSetup).codes[0], 'noSetup')
  assert.throws(() => analyseSgfForApp(SGF.blackNoSuccess), /success marker/i)
})

test('buildImportedCollection validates setId/profile; empty or all-rejected is not an error', () => {
  assert.throws(() => buildImportedCollection({ setId: 'bad id!', files: [] }), /invalid set id/i)
  assert.throws(() => buildImportedCollection({ setId: 'ok', profile: 'nope', files: [] }), /unknown import profile/i)
  const r = buildImportedCollection({ setId: 'ok', profile: 'strict', files: [{ rel: 'x/1.sgf', bytes: utf8(SGF.blackNoSuccess) }] })
  assert.equal(r.stats.accepted, 0)
  assert.equal(r.skipped[0].code, 'noSuccess')
  assert.equal(SET_ID_RE.test('imported-2'), true)
  assert.equal(suggestSetId('My Set!'), 'my-set')
  assert.equal(suggestSetId('围棋死活辞典'), 'imported')
  const m = mergeTaxonomies([{ version: 1, facets: { a: 1 }, tags: [{ id: 'x', facet: 'a' }] }, { version: 1, facets: { b: 2 }, tags: [{ id: 'x', facet: 'zzz' }, { id: 'y', facet: 'b' }] }])
  assert.deepEqual(m.tags.map((t) => t.id), ['x', 'y'])
  assert.equal(m.tags[0].facet, 'a')
  assert.equal(m.facets.b, 2)
})

test('answer-line placeholders: extra variations get outcome Unknown; a missing prompt gets Unknown / goal-unknown', () => {
  const files = [
    { rel: 'set/theme-one/0001.sgf', bytes: utf8(SGF.branchSuccess) },
    { rel: 'set/theme-one/0002.sgf', bytes: utf8('(;SZ[19]AB[aa][bb]AW[cc][dd];B[ee];W[ff])') },
    { rel: 'set/theme-two/0003.sgf', bytes: utf8(SGF.whiteSuccess) },
  ]
  const r = buildImportedCollection({ setId: 'ph', setTitle: 'Placeholders', profile: 'answer-line', files })
  assert.equal(r.stats.accepted, 3)
  assert.equal(r.stats.themeTags, 2)
  assert.equal(r.stats.unknownVariations, 1)
  assert.equal(r.stats.unknownVariationFiles, 1)
  assert.equal(r.stats.promptPlaceholders, 1)

  const tricky = r.collection.problems.find((p) => p.source.file === 'set/theme-one/0001.sgf')
  assert.deepEqual(tricky.unresolvedVariations, [{ outcome: 'unknown', moves: ['B[ee]', 'W[gg]', 'B[ff]'], comment: 'Correct' }])
  assert.ok(tricky.tags.includes('variation-outcome-unknown'))
  assert.equal(tricky.prompt, '黑先白死（中级）')

  const noPrompt = r.collection.problems.find((p) => p.source.file === 'set/theme-one/0002.sgf')
  assert.equal(noPrompt.prompt, 'Unknown')
  assert.equal(noPrompt.promptPlaceholder, true)
  assert.ok(noPrompt.tags.includes('goal-unknown'))
  assert.equal(noPrompt.unresolvedVariations, undefined)

  const annotation = r.collection.taxonomy.tags.find((t) => t.id === 'variation-outcome-unknown')
  assert.deepEqual([annotation.facet, annotation.labels.en, annotation.labels.zh], ['annotation', 'Variation outcome: Unknown', '变化结果：未知'])
  const goalUnknown = r.collection.taxonomy.tags.find((t) => t.id === 'goal-unknown')
  assert.deepEqual([goalUnknown.facet, goalUnknown.labels.en, goalUnknown.labels.zh], ['goal', 'Unknown', '未知'])
  assert.ok(r.collection.taxonomy.facets.annotation)

  const plain = r.collection.problems.find((p) => p.source.file === 'set/theme-two/0003.sgf')
  assert.equal(plain.unresolvedVariations, undefined)
  assert.equal(plain.promptPlaceholder, undefined)
  assert.equal(plain.tags.includes('variation-outcome-unknown'), false)

  // strict trees are judged as-is and never get the variation placeholder
  const strict = buildImportedCollection({ setId: 'ph', setTitle: 'Placeholders', profile: 'strict', files: [{ rel: 'set/theme-one/0001.sgf', bytes: utf8(SGF.branchSuccess) }] })
  assert.equal(strict.stats.accepted, 1)
  assert.equal(strict.stats.unknownVariations, 0)
  assert.equal(strict.collection.problems[0].unresolvedVariations, undefined)
  assert.equal(strict.collection.problems[0].tags.includes('variation-outcome-unknown'), false)
})

test('prompt fallback: side-only GN/C plus EV become "黑先 · 做活" instead of Unknown; really empty still gets Unknown', () => {
  const mk = (rootExtra) => utf8(`(;SZ[19]AB[aa][bb]AW[cc][dd]${rootExtra};B[ee];W[ff])`)
  const files = [
    { rel: 'set/a/0001.sgf', bytes: mk('GN[黑先]EV[做活]') },
    { rel: 'set/a/0002.sgf', bytes: mk('C[黑先]EV[破眼]') },
    { rel: 'set/a/0003.sgf', bytes: mk('GN[黑先]') },
    { rel: 'set/a/0004.sgf', bytes: mk('') },
  ]
  const r = buildImportedCollection({ setId: 'pf', setTitle: 'Prompt fallback', profile: 'answer-line', files })
  assert.equal(r.stats.accepted, 4)
  const byFile = (f) => r.collection.problems.find((p) => p.source.file === f)
  assert.equal(byFile('set/a/0001.sgf').prompt, '黑先 · 做活')
  assert.equal(byFile('set/a/0001.sgf').promptPlaceholder, undefined)
  assert.equal(byFile('set/a/0001.sgf').tags.includes('goal-unknown'), false)
  assert.equal(byFile('set/a/0002.sgf').prompt, '黑先 · 破眼')
  assert.equal(byFile('set/a/0003.sgf').prompt, '黑先')
  assert.equal(byFile('set/a/0004.sgf').prompt, 'Unknown')
  assert.equal(byFile('set/a/0004.sgf').promptPlaceholder, true)
  assert.ok(byFile('set/a/0004.sgf').tags.includes('goal-unknown'))
  assert.equal(r.stats.promptPlaceholders, 1)
  // numeric chapter prefixes are stripped from theme labels
  assert.deepEqual(r.collection.taxonomy.tags.filter((t) => t.facet === 'theme').map((t) => t.labels.zh), ['a'])
})

test('theme labels strip a leading folder number even without punctuation', () => {
  const files = [{ rel: 'set/01做活/0001.sgf', bytes: utf8('(;SZ[19]AB[aa][bb]AW[cc][dd];B[ee];W[ff])') }]
  const r = buildImportedCollection({ setId: 'th', setTitle: 'Themes', profile: 'answer-line', files })
  assert.equal(r.collection.taxonomy.tags.find((t) => t.facet === 'theme').labels.zh, '做活')
})
