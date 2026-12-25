import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseNextId, PICK_MODES, RANDOM_NEW_PROBABILITY } from '../src/selection.js'
import { dayKey, DAY } from '../src/srs.js'

const NOW = new Date(2026, 11, 25, 10, 0, 0).getTime()
const TODAY = dayKey(NOW)
const PROBLEMS = Array.from({ length: 8 }, (_, i) => ({ id: `p${i + 1}` }))
const ids = (n) => Array.from({ length: n }, (_, i) => `p${i + 1}`)

const review = (due, extra = {}) => ({ phase: 'review', interval: 1, ease: 2.5, reps: 1, lapses: 0, introducedOn: '2026-12-01', due, ...extra })
const prog = (cards = {}, prefs = {}) => ({ cards, prefs: { newPerDay: 10, pickMode: 'sequence', ...prefs } })

function seededRng(seed = 123456789) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}
function seqRng(values) {
  let i = 0
  return () => values[Math.min(i++, values.length - 1)]
}

test('constants: two pick modes, random new-problem probability is 0.75', () => {
  assert.deepEqual(PICK_MODES, ['sequence', 'random'])
  assert.equal(RANDOM_NEW_PROBABILITY, 0.75)
})

test('sequence mode picks eligible cards in bank order (due reviews + new cards within allowance)', () => {
  // p3 due now, p1/p2/p4 unseen, limit 2 → fresh = p1,p2 → eligible {p1,p2,p3} → lowest index p1
  let cards = { p3: review(NOW - 1000) }
  let p = prog(cards, { newPerDay: 2 })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'sequence' }), 'p1')

  // skip p1 → fresh = p2,p4 → lowest is p2
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'sequence', skipped: new Set(['p1']) }), 'p2')

  // due cards are also ordered by bank number, not due date: p5 is older but p2 has lower index
  cards = { p1: review(NOW + DAY, { introducedOn: TODAY }) }
  for (const id of ['p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']) cards[id] = review(NOW + DAY, { introducedOn: '2026-12-01' })
  cards.p2 = review(NOW - 1000, { introducedOn: '2026-12-01' })
  cards.p5 = review(NOW - 99999, { introducedOn: '2026-12-01' })
  p = prog(cards, { newPerDay: 1 }) // allowance used up → no new cards; due = p2,p5 → p2
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'sequence' }), 'p2')

  // a new low-number card beats a due high-number card
  cards = { p6: review(NOW - 1000) }
  p = prog(cards, { newPerDay: 1 })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'sequence' }), 'p1')

  // unknown mode falls back to sequence
  p = prog({}, { pickMode: 'whatever' })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'whatever' }), 'p1')
})

test('sequence mode respects the daily new allowance; due cards still appear after it is used up', () => {
  const cards = {
    p1: review(NOW + DAY, { introducedOn: TODAY }),
    p2: review(NOW + DAY, { introducedOn: TODAY }),
    p5: review(NOW - 100, { introducedOn: '2026-12-01' }),
  }
  let p = prog(cards, { newPerDay: 2 })
  // introduced today = 2 → no fresh cards; only due p5 eligible
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'sequence' }), 'p5')
  // without due cards → nothing
  p = prog({ p1: cards.p1, p2: cards.p2 }, { newPerDay: 2 })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'sequence' }), null)
  // unlimited new (0 = all)
  p = prog({}, { newPerDay: 0 })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'sequence' }), 'p1')
})

test('random mode: 75% new pool / 25% review pool when both are available', () => {
  const cards = {
    p2: review(NOW - 1, { mistakesTotal: 0 }), // due, weight 1
    p3: review(NOW + DAY, { mistakesTotal: 3 }), // mistake, weight 4
    p4: review(NOW + DAY, { mistakesTotal: 1 }), // mistake, weight 2
    p5: { ...review(NOW - 100, { mistakesTotal: 1 }), phase: 'learning' }, // due, weight 2
  }
  const p = prog(cards) // unseen: p1, p6, p7, p8
  const opts = { problems: PROBLEMS, progress: p, now: NOW, mode: 'random' }

  // pool coin < 0.75 → new pool; second draw picks the index uniformly p1,p6,p7,p8
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.2, 0.0]) }), 'p1')
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.2, 0.3]) }), 'p6')
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.2, 0.99]) }), 'p8')

  // pool coin >= 0.75 → review pool, weighted: p2(1), p3(4), p4(2), p5(2), total 9
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.05]) }), 'p2')
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.3]) }), 'p3')
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.6]) }), 'p4')
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.9]) }), 'p5')

  // boundary: exactly 0.75 goes to review; just below goes to new
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.75, 0.0]) }), 'p2')
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.749999, 0.0]) }), 'p1')
})

test('random mode: review pool contains due cards + mistake cards, weighted by 1+mistakes', () => {
  const cards = {
    p1: review(NOW + DAY, { mistakesTotal: 0 }), // not due, no mistakes → excluded
    p2: review(NOW + DAY, { mistakesTotal: 2 }), // mistake, weight 3
    p3: review(NOW - 10, { mistakesTotal: 0 }), // due clean, weight 1
  }
  // unseen: p4..p8 (5 new cards)
  let p = prog(cards)
  const opts = { problems: PROBLEMS, progress: p, now: NOW, mode: 'random' }
  // review pool = p2(3), p3(1); total 4 → r=.1 → p2, r=.8 → p3
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.1]) }), 'p2')
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.8]) }), 'p3')
  // a mistake card that is not due can still be picked (25% pool) even though SRS due is in the future
  // roundDone excludes non-due mistake cards, but NOT due cards (short-term learning steps may return)
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.1]), roundDone: new Set(['p2']) }), 'p3')
  // p3 is due: still eligible even when marked roundDone
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.5]), roundDone: new Set(['p3']) }), 'p2')
  // skipped cards are never picked
  assert.equal(chooseNextId({ ...opts, rng: seqRng([0.8, 0.1]), skipped: new Set(['p2']) }), 'p3')
  // if only skipped mistake cards remain and no due/no new → null
  const onlyMistake = { p2: review(NOW + DAY, { mistakesTotal: 2 }) }
  assert.equal(chooseNextId({
    problems: PROBLEMS, progress: prog(onlyMistake), now: NOW, mode: 'random',
    skipped: new Set(ids(8).filter((x) => x !== 'p2')), roundDone: new Set(['p2']),
  }), null)
})

test('random mode: fallbacks when a pool is empty, and new allowance is respected', () => {
  // no review cards at all → new 100%
  let p = prog({})
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'random', rng: seqRng([0.0]) }), 'p1')
  // no unseen new cards → review 100% (p2 due)
  p = prog({ p2: review(NOW - 1) })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'random', rng: seqRng([0.01, 0.0]), skipped: new Set(ids(8).filter((x) => x !== 'p2')) }), 'p2')
  // every card exists; only p2 is due; new pool empty
  const allCards = {}
  for (const id of ids(8)) allCards[id] = review(NOW + DAY, { introducedOn: '2026-12-01' })
  allCards.p2 = review(NOW - 1, { introducedOn: '2026-12-01' })
  p = prog(allCards)
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'random', rng: seqRng([0.01, 0.0]) }), 'p2')

  // daily new allowance used up → new pool empty even though unseen cards remain
  p = prog({ p1: review(NOW + DAY, { introducedOn: TODAY }), p2: review(NOW - 1, { introducedOn: '2026-12-01' }) }, { newPerDay: 1 })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'random', rng: seqRng([0.01, 0.0]) }), 'p2')
  // same cards but p1 not introduced today → allowance still 1 → new pool available (p3..p8)
  p = prog({ p1: review(NOW + DAY, { introducedOn: '2026-12-01' }), p2: review(NOW - 1, { introducedOn: '2026-12-01' }) }, { newPerDay: 1 })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'random', rng: seqRng([0.01, 0.0]) }), 'p3')
  // nothing eligible
  p = prog({ p1: review(NOW + DAY, { introducedOn: TODAY }) }, { newPerDay: 1 })
  assert.equal(chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'random', rng: seqRng([0.1, 0.1]) }), null)
})

test('random mode: statistical check over 20k draws → ~75% new, review picks weighted by mistakes', () => {
  const cards = {
    p2: review(NOW - 1, { mistakesTotal: 0 }), // weight 1
    p3: review(NOW + DAY, { mistakesTotal: 3 }), // mistake weight 4
    p4: review(NOW + DAY, { mistakesTotal: 1 }), // mistake weight 2
    p5: review(NOW - 100, { mistakesTotal: 1 }), // due weight 2
  }
  const p = prog(cards)
  const rng = seededRng(987654321)
  const N = 20000
  const counts = {}
  const newIds = new Set(['p1', 'p6', 'p7', 'p8'])
  let newCount = 0
  for (let i = 0; i < N; i += 1) {
    const id = chooseNextId({ problems: PROBLEMS, progress: p, now: NOW, mode: 'random', rng })
    counts[id] = (counts[id] || 0) + 1
    if (newIds.has(id)) newCount += 1
  }
  assert.ok(Math.abs(newCount / N - 0.75) < 0.015, `new share ~75%: ${newCount / N}`)
  const reviewTotal = N - newCount
  const expectShare = { p2: 1 / 9, p3: 4 / 9, p4: 2 / 9, p5: 2 / 9 }
  for (const [id, share] of Object.entries(expectShare)) {
    assert.ok(Math.abs((counts[id] || 0) / reviewTotal - share) < 0.03, `${id} share ~${share}: ${(counts[id] || 0) / reviewTotal}`)
  }
  // new picks are uniform over the 4 unseen problems
  for (const id of newIds) assert.ok(Math.abs((counts[id] || 0) / newCount - 0.25) < 0.03, `${id} new share ~25%: ${(counts[id] || 0) / newCount}`)
})
