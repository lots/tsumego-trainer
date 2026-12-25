// Tsumego trainer — app shell, rendering, events, persistence.
// Lightweight vanilla JS (bundled with esbuild). All state changes funnel
// through render(): app.innerHTML = html().
import { buildPuzzle, nodeMove, firstCorrectChild, isCorrectChild } from './puzzle-model.js'
import { PuzzleSession } from './session.js'
import {
  applyRating, previewDelays, dayKey, computeStreak,
  RATINGS, DAY,
} from './srs.js'
import {
  loadStore, saveStore as persistStore, emptyProgress, NEW_OPTIONS,
  validateUserName, addUser, renameUser, deleteUser, setActiveUser,
  recordAttempt, performanceSummary, makeBackup, parseBackup, pruneUnknownProblems,
} from './users.js'
import { resolveLang, translate, formatDueDelay, formatDateTime } from './i18n.js'
import { boardGeometry, renderBoardSvg, pointFromEvent, ghostPosition, colLabel, rowLabel } from './board-svg.js'
import { pickForm, transformPoint, inversePoint, transformSignMap } from './symmetry.js'
import { chooseNextId } from './selection.js'
import { APP_NAME, APP_VERSION } from './version.js'

const MAX_ATTEMPT_MS = 30 * 60 * 1000

let DATA = window.TSUMEGO_DATA
let PROBLEMS = DATA ? DATA.problems.slice() : []
let SGF = DATA ? DATA.sgf : {}
const PROBLEM_BY_ID = new Map(PROBLEMS.map((p) => [p.id, p]))

const appEl = document.getElementById('app')

const app = {
  store: null,
  currentId: null,
  session: null,
  puzzleCache: new Map(),
  skipped: new Set(),
  modal: null, // 'deck' | 'settings' | null
  finished: true,
  feedback: null, // { kind, comment?, reason? }
  hint: null, // {x,y}
  wrongGuess: null, // {x,y,color}
  toast: null, // { text, token }
  geom: null,
  interactive: false,
  cardStartedAt: 0,
  cardSolvedAt: 0,
  form: 0, // 0-based orientation index (form 1 = original); picked per presentation
  roundDone: new Set(), // ids rated in this round (used by random next-pick mode)
  renamingId: null,
  userError: null, // i18n key, shown in the users modal
  userErrorScope: 'new', // 'new' | 'rename'
}

// ---------------------------------------------------------------- utilities
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}
const lang = () => resolveLang(app.store?.settings?.language || 'auto', typeof navigator !== 'undefined' ? navigator.language : 'en')
const t = (key, vars) => translate(lang(), key, vars)
const now = () => Date.now()
const activeUser = () => app.store.users.find((u) => u.id === app.store.activeUserId) || app.store.users[0]
const prog = () => app.store.progress[app.store.activeUserId]
const ratingKey = (r) => r[0].toUpperCase() + r.slice(1)
function initialOf(name) {
  const chars = Array.from(String(name || '').trim())
  return (chars[0] || '?').toUpperCase()
}
function fmtPercent(rate) {
  return rate == null ? '—' : `${Math.round(rate * 100)}%`
}
function formatDurationMs(ms) {
  if (ms == null || !Number.isFinite(ms)) return t('perfNoTime')
  const sec = ms / 1000
  if (sec < 60) {
    const n = sec < 10 ? Math.round(sec * 10) / 10 : Math.round(sec)
    return t('secShort', { n })
  }
  return t('minShort', { n: (sec / 60).toFixed(1).replace(/\.0$/, '') })
}

const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.7 1 1.5 1 2.5h6c0-1 .2-1.8 1-2.5A6 6 0 0 0 12 3z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
  undo: '<path d="M4 9h10a5 5 0 0 1 0 10H9"/><path d="M8 5 4 9l4 4"/>',
  skip: '<path d="M5 5l9 7-9 7V5z"/><path d="M18 5v14"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>',
  pencil: '<path d="M4 20h4L19.5 8.5a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
}
function icon(name, size = 18) {
  return `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`
}

// ---------------------------------------------------------------- storage
function saveStore() { persistStore(window.localStorage, app.store) }

// ---------------------------------------------------------------- queue & stats
function getPuzzle(id) {
  if (!app.puzzleCache.has(id)) {
    app.puzzleCache.set(id, buildPuzzle({ id, sgfText: SGF[id] }))
  }
  return app.puzzleCache.get(id)
}
/** Next card id according to the user's "next problem" policy, or null when done. */
function nextCardId() {
  const p = prog()
  return chooseNextId({
    problems: PROBLEMS, progress: p, now: now(),
    skipped: app.skipped, roundDone: app.roundDone,
    mode: p.prefs.pickMode || 'sequence',
  })
}
function stats() {
  const ts = now()
  const today = dayKey(ts)
  const p = prog()
  const cards = p.cards
  let due = 0, learning = 0, review = 0, seen = 0, introducedToday = 0
  for (const id of Object.keys(cards)) {
    const c = cards[id]
    if (!c || !c.phase || c.phase === 'new') continue
    seen += 1
    if (c.phase === 'learning') learning += 1
    if (c.phase === 'review') review += 1
    if (c.introducedOn === today) introducedToday += 1
    if (c.due <= ts) due += 1
  }
  const unseen = PROBLEMS.filter((p) => !cards[p.id]).length
  const limit = p.prefs.newPerDay
  const remainingNew = limit > 0 ? Math.max(0, limit - introducedToday) : unseen
  const newAvail = Math.min(unseen, remainingNew)
  const daily = p.daily[today] || { solved: 0, clean: 0 }
  return {
    due, learning, review, seen, unseen, introducedToday, limit, newAvail,
    solvedToday: daily.solved || 0, cleanToday: daily.clean || 0,
    streak: computeStreak(p.daily, ts),
  }
}

// ---------------------------------------------------------------- actions
function startNext() {
  const id = nextCardId()
  if (id) { startCard(id); return }
  app.currentId = null
  app.session = null
  app.finished = true
  app.form = 0
  app.hint = null
  app.wrongGuess = null
  app.feedback = null
  render()
}
function startCard(id) {
  if (!PROBLEM_BY_ID.has(id)) return
  app.skipped.delete(id)
  app.currentId = id
  app.session = new PuzzleSession(getPuzzle(id))
  // "4 corners, 8 variations": a fresh orientation for every presentation:
  // the original form 1 with 23% probability, each of the other 7 forms with 11%.
  app.form = pickForm()
  app.finished = false
  app.modal = null
  app.feedback = null
  app.hint = null
  app.wrongGuess = null
  app.cardStartedAt = now()
  app.cardSolvedAt = 0
  render()
}

function rate(rating) {
  const s = app.session
  if (!s || !s.isSolved || !app.currentId) return
  const id = app.currentId
  const ts = now()
  const today = dayKey(ts)
  const p = prog()
  const prev = p.cards[id]
  const wasNew = !prev
  const next = applyRating(prev, rating, ts, today)
  p.cards[id] = next
  // Time from problem shown to solved, clamped to 30 min; revealed answers are
  // excluded from timing.
  let elapsedMs = null
  if (!s.revealed) {
    const solvedAt = app.cardSolvedAt || ts
    elapsedMs = Math.max(0, Math.min(MAX_ATTEMPT_MS, solvedAt - (app.cardStartedAt || solvedAt)))
  }
  recordAttempt(p, {
    problemId: id, ts, rating,
    clean: s.clean, revealed: s.revealed,
    mistakes: s.mistakes, hints: s.hintsUsed,
    elapsedMs, wasNew,
  })
  app.roundDone.add(id)
  saveStore()
  startNext()
}

function doHint() {
  const s = app.session
  if (!s) return
  const p = s.hint()
  if (!p) return
  const [dx, dy] = transformPoint(app.form, p.x, p.y, s.puzzle.size)
  app.hint = { x: dx, y: dy }
  app.wrongGuess = null
  app.feedback = { kind: 'hint' }
  render()
}
function doReveal() {
  const s = app.session
  if (!s) return
  const r = s.reveal()
  if (!r) return
  app.hint = null
  app.wrongGuess = null
  app.cardSolvedAt = now()
  app.feedback = { kind: 'revealed', comment: r.comment || '' }
  render()
}
function doUndo() {
  const s = app.session
  if (!s) return
  if (s.undo()) { app.hint = null; app.wrongGuess = null; app.feedback = null; render() }
}
function doRetry() {
  const s = app.session
  if (!s) return
  if (s.retry()) { app.hint = null; app.wrongGuess = null; app.feedback = null; render() }
}
function doSkip() {
  if (!app.session || !app.currentId) return
  app.skipped.add(app.currentId)
  startNext()
}
function restartRound() {
  app.skipped.clear()
  app.roundDone.clear()
  startNext()
}

function handleBoardPoint(x, y) {
  const s = app.session
  if (!s || app.modal) return
  // x,y are display coordinates in the current orientation → map back to SGF coords
  const [ox, oy] = inversePoint(app.form, x, y, s.puzzle.size)
  const res = s.tryMove(ox, oy)
  switch (res.type) {
    case 'ignored':
      return
    case 'illegal':
      app.hint = null
      app.feedback = { kind: 'illegal', reason: res.reason || '' }
      render()
      return
    case 'wrong': {
      app.hint = null
      if (res.reason === 'refuted') {
        app.wrongGuess = null
        app.feedback = { kind: 'refuted', comment: (s.refutation && s.refutation.comment) || '' }
      } else {
        app.feedback = { kind: 'wrongOff' }
        const guess = { x, y, color: s.puzzle.toPlay }
        app.wrongGuess = guess
        setTimeout(() => {
          if (app.wrongGuess === guess) { app.wrongGuess = null; render() }
        }, 900)
      }
      render()
      return
    }
    case 'correct':
      app.hint = null
      app.wrongGuess = null
      app.feedback = { kind: 'correct' }
      render()
      return
    case 'solved':
      app.hint = null
      app.wrongGuess = null
      app.cardSolvedAt = now()
      app.feedback = { kind: 'solved', comment: res.comment || '' }
      render()
      return
    default:
      return
  }
}

function showToast(text) {
  const token = {}
  app.toast = { text, token }
  render()
  setTimeout(() => {
    if (app.toast && app.toast.token === token) { app.toast = null; render() }
  }, 2600)
}

function exportProgress() {
  try {
    const payload = makeBackup(app.store)
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `tsumego-backup-${dayKey(now())}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 3000)
    showToast(t('exportOk'))
  } catch (e) {
    showToast(t('exportFail'))
  }
}

function resetUIForSwitch() {
  app.skipped.clear()
  app.roundDone.clear()
  app.currentId = null
  app.session = null
  app.feedback = null
  app.hint = null
  app.wrongGuess = null
  app.cardStartedAt = 0
  app.cardSolvedAt = 0
  app.finished = true
  app.modal = null
  app.renamingId = null
  app.userError = null
  app.userErrorScope = 'new'
}

async function importProgressFile(file) {
  let data
  try { data = JSON.parse(await file.text()) } catch (e) { showToast(t('importFail')); return }
  const store = parseBackup(data, navigator.language)
  if (!store) { showToast(t('importFail')); return }
  pruneUnknownProblems(store, (id) => PROBLEM_BY_ID.has(id))
  if (!window.confirm(t('importConfirm'))) return
  app.store = store
  saveStore()
  resetUIForSwitch()
  startNext()
  showToast(t('importOk'))
}

function resetProgress() {
  const u = activeUser()
  if (!window.confirm(t('resetConfirm', { name: u.name }))) return
  const p = prog()
  app.store.progress[u.id] = { ...emptyProgress(), prefs: { ...p.prefs } }
  saveStore()
  resetUIForSwitch()
  startNext()
  showToast(t('resetOk'))
}

// ---------------------------------------------------------------- users
function switchToUser(id) {
  if (!setActiveUser(app.store, id)) return
  saveStore()
  resetUIForSwitch()
  startNext()
}

function openUsersModal() {
  app.modal = 'users'
  app.renamingId = null
  app.userError = null
  app.userErrorScope = 'new'
  render()
}

function submitNewUser() {
  const input = document.getElementById('new-user-name')
  const name = input ? input.value : ''
  const err = validateUserName(app.store, name)
  if (err) { app.userError = err; app.userErrorScope = 'new'; render(); return }
  const u = addUser(app.store, name)
  setActiveUser(app.store, u.id)
  saveStore()
  resetUIForSwitch()
  startNext()
  showToast(t('userCreated'))
}

function beginRenameUser(id) {
  if (!app.store.users.some((u) => u.id === id)) return
  app.renamingId = id
  app.userError = null
  app.userErrorScope = 'rename'
  render()
  const el = document.querySelector('[data-role="rename-input"]')
  if (el) {
    el.focus()
    const n = el.value.length
    try { el.setSelectionRange(n, n) } catch (e) { /* noop */ }
  }
}

function cancelRenameUser() {
  app.renamingId = null
  app.userError = null
  render()
}

function submitRenameUser() {
  const id = app.renamingId
  if (!id) return
  const input = document.querySelector('[data-role="rename-input"]')
  const name = input ? input.value : ''
  const err = validateUserName(app.store, name, id)
  if (err) { app.userError = err; app.userErrorScope = 'rename'; render(); return }
  renameUser(app.store, id, name)
  saveStore()
  app.renamingId = null
  app.userError = null
  showToast(t('userRenamed'))
}

function confirmDeleteUser(id) {
  const u = app.store.users.find((x) => x.id === id)
  if (!u) return
  if (!window.confirm(t('deleteUserConfirm', { name: u.name }))) return
  const wasActive = id === app.store.activeUserId
  deleteUser(app.store, id, navigator.language)
  saveStore()
  app.renamingId = null
  app.userError = null
  if (wasActive) {
    resetUIForSwitch()
    startNext()
  }
  showToast(t('userDeleted'))
}

// ---------------------------------------------------------------- rendering
function statCell(num, label) {
  return `<div class="stat"><span class="stat-num">${esc(num)}</span><span class="stat-label">${esc(label)}</span></div>`
}

function renderTopbar() {
  const st = stats()
  const u = activeUser()
  return `<header class="topbar">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true"><i class="bm-b">珍</i><i class="bm-w">珑</i><span class="bm-x">小</span></div>
      <div class="brand-text"><h1>Tsumego</h1><p>${esc(t('tagline'))}</p></div>
    </div>
    <div class="stats" aria-label="stats">
      ${statCell(st.due, t('statsDue'))}
      ${statCell(st.newAvail, t('statsNew'))}
      ${statCell(st.solvedToday, t('statsSolved'))}
      ${statCell(st.streak, t('statsStreak'))}
    </div>
    <button class="user-chip" data-action="open-users" title="${esc(t('switchUser'))}" aria-label="${esc(t('switchUser') + ': ' + u.name)}">
      <span class="avatar" style="background:${esc(u.color)}">${esc(initialOf(u.name))}</span>
      <span class="user-chip-name">${esc(u.name)}</span>
      <svg class="chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    <div class="top-actions">
      <button class="btn ghost" data-action="open-deck" aria-label="${esc(t('library'))}">${icon('grid')}<span>${esc(t('library'))}</span></button>
      <button class="btn ghost" data-action="open-settings" aria-label="${esc(t('settings'))}">${icon('gear')}<span>${esc(t('settings'))}</span></button>
    </div>
  </header>`
}

function cardStatusText(c, ts = now()) {
  if (!c || !c.phase || c.phase === 'new') return { key: 'new', text: t('cardNew') }
  if (c.phase === 'learning') return { key: 'learning', text: t('cardLearning') }
  if (c.phase === 'review') {
    if (c.due <= ts) return { key: 'review', text: t('cardDue') }
    return { key: 'review', text: `${t('cardReview')} · ${formatDateTime(lang(), c.due)}` }
  }
  return { key: 'new', text: t('cardNew') }
}

function renderInfo() {
  const st = stats()
  const total = PROBLEMS.length
  const pct = total ? Math.round((st.seen / total) * 100) : 0
  let problemCard = ''
  if (app.session && app.currentId) {
    const p = PROBLEM_BY_ID.get(app.currentId)
    const s = app.session
    const c = prog().cards[app.currentId]
    const stt = cardStatusText(c)
    const sideLabel = p.toPlay === 'B' ? t('blackToPlay') : t('whiteToPlay')
    problemCard = `<section class="card problem-card">
      <div class="eyebrow">${esc(t('infoSet'))}</div>
      <div class="set-title">${esc(p.setTitle)}</div>
      <div class="problem-head">
        <div class="problem-no">#${p.index}<span>/ ${total}</span></div>
        <div class="badge to-play ${p.toPlay === 'B' ? 'is-black' : 'is-white'}"><span class="stone-dot ${p.toPlay === 'B' ? 'b' : 'w'}"></span>${esc(sideLabel)}</div>
      </div>
      ${p.prompt ? `<div class="task-row"><span class="task-label">${esc(t('taskLabel'))}</span><span class="task-text">${esc(p.prompt)}</span></div>` : ''}
      <dl class="facts">
        <div class="fact"><dt>${esc(t('attemptLabel'))}</dt><dd>${esc(t('mistakes'))} ${s.mistakes} · ${esc(t('hints'))} ${s.hintsUsed}</dd></div>
        <div class="fact"><dt>${esc(t('nextReview'))}</dt><dd><span class="status-dot ${stt.key}"></span>${esc(stt.text)}</dd></div>
        <div class="fact"><dt>${esc(t('formLabel'))}</dt><dd>${app.form + 1} / 8</dd></div>
      </dl>
    </section>`
  }
  const progressCard = `<section class="card progress-card">
    <div class="eyebrow">${esc(t('infoProgress'))}</div>
    <div class="progress-head"><span>${esc(t('practiced', { n: st.seen, total }))}</span><strong>${pct}%</strong></div>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
    <div class="legend-line">
      <span><i class="lg new"></i>${esc(t('legendNew'))} ${st.unseen}</span>
      <span><i class="lg learning"></i>${esc(t('legendLearning'))} ${st.learning}</span>
      <span><i class="lg review"></i>${esc(t('legendReview'))} ${st.review}</span>
    </div>
    <div class="mini-stats">
      <div><span>${esc(t('statsSolved'))}</span><strong>${st.solvedToday}</strong></div>
      <div><span>${esc(t('accurate'))}</span><strong>${st.cleanToday}${st.solvedToday ? ` / ${st.solvedToday}` : ''}</strong></div>
      <div><span>${esc(t('statsStreak'))}</span><strong>${esc(t('daysUnit', { n: st.streak }))}</strong></div>
    </div>
    <div class="card-links">
      <button class="btn link" data-action="open-deck">${esc(t('library'))} →</button>
      <button class="btn link" data-action="open-performance">${esc(t('openPerformance'))} →</button>
    </div>
  </section>`
  return `<aside class="side info-col">${problemCard}${progressCard}<p class="micro howto">${esc(t('howTo'))}</p></aside>`
}

function renderFeedback(s, puzzle) {
  const fb = app.feedback || { kind: 'default' }
  const side = puzzle.toPlay === 'B' ? t('blackToPlay') : t('whiteToPlay')
  const quote = (c) => (c ? `<blockquote class="fb-quote">${esc(c)}</blockquote>` : '')
  const card = (kind, mark, title, body, extra = '') => `<section class="card feedback-card fb-${kind}">
      <div class="fb-mark" aria-hidden="true">${mark}</div>
      <div class="fb-content"><div class="fb-title">${esc(title)}</div>${body ? `<p class="fb-body">${esc(body)}</p>` : ''}${extra}</div>
    </section>`
  switch (fb.kind) {
    case 'correct':
      return card('ok', '✓', t('correctShort'), '')
    case 'solved':
      return card('ok', '✓', t('solvedTitle'), t('solvedBody'), quote(fb.comment))
    case 'revealed':
      return card('info', '◎', t('solvedByReveal'), t('revealedNote') + (s.answerCaptures > 0 ? ` ${t('answerTotalCaptures', { n: s.answerCaptures })}` : ''), quote(fb.comment))
    case 'hint':
      return card('info', '?', t('hintUsed'), '')
    case 'wrongOff':
      return card('bad', '✗', t('wrongOffTree'), '')
    case 'refuted':
      return card('bad', '✗', t('wrongRefuted'), t('refuteNote'), quote(fb.comment))
    case 'illegal':
      return card('bad', '!', t('illegal', { reason: illegalReason(fb.reason) }), '')
    default:
      return card('idle', puzzle.toPlay === 'B' ? '●' : '○', side, '')
  }
}

function illegalReason(reason) {
  const s = String(reason || '')
  if (/Overwrite/i.test(s)) return t('reasonOverwrite')
  if (/Suicide/i.test(s)) return t('reasonSuicide')
  if (/Ko/i.test(s)) return t('reasonKo')
  return s || '—'
}

function renderBoardColumn() {
  const s = app.session
  const p = PROBLEM_BY_ID.get(app.currentId)
  const puzzle = s.puzzle
  const size = puzzle.size
  const form = app.form
  const viewMode = app.store.settings.view === 'full' ? 'full' : 'crop'
  const geom = boardGeometry(puzzle, viewMode, form)
  const interactive = !s.isSolved && !s.isRefuting
  // Render a display-oriented copy of the board & markers; the session itself
  // always works in original SGF coordinates.
  const displayBoard = { signMap: transformSignMap(s.displayBoard.signMap, form, size) }
  const toDisplayMove = (m) => {
    if (!m) return null
    const [x, y] = transformPoint(form, m.x, m.y, size)
    return { ...m, x, y }
  }
  const numbers = s.solvedBy === 'reveal' && s.answerMoves && s.answerMoves.length
    ? s.answerMoves.map((m) => toDisplayMove(m)) : null
  // Only surviving stones carry a number: if a move's stone was captured later,
  // its intersection is empty in the final position and a floating number there
  // would be misleading. Captured moves stay listed in the answer-order card.
  const boardNumbers = numbers ? numbers.filter((m) => {
    const lastHere = numbers.filter((o) => o.x === m.x && o.y === m.y).pop()
    if (lastHere !== m) return false
    const sign = displayBoard.signMap[m.y] && displayBoard.signMap[m.y][m.x]
    return (m.color === 'B' ? 1 : -1) === sign
  }) : null
  const out = renderBoardSvg({
    puzzle, board: displayBoard, geom, interactive, lastMove: toDisplayMove(s.lastMove()),
    hint: app.hint, wrongGuess: app.wrongGuess, numbers: boardNumbers,
  })
  app.geom = geom
  app.interactive = interactive
  const sideLabel = p.toPlay === 'B' ? t('blackToPlay') : t('whiteToPlay')
  return `<section class="board-column">
    <div class="board-top">
      <div class="turn-chip ${p.toPlay === 'B' ? 'dark' : 'light'}"><span class="stone-dot ${p.toPlay === 'B' ? 'b' : 'w'}"></span>${esc(sideLabel)}</div>
      <div class="board-meta">${esc(p.setTitle)} · ${esc(p.label)}</div>
    </div>
    <div class="goban" id="board" style="aspect-ratio:${geom.width} / ${geom.height}">${out.svg}</div>
    <div class="board-foot">
      <div class="view-switch" role="group" aria-label="${esc(t('setView'))}">
        <button class="view-option${viewMode === 'crop' ? ' is-active' : ''}" data-action="set-view" data-view="crop" aria-pressed="${viewMode === 'crop'}" title="${esc(t('viewToggleTitle'))}">${esc(t('viewCrop'))}</button>
        <button class="view-option${viewMode === 'full' ? ' is-active' : ''}" data-action="set-view" data-view="full" aria-pressed="${viewMode === 'full'}" title="${esc(t('viewToggleTitle'))}">${esc(t('viewFull'))}</button>
      </div>
      <span class="kbd-hint">H · U · S</span>
    </div>
  </section>`
}

function renderAnswerCard(s) {
  const moves = s.answerMoves || []
  const total = s.answerCaptures || 0
  const chips = moves.map((m) => {
    const [dx, dy] = transformPoint(app.form, m.x, m.y, s.puzzle.size)
    const coord = `${colLabel(dx)}${rowLabel(dy, s.puzzle.size)}`
    const cap = m.captures > 0 ? `<span class="answer-cap">${esc(t('capturesShort', { n: m.captures }))}</span>` : ''
    return `<li class="answer-move"><span class="answer-no">${m.n}</span><span class="mv-stone ${m.color === 'B' ? 'b' : 'w'}"></span><span class="answer-coord">${esc(coord)}</span>${cap}</li>`
  }).join('')
  return `<section class="card answer-card">
    <div class="answer-head">
      <span class="eyebrow">${esc(t('answerTitle'))}</span>
      <span class="answer-count">${esc(t('answerMovesCount', { n: moves.length }))}</span>
    </div>
    <ol class="answer-moves">${chips}</ol>
    <div class="answer-total${total > 0 ? ' has-captures' : ''}">${esc(total > 0 ? t('answerTotalCaptures', { n: total }) : t('answerNoCaptures'))}</div>
  </section>`
}

function renderSide() {
  const s = app.session
  const puzzle = s.puzzle
  const fb = renderFeedback(s, puzzle)
  const answerCard = s.isSolved && s.solvedBy === 'reveal' && s.answerMoves && s.answerMoves.length ? renderAnswerCard(s) : ''
  let controls = ''
  if (s.isSolved) {
    const preview = previewDelays(prog().cards[app.currentId], now())
    controls = `<section class="card rating-card">
      <div class="rating-title">${esc(t('ratingPrompt'))}</div>
      <div class="rating-grid">
        ${RATINGS.map((r) => {
          const k = r[0].toUpperCase() + r.slice(1)
          return `<button class="rate rate-${r}" data-action="rate" data-rating="${r}"><span class="rate-label">${esc(t('rating' + k))}</span><span class="rate-due">${esc(formatDueDelay(lang(), preview[r]))}</span></button>`
        }).join('')}
      </div>
      <p class="micro center">${esc(t('shortcutsBody'))}</p>
    </section>`
  } else if (s.isRefuting) {
    controls = `<div class="control-stack">
      <button class="btn solid wide" data-action="retry">${icon('refresh')}<span>${esc(t('retry'))}</span></button>
      <button class="btn text wide" data-action="skip">${esc(t('skip'))}</button>
    </div>`
  } else {
    controls = `<div class="control-stack">
      <div class="controls-grid">
        <button class="btn soft" data-action="hint">${icon('bulb')}<span>${esc(t('hint'))}</span></button>
        <button class="btn soft" data-action="show-solution">${icon('eye')}<span>${esc(t('showSolution'))}</span></button>
      </div>
      <div class="controls-grid two">
        <button class="btn text" data-action="undo" ${s.history.length ? '' : 'disabled'}>${icon('undo')}<span>${esc(t('undo'))}</span></button>
        <button class="btn text" data-action="skip">${icon('skip')}<span>${esc(t('skip'))}</span></button>
      </div>
    </div>`
  }
  return `<aside class="side action-col">${fb}${answerCard}<div class="control-stack">${controls}</div>
    ${s.isSolved ? '' : `<p class="micro howto">${esc(t('shortcutsPlay'))}</p>`}
  </aside>`
}

function renderDone() {
  const st = stats()
  const ts = now()
  const skippedCount = app.skipped.size
  const randomRound = (prog().prefs.pickMode || 'sequence') === 'random' && app.roundDone.size > 0
  const canRestart = skippedCount > 0 || randomRound
  let notes = []
  if (st.limit > 0 && st.newAvail === 0 && st.unseen > 0) notes.push(t('doneLimit', { limit: st.limit }))
  if (st.unseen === 0) notes.push(t('doneAll'))
  let nextDue = null
  for (const c of Object.values(prog().cards)) {
    if (c && c.phase !== 'new' && c.due > ts && (nextDue === null || c.due < nextDue)) nextDue = c.due
  }
  if (nextDue !== null && nextDue - ts < 2 * 60 * 60 * 1000) notes.push(t('doneNextDue', { t: formatDueDelay(lang(), nextDue - ts) }))
  if (skippedCount > 0) notes.push(t('doneSkipped', { n: skippedCount }))
  return `<section class="board-column done-wrap">
    <div class="card done-card">
      <div class="done-mark">✓</div>
      <h2>${esc(t('doneTitle'))}</h2>
      <p class="done-body">${esc(t('doneBody', { n: st.solvedToday }))}</p>
      ${notes.length ? `<ul class="done-notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <div class="done-actions">
        <button class="btn solid" data-action="open-deck">${icon('grid')}<span>${esc(t('openLibrary'))}</span></button>
        <button class="btn ghost" data-action="open-settings">${esc(t('adjustNew'))}</button>
        ${canRestart ? `<button class="btn ghost" data-action="restart-round">${esc(t('restartRound'))}</button>` : ''}
      </div>
    </div>
  </section>`
}

function renderDeckModal() {
  const st = stats()
  const ts = now()
  const cards = prog().cards
  const groups = []
  for (const p of PROBLEMS) {
    let g = groups[groups.length - 1]
    if (!g || g.set !== p.set) {
      g = { set: p.set, id: p.set, title: p.setTitle, items: [] }
      groups.push(g)
    }
    g.items.push(p)
  }
  const cellFor = (p) => {
    const c = cards[p.id]
    let cls = 'new'
    if (c) {
      if (c.phase === 'learning') cls = 'learning'
      else if (c.phase === 'review') cls = c.due <= ts ? 'due' : 'scheduled'
    }
    return `<button class="deck-cell st-${cls}${app.currentId === p.id ? ' current' : ''}" data-action="start-card" data-id="${esc(p.id)}" title="${esc(`${p.setTitle} · ${p.label}`)}">${String(p.index).padStart(2, '0')}</button>`
  }
  const sections = groups.map((g) => {
    const done = g.items.filter((p) => cards[p.id]).length
    return `<section class="deck-set" data-set="${esc(g.id)}">
        <div class="deck-set-head"><h3 class="deck-set-title">${esc(g.title)}</h3><span class="deck-set-meta">${esc(t('deckSetMeta', { done, total: g.items.length }))}</span></div>
        <div class="deck-grid">${g.items.map(cellFor).join('')}</div>
      </section>`
  }).join('')
  return `<div class="overlay" data-action="backdrop">
    <div class="modal deck-modal" role="dialog" aria-modal="true" aria-label="${esc(t('deckTitle'))}">
      <div class="modal-head">
        <div><h2>${esc(t('deckTitle'))}</h2><p class="modal-sub">${esc(t('deckSummary', { total: PROBLEMS.length, new: st.unseen, learning: st.learning, review: st.review }))}</p></div>
        <button class="icon-btn" data-action="close-modal" aria-label="${esc(t('close'))}">✕</button>
      </div>
      <div class="deck-legend">
        <span><i class="lg new"></i>${esc(t('deckLegendNew'))}</span>
        <span><i class="lg learning"></i>${esc(t('deckLegendLearning'))}</span>
        <span><i class="lg due"></i>${esc(t('deckLegendDue'))}</span>
        <span><i class="lg scheduled"></i>${esc(t('deckLegendScheduled'))}</span>
      </div>
      <div class="deck-sets">${sections}</div>
      <p class="micro center">${esc(t('deckHint'))}</p>
    </div>
  </div>`
}

function renderUsersModal() {
  const ts = now()
  const rows = app.store.users.map((u) => {
    const isActive = u.id === app.store.activeUserId
    const p = app.store.progress[u.id]
    const perf = performanceSummary(p, ts)
    const editing = app.renamingId === u.id
    const err = editing && app.userErrorScope === 'rename' && app.userError
      ? `<p class="form-error">${esc(t(app.userError))}</p>` : ''
    if (editing) {
      return `<div class="user-row editing" data-user-id="${esc(u.id)}">
        <span class="avatar" style="background:${esc(u.color)}">${esc(initialOf(u.name))}</span>
        <div class="user-info">
          <input class="text-input rename-input" data-role="rename-input" data-id="${esc(u.id)}" value="${esc(u.name)}" maxlength="24" aria-label="${esc(t('renameUser'))}" autocomplete="off">
          ${err}
        </div>
        <div class="user-actions">
          <button class="btn solid small" data-action="save-rename">${esc(t('save'))}</button>
          <button class="btn ghost small" data-action="cancel-rename">${esc(t('cancel'))}</button>
        </div>
      </div>`
    }
    return `<div class="user-row${isActive ? ' is-active' : ''}" data-user-id="${esc(u.id)}">
      <span class="avatar" style="background:${esc(u.color)}">${esc(initialOf(u.name))}</span>
      <div class="user-info">
        <div class="user-name-line"><span class="user-row-name">${esc(u.name)}</span>${isActive ? `<span class="you-badge">${esc(t('currentUser'))}</span>` : ''}</div>
        <div class="user-perf">
          <span>${esc(t('perfAttempts'))} ${perf.attempts}</span>
          <span>${esc(t('perfCleanRate'))} ${esc(fmtPercent(perf.cleanRate))}</span>
          <span>${esc(t('perfAvgTime'))} ${esc(formatDurationMs(perf.avgMs))}</span>
          <span>${esc(t('perfStreak'))} ${esc(t('daysUnit', { n: perf.streak }))}</span>
        </div>
      </div>
      <div class="user-actions">
        ${isActive ? '' : `<button class="btn soft small" data-action="switch-user" data-id="${esc(u.id)}">${esc(t('switchUser'))}</button>`}
        <button class="icon-btn" data-action="rename-user" data-id="${esc(u.id)}" title="${esc(t('renameUser'))}" aria-label="${esc(t('renameUser'))}">${icon('pencil', 16)}</button>
        <button class="icon-btn danger" data-action="delete-user" data-id="${esc(u.id)}" title="${esc(t('deleteUser'))}" aria-label="${esc(t('deleteUser'))}">${icon('trash', 16)}</button>
      </div>
    </div>`
  }).join('')
  const err = app.userErrorScope === 'new' && app.userError ? `<p class="form-error">${esc(t(app.userError))}</p>` : ''
  return `<div class="overlay" data-action="backdrop">
    <div class="modal users-modal" role="dialog" aria-modal="true" aria-label="${esc(t('usersTitle'))}">
      <div class="modal-head">
        <div><h2>${esc(t('usersTitle'))}</h2><p class="modal-sub">${esc(t('usersSub'))}</p></div>
        <button class="icon-btn" data-action="close-modal" aria-label="${esc(t('close'))}">✕</button>
      </div>
      <div class="user-list">${rows}</div>
      <div class="add-user">
        <label class="eyebrow" for="new-user-name">${esc(t('addUser'))}</label>
        <div class="add-user-row">
          <input id="new-user-name" class="text-input" data-role="new-user-name" maxlength="24" placeholder="${esc(t('userNamePh'))}" autocomplete="off">
          <button class="btn solid" data-action="add-user">${esc(t('addUserBtn'))}</button>
        </div>
        ${err}
      </div>
      <p class="micro">${esc(t('usersNote'))}</p>
      <div class="modal-foot">
        <button class="btn ghost" data-action="open-performance">${esc(t('openPerformance'))}</button>
        <button class="btn solid" data-action="close-modal">${esc(t('close'))}</button>
      </div>
    </div>
  </div>`
}

function renderPerformanceModal() {
  const u = activeUser()
  const st = stats()
  const p = prog()
  const perf = performanceSummary(p, now())
  const tiles = [
    [t('practicedLabel'), `${st.seen} / ${PROBLEMS.length}`],
    [t('perfAttempts'), perf.attempts],
    [t('perfClean'), perf.clean],
    [t('perfCleanRate'), fmtPercent(perf.cleanRate)],
    [t('perfAvgTime'), formatDurationMs(perf.avgMs)],
    [t('perfHints'), perf.hints],
    [t('perfMistakes'), perf.mistakes],
    [t('perfRevealed'), perf.revealed],
    [t('perfDays'), perf.daysActive],
  ]
  const totalRatings = RATINGS.reduce((a, r) => a + (perf.ratings[r] || 0), 0)
  const ratingBars = RATINGS.map((r) => {
    const n = perf.ratings[r] || 0
    const pct = totalRatings ? Math.round((n / totalRatings) * 100) : 0
    return `<div class="rating-stat"><span class="rating-stat-label">${esc(t('rating' + ratingKey(r)))}</span><div class="rating-stat-bar"><i class="rb-${r}" style="width:${pct}%"></i></div><span class="rating-stat-n">${n}</span></div>`
  }).join('')
  const recent = (p.history || []).slice(-10).reverse().map((h) => {
    const prob = PROBLEM_BY_ID.get(h.problemId)
    if (!prob) return ''
    const flags = []
    if (h.clean) flags.push(t('cleanTag'))
    else if (h.revealed) flags.push(t('revealedTag'))
    else {
      if (h.mistakes) flags.push(t('mistakesTag', { n: h.mistakes }))
      if (h.hints) flags.push(t('hintsTag', { n: h.hints }))
    }
    return `<li class="attempt-row"><span class="attempt-no">#${prob.index}</span><span class="attempt-when">${esc(formatDateTime(lang(), h.ts))}</span><span class="attempt-rating rt-${h.rating}">${esc(t('rating' + ratingKey(h.rating)))}</span><span class="attempt-time">${esc(formatDurationMs(h.elapsedMs))}</span><span class="attempt-flags">${flags.map((f) => `<span>${esc(f)}</span>`).join('')}</span></li>`
  }).join('')
  return `<div class="overlay" data-action="backdrop">
    <div class="modal performance-modal" role="dialog" aria-modal="true" aria-label="${esc(t('perfTitle'))}">
      <div class="modal-head">
        <div><h2>${esc(t('perfTitle'))}</h2><p class="modal-sub">${esc(t('perfFor', { name: u.name }))}</p></div>
        <button class="icon-btn" data-action="close-modal" aria-label="${esc(t('close'))}">✕</button>
      </div>
      <div class="perf-grid">
        ${tiles.map(([label, val]) => `<div class="perf-tile"><span>${esc(label)}</span><strong>${esc(val)}</strong></div>`).join('')}
      </div>
      <h3>${esc(t('perfRatings'))}</h3>
      <div class="rating-stats">${ratingBars}</div>
      <h3>${esc(t('perfRecent'))}</h3>
      ${recent ? `<ul class="attempt-list">${recent}</ul>` : `<p class="body-text">${esc(t('perfNoRecent'))}</p>`}
      <p class="micro">${esc(t('perfNote'))}</p>
      <div class="modal-foot"><button class="btn ghost" data-action="open-users">${esc(t('usersTitle'))}</button><button class="btn solid" data-action="close-modal">${esc(t('close'))}</button></div>
    </div>
  </div>`
}

function renderSettingsModal() {
  const s = app.store.settings
  const prefs = prog().prefs
  const newOpts = NEW_OPTIONS.map((n) => `<option value="${n}" ${Number(prefs.newPerDay) === n ? 'selected' : ''}>${n === 0 ? esc(t('allProblems')) : esc(t('problemsUnit', { n }))}</option>`).join('')
  const langOpts = [['auto', t('langAuto')], ['zh', '中文'], ['en', 'English']]
    .map(([v, label]) => `<option value="${v}" ${s.language === v ? 'selected' : ''}>${esc(label)}</option>`).join('')
  const viewOpts = [['crop', t('viewCrop')], ['full', t('viewFull')]]
    .map(([v, label]) => `<option value="${v}" ${s.view === v ? 'selected' : ''}>${esc(label)}</option>`).join('')
  const pickOpts = [['sequence', t('pickModeSequence')], ['random', t('pickModeRandom')]]
    .map(([v, label]) => `<option value="${v}" ${(prefs.pickMode || 'sequence') === v ? 'selected' : ''}>${esc(label)}</option>`).join('')
  const credit = DATA && DATA.meta && DATA.meta.credit
  const creditHtml = credit ? `<p class="body-text">${esc(t('aboutData', { attribution: credit.attribution, license: credit.license }))}</p>
      <p class="body-text micro"><a href="${esc(credit.sourceUrl)}" target="_blank" rel="noopener">${esc(t('aboutSourceLink'))}</a> · <a href="${esc(credit.licenseUrl)}" target="_blank" rel="noopener">${esc(t('aboutLicenseLink'))}</a></p>` : ''
  return `<div class="overlay" data-action="backdrop">
    <div class="modal settings-modal" role="dialog" aria-modal="true" aria-label="${esc(t('settingsTitle'))}">
      <div class="modal-head">
        <h2>${esc(t('settingsTitle'))}</h2>
        <button class="icon-btn" data-action="close-modal" aria-label="${esc(t('close'))}">✕</button>
      </div>
      <div class="form-row"><label for="set-new">${esc(t('setNewPerDay'))}</label><select id="set-new" data-setting="newPerDay">${newOpts}</select></div>
      <p class="micro">${esc(t('setNewHint'))} · ${esc(t('forUser', { name: activeUser().name }))}</p>
      <div class="form-row"><label for="set-pick">${esc(t('setPickMode'))}</label><select id="set-pick" data-setting="pickMode">${pickOpts}</select></div>
      <p class="micro">${esc(t('setPickModeHint'))}</p>
      <div class="form-row"><label for="set-lang">${esc(t('setLanguage'))}</label><select id="set-lang" data-setting="language">${langOpts}</select></div>
      <div class="form-row"><label for="set-view">${esc(t('setView'))}</label><select id="set-view" data-setting="view">${viewOpts}</select></div>
      <p class="micro">${esc(t('setViewHint'))}</p>
      <hr class="sep">
      <div class="form-row"><label>${esc(t('usersTitle'))}</label><button class="btn soft" data-action="open-users">${esc(t('manageUsers'))}</button></div>
      <p class="micro">${esc(t('usersSub'))}</p>
      <hr class="sep">
      <h3>${esc(t('dataTitle'))}</h3>
      <p class="micro">${esc(t('storageNote'))}</p>
      <div class="btn-row">
        <button class="btn soft" data-action="export">${esc(t('exportBtn'))}</button>
        <button class="btn soft" data-action="import">${esc(t('importBtn'))}</button>
        <button class="btn danger-ghost" data-action="reset">${esc(t('resetBtn'))}</button>
      </div>
      <input type="file" id="import-file" accept=".json,application/json" hidden>
      <hr class="sep">
      <h3>${esc(t('aboutTitle'))}</h3>
      <p class="body-text">${esc(t('aboutBody'))}</p>
      ${creditHtml}
      <h3>${esc(t('shortcutsTitle'))}</h3>
      <p class="body-text">${esc(t('shortcutsBody'))}</p>
      <div class="modal-foot"><span class="modal-version">${esc(APP_NAME)} · v${esc(APP_VERSION)}</span><button class="btn solid" data-action="close-modal">${esc(t('close'))}</button></div>
    </div>
  </div>`
}

function html() {
  const finished = app.finished || !app.session
  const u = activeUser()
  const credit = DATA && DATA.meta && DATA.meta.credit
  return `${renderTopbar()}
  <main class="layout${finished ? ' is-finished' : ''}">
    ${renderInfo()}
    ${finished ? renderDone() : renderBoardColumn()}
    ${finished ? '' : renderSide()}
  </main>
  ${app.modal === 'deck' ? renderDeckModal() : app.modal === 'settings' ? renderSettingsModal() : app.modal === 'users' ? renderUsersModal() : app.modal === 'performance' ? renderPerformanceModal() : ''}
  ${app.toast ? `<div class="toast" role="status">${esc(app.toast.text)}</div>` : ''}
  <footer class="footer">
    <span class="footer-who"><span class="avatar avatar-sm" style="background:${esc(u.color)}">${esc(initialOf(u.name))}</span><span>${esc(t('currentUserLabel'))}: <strong>${esc(u.name)}</strong></span></span>
    <span class="dot">·</span>
    <span class="footer-version">${esc(APP_NAME)} <strong>v${esc(APP_VERSION)}</strong></span>
    <span class="dot">·</span>
    <span>${esc(t('footerNote'))}</span>${credit ? `
    <span class="dot">·</span>
    <a class="footer-credit" href="${esc(credit.sourceUrl)}" target="_blank" rel="noopener">${esc(t('footerCredit'))}</a>` : ''}
  </footer>`
}

function render() {
  if (!appEl) return
  document.documentElement.lang = lang() === 'zh' ? 'zh-CN' : 'en'
  document.title = lang() === 'zh' ? 'Tsumego · 死活题训练' : 'Tsumego · life & death trainer'
  // Keep typed text + focus when an unrelated re-render happens (toast timer, etc.).
  const active = document.activeElement
  const focusRole = active && active.dataset ? active.dataset.role : null
  let keep = null
  if (focusRole === 'new-user-name' || focusRole === 'rename-input') {
    keep = { role: focusRole, value: active.value, start: active.selectionStart }
  }
  appEl.innerHTML = html()
  if (keep) {
    const el = appEl.querySelector(`[data-role="${keep.role}"]`)
    if (el) {
      el.value = keep.value
      el.focus()
      try { el.setSelectionRange(keep.start ?? keep.value.length, keep.start ?? keep.value.length) } catch (e) { /* noop */ }
    }
  }
}

// ---------------------------------------------------------------- events
function wireEvents() {
  document.addEventListener('click', (e) => {
    const target = e.target
    const svg = target.closest && target.closest('svg.goban-svg')
    if (svg) {
      if (!app.modal && app.session && app.interactive) {
        const p = pointFromEvent(e, svg, app.geom)
        if (p) handleBoardPoint(p.x, p.y)
      }
      return
    }
    const el = target.closest && target.closest('[data-action]')
    if (!el) return
    const action = el.dataset.action
    if (action === 'backdrop') {
      if (target === el) { app.modal = null; render() }
      return
    }
    switch (action) {
      case 'open-deck': app.modal = 'deck'; render(); break
      case 'open-settings': app.modal = 'settings'; render(); break
      case 'open-users': openUsersModal(); break
      case 'open-performance': app.modal = 'performance'; app.renamingId = null; app.userError = null; render(); break
      case 'switch-user': switchToUser(el.dataset.id); break
      case 'add-user': submitNewUser(); break
      case 'rename-user': beginRenameUser(el.dataset.id); break
      case 'save-rename': submitRenameUser(); break
      case 'cancel-rename': cancelRenameUser(); break
      case 'delete-user': confirmDeleteUser(el.dataset.id); break
      case 'close-modal': app.modal = null; render(); break
      case 'start-card': { const id = el.dataset.id; if (id) startCard(id); break }
      case 'set-view': {
        const next = el.dataset.view === 'full' ? 'full' : 'crop'
        if (app.store.settings.view !== next) { app.store.settings.view = next; saveStore(); render() }
        break
      }
      case 'hint': doHint(); break
      case 'show-solution': doReveal(); break
      case 'undo': doUndo(); break
      case 'skip': doSkip(); break
      case 'retry': doRetry(); break
      case 'rate': { const r = el.dataset.rating; if (RATINGS.includes(r)) rate(r); break }
      case 'restart-round': restartRound(); break
      case 'export': exportProgress(); break
      case 'import': { const f = document.getElementById('import-file'); if (f) f.click(); break }
      case 'reset': resetProgress(); break
      default: break
    }
  })

  document.addEventListener('pointermove', (e) => {
    const ghost = document.getElementById('ghost')
    if (!ghost) return
    if (e.pointerType === 'touch') { ghost.style.opacity = 0; return }
    const svg = e.target.closest && e.target.closest('svg.goban-svg')
    if (!svg || !app.interactive || !app.session || app.modal) { ghost.style.opacity = 0; return }
    const gp = ghostPosition(e, svg, app.geom)
    if (!gp) { ghost.style.opacity = 0; return }
    const [ox, oy] = inversePoint(app.form, gp.x, gp.y, app.session.puzzle.size)
    if (app.session.displayBoard.get([ox, oy]) !== 0) { ghost.style.opacity = 0; return }
    ghost.setAttribute('cx', gp.ux)
    ghost.setAttribute('cy', gp.uy)
    ghost.style.opacity = 0.55
  })

  document.addEventListener('change', (e) => {
    const tgt = e.target
    if (tgt && tgt.matches && tgt.matches('[data-setting]')) {
      const key = tgt.dataset.setting
      let val = tgt.value
      if (key === 'newPerDay') val = parseInt(val, 10) || 0
      if (key === 'view' && !['crop', 'full'].includes(val)) val = 'crop'
      if (key === 'language' && !['auto', 'zh', 'en'].includes(val)) val = 'auto'
      if (key === 'pickMode' && !['sequence', 'random'].includes(val)) val = 'sequence'
      if (key === 'newPerDay') prog().prefs.newPerDay = NEW_OPTIONS.includes(val) ? val : 10
      else if (key === 'pickMode') {
        if ((prog().prefs.pickMode || 'sequence') !== val) {
          prog().prefs.pickMode = val
          // a different strategy starts a fresh round (skipped / done cards reset)
          app.roundDone.clear()
          app.skipped.clear()
        }
      } else app.store.settings[key] = val
      saveStore()
      if ((key === 'newPerDay' || key === 'pickMode') && app.finished) startNext(); else render()
      return
    }
    if (tgt && tgt.id === 'import-file') {
      const f = tgt.files && tgt.files[0]
      if (f) importProgressFile(f)
    }
  })

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const tag = e.target && e.target.tagName
    const role = e.target && e.target.dataset ? e.target.dataset.role : null
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Enter' && role === 'new-user-name') { e.preventDefault(); submitNewUser() }
      else if (e.key === 'Enter' && role === 'rename-input') { e.preventDefault(); submitRenameUser() }
      else if (e.key === 'Escape' && role === 'rename-input') { e.preventDefault(); cancelRenameUser() }
      else if (e.key === 'Escape' && role === 'new-user-name') { e.preventDefault(); app.modal = null; render() }
      return
    }
    if (tag === 'SELECT') return
    const k = e.key.toLowerCase()
    if (e.key === 'Escape') { if (app.modal) { app.modal = null; render() } return }
    if (app.modal) return
    const s = app.session
    if (!s) return
    if (s.isSolved) {
      if (['1', '2', '3', '4'].includes(e.key)) rate(RATINGS[Number(e.key) - 1])
      return
    }
    if (s.isRefuting) {
      if (e.key === 'Enter' || k === 'r') doRetry()
      return
    }
    if (k === 'h') doHint()
    else if (k === 'u') doUndo()
    else if (k === 's') doReveal()
  })
}

// ---------------------------------------------------------------- live-close signal
// When the page is opened by tools/launch.mjs (Start Tsumego.bat), it is opened
// with a small injected marker and keeps a Server-Sent-Events connection to the
// local server. The launcher stops the server (and its console window closes)
// once the last such tab/window is gone. Plain static hosting / `npm start`
// never carries the marker, so they never open this channel.
let liveConnection = null
function connectLiveSignal() {
  try {
    if (typeof EventSource === 'undefined') return
    if (window.__TSUMEGO_LIVE__ !== 1) return
    const loc = window.location
    if (loc.protocol !== 'http:') return
    if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(loc.hostname)) return
    liveConnection = new EventSource('/__live')
  } catch (e) { /* best-effort; the app works without the signal */ }
}

// ---------------------------------------------------------------- boot
function boot() {
  if (!appEl) return
  if (!DATA || !Array.isArray(DATA.problems) || !DATA.problems.length) {
    appEl.innerHTML = `<div class="fatal"><h1>Tsumego</h1><p>Problem data not found. This repository ships without a puzzle collection. See “Problem data” in README.md, import a compatible SGF set into <code>problems/</code>, then reload.</p></div>`
    return
  }
  PROBLEMS = DATA.problems.slice()
  SGF = DATA.sgf
  PROBLEM_BY_ID.clear()
  for (const p of PROBLEMS) PROBLEM_BY_ID.set(p.id, p)
  app.store = loadStore(window.localStorage, navigator.language)
  pruneUnknownProblems(app.store, (id) => PROBLEM_BY_ID.has(id))
  wireEvents()

  // Lightweight test hooks (used by tools/e2e.mjs).
  window.__tsumego = {
    getState: () => {
      const u = activeUser()
      const p = prog()
      return {
        currentId: app.currentId,
        finished: app.finished,
        modal: app.modal,
        solved: !!(app.session && app.session.isSolved),
        refuting: !!(app.session && app.session.isRefuting),
        mistakes: app.session ? app.session.mistakes : null,
        hintsUsed: app.session ? app.session.hintsUsed : null,
        historyLength: app.session ? app.session.history.length : null,
        cards: JSON.parse(JSON.stringify(p.cards)),
        daily: JSON.parse(JSON.stringify(p.daily)),
        history: JSON.parse(JSON.stringify(p.history)),
        performance: performanceSummary(p, now()),
        prefs: { ...p.prefs },
        settings: { ...app.store.settings, newPerDay: p.prefs.newPerDay },
        users: JSON.parse(JSON.stringify(app.store.users)),
        activeUserId: app.store.activeUserId,
        activeUserName: u.name,
        skipped: [...app.skipped],
        roundDone: [...app.roundDone],
        form: app.form,
        formNumber: app.form + 1,
        stats: stats(),
      }
    },
    getStore: () => JSON.parse(JSON.stringify(app.store)),
    getSession: () => app.session,
    pickNextId: () => nextCardId(),
    nextAnswer: () => {
      const s = app.session
      if (!s) return null
      const c = firstCorrectChild(s.puzzle, s.node)
      const m = c ? nodeMove(c) : null
      if (!m) return null
      // display coordinates in the current orientation (what the user must click)
      const [x, y] = transformPoint(app.form, m.x, m.y, s.puzzle.size)
      return { x, y, color: m.color, originalX: m.x, originalY: m.y }
    },
    wrongAnswer: () => {
      const s = app.session
      if (!s) return null
      const c = (s.node.children || []).find((ch) => {
        const m = nodeMove(ch)
        return m && m.color === s.puzzle.toPlay && !isCorrectChild(s.puzzle, s.node, ch) && m.x !== undefined
      })
      const m = c ? nodeMove(c) : null
      if (!m) return null
      const [x, y] = transformPoint(app.form, m.x, m.y, s.puzzle.size)
      return { x, y, originalX: m.x, originalY: m.y }
    },
    // test helpers for the "8 forms" feature: set a specific form / restart the
    // current problem in a fresh session (which picks a new random form).
    forceForm: (form) => {
      const f = Number(form)
      if (!Number.isInteger(f) || f < 0 || f > 7) return false
      app.form = f
      app.hint = null
      app.wrongGuess = null
      render()
      return true
    },
    restartCurrent: () => {
      if (!app.currentId) return false
      startCard(app.currentId)
      return true
    },
    pointToClient: (x, y) => {
      const svg = document.querySelector('svg.goban-svg')
      const g = app.geom
      if (!svg || !g) return null
      const r = svg.getBoundingClientRect()
      return {
        x: r.left + ((g.pad + (x - g.x0) * g.cell) / g.width) * r.width,
        y: r.top + ((g.pad + (y - g.y0) * g.cell) / g.height) * r.height,
      }
    },
  }

  startNext()
  connectLiveSignal()

  // When a session ends but short-term learning cards are still due soon,
  // refresh the done screen so the countdown stays honest and the next card
  // starts automatically once it becomes due.
  setInterval(() => {
    if (app.modal || app.currentId) return
    if (nextCardId()) startNext()
    else if (app.finished) render()
  }, 15000)
}

boot()
