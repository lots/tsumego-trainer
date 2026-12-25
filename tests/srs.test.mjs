import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MINUTE, DAY, RATINGS, DEFAULT_EASE, MIN_EASE, MAX_EASE,
  applyRating, previewDelays, buildQueue, dayKey, computeStreak, normalizeCard, isDue, emptyCard,
} from '../src/srs.js'

const NOW = new Date(2026, 11, 24, 20, 0, 0).getTime()
const TODAY = dayKey(NOW)

test('new card ratings: good graduates 1d, easy 3d, again 1min learning, hard 6min learning', () => {
  let c = applyRating(undefined, 'again', NOW, TODAY)
  assert.equal(c.phase, 'learning')
  assert.equal(c.due, NOW + MINUTE)
  assert.equal(c.interval, 0)
  assert.equal(c.introducedOn, TODAY)
  assert.equal(c.reps, 1)
  assert.equal(c.lastRating, 'again')

  c = applyRating(undefined, 'hard', NOW, TODAY)
  assert.equal(c.phase, 'learning')
  assert.equal(c.due, NOW + 6 * MINUTE)

  c = applyRating(undefined, 'good', NOW, TODAY)
  assert.equal(c.phase, 'review')
  assert.equal(c.interval, 1)
  assert.equal(c.due, NOW + DAY)
  assert.equal(c.introducedOn, TODAY)
  assert.equal(c.ease, DEFAULT_EASE)

  c = applyRating(undefined, 'easy', NOW, TODAY)
  assert.equal(c.phase, 'review')
  assert.equal(c.interval, 3)
  assert.equal(c.due, NOW + 3 * DAY)
  assert.ok(Math.abs(c.ease - (DEFAULT_EASE + 0.15)) < 1e-9)
})

test('learning card: again/hard stay in learning, good/easy graduate', () => {
  const learning = applyRating(undefined, 'again', NOW, TODAY)
  let c = applyRating(learning, 'again', NOW + 60000, TODAY)
  assert.equal(c.phase, 'learning')
  assert.equal(c.due, NOW + 60000 + MINUTE)
  c = applyRating(learning, 'hard', NOW, TODAY)
  assert.equal(c.phase, 'learning')
  assert.equal(c.due, NOW + 6 * MINUTE)
  c = applyRating(learning, 'good', NOW, TODAY)
  assert.equal(c.phase, 'review')
  assert.equal(c.interval, 1)
  assert.equal(c.due, NOW + DAY)
  c = applyRating(learning, 'easy', NOW, TODAY)
  assert.equal(c.phase, 'review')
  assert.equal(c.interval, 3)
  assert.equal(c.introducedOn, TODAY)
})

test('review card intervals: good multiplies by ease, easy adds ease, hard grows 1.2x', () => {
  const base = { phase: 'review', due: NOW, interval: 10, ease: 2.5, reps: 3, introducedOn: '2026-12-01' }
  let c = applyRating(base, 'good', NOW)
  assert.equal(c.phase, 'review')
  assert.equal(c.interval, 25) // round(10 * 2.5)
  assert.equal(c.due, NOW + 25 * DAY)
  assert.equal(c.ease, 2.5)

  c = applyRating(base, 'easy', NOW)
  assert.equal(c.interval, Math.round(10 * 2.5 * 1.3)) // 33
  assert.equal(c.ease, 2.65)

  c = applyRating(base, 'hard', NOW)
  assert.equal(c.interval, 12) // round(10 * 1.2)
  assert.equal(c.ease, 2.35)
  assert.equal(c.phase, 'review')
  assert.equal(c.interval > 0, true)
})

test('review card: again lapses into learning with reduced ease, due in 1 minute', () => {
  const base = { phase: 'review', due: NOW, interval: 25, ease: 2.5, reps: 5, lapses: 0, introducedOn: '2026-12-01' }
  const c = applyRating(base, 'again', NOW)
  assert.equal(c.phase, 'learning')
  assert.equal(c.interval, 0)
  assert.equal(c.due, NOW + MINUTE)
  assert.equal(c.lapses, 1)
  assert.equal(c.ease, 2.3)
  assert.equal(c.reps, 6)
})

test('ease is clamped to [1.3, 3.0]', () => {
  let card = { phase: 'review', interval: 5, ease: 1.35, due: NOW }
  card = applyRating(card, 'again', NOW)
  assert.ok(card.ease >= MIN_EASE)
  card = { phase: 'review', interval: 5, ease: 1.4, due: NOW }
  card = applyRating(card, 'hard', NOW)
  assert.equal(card.ease, MIN_EASE)
  card = { phase: 'review', interval: 5, ease: 2.9, due: NOW }
  card = applyRating(card, 'easy', NOW)
  assert.equal(card.ease, MAX_EASE)
})

test('previewDelays matches applyRating for all four ratings', () => {
  const card = { phase: 'review', interval: 10, ease: 2.5, due: NOW }
  const p = previewDelays(card, NOW, TODAY)
  assert.deepEqual(Object.keys(p), RATINGS)
  for (const r of RATINGS) {
    assert.equal(p[r], applyRating(card, r, NOW, TODAY).due - NOW)
  }
  assert.equal(p.again, MINUTE)
  const fresh = previewDelays(undefined, NOW, TODAY)
  assert.equal(fresh.again, MINUTE)
  assert.equal(fresh.hard, 6 * MINUTE)
  assert.equal(fresh.good, DAY)
  assert.equal(fresh.easy, 3 * DAY)
})

test('normalizeCard / isDue basics', () => {
  assert.deepEqual(normalizeCard(undefined), emptyCard())
  assert.equal(isDue(undefined, NOW), false)
  assert.equal(isDue({ phase: 'new' }, NOW), false)
  assert.equal(isDue({ phase: 'review', due: NOW - 1 }, NOW), true)
  assert.equal(isDue({ phase: 'review', due: NOW + 1 }, NOW), false)
  assert.equal(isDue({ phase: 'learning', due: NOW - 1 }, NOW), true)
})

test('buildQueue: due first (oldest due first), then fresh cards up to the daily allowance', () => {
  const problems = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id }))
  const cards = {
    a: { phase: 'review', due: NOW - 1000, interval: 5, ease: 2.5, introducedOn: TODAY },
    b: { phase: 'learning', due: NOW - 500, interval: 0, ease: 2.5, introducedOn: TODAY },
    c: { phase: 'review', due: NOW + DAY, interval: 5, ease: 2.5, introducedOn: '2026-12-01' },
    d: { phase: 'review', due: NOW - 2000, interval: 5, ease: 2.5, introducedOn: '2026-12-01' },
  }
  let q = buildQueue({ problems, cards, newPerDay: 2, now: NOW })
  assert.deepEqual(q.due, ['d', 'a', 'b'])
  assert.equal(q.introducedToday, 2)
  assert.equal(q.allowance, 0)
  assert.deepEqual(q.fresh, [])
  assert.deepEqual(q.queue, ['d', 'a', 'b'])

  q = buildQueue({ problems, cards, newPerDay: 5, now: NOW })
  assert.equal(q.allowance, 3)
  assert.deepEqual(q.fresh, ['e', 'f', 'g'])
  assert.deepEqual(q.queue, ['d', 'a', 'b', 'e', 'f', 'g'])

  const skipped = new Set(['a', 'e'])
  q = buildQueue({ problems, cards, newPerDay: 5, now: NOW, skipped })
  assert.deepEqual(q.due, ['d', 'b'])
  assert.deepEqual(q.fresh, ['f', 'g'])
  assert.deepEqual(q.queue, ['d', 'b', 'f', 'g'])
})

test('buildQueue: newPerDay 0 means unlimited new cards', () => {
  const problems = ['a', 'b', 'c'].map((id) => ({ id }))
  const q = buildQueue({ problems, cards: {}, newPerDay: 0, now: NOW })
  assert.deepEqual(q.fresh, ['a', 'b', 'c'])
  assert.equal(q.allowance, Infinity)
})

test('buildQueue: once the allowance is reached only due reviews remain', () => {
  const problems = ['a', 'b', 'c'].map((id) => ({ id }))
  const cards = { a: { phase: 'review', due: NOW + DAY, introducedOn: TODAY } }
  const q = buildQueue({ problems, cards, newPerDay: 1, now: NOW })
  assert.deepEqual(q.due, [])
  assert.deepEqual(q.fresh, [])
  assert.deepEqual(q.queue, [])
})

test('dayKey is local-date based, computeStreak counts consecutive solved days', () => {
  const day = 86400000
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59).getTime()), '2026-01-05')
  const key = (offset) => dayKey(NOW - offset * day)
  // nothing → 0
  assert.equal(computeStreak({}, NOW), 0)
  // today solved, yesterday solved, 2 days ago solved, 3 days missing → 3
  const daily = { [key(0)]: { solved: 1 }, [key(1)]: { solved: 2 }, [key(2)]: { solved: 1 } }
  assert.equal(computeStreak(daily, NOW), 3)
  // today not yet solved, yesterday + day before → still 2
  assert.equal(computeStreak({ [key(1)]: { solved: 1 }, [key(2)]: { solved: 1 } }, NOW), 2)
  // gap stops the streak
  assert.equal(computeStreak({ [key(0)]: { solved: 1 }, [key(2)]: { solved: 1 } }, NOW), 1)
  // solved:0 does not count
  assert.equal(computeStreak({ [key(1)]: { solved: 0 } }, NOW), 0)
})
