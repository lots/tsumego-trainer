import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultStore, addUser, renameUser, deleteUser, setActiveUser, validateUserName,
  emptyProgress, recordAttempt, performanceSummary, buildLeaderboard, normalizeStore, migrateV1, parseBackup,
  makeBackup, loadStore, saveStore, pruneUnknownProblems,
  STORAGE_KEY, LEGACY_STORAGE_KEY, USER_NAME_MAX, NEW_OPTIONS, DEFAULT_ENGINE_SETTINGS,
} from '../src/users.js'
import { dayKey } from '../src/srs.js'

const NOW = new Date(2026, 11, 24, 20, 0, 0).getTime()
const TODAY = dayKey(NOW)

function fakeStorage(initial = {}) {
  const m = new Map(Object.entries(initial))
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    removeItem: (k) => { m.delete(k) },
    dump: () => Object.fromEntries(m),
  }
}

test('defaultStore: one local user with independent empty progress', () => {
  const s = defaultStore('en', NOW)
  assert.equal(s.version, 2)
  assert.equal(s.users.length, 1)
  assert.equal(s.users[0].name, 'Player 1')
  assert.equal(s.activeUserId, s.users[0].id)
  assert.match(s.users[0].id, /^u-/)
  assert.deepEqual(s.settings, { language: 'auto', view: 'crop', theme: 'light', showReport: true, virtualCollections: [], engine: { ...DEFAULT_ENGINE_SETTINGS } })
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }] }, 'en').settings.theme, 'light')
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], settings: { theme: 'dark' } }, 'en').settings.theme, 'dark')
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], settings: { theme: 'neon' } }, 'en').settings.theme, 'light')
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], settings: { theme: 'medium' } }, 'en').settings.theme, 'medium')
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], settings: { showReport: false } }, 'en').settings.showReport, false)
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], settings: { showReport: 'no' } }, 'en').settings.showReport, true)
  const virtual = normalizeStore({
    version: 2, users: [{ id: 'u1', name: 'A' }],
    settings: { virtualCollections: [
      { id: 'virtual-ko', name: 'Ko themes', tags: ['ko', 'ko', '  '], match: 'all' },
      { id: 'bad id', name: 'Broken', tags: ['ko'] },
      { id: 'virtual-empty', name: 'Empty', tags: [] },
    ] },
  }, 'en').settings.virtualCollections
  assert.deepEqual(virtual, [{ id: 'virtual-ko', name: 'Ko themes', tags: ['ko'], match: 'all' }])
  const p = s.progress[s.activeUserId]
  assert.deepEqual(p.cards, {})
  assert.deepEqual(p.daily, {})
  assert.deepEqual(p.history, [])
  assert.equal(p.prefs.newPerDay, 10)
  assert.equal(p.prefs.pickMode, 'sequence')
  assert.equal(p.prefs.collection, 'all')
  assert.equal(p.stats.attempts, 0)
  assert.equal(defaultStore('zh-CN', NOW).users[0].name, '棋友 1')
})

test('addUser + name validation + rename', () => {
  const s = defaultStore('en', NOW)
  const a = addUser(s, '  Alice  ')
  assert.equal(a.name, 'Alice')
  assert.notEqual(a.id, s.users[0].id)
  assert.ok(s.progress[a.id])
  assert.equal(s.activeUserId, s.users[0].id, 'addUser alone does not switch')
  assert.equal(validateUserName(s, ''), 'userNameEmpty')
  assert.equal(validateUserName(s, '   '), 'userNameEmpty')
  assert.equal(validateUserName(s, 'x'.repeat(USER_NAME_MAX + 1)), 'userNameLong')
  assert.equal(validateUserName(s, 'x'.repeat(USER_NAME_MAX)), null)
  assert.equal(validateUserName(s, 'alice'), 'userNameDup')
  assert.equal(validateUserName(s, 'Alice'), 'userNameDup')
  assert.equal(validateUserName(s, 'alice', a.id), null, 'renaming the same user keeps its own name')
  assert.equal(validateUserName(s, '  Bob  '), null)
  assert.equal(renameUser(s, a.id, '  Alice Smith ').name, 'Alice Smith')
  assert.equal(s.users.find((u) => u.id === a.id).name, 'Alice Smith')
  assert.equal(renameUser(s, 'missing', 'X'), null)
  assert.equal(a.color !== s.users[0].color || s.users.length < 3, true)
})

test('setActiveUser / deleteUser keep the active user valid', () => {
  const s = defaultStore('en', NOW)
  const first = s.users[0]
  const a = addUser(s, 'Alice')
  const b = addUser(s, 'Bob')
  assert.equal(setActiveUser(s, a.id), true)
  assert.equal(s.activeUserId, a.id)
  assert.equal(setActiveUser(s, 'nope'), false)
  assert.equal(s.activeUserId, a.id)
  // delete a non-active user: active stays, progress removed
  assert.equal(deleteUser(s, b.id), true)
  assert.equal(s.activeUserId, a.id)
  assert.equal(s.progress[b.id], undefined)
  assert.equal(s.users.length, 2)
  // delete the active user: falls to the remaining user
  assert.equal(deleteUser(s, a.id), true)
  assert.equal(s.users.length, 1)
  assert.equal(s.activeUserId, first.id)
  assert.equal(deleteUser(s, 'missing'), false)
  // deleting the last user creates a fresh default user
  assert.equal(deleteUser(s, first.id), true)
  assert.equal(s.users.length, 1)
  assert.equal(s.users[0].name, 'Player 1')
  assert.equal(s.activeUserId, s.users[0].id)
  assert.deepEqual(s.progress[s.activeUserId].cards, {})
})

test('recordAttempt tracks stats, daily aggregates, history and per-card counters', () => {
  const s = defaultStore('en', NOW)
  const uid = s.activeUserId
  const p = s.progress[uid]
  p.cards['p1'] = { phase: 'review', interval: 1, ease: 2.5, due: NOW + 86400000, lapses: 0, reps: 1, introducedOn: TODAY }

  recordAttempt(p, { problemId: 'p1', ts: NOW, rating: 'good', clean: true, revealed: false, mistakes: 0, hints: 0, elapsedMs: 12000, wasNew: true })
  let st = p.stats
  assert.equal(st.attempts, 1)
  assert.equal(st.clean, 1)
  assert.equal(st.revealed, 0)
  assert.equal(st.timed, 1)
  assert.equal(st.totalMs, 12000)
  assert.equal(st.ratings.good, 1)
  assert.equal(st.firstAt, NOW)
  assert.equal(st.lastAt, NOW)
  assert.equal(p.daily[TODAY].solved, 1)
  assert.equal(p.daily[TODAY].clean, 1)
  assert.equal(p.daily[TODAY].newCards, 1)
  assert.equal(p.history.length, 1)
  assert.deepEqual(p.history[0], { problemId: 'p1', ts: NOW, rating: 'good', clean: true, revealed: false, mistakes: 0, hints: 0, elapsedMs: 12000, wasNew: true })
  assert.equal(p.cards.p1.attempts, 1)
  assert.equal(p.cards.p1.cleanCount, 1)
  assert.equal(p.cards.p1.timeMsTotal, 12000)
  assert.equal(p.cards.p1.timedCount, 1)
  assert.equal(p.cards.p1.lastAttemptAt, NOW)

  // second, messy attempt
  const t2 = NOW + 60000
  recordAttempt(p, { problemId: 'p1', ts: t2, rating: 'again', clean: false, revealed: false, mistakes: 2, hints: 1, elapsedMs: 5000, wasNew: false })
  st = p.stats
  assert.equal(st.attempts, 2)
  assert.equal(st.clean, 1)
  assert.equal(st.mistakes, 2)
  assert.equal(st.hints, 1)
  assert.equal(st.timed, 2)
  assert.equal(st.totalMs, 17000)
  assert.equal(st.ratings.good, 1)
  assert.equal(st.ratings.again, 1)
  assert.equal(p.daily[TODAY].solved, 2)
  assert.equal(p.daily[TODAY].clean, 1)
  assert.equal(p.daily[TODAY].newCards, 1)
  assert.equal(p.daily[TODAY].reviews, 1)
  assert.equal(p.daily[TODAY].again, 1)
  assert.equal(p.daily[TODAY].mistakes, 2)
  assert.equal(p.daily[TODAY].hints, 1)
  assert.equal(p.cards.p1.attempts, 2)
  assert.equal(p.cards.p1.mistakesTotal, 2)
  assert.equal(p.cards.p1.hintsTotal, 1)
  assert.equal(p.cards.p1.timeMsTotal, 17000)

  // revealed attempt: counted as an attempt, but not into timing or clean
  recordAttempt(p, { problemId: 'p1', ts: t2 + 1000, rating: 'hard', clean: false, revealed: true, mistakes: 0, hints: 0, elapsedMs: null, wasNew: false })
  st = p.stats
  assert.equal(st.attempts, 3)
  assert.equal(st.revealed, 1)
  assert.equal(st.timed, 2)
  assert.equal(st.totalMs, 17000)
  assert.equal(st.ratings.hard, 1)
  assert.equal(p.history.length, 3)
  assert.equal(p.history[2].revealed, true)
  assert.equal(p.history[2].elapsedMs, null)

  const perf = performanceSummary(p, NOW)
  assert.equal(perf.attempts, 3)
  assert.equal(perf.clean, 1)
  assert.equal(perf.cleanRate, 1 / 3)
  assert.equal(perf.avgMs, 8500)
  assert.equal(perf.mistakes, 2)
  assert.equal(perf.hints, 1)
  assert.equal(perf.revealed, 1)
  assert.equal(perf.daysActive, 1)
  assert.equal(perf.streak, 1)
  assert.equal(perf.solvedToday, 3)
  assert.deepEqual(perf.ratings, { again: 1, hard: 1, good: 1, easy: 0 })
})

test('history is capped at 500; performanceSummary of an empty progress is safe', () => {
  const p = emptyProgress()
  const perf = performanceSummary(p, NOW)
  assert.equal(perf.attempts, 0)
  assert.equal(perf.cleanRate, null)
  assert.equal(perf.avgMs, null)
  assert.equal(perf.streak, 0)
  for (let i = 0; i < 505; i += 1) {
    recordAttempt(p, { problemId: 'p1', ts: NOW + i * 1000, rating: 'good', clean: true, revealed: false, mistakes: 0, hints: 0, elapsedMs: 1000, wasNew: i === 0 })
  }
  assert.equal(p.history.length, 500)
  assert.equal(p.history[0].ts, NOW + 5000)
  assert.equal(p.history[499].ts, NOW + 504000)
  assert.equal(p.stats.attempts, 505)
  // second day updates streak/days active
  recordAttempt(p, { problemId: 'p1', ts: NOW + 86400000, rating: 'good', clean: true, revealed: false, mistakes: 0, hints: 0, elapsedMs: 1000, wasNew: false })
  const perf2 = performanceSummary(p, NOW + 86400000)
  assert.equal(perf2.daysActive, 2)
  assert.equal(perf2.streak, 2)
})

test('buildLeaderboard ranks users by distinct solved problems, then clean rate / streak / attempts, ignoring unknown cards', () => {
  const s = defaultStore('en', NOW)
  const player1 = s.users[0]
  const alice = addUser(s, 'Alice')
  const bob = addUser(s, 'Bob')
  const attempt = (prog, id, clean, rating) => {
    prog.cards[id] = prog.cards[id] || { phase: 'review', reps: 1 }
    recordAttempt(prog, { problemId: id, ts: NOW, rating, clean, revealed: false, mistakes: clean ? 0 : 1, hints: 0, elapsedMs: 1000, wasNew: false })
  }
  // Alice: 2 distinct solved in 2 attempts, 1 clean (50%), streak 1
  attempt(s.progress[alice.id], 'p1', true, 'good')
  attempt(s.progress[alice.id], 'p2', false, 'hard')
  // Bob: 2 distinct solved in 4 attempts, 2 clean (50%), streak 1 → wins the attempts tie-break
  attempt(s.progress[bob.id], 'p1', true, 'good')
  attempt(s.progress[bob.id], 'p1', false, 'hard')
  attempt(s.progress[bob.id], 'p2', true, 'good')
  attempt(s.progress[bob.id], 'p2', false, 'hard')
  // unknown/removed problem ids never inflate a row
  s.progress[alice.id].cards['not-in-bank'] = { phase: 'review', reps: 1, attempts: 1 }
  const rows = buildLeaderboard(s, [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }, { id: 'p4' }], NOW)
  assert.deepEqual(rows.map((r) => r.name), ['Bob', 'Alice', 'Player 1'])
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3])
  assert.equal(rows[0].solved, 2)
  assert.equal(rows[1].solved, 2, 'the unknown card is ignored')
  assert.equal(rows[0].cleanRate, 0.5)
  assert.equal(rows[1].cleanRate, 0.5)
  assert.equal(rows[0].streak, 1)
  assert.equal(rows[0].attempts, 4)
  assert.equal(rows[1].attempts, 2)
  assert.equal(rows[2].solved, 0)
  assert.equal(rows[2].attempts, 0)
  assert.equal(rows[2].cleanRate, null)
  assert.equal(rows[0].userId, bob.id)
  assert.equal(rows[1].userId, alice.id)
  assert.equal(rows[2].userId, player1.id)
  assert.ok(!('index' in rows[0]))
  assert.deepEqual(buildLeaderboard(s, [], NOW).map((r) => r.solved), [0, 0, 0])
})

test('v1 store migrates: one user, cards/daily/prefs + language/view preserved', () => {
  const v1 = {
    version: 1, createdAt: NOW - 10 * 86400000,
    cards: {
      p1: { phase: 'review', due: NOW + 86400000, interval: 2, ease: 2.5, reps: 3, lapses: 0, introducedOn: '2026-12-01', lastRating: 'good', lastReviewedAt: NOW - 2 * 86400000 },
      p2: { phase: 'learning', due: NOW + 60000, interval: 0, ease: 2.5, reps: 1, lapses: 0, introducedOn: TODAY, lastRating: 'again', lastReviewedAt: NOW },
    },
    daily: {
      '2026-12-23': { solved: 2, clean: 1, newCards: 2, again: 0 },
      [TODAY]: { solved: 1, clean: 1 },
    },
    settings: { newPerDay: 20, language: 'zh', view: 'full' },
  }
  const s = normalizeStore(v1, 'en')
  assert.equal(s.version, 2)
  assert.equal(s.users.length, 1)
  assert.equal(s.users[0].name, 'Player 1')
  assert.equal(s.activeUserId, s.users[0].id)
  assert.equal(s.settings.language, 'zh')
  assert.equal(s.settings.view, 'full')
  const p = s.progress[s.activeUserId]
  assert.equal(p.prefs.newPerDay, 20)
  assert.equal(Object.keys(p.cards).length, 2)
  assert.equal(p.cards.p1.phase, 'review')
  assert.equal(p.cards.p1.reps, 3)
  assert.equal(p.cards.p1.interval, 2)
  assert.equal(p.cards.p1.attempts, 0)
  assert.equal(p.cards.p2.phase, 'learning')
  assert.equal(p.daily['2026-12-23'].solved, 2)
  assert.equal(p.stats.attempts, 3)
  assert.equal(p.stats.clean, 2)
  assert.deepEqual(p.history, [])
  // migrateV1 directly returns the same shape
  assert.equal(migrateV1(v1, 'zh').users[0].name, '棋友 1')
  // garbage input
  assert.equal(normalizeStore(null, 'en'), null)
  assert.equal(normalizeStore({ version: 99 }, 'en'), null)
})

test('loadStore prefers v2, migrates legacy v1, and falls back to a fresh store', () => {
  // empty storage → fresh default with one user
  let st = fakeStorage()
  let s = loadStore(st, 'en')
  assert.equal(s.users.length, 1)
  assert.equal(s.version, 2)
  assert.equal(st.getItem(STORAGE_KEY), null)
  // legacy only → migrated and written to v2
  const legacy = {
    version: 1, cards: { p1: { phase: 'review', due: NOW + 86400000, interval: 1, ease: 2.5, reps: 1, lapses: 0, introducedOn: TODAY, lastRating: 'good', lastReviewedAt: NOW } },
    daily: { [TODAY]: { solved: 1, clean: 1 } }, settings: { newPerDay: 15, language: 'en', view: 'crop' },
  }
  st = fakeStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(legacy) })
  s = loadStore(st, 'en')
  assert.equal(s.version, 2)
  assert.equal(s.users.length, 1)
  assert.ok(s.progress[s.activeUserId].cards.p1)
  assert.equal(s.progress[s.activeUserId].prefs.newPerDay, 15)
  assert.ok(st.getItem(STORAGE_KEY), 'migrated store written to v2 key')
  assert.equal(JSON.parse(st.getItem(STORAGE_KEY)).version, 2)
  // v2 now wins over legacy
  s.users[0].name = 'Changed'
  saveStore(st, s)
  assert.equal(loadStore(st, 'en').users[0].name, 'Changed')
  // corrupt v2 + corrupt legacy → fresh
  st = fakeStorage({ [STORAGE_KEY]: '{broken', [LEGACY_STORAGE_KEY]: 'also broken' })
  s = loadStore(st, 'en')
  assert.equal(s.users.length, 1)
  assert.equal(s.users[0].name, 'Player 1')
})

test('normalizeStore repairs v2 data: missing progress, invalid active user, duplicate ids', () => {
  const s = defaultStore('en', NOW)
  const first = s.users[0]
  const a = addUser(s, 'Alice')
  s.activeUserId = 'does-not-exist'
  delete s.progress[a.id]
  const raw = JSON.parse(JSON.stringify(s))
  raw.users.push({ id: first.id, name: 'Clone' })
  const n = normalizeStore(raw, 'en')
  assert.equal(n.version, 2)
  assert.ok(n.users.length >= 2)
  assert.equal(new Set(n.users.map((u) => u.id)).size, n.users.length, 'ids unique after repair')
  assert.ok(n.users.some((u) => u.name === 'Alice'))
  for (const u of n.users) assert.ok(n.progress[u.id], 'every user has a progress entry')
  assert.ok(n.users.some((u) => u.id === n.activeUserId), 'active user valid')
  // missing everything still yields one default user
  const empty = normalizeStore({ version: 2 }, 'en')
  assert.equal(empty.users.length, 1)
  assert.equal(empty.progress[empty.activeUserId].prefs.newPerDay, 10)
  // bad prefs fall back to 10
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], progress: { u1: { prefs: { newPerDay: 99 } } } }, 'en').progress.u1.prefs.newPerDay, 10)
  // a valid custom pref survives
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], progress: { u1: { prefs: { newPerDay: 30 } } } }, 'en').progress.u1.prefs.newPerDay, 30)
  // pickMode: default sequence; random survives; junk falls back
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], progress: { u1: {} } }, 'en').progress.u1.prefs.pickMode, 'sequence')
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], progress: { u1: { prefs: { pickMode: 'random' } } } }, 'en').progress.u1.prefs.pickMode, 'random')
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], progress: { u1: { prefs: { pickMode: 'nonsense' } } } }, 'en').progress.u1.prefs.pickMode, 'sequence')
  // training collection: default all; a valid set id survives; junk falls back
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], progress: { u1: {} } }, 'en').progress.u1.prefs.collection, 'all')
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], progress: { u1: { prefs: { collection: 'ggg-hard' } } } }, 'en').progress.u1.prefs.collection, 'ggg-hard')
  assert.equal(normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], progress: { u1: { prefs: { collection: 'bad set!' } } } }, 'en').progress.u1.prefs.collection, 'all')
})

test('backup round trip, legacy backup parsing, invalid data', () => {
  const s = defaultStore('en', NOW)
  const a = addUser(s, 'Alice')
  setActiveUser(s, a.id)
  recordAttempt(s.progress[a.id], { problemId: 'p1', ts: NOW, rating: 'good', clean: true, revealed: false, mistakes: 0, hints: 0, elapsedMs: 2000, wasNew: true })
  const backup = makeBackup(s, NOW)
  assert.equal(backup.app, 'tsumego-trainer')
  assert.equal(backup.version, 2)
  const parsed = parseBackup(JSON.parse(JSON.stringify(backup)), 'en')
  assert.equal(parsed.users.length, 2)
  assert.equal(parsed.activeUserId, a.id)
  assert.equal(parsed.progress[a.id].stats.attempts, 1)
  assert.equal(parsed.progress[a.id].history[0].problemId, 'p1')
  // legacy v1 backup file
  const legacy = parseBackup({ app: 'tsumego-trainer', version: 1, store: { version: 1, cards: {}, daily: {}, settings: { newPerDay: 15, language: 'en', view: 'crop' } } }, 'en')
  assert.ok(legacy && legacy.version === 2 && legacy.users.length === 1)
  assert.equal(legacy.progress[legacy.activeUserId].prefs.newPerDay, 15)
  // invalid payloads
  for (const bad of [null, undefined, 42, {}, { store: {} }, { store: { version: 99 } }, 'nope', []]) {
    assert.equal(parseBackup(bad, 'en'), null, `reject ${JSON.stringify(bad)}`)
  }
})

test('pruneUnknownProblems drops cards and history for problems outside the deck', () => {
  const s = defaultStore('en', NOW)
  const p = s.progress[s.activeUserId]
  p.cards.p1 = { phase: 'review', interval: 1 }
  p.cards.zzz = { phase: 'review', interval: 1 }
  p.history = [
    { problemId: 'p1', ts: NOW, rating: 'good', clean: true, revealed: false, mistakes: 0, hints: 0, elapsedMs: 1000, wasNew: true },
    { problemId: 'zzz', ts: NOW, rating: 'good', clean: true, revealed: false, mistakes: 0, hints: 0, elapsedMs: 1000, wasNew: true },
  ]
  pruneUnknownProblems(s, (id) => ['p1', 'p2'].includes(id))
  assert.deepEqual(Object.keys(p.cards), ['p1'])
  assert.equal(p.history.length, 1)
  assert.equal(p.history[0].problemId, 'p1')
})

test('new-per-day option list stays in sync with the validator', () => {
  assert.deepEqual(NEW_OPTIONS, [5, 10, 15, 20, 30, 50, 0])
})
