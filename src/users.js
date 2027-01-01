// Multi-user store (schema v2) + per-user progress & performance helpers.
// Pure logic, no DOM — unit-tested in tests/users.test.mjs.
//
// Store shape:
// {
//   version: 2, createdAt,
//   activeUserId,
//   users: [{ id, name, createdAt, color }],
//   progress: { [userId]: {
//       cards,      // SRS cards + per-card performance counters
//       daily,      // per-day aggregates
//       history,    // last 500 rated attempts (for recent activity / analysis)
//       stats,      // all-time aggregates
//       prefs,      // { newPerDay }
//   } },
//   settings: { language, view, theme },   // device-level UI preferences
// }
import { normalizeCard, dayKey, computeStreak } from './srs.js'

export const STORE_VERSION = 2
export const STORAGE_KEY = 'tsumego.v2'
export const LEGACY_STORAGE_KEY = 'tsumego.v1'
export const USER_NAME_MAX = 24
export const NEW_OPTIONS = [5, 10, 15, 20, 30, 50, 0]
export const USER_COLORS = ['#1f6f5c', '#a87427', '#2f5f8f', '#8a4b7a', '#b0503a', '#3f7d6a', '#5d5b94', '#7c5c34']
export const DEFAULT_PREFS = Object.freeze({ newPerDay: 10, pickMode: 'sequence', collection: 'all' })
// Device-local KataGo paths. Override them in Settings on another machine.
export const DEFAULT_ENGINE_SETTINGS = Object.freeze({
  enabled: false,
  path: 'C:/katago/katago_v1.19_cuda/katago.exe',
  model: 'C:/katago/weights/kata1-tf3-b11c768-s12652M-d6659M.bin.gz',
  config: 'C:/katago/katago_v1.19_cuda/default_gtp.cfg',
  maxVisits: 100,
})
export const DEFAULT_GLOBAL_SETTINGS = Object.freeze({ language: 'auto', view: 'crop', theme: 'light', showReport: true, virtualCollections: [], engine: DEFAULT_ENGINE_SETTINGS })
export function defaultGlobalSettings() {
  return { language: 'auto', view: 'crop', theme: 'light', showReport: true, virtualCollections: [], engine: { ...DEFAULT_ENGINE_SETTINGS } }
}
const RATINGS = ['again', 'hard', 'good', 'easy']
const MAX_HISTORY = 500

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d }
const defaultRatings = () => ({ again: 0, hard: 0, good: 0, easy: 0 })
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

export function defaultUserName(navLang = 'en') {
  return String(navLang || '').toLowerCase().startsWith('zh') ? '棋友 1' : 'Player 1'
}

export function userColor(index) {
  return USER_COLORS[((index % USER_COLORS.length) + USER_COLORS.length) % USER_COLORS.length]
}

export function emptyStats() {
  return {
    attempts: 0, clean: 0, revealed: 0, mistakes: 0, hints: 0,
    totalMs: 0, timed: 0, ratings: defaultRatings(), firstAt: null, lastAt: null,
  }
}

export function emptyProgress() {
  return { cards: {}, daily: {}, history: [], stats: emptyStats(), prefs: { ...DEFAULT_PREFS } }
}

function makeUserId(store) {
  let id
  do {
    id = 'u-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
  } while ((store.users || []).some((u) => u.id === id))
  return id
}

export function cleanUserName(name) {
  return Array.from(String(name ?? '').replace(/\s+/g, ' ').trim()).slice(0, USER_NAME_MAX).join('')
}

/** Returns an i18n error key, or null when the name is acceptable. */
export function validateUserName(store, name, exceptId = null) {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return 'userNameEmpty'
  if (Array.from(clean).length > USER_NAME_MAX) return 'userNameLong'
  const low = clean.toLocaleLowerCase()
  if ((store.users || []).some((u) => u.id !== exceptId && u.name.toLocaleLowerCase() === low)) return 'userNameDup'
  return null
}

export function addUser(store, name, opts = {}) {
  const u = {
    id: makeUserId(store),
    name: cleanUserName(name) || defaultUserName(opts.navLang || 'en'),
    createdAt: opts.now ?? Date.now(),
    color: opts.color || userColor(store.users.length),
  }
  store.users.push(u)
  store.progress[u.id] = emptyProgress()
  return u
}

export function renameUser(store, id, name) {
  const u = store.users.find((x) => x.id === id)
  if (!u) return null
  u.name = cleanUserName(name)
  return u
}

export function setActiveUser(store, id) {
  if (!store.users.some((u) => u.id === id)) return false
  store.activeUserId = id
  return true
}

/**
 * Remove a user and their progress. The active user falls to a neighbour; if the
 * last user is removed a fresh default user is created so the app is never empty.
 */
export function deleteUser(store, id, navLang = 'en') {
  const idx = store.users.findIndex((u) => u.id === id)
  if (idx < 0) return false
  const wasActive = store.activeUserId === id
  store.users.splice(idx, 1)
  delete store.progress[id]
  if (!store.users.length) {
    const u = { id: makeUserId(store), name: defaultUserName(navLang), createdAt: Date.now(), color: userColor(0) }
    store.users.push(u)
    store.progress[u.id] = emptyProgress()
    store.activeUserId = u.id
  } else if (wasActive || !store.users.some((u) => u.id === store.activeUserId)) {
    store.activeUserId = store.users[Math.min(idx, store.users.length - 1)].id
  }
  return true
}

export function defaultStore(navLang = 'en', now = Date.now()) {
  const store = {
    version: STORE_VERSION, createdAt: now, activeUserId: null,
    users: [], progress: {},
    settings: defaultGlobalSettings(),
  }
  const u = { id: makeUserId(store), name: defaultUserName(navLang), createdAt: now, color: userColor(0) }
  store.users.push(u)
  store.progress[u.id] = emptyProgress()
  store.activeUserId = u.id
  return store
}

// ------------------------------------------------------------------ sanitizers
function sanitizeCard(c) {
  if (!isObj(c)) return null
  const base = normalizeCard(c)
  if (!['learning', 'review'].includes(base.phase)) return null
  return {
    ...base,
    attempts: num(base.attempts),
    cleanCount: num(base.cleanCount),
    mistakesTotal: num(base.mistakesTotal),
    hintsTotal: num(base.hintsTotal),
    timeMsTotal: num(base.timeMsTotal),
    timedCount: num(base.timedCount),
    lastAttemptAt: base.lastAttemptAt != null && Number.isFinite(Number(base.lastAttemptAt)) ? Number(base.lastAttemptAt) : null,
  }
}

function sanitizeCards(cards) {
  const out = {}
  if (isObj(cards)) {
    for (const [id, c] of Object.entries(cards)) {
      const n = sanitizeCard(c)
      if (n) out[id] = n
    }
  }
  return out
}

function sanitizeDaily(daily) {
  const out = {}
  if (isObj(daily)) {
    for (const [k, v] of Object.entries(daily)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !isObj(v)) continue
      out[k] = {
        solved: num(v.solved), clean: num(v.clean), newCards: num(v.newCards), reviews: num(v.reviews),
        again: num(v.again), mistakes: num(v.mistakes), hints: num(v.hints),
      }
    }
  }
  return out
}

function sanitizeHistory(list) {
  if (!Array.isArray(list)) return []
  const out = []
  for (const h of list) {
    if (!isObj(h) || typeof h.problemId !== 'string' || !Number.isFinite(Number(h.ts))) continue
    out.push({
      problemId: h.problemId,
      ts: Number(h.ts),
      rating: RATINGS.includes(h.rating) ? h.rating : 'good',
      clean: !!h.clean,
      revealed: !!h.revealed,
      mistakes: num(h.mistakes),
      hints: num(h.hints),
      elapsedMs: h.elapsedMs != null && Number.isFinite(Number(h.elapsedMs)) ? Number(h.elapsedMs) : null,
      wasNew: !!h.wasNew,
    })
  }
  return out.slice(-MAX_HISTORY)
}

function sanitizeStats(st) {
  const base = emptyStats()
  if (!isObj(st)) return base
  for (const k of ['attempts', 'clean', 'revealed', 'mistakes', 'hints', 'totalMs', 'timed']) base[k] = num(st[k])
  for (const r of RATINGS) base.ratings[r] = num(isObj(st.ratings) ? st.ratings[r] : 0)
  base.firstAt = st.firstAt != null && Number.isFinite(Number(st.firstAt)) ? Number(st.firstAt) : null
  base.lastAt = st.lastAt != null && Number.isFinite(Number(st.lastAt)) ? Number(st.lastAt) : null
  return base
}

function sanitizePrefs(p) {
  const n = num(isObj(p) ? p.newPerDay : undefined, 10)
  const mode = isObj(p) && ['sequence', 'random'].includes(p.pickMode) ? p.pickMode : 'sequence'
  const c = isObj(p) ? p.collection : undefined
  const collection = c === 'all' || (typeof c === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(c)) ? c : 'all'
  return { newPerDay: NEW_OPTIONS.includes(n) ? n : 10, pickMode: mode, collection }
}

function sanitizeProgress(p) {
  const src = isObj(p) ? p : {}
  return {
    cards: sanitizeCards(src.cards),
    daily: sanitizeDaily(src.daily),
    history: sanitizeHistory(src.history),
    stats: sanitizeStats(src.stats),
    prefs: sanitizePrefs(src.prefs),
  }
}

function sanitizeVirtualCollections(input) {
  if (!Array.isArray(input)) return []
  const out = []
  const seen = new Set()
  for (const v of input) {
    if (!isObj(v)) continue
    const id = typeof v.id === 'string' ? v.id.trim() : ''
    const name = typeof v.name === 'string' ? v.name.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
    if (!/^virtual-[a-z0-9-]{1,60}$/i.test(id) || seen.has(id) || !name) continue
    const tags = []
    for (const tag of Array.isArray(v.tags) ? v.tags : []) {
      if (typeof tag !== 'string') continue
      const clean = tag.trim().slice(0, 128)
      if (clean && !tags.includes(clean)) tags.push(clean)
      if (tags.length >= 200) break
    }
    if (!tags.length) continue
    seen.add(id)
    out.push({ id, name, tags, match: v.match === 'all' ? 'all' : 'any' })
    if (out.length >= 100) break
  }
  return out
}

function sanitizeGlobalSettings(gs) {
  const s = isObj(gs) ? gs : {}
  const e = isObj(s.engine) ? s.engine : {}
  const path = (value, fallback) => typeof value === 'string' ? value.trim().slice(0, 2048) : fallback
  const visits = Math.trunc(Number(e.maxVisits))
  return {
    language: ['auto', 'zh', 'en'].includes(s.language) ? s.language : 'auto',
    view: ['crop', 'full'].includes(s.view) ? s.view : 'crop',
    theme: ['light', 'medium', 'dark'].includes(s.theme) ? s.theme : 'light',
    showReport: s.showReport !== false,
    virtualCollections: sanitizeVirtualCollections(s.virtualCollections),
    engine: {
      enabled: e.enabled === true,
      path: path(e.path, DEFAULT_ENGINE_SETTINGS.path),
      model: path(e.model, DEFAULT_ENGINE_SETTINGS.model),
      config: path(e.config, DEFAULT_ENGINE_SETTINGS.config),
      maxVisits: Number.isFinite(visits) && visits >= 1 && visits <= 100000 ? visits : DEFAULT_ENGINE_SETTINGS.maxVisits,
    },
  }
}

/** Migrate the v1 single-user store (`{version:1, cards, daily, settings}`). */
export function migrateV1(obj, navLang = 'en') {
  if (!isObj(obj)) return null
  const store = {
    version: STORE_VERSION,
    createdAt: num(obj.createdAt, Date.now()),
    activeUserId: null, users: [], progress: {},
    settings: sanitizeGlobalSettings(obj.settings),
  }
  const u = { id: makeUserId(store), name: defaultUserName(navLang), createdAt: num(obj.createdAt, Date.now()), color: userColor(0) }
  store.users.push(u)
  store.activeUserId = u.id
  const p = sanitizeProgress({
    cards: obj.cards,
    daily: obj.daily,
    history: [],
    stats: undefined,
    prefs: { newPerDay: isObj(obj.settings) ? obj.settings.newPerDay : 10 },
  })
  // v1 only kept daily aggregates; seed all-time stats from them so the
  // performance screen is not empty after migration.
  for (const d of Object.values(p.daily)) {
    p.stats.attempts += d.solved
    p.stats.clean += d.clean
    p.stats.revealed += 0
    p.stats.mistakes += d.mistakes || 0
    p.stats.hints += d.hints || 0
  }
  store.progress[u.id] = p
  return store
}

/** Validate/repair an object as a v2 store. Returns null if it isn't one. */
export function normalizeStore(obj, navLang = 'en') {
  if (!isObj(obj)) return null
  if (obj.version === 1) return migrateV1(obj, navLang)
  if (obj.version !== STORE_VERSION) return null
  const store = {
    version: STORE_VERSION,
    createdAt: num(obj.createdAt, Date.now()),
    activeUserId: null,
    users: [],
    progress: {},
    settings: sanitizeGlobalSettings(obj.settings),
  }
  const seen = new Set()
  if (Array.isArray(obj.users)) {
    for (const raw of obj.users) {
      if (!isObj(raw)) continue
      let id = typeof raw.id === 'string' && raw.id ? raw.id : null
      if (id && seen.has(id)) id = null
      if (!id) id = 'u-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
      seen.add(id)
      const name = cleanUserName(raw.name) || `Player ${store.users.length + 1}`
      store.users.push({
        id, name,
        createdAt: num(raw.createdAt, Date.now()),
        color: /^#[0-9a-fA-F]{3,8}$/.test(String(raw.color || '')) ? raw.color : userColor(store.users.length),
      })
    }
  }
  if (!store.users.length) {
    const u = { id: makeUserId(store), name: defaultUserName(navLang), createdAt: Date.now(), color: userColor(0) }
    store.users.push(u)
  }
  for (const u of store.users) {
    store.progress[u.id] = sanitizeProgress(isObj(obj.progress) ? obj.progress[u.id] : null)
  }
  store.activeUserId = store.users.some((u) => u.id === obj.activeUserId) ? obj.activeUserId : store.users[0].id
  return store
}

/** Drop cards/history that reference problems which are not in the current deck. */
export function pruneUnknownProblems(store, hasProblem) {
  for (const p of Object.values(store.progress)) {
    for (const id of Object.keys(p.cards)) if (!hasProblem(id)) delete p.cards[id]
    p.history = p.history.filter((h) => hasProblem(h.problemId))
  }
}

// ------------------------------------------------------------------ persistence
/** Load v2 from storage; fall back to migrating v1; otherwise a fresh default store. */
export function loadStore(storage = null, navLang = 'en') {
  if (storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY)
      if (raw) {
        const s = normalizeStore(JSON.parse(raw), navLang)
        if (s) return s
      }
    } catch (e) { /* corrupt v2 → try legacy below */ }
    try {
      const legacy = storage.getItem(LEGACY_STORAGE_KEY)
      if (legacy) {
        const s = normalizeStore(JSON.parse(legacy), navLang)
        if (s) {
          try { storage.setItem(STORAGE_KEY, JSON.stringify(s)) } catch (e) { /* ignore quota */ }
          return s
        }
      }
    } catch (e) { /* corrupt legacy → fresh */ }
  }
  return defaultStore(navLang)
}

export function saveStore(storage, store) {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(store)); return true } catch (e) { return false }
}

// ------------------------------------------------------------------ attempts & performance
/**
 * Record one completed (rated) attempt in the user's progress.
 * Expects progress.cards[problemId] to already hold the post-rating SRS card.
 * a = { problemId, ts, rating, clean, revealed, mistakes, hints, elapsedMs, wasNew }
 */
export function recordAttempt(progress, a) {
  const ts = a.ts
  const today = dayKey(ts)
  const card = progress.cards[a.problemId]
  const clean = !!a.clean
  const revealed = !!a.revealed
  const mistakes = num(a.mistakes)
  const hints = num(a.hints)
  const elapsedMs = a.elapsedMs != null && Number.isFinite(Number(a.elapsedMs)) ? Number(a.elapsedMs) : null

  if (card) {
    card.attempts = num(card.attempts) + 1
    if (clean) card.cleanCount = num(card.cleanCount) + 1
    card.mistakesTotal = num(card.mistakesTotal) + mistakes
    card.hintsTotal = num(card.hintsTotal) + hints
    if (elapsedMs != null && !revealed) {
      card.timeMsTotal = num(card.timeMsTotal) + elapsedMs
      card.timedCount = num(card.timedCount) + 1
    }
    card.lastAttemptAt = ts
  }

  const st = progress.stats
  st.attempts = num(st.attempts) + 1
  if (clean) st.clean = num(st.clean) + 1
  if (revealed) st.revealed = num(st.revealed) + 1
  st.mistakes = num(st.mistakes) + mistakes
  st.hints = num(st.hints) + hints
  st.ratings = isObj(st.ratings) ? st.ratings : defaultRatings()
  st.ratings[a.rating] = num(st.ratings[a.rating]) + 1
  if (elapsedMs != null && !revealed) {
    st.totalMs = num(st.totalMs) + elapsedMs
    st.timed = num(st.timed) + 1
  }
  st.firstAt = st.firstAt || ts
  st.lastAt = ts

  const d = progress.daily[today] || { solved: 0, clean: 0, newCards: 0, reviews: 0, again: 0, mistakes: 0, hints: 0 }
  d.solved = num(d.solved) + 1
  if (clean) d.clean = num(d.clean) + 1
  if (a.wasNew) d.newCards = num(d.newCards) + 1
  else d.reviews = num(d.reviews) + 1
  if (a.rating === 'again') d.again = num(d.again) + 1
  d.mistakes = num(d.mistakes) + mistakes
  d.hints = num(d.hints) + hints
  progress.daily[today] = d

  progress.history.push({
    problemId: a.problemId, ts, rating: a.rating, clean, revealed,
    mistakes, hints, elapsedMs, wasNew: !!a.wasNew,
  })
  if (progress.history.length > MAX_HISTORY) progress.history.splice(0, progress.history.length - MAX_HISTORY)
  return progress
}

/** Derived numbers for the users list and the performance screen. */
export function performanceSummary(progress, now = Date.now()) {
  const p = progress || {}
  const st = p.stats || emptyStats()
  const daily = p.daily || {}
  const attempts = num(st.attempts)
  const clean = num(st.clean)
  const timed = num(st.timed)
  const ratings = defaultRatings()
  for (const r of RATINGS) ratings[r] = num(isObj(st.ratings) ? st.ratings[r] : 0)
  const today = dayKey(now)
  return {
    attempts,
    clean,
    cleanRate: attempts > 0 ? clean / attempts : null,
    mistakes: num(st.mistakes),
    hints: num(st.hints),
    revealed: num(st.revealed),
    avgMs: timed > 0 ? num(st.totalMs) / timed : null,
    ratings,
    daysActive: Object.keys(daily).filter((k) => num(daily[k] && daily[k].solved) > 0).length,
    streak: computeStreak(daily, now),
    solvedToday: num(daily[today] && daily[today].solved),
    firstAt: st.firstAt || null,
    lastAt: st.lastAt || null,
  }
}

/**
 * Leaderboard rows for every local profile.
 * Ranked by distinct problems solved in the current bank (cards with a rating /
 * rep and a known problem id), then by clean rate, current streak, attempts and
 * finally profile creation order. Unknown/removed problem ids never count.
 */
export function buildLeaderboard(store, problems, now = Date.now()) {
  const users = Array.isArray(store && store.users) ? store.users : []
  const known = new Set((Array.isArray(problems) ? problems : []).map((p) => p && p.id).filter(Boolean))
  const rows = users.map((u, index) => {
    const progress = (store.progress && store.progress[u.id]) || emptyProgress()
    const perf = performanceSummary(progress, now)
    let solved = 0
    for (const [id, card] of Object.entries(progress.cards || {})) {
      if (!card || !known.has(id)) continue
      if (num(card.reps) > 0 || num(card.attempts) > 0) solved += 1
    }
    return {
      userId: u.id, name: u.name, color: u.color, index,
      rank: 0, solved,
      attempts: perf.attempts, clean: perf.clean, cleanRate: perf.cleanRate,
      streak: perf.streak, daysActive: perf.daysActive,
    }
  })
  rows.sort((a, b) => (b.solved - a.solved)
    || ((b.cleanRate ?? -1) - (a.cleanRate ?? -1))
    || (b.streak - a.streak)
    || (b.attempts - a.attempts)
    || (a.index - b.index))
  rows.forEach((row, i) => { row.rank = i + 1 })
  return rows.map(({ index, ...row }) => row)
}

// ------------------------------------------------------------------ backup / restore
export function makeBackup(store, now = Date.now()) {
  return {
    app: 'tsumego-trainer',
    version: STORE_VERSION,
    exportedAt: new Date(now).toISOString(),
    store: JSON.parse(JSON.stringify(store)),
  }
}

/** Parse a backup file (v2 full backup or legacy v1 progress file) → store or null. */
export function parseBackup(data, navLang = 'en') {
  if (!isObj(data)) return null
  const raw = isObj(data.store) ? data.store : data
  let store = null
  if (raw.version === 1) store = migrateV1(raw, navLang)
  else if (raw.version === STORE_VERSION) store = normalizeStore(raw, navLang)
  else if (Array.isArray(raw.users)) store = normalizeStore({ ...raw, version: STORE_VERSION }, navLang)
  return store && store.users.length ? store : null
}
