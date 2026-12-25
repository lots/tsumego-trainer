// Spaced-repetition scheduler (lightweight SM-2 style) + daily queue builder.
//
// Card phases:
//   new       never practiced
//   learning  short-term steps (again 1 min, hard 6 min)
//   review    graduated; interval in days, multiplied by ease
//
// Rating -> what happens
//   new/learning: again -> learning 1 min | hard -> learning 6 min
//                 good  -> review 1 day   | easy -> review 3 days
//   review:       again -> learning 1 min, lapses+1, ease-0.2
//                 hard  -> interval*1.2, ease-0.15
//                 good  -> interval*ease
//                 easy  -> interval*ease*1.3, ease+0.15
// Ease is clamped to [1.3, 3.0]. Everything is deterministic for a given `now`.
export const MINUTE = 60 * 1000
export const DAY = 24 * 60 * MINUTE
export const RATINGS = ['again', 'hard', 'good', 'easy']
export const DEFAULT_EASE = 2.5
export const MIN_EASE = 1.3
export const MAX_EASE = 3.0

export function dayKey(ts) {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

export function emptyCard() {
  return {
    phase: 'new',
    due: 0,
    interval: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
    introducedOn: null,
    lastRating: null,
    lastReviewedAt: null,
  }
}

export function normalizeCard(card) {
  return Object.assign(emptyCard(), card || {})
}

export function isDue(card, now) {
  return !!card && card.phase !== 'new' && card.due <= now
}

export function applyRating(card, rating, now, day = dayKey(now)) {
  if (!RATINGS.includes(rating)) throw new Error(`unknown rating: ${rating}`)
  const c = normalizeCard(card)
  const prev = c.phase
  c.ease = Math.min(MAX_EASE, Math.max(MIN_EASE, c.ease || DEFAULT_EASE))
  c.lastRating = rating
  c.lastReviewedAt = now
  c.reps = (c.reps || 0) + 1

  if (prev === 'new' || prev === 'learning') {
    if (c.introducedOn == null) c.introducedOn = day
    if (rating === 'again') {
      c.phase = 'learning'
      c.due = now + MINUTE
      c.interval = 0
    } else if (rating === 'hard') {
      c.phase = 'learning'
      c.due = now + 6 * MINUTE
      c.interval = 0
    } else if (rating === 'good') {
      c.phase = 'review'
      c.interval = 1
      c.due = now + DAY
    } else {
      c.phase = 'review'
      c.interval = 3
      c.ease = Math.min(MAX_EASE, c.ease + 0.15)
      c.due = now + 3 * DAY
    }
    return c
  }

  // prev === 'review'
  if (rating === 'again') {
    c.phase = 'learning'
    c.lapses = (c.lapses || 0) + 1
    c.interval = 0
    c.due = now + MINUTE
    c.ease = Math.max(MIN_EASE, c.ease - 0.2)
  } else if (rating === 'hard') {
    c.interval = Math.max(1, Math.round(Math.max(1, c.interval) * 1.2))
    c.ease = Math.max(MIN_EASE, c.ease - 0.15)
    c.due = now + c.interval * DAY
  } else if (rating === 'good') {
    c.interval = Math.max(1, Math.round(Math.max(1, c.interval) * c.ease))
    c.due = now + c.interval * DAY
  } else {
    c.interval = Math.max(1, Math.round(Math.max(1, c.interval) * c.ease * 1.3))
    c.ease = Math.min(MAX_EASE, c.ease + 0.15)
    c.due = now + c.interval * DAY
  }
  return c
}

/** Milliseconds from `now` until each rating would make the card due again. */
export function previewDelays(card, now, day = dayKey(now)) {
  const out = {}
  for (const rating of RATINGS) out[rating] = applyRating(card, rating, now, day).due - now
  return out
}

/**
 * What to practice now: due cards first (oldest due first), then unseen new cards
 * up to the remaining daily allowance. `skipped` is the set of card ids the user
 * chose to skip in this round.
 */
export function buildQueue({ problems, cards = {}, newPerDay = 10, now = Date.now(), skipped = new Set() }) {
  const today = dayKey(now)
  const due = Object.keys(cards)
    .filter((id) => cards[id] && cards[id].phase !== 'new' && cards[id].due <= now && !skipped.has(id))
    .sort((a, b) => cards[a].due - cards[b].due)
  const introducedToday = Object.values(cards).filter((c) => c && c.introducedOn === today).length
  const allowance = newPerDay > 0 ? Math.max(0, newPerDay - introducedToday) : Infinity
  const fresh = problems
    .map((p) => p.id)
    .filter((id) => !cards[id] && !skipped.has(id))
    .slice(0, allowance === Infinity ? undefined : allowance)
  return { due, fresh, queue: [...due, ...fresh], introducedToday, allowance }
}

/** Consecutive days (ending today or yesterday) with at least one solved problem. */
export function computeStreak(daily = {}, now = Date.now()) {
  let streak = 0
  const d = new Date(now)
  for (let i = 0; i < 3650; i += 1) {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i).getTime()
    const key = dayKey(t)
    const solved = daily[key] && daily[key].solved > 0
    if (solved) streak += 1
    else if (i === 0) continue // today may not have started yet
    else break
  }
  return streak
}
