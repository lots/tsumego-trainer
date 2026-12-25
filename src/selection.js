// Next-problem selection policies (per-user preference `prefs.pickMode`).
//
//   'sequence' — "bank order": among the cards that are eligible right now
//                (due reviews / learning steps that are due + unseen new cards
//                within today's remaining new allowance, skipped excluded),
//                take the one with the lowest problem number.
//   'random'   — random practice. Each pick:
//                  * 75% from the new pool: unseen problems (uniform), only while
//                    today's new allowance is not used up;
//                  * 25% from the review pool: cards that are due now, plus seen
//                    cards that already have mistakes (even if not due yet).
//                    Review-pool picks are weighted by 1 + mistakesTotal, so a
//                    card you got wrong more often is more likely to come back.
//                If one pool is empty the pick falls back to the other. Cards
//                skipped this round are never picked. `roundDone` holds the ids
//                rated in this round: non-due cards done this round are excluded
//                from the review pool (due learning steps may still return, as
//                SRS expects). Restarting the round clears roundDone.
import { buildQueue, dayKey } from './srs.js'

export const PICK_MODES = ['sequence', 'random']
export const RANDOM_NEW_PROBABILITY = 0.75

/**
 * @param {{problems:Array<{id:string}>, progress:{cards:object,prefs:object},
 *          now?:number, skipped?:Set<string>, roundDone?:Set<string>,
 *          mode?:'sequence'|'random', rng?:()=>number}} args
 * @returns {string|null} id of the next problem, or null when nothing is eligible
 */
export function chooseNextId({
  problems, progress, now = Date.now(), skipped = new Set(), roundDone = new Set(),
  mode = 'sequence', rng = Math.random,
}) {
  const cards = (progress && progress.cards) || {}
  const prefs = (progress && progress.prefs) || {}
  const newPerDay = Number.isFinite(Number(prefs.newPerDay)) ? Number(prefs.newPerDay) : 10

  if (mode !== 'random') {
    // Bank order among the SRS-eligible cards.
    const q = buildQueue({ problems, cards, newPerDay, now, skipped })
    const eligible = new Set([...q.due, ...q.fresh])
    for (const p of problems) if (eligible.has(p.id)) return p.id
    return null
  }

  // ------------------------------------------------------------------ random
  const today = dayKey(now)
  let introducedToday = 0
  for (const c of Object.values(cards)) if (c && c.introducedOn === today) introducedToday += 1
  const allowance = newPerDay > 0 ? Math.max(0, newPerDay - introducedToday) : Infinity

  const newPool = allowance > 0
    ? problems.filter((p) => !cards[p.id] && !skipped.has(p.id))
    : []

  const review = []
  for (const p of problems) {
    if (skipped.has(p.id)) continue
    const c = cards[p.id]
    if (!c) continue
    const mistakes = Number(c.mistakesTotal) || 0
    const due = c.phase !== 'new' && Number(c.due) <= now
    const mistakeCandidate = mistakes > 0 && !roundDone.has(p.id)
    if (!due && !mistakeCandidate) continue
    review.push({ id: p.id, weight: 1 + mistakes })
  }

  let pool = null
  if (newPool.length && review.length) pool = rng() < RANDOM_NEW_PROBABILITY ? 'new' : 'review'
  else if (newPool.length) pool = 'new'
  else if (review.length) pool = 'review'
  else return null

  if (pool === 'new') {
    const i = Math.min(newPool.length - 1, Math.floor(rng() * newPool.length))
    return newPool[i].id
  }

  let total = 0
  for (const r of review) total += r.weight
  let r = rng() * total
  for (const item of review) {
    r -= item.weight
    if (r < 0) return item.id
  }
  return review[review.length - 1].id
}
