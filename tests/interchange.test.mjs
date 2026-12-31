// Portable collection / progress interchange (tools/interchange.mjs).
// Uses synthetic data in a temp directory, so these tests run without the
// optional local puzzle collection.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  exportCollectionBundle, readCollectionBundle, installCollectionBundle, readAppDataset,
  analyseSgfForApp, portableProgressFromBackup, mergePortableProgressIntoBackup,
  problemHashesFromBundle, progressEventId,
  COLLECTION_FORMAT, PROGRESS_FORMAT, FORMAT_VERSION, SRS_KEY,
} from '../tools/interchange.mjs'
import { defaultStore, makeBackup, recordAttempt, parseBackup } from '../src/users.js'

const ROOT = path.resolve(import.meta.dirname, '..')

function tmpdir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `tsumego-${tag}-`))
}

function sgf(note = '') {
  return `(;FF[4]GM[1]CA[UTF-8]SZ[19]AB[dd][de]AW[pp][pq]PL[B]C[Black to play.${note}]
(;B[jj]
  (;W[kk];B[ll]C[Correct])
  (;W[ll];B[kk]C[Also correct.]))
(;B[kk]
  (;W[jj];B[mm]C[Correct])))
`
}

function writeFixture() {
  const root = tmpdir('interchange')
  const problemsDir = path.join(root, 'problems')
  const sgfDir = path.join(problemsDir, 't-easy')
  fs.mkdirSync(path.join(problemsDir, 'license'), { recursive: true })
  fs.mkdirSync(sgfDir, { recursive: true })
  fs.writeFileSync(path.join(sgfDir, '001.sgf'), sgf(' 1'), 'utf8')
  fs.writeFileSync(path.join(sgfDir, '002.sgf'), sgf(' 2'), 'utf8')
  fs.writeFileSync(path.join(problemsDir, 'license', 'CC0.txt'), 'CC0 test licence text\n', 'utf8')
  fs.writeFileSync(path.join(problemsDir, 'ATTRIBUTION.md'), 'Test Author — synthetic fixture\n', 'utf8')
  fs.writeFileSync(path.join(problemsDir, 'taxonomy.json'), JSON.stringify({
    version: 1,
    facets: { outcome: { zh: '结果', en: 'Outcome' } },
    tags: [{ id: 'ko', facet: 'outcome', labels: { zh: '劫杀', en: 'Ko' } }],
  }, null, 2) + '\n', 'utf8')
  const base = {
    set: 't-easy', setTitle: 'Test Easy', difficulty: 'easy', boardSize: 19, toPlay: 'B',
    solutionKind: 'tree', hasSuccessMarkers: true, mainLineLength: 3, moveNodes: 9,
    branchNodes: 3, alternativeCorrectNodes: 1, source: { title: 'Synthetic fixture' },
  }
  const manifest = {
    meta: {
      generator: 'test-fixture',
      generatedAt: '2026-12-31T00:00:00.000Z',
      count: 2,
      collections: [{ id: 't-easy', title: 'Test Easy', difficulty: 'easy', count: 2, index: 1 }],
      source: { name: 'Test Source', authors: 'Test Author' },
      license: { id: 'CC0-1.0', name: 'CC0 test', file: 'license/CC0.txt' },
      credit: {
        attribution: 'Test Author', license: 'CC0 1.0', licenseUrl: 'https://example.test/cc0',
        sourceUrl: 'https://example.test/source', licenseFile: 'license/CC0.txt', attributionFile: 'ATTRIBUTION.md',
      },
      attribution: 'Test Author', seed: { sourceFiles: 2 },
    },
    problems: [
      {
        ...base, id: 't-easy-001', index: 1, file: 't-easy/001.sgf', label: '#1', prompt: '', tags: ['ko'], primaryTag: 'ko',
        source: { file: '001.sgf', title: 'Synthetic fixture' },
      },
      {
        ...base, id: 't-easy-002', index: 2, file: 't-easy/002.sgf', label: '#2', prompt: 'Find the move.',
        source: { file: '002.sgf', title: 'Synthetic fixture' },
      },
    ],
  }
  fs.writeFileSync(path.join(problemsDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  return { root, problemsDir, manifest }
}

function buildBundle(problemsDir, root, name = 'bundle') {
  const outDir = path.join(root, name)
  const res = exportCollectionBundle({ problemsDir, outDir, id: 'test-bundle', name: 'Test Bundle', force: true })
  return { outDir, res }
}

test('exportCollectionBundle writes a self-describing bundle and readCollectionBundle validates it', () => {
  const { root, problemsDir } = writeFixture()
  try {
    const { outDir, res } = buildBundle(problemsDir, root)
    const c = res.collection
    assert.equal(res.count, 2)
    assert.equal(c.format, COLLECTION_FORMAT)
    assert.equal(c.formatVersion, FORMAT_VERSION)
    assert.equal(c.id, 'test-bundle')
    assert.match(c.bundleVersion, /^sha256:[0-9a-f]{64}$/)
    assert.equal(c.collections[0].id, 't-easy')
    assert.equal(c.collections[0].count, 2)
    assert.equal(c.problems[0].id, 't-easy-001')
    assert.equal(c.problems[0].sgf, 'problems/t-easy-001.sgf')
    assert.match(c.problems[0].sha256, /^[0-9a-f]{64}$/)
    assert.deepEqual(c.problems[0].tags, ['ko'])
    assert.equal(c.problems[0].primaryTag, 'ko')
    assert.deepEqual(c.problems[0].difficulty, { scale: 'test-source', raw: 'easy', rank: 1, basis: 'collection' })
    assert.equal(c.problems[1].prompt, 'Find the move.')
    // files
    assert.ok(fs.existsSync(path.join(outDir, 'collection.json')))
    assert.ok(fs.existsSync(path.join(outDir, 'taxonomy.json')))
    assert.ok(fs.existsSync(path.join(outDir, 'problems', 't-easy-001.sgf')))
    assert.ok(fs.existsSync(path.join(outDir, 'license', 'CC0.txt')))
    assert.ok(fs.existsSync(path.join(outDir, 'ATTRIBUTION.md')))
    assert.ok(fs.existsSync(path.join(outDir, 'checksums.sha256')))
    // validation + checksums
    const b = readCollectionBundle(outDir)
    assert.equal(b.entries.length, 2)
    assert.equal(b.entries[0].sgfText, sgf(' 1'))
    assert.equal(b.entries[1].payload, undefined)
    assert.equal(b.taxonomy.tags[0].id, 'ko')
    // corrupted SGF is detected (checksum + per-problem sha256)
    const bad = path.join(root, 'bad')
    fs.cpSync(outDir, bad, { recursive: true })
    fs.appendFileSync(path.join(bad, 'problems', 't-easy-001.sgf'), '\n; tampered\n')
    assert.throws(() => readCollectionBundle(bad), /checksum mismatch|sha256/i)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('installCollectionBundle imports a bundle into an app dataset and round-trips', () => {
  const { root, problemsDir } = writeFixture()
  try {
    const { outDir } = buildBundle(problemsDir, root)
    const target = path.join(root, 'installed')
    const out = installCollectionBundle({ bundleDir: outDir, problemsDir: target })
    assert.equal(out.count, 2)
    assert.equal(out.meta.bundle.id, 'test-bundle')
    assert.equal(out.meta.bundle.format, COLLECTION_FORMAT)
    assert.deepEqual(out.meta.collections.map((c) => [c.id, c.count]), [['t-easy', 2]])
    const loaded = readAppDataset(target)
    assert.equal(loaded.manifest.problems.length, 2)
    assert.equal(loaded.manifest.problems[0].id, 't-easy-001')
    assert.equal(loaded.manifest.problems[0].prompt, '')
    assert.equal(loaded.manifest.problems[1].prompt, 'Find the move.')
    assert.deepEqual(loaded.manifest.problems[0].tags, ['ko'])
    assert.equal(loaded.manifest.problems[0].primaryTag, 'ko')
    assert.equal(loaded.sgfById.get('t-easy-001'), sgf(' 1'))
    assert.ok(fs.existsSync(path.join(target, 'license', 'CC0.txt')))
    assert.ok(fs.existsSync(path.join(target, 'taxonomy.json')))
    const dataJs = fs.readFileSync(path.join(target, 'problems-data.js'), 'utf8')
    const data = JSON.parse(dataJs.slice(dataJs.indexOf('=') + 1).trim().replace(/;\s*$/, ''))
    assert.equal(data.problems.length, 2)
    assert.equal(data.sgf['t-easy-002'], sgf(' 2'))
    // re-export produces the same content version (hashes + ids only)
    const again = exportCollectionBundle({ problemsDir: target, outDir: path.join(root, 'again'), id: 'test-bundle', name: 'Test Bundle' })
    assert.equal(again.collection.bundleVersion, out.meta.bundle.bundleVersion)
    // the target now holds files: a second install must be refused without --replace
    assert.throws(() => installCollectionBundle({ bundleDir: outDir, problemsDir: target }), /not empty/)
    // ... and allowed with replace
    assert.equal(installCollectionBundle({ bundleDir: outDir, problemsDir: target, replace: true }).count, 2)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('SGF compatibility check rejects puzzles the trainer cannot judge', () => {
  const ok = analyseSgfForApp(sgf(''))
  assert.equal(ok.stats.toPlay, 'B')
  assert.equal(ok.stats.hasSuccessMarkers, true)
  assert.throws(() => analyseSgfForApp('(;FF[4]GM[1]SZ[19]AB[dd]AW[pp];B[jj];W[kk];B[ll])'), /success marker/i)
})

function storeBackup() {
  const t0 = Date.parse('2026-12-31T02:58:10Z')
  const store = defaultStore('en', t0)
  const u = store.users[0]
  u.name = 'Alice'
  const p = store.progress[u.id]
  const card = {
    phase: 'review', due: t0 + 86400000, interval: 1, ease: 2.5, reps: 1, lapses: 0,
    introducedOn: '2026-12-31', lastRating: 'good', lastReviewedAt: t0,
    attempts: 1, cleanCount: 1, mistakesTotal: 0, hintsTotal: 0, timeMsTotal: 12000, timedCount: 1, lastAttemptAt: t0,
  }
  p.cards['t-easy-001'] = card
  recordAttempt(p, { problemId: 't-easy-001', ts: t0, rating: 'good', clean: true, revealed: false, mistakes: 0, hints: 0, elapsedMs: 12000, wasNew: true })
  recordAttempt(p, { problemId: 't-easy-002', ts: t0 + 1000, rating: 'hard', clean: false, revealed: true, mistakes: 2, hints: 1, elapsedMs: null, wasNew: true })
  return { backup: makeBackup(store, t0 + 2000), u, card }
}

test('portable progress export carries attempts, summary, daily and namespaced scheduling', () => {
  const { root, problemsDir } = writeFixture()
  try {
    const { outDir } = buildBundle(problemsDir, root)
    const bundle = readCollectionBundle(outDir)
    const hashes = problemHashesFromBundle(bundle)
    const ref = { id: bundle.collection.id, bundleVersion: bundle.collection.bundleVersion }
    const { backup } = storeBackup()
    const { doc, warnings } = portableProgressFromBackup(backup, { collectionRef: ref, problemHashes: hashes, now: Date.parse('2026-12-31T03:00:00Z') })
    assert.deepEqual(warnings, [])
    assert.equal(doc.format, PROGRESS_FORMAT)
    assert.equal(doc.formatVersion, FORMAT_VERSION)
    assert.equal(doc.collection.id, 'test-bundle')
    assert.equal(doc.profiles.length, 1)
    const p = doc.profiles[0]
    assert.equal(p.name, 'Alice')
    assert.equal(p.attempts.length, 2)
    assert.equal(p.attempts[0].problemSha256, hashes['t-easy-001'])
    assert.equal(p.attempts[0].result, 'solved')
    assert.equal(p.attempts[1].result, 'revealed')
    assert.equal(p.attempts[0].finishedAt, '2026-12-31T02:58:10.000Z')
    assert.equal(p.attempts[0].eventId, progressEventId(p.attempts[0]))
    assert.equal(p.summary.attempts, 2)
    assert.equal(p.summary.ratings.good, 1)
    assert.equal(p.summary.ratings.hard, 1)
    assert.equal(p.summary.firstAt, '2026-12-31T02:58:10.000Z')
    assert.ok(p.daily['2026-12-31'])
    assert.ok(p.scheduling[SRS_KEY].cards['t-easy-001'])
    assert.equal(p.scheduling[SRS_KEY].cards['t-easy-001'].phase, 'review')
    // deterministic re-export (same event ids)
    const again = portableProgressFromBackup(backup, { collectionRef: ref, problemHashes: hashes })
    assert.deepEqual(again.doc.profiles[0].attempts.map((a) => a.eventId), p.attempts.map((a) => a.eventId))
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('import progress adds new profiles, keeps existing users, and round-trips event ids', () => {
  const { root, problemsDir } = writeFixture()
  try {
    const { outDir } = buildBundle(problemsDir, root)
    const bundle = readCollectionBundle(outDir)
    const hashes = problemHashesFromBundle(bundle)
    const ref = { id: bundle.collection.id, bundleVersion: bundle.collection.bundleVersion }
    const { backup: srcBackup } = storeBackup()
    const { doc } = portableProgressFromBackup(srcBackup, { collectionRef: ref, problemHashes: hashes })

    const t1 = Date.parse('2026-12-31T04:00:00Z')
    const targetStore = defaultStore('en', t1)
    targetStore.users[0].name = 'Alice' // force a name collision on import
    const targetBackup = makeBackup(targetStore, t1)
    const { backup: merged, report } = mergePortableProgressIntoBackup(targetBackup, doc, { problemHashes: hashes, collectionRef: ref, now: t1 })
    assert.equal(report.profilesAdded, 1)
    assert.equal(report.attemptsImported, 2)
    assert.equal(report.attemptsSkippedHashMismatch, 0)
    assert.equal(report.cardsImported, 1)
    const store = parseBackup(merged)
    assert.ok(store)
    assert.equal(store.users.length, 2)
    assert.ok(store.users.some((u) => u.name === 'Alice'))
    const importedUser = store.users.find((u) => u.name === 'Alice (imported)')
    assert.ok(importedUser)
    const ip = store.progress[importedUser.id]
    assert.equal(ip.history.length, 2)
    assert.equal(ip.stats.attempts, 2)
    assert.equal(ip.stats.ratings.good, 1)
    assert.equal(ip.stats.ratings.hard, 1)
    assert.equal(ip.cards['t-easy-001'].phase, 'review')
    assert.equal(ip.daily['2026-12-31'].solved, 2)
    // the existing profile is untouched
    assert.equal(Object.keys(store.progress[store.users.find((u) => u.name === 'Alice').id].cards).length, 0)
    // re-export the imported profile -> same attempt event ids
    const again = portableProgressFromBackup(merged, { collectionRef: ref, problemHashes: hashes })
    const back = again.doc.profiles.find((x) => x.name === 'Alice (imported)')
    assert.deepEqual(back.attempts.map((a) => a.eventId), doc.profiles[0].attempts.map((a) => a.eventId))
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('progress import skips hash mismatches / unknown problems and reports them', () => {
  const { root, problemsDir } = writeFixture()
  try {
    const { outDir } = buildBundle(problemsDir, root)
    const bundle = readCollectionBundle(outDir)
    const hashes = problemHashesFromBundle(bundle)
    const { backup: srcBackup } = storeBackup()
    const { doc } = portableProgressFromBackup(srcBackup, { problemHashes: hashes })
    doc.profiles[0].attempts[0].problemSha256 = '0'.repeat(64)
    doc.profiles[0].attempts[1].problemId = 'no-such-problem'
    const t1 = Date.parse('2026-12-31T05:00:00Z')
    const { backup: merged, report } = mergePortableProgressIntoBackup(makeBackup(defaultStore('en', t1), t1), doc, { problemHashes: hashes })
    assert.equal(report.profilesAdded, 1)
    assert.equal(report.attemptsImported, 0)
    assert.equal(report.attemptsSkippedHashMismatch, 1)
    assert.equal(report.attemptsSkippedUnresolved, 1)
    const store = parseBackup(merged)
    const ip = store.progress[store.users.find((u) => u.name === 'Alice').id]
    assert.equal(ip.history.length, 0)
    // summary is still the recorded all-time aggregate from the source
    assert.equal(ip.stats.attempts, 2)
    // malformed documents are refused
    assert.throws(() => mergePortableProgressIntoBackup(makeBackup(defaultStore('en', t1), t1), { format: 'nope', formatVersion: 1, profiles: [] }), /tsumego.progress/)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
