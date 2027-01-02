// Tsumego trainer — app shell, rendering, events, persistence.
// Lightweight vanilla JS (bundled with esbuild). All state changes funnel
// through render(): app.innerHTML = html().
import { buildPuzzle, nodeMove, firstCorrectChild, isCorrectChild, classifyComment } from './puzzle-model.js'
import { PuzzleSession } from './session.js'
import {
  applyRating, previewDelays, dayKey, computeStreak,
  RATINGS, DAY,
} from './srs.js'
import {
  loadStore, saveStore as persistStore, emptyProgress, NEW_OPTIONS,
  validateUserName, addUser, renameUser, deleteUser, setActiveUser,
  recordAttempt, performanceSummary, makeBackup, parseBackup, pruneUnknownProblems, buildLeaderboard,
} from './users.js'
import { resolveLang, translate, formatDueDelay, formatDateTime } from './i18n.js'
import { boardGeometry, renderBoardSvg, pointFromEvent, ghostPosition, colLabel, rowLabel } from './board-svg.js'
import { pickForm, transformPoint, inversePoint, transformSignMap } from './symmetry.js'
import { chooseNextId } from './selection.js'
import { APP_NAME, APP_VERSION } from './version.js'
import { inferRoles } from './role-inference.js'
import { signedKomiForCrop } from './komi.js'
import { outsideFortificationCodes } from './crop-fortify.js'
import { buildImportedCollection, SET_ID_RE, suggestSetId } from './collection-core.js'
import { loadImportedCollections, saveImportedCollection, deleteImportedCollection } from './user-collections.js'
import {
  newEditorState, editorSnapshot, restoreEditorSnapshot,
  editorSetupClick, editorPlayClick, editorGo, editorBack, editorFirst, editorNext,
  editorDeleteNode, editorMakeMain, editorSetComment, editorMark,
  replayEditor, validateEditorState, editorPath, editorDownloadName,
  EDITOR_SIZE, EDITOR_SET_ID_RE,
} from './editor-model.js'

const MAX_ATTEMPT_MS = 30 * 60 * 1000

let DATA = window.TSUMEGO_DATA
let PROBLEMS = DATA ? DATA.problems.slice() : []
let SGF = DATA ? DATA.sgf : {}
let IMPORTED = [] // collections imported in this browser (IndexedDB)
const PROBLEM_BY_ID = new Map(PROBLEMS.map((p) => [p.id, p]))

const appEl = document.getElementById('app')

const app = {
  store: null,
  currentId: null,
  session: null,
  puzzleCache: new Map(),
  skipped: new Set(),
  modal: null, // 'deck' | 'settings' | null
  deckSet: null, // null = collection list page; set id = that collection's puzzle page
  finished: true,
  feedback: null, // { kind, comment?, reason? }
  hint: null, // {x,y}
  hintVisible: false, // H toggles the circle without counting another hint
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
  virtualDraft: null, // { id, name, tags, match } while editing a virtual collection
  virtualError: '', // validation/error text in the virtual-collection modal
  virtualSearch: '', // tag filter in the virtual-collection modal
  editor: null, // author-mode state + UI fields, see openEditor()
  editorGeom: null,
  editorBoard: null,
  importState: null, // in-app SGF collection import dialog state, see openImportDialog()
  engineThinking: false, // a KataGo genmove request is pending
  engineRequestToken: null, // invalidates late engine replies after undo/next/new game
  engineStatus: { state: 'idle', detail: '' }, // Settings availability display
  engineChecking: false, // enabling/testing KataGo is in progress
  engineEnableError: '', // shown under the KataGo toggle/test button
  engineTestMessage: '', // success message after the explicit test
  engineLastFailure: null, // { detail, at } persisted last engine failure
  engineStatusTimer: null,
  engineStatusToken: null,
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
function problemSetGroups() {
  const map = new Map()
  for (const p of PROBLEMS) {
    if (!map.has(p.set)) map.set(p.set, { id: p.set, title: p.setTitle || p.set, count: 0 })
    map.get(p.set).count += 1
  }
  return [...map.values()]
}
function virtualCollections() {
  const list = app.store && app.store.settings ? app.store.settings.virtualCollections : null
  return Array.isArray(list) ? list : []
}
function virtualCollectionById(id) {
  return virtualCollections().find((v) => v.id === id) || null
}
function problemFilterTagIds(p) {
  const ids = new Set(Array.isArray(p.tags) ? p.tags.filter((tag) => typeof tag === 'string' && tag) : [])
  if (p.toPlay === 'B' || p.toPlay === 'W') ids.add(p.toPlay === 'B' ? 'side-black' : 'side-white')
  const difficulty = String(p.difficulty || '').toLowerCase()
  if (['easy', 'intermediate', 'hard'].includes(difficulty)) ids.add('difficulty-' + difficulty)
  return [...ids]
}
function virtualCollectionMatches(vc, p) {
  const selected = Array.isArray(vc && vc.tags) ? vc.tags : []
  if (!selected.length) return false
  const tags = problemFilterTagIds(p)
  return vc.match === 'all'
    ? selected.every((tag) => tags.includes(tag))
    : selected.some((tag) => tags.includes(tag))
}
function virtualCollectionProblems(vc) {
  return PROBLEMS.filter((p) => virtualCollectionMatches(vc, p))
}
function tagLabelFromDef(def, language) {
  if (!def) return ''
  const l = def.labels
  if (typeof l === 'string') return l
  if (l && typeof l === 'object') return l[language] || l.en || l.zh || ''
  if (def.label) return String(def.label)
  return ''
}
function virtualTagCatalog() {
  const language = lang() === 'zh' ? 'zh' : 'en'
  const defs = new Map()
  for (const collection of IMPORTED) {
    for (const tag of ((collection.taxonomy && collection.taxonomy.tags) || [])) {
      if (!tag || !tag.id || defs.has(tag.id)) continue
      defs.set(tag.id, { id: tag.id, label: tagLabelFromDef(tag, language) || tag.id, facet: tag.facet || 'other', count: 0 })
    }
  }
  const synthetic = [
    ['side-black', 'side', t('blackToPlay')],
    ['side-white', 'side', t('whiteToPlay')],
    ['difficulty-easy', 'difficulty', t('difficultyEasy')],
    ['difficulty-intermediate', 'difficulty', t('difficultyIntermediate')],
    ['difficulty-hard', 'difficulty', t('difficultyHard')],
  ]
  for (const [id, facet, label] of synthetic) {
    if (!defs.has(id)) defs.set(id, { id, facet, label, count: 0 })
  }
  for (const p of PROBLEMS) {
    for (const id of problemFilterTagIds(p)) {
      let def = defs.get(id)
      if (!def) { def = { id, label: id, facet: 'other', count: 0 }; defs.set(id, def) }
      def.count += 1
    }
  }
  const order = { theme: 0, goal: 1, difficulty: 2, level: 3, side: 4, annotation: 5, other: 6 }
  return [...defs.values()]
    .filter((def) => def.count > 0)
    .sort((a, b) => (order[a.facet] ?? 9) - (order[b.facet] ?? 9) || a.label.localeCompare(b.label))
}
function virtualFacetLabel(facet) {
  const key = { theme: 'virtualFacetTheme', goal: 'virtualFacetGoal', difficulty: 'virtualFacetDifficulty', level: 'virtualFacetLevel', side: 'virtualFacetSide', annotation: 'virtualFacetAnnotation' }[facet] || 'virtualFacetOther'
  return t(key)
}
function virtualCriteriaText(vc) {
  const map = new Map(virtualTagCatalog().map((tag) => [tag.id, tag.label]))
  const labels = (vc && vc.tags ? vc.tags : []).map((id) => map.get(id) || id)
  if (!labels.length) return ''
  return t(vc.match === 'all' ? 'virtualCriteriaAll' : 'virtualCriteriaAny', { tags: labels.join(', ') })
}
/** The set selected for training, or null for the whole bank ("all"). */
function activeCollection() {
  const id = prog() && prog().prefs ? prog().prefs.collection : 'all'
  if (!id || id === 'all') return null
  return PROBLEMS.some((p) => p.set === id) || virtualCollectionById(id) ? id : null
}
function scopedProblems() {
  const id = activeCollection()
  if (!id) return PROBLEMS
  const vc = virtualCollectionById(id)
  return vc ? virtualCollectionProblems(vc) : PROBLEMS.filter((p) => p.set === id)
}
function activeCollectionTitle() {
  const id = activeCollection()
  if (!id) return t('allCollections')
  const vc = virtualCollectionById(id)
  if (vc) return vc.name
  const g = problemSetGroups().find((x) => x.id === id)
  return g ? g.title : id
}
function collectionOptionsHtml(selected = activeCollection() || 'all') {
  const realGroups = problemSetGroups()
  const value = selected === 'all' || realGroups.some((g) => g.id === selected) || virtualCollections().some((v) => v.id === selected) ? selected : 'all'
  return [
    `<option value="all"${value === 'all' ? ' selected' : ''}>${esc(t('allCollections'))}</option>`,
    ...realGroups.map((g) => `<option value="${esc(g.id)}"${value === g.id ? ' selected' : ''}>${esc(g.title)} (${g.count})</option>`),
    ...virtualCollections().map((v) => `<option value="${esc(v.id)}"${value === v.id ? ' selected' : ''}>${esc(v.name)} (${virtualCollectionProblems(v).length})</option>`),
  ].join('')
}
function engineSettings() {
  return (app.store && app.store.settings && app.store.settings.engine) || {}
}
function engineEnabled() {
  return !!(app.store && app.store.settings && app.store.settings.engine && app.store.settings.engine.enabled)
}
function engineRequestConfig() {
  const e = engineSettings()
  const mv = Math.trunc(Number(e.maxVisits))
  return {
    path: String(e.path || ''),
    model: String(e.model || ''),
    config: String(e.config || ''),
    maxVisits: Number.isFinite(mv) && mv >= 1 ? Math.min(mv, 100000) : 100,
  }
}
function engineStatusText() {
  const st = app.engineStatus || { state: 'idle', detail: '' }
  if (st.state === 'checking') return t('engineStatusChecking')
  if (st.state === 'available') return t('engineStatusAvailable')
  if (st.state === 'unavailable') return t('engineStatusUnavailable', { detail: st.detail || t('engineNotDetected') })
  return t('engineStatusIdle')
}
function updateEngineStatusDom() {
  const el = document.querySelector('[data-engine-status]')
  if (!el) return
  el.textContent = engineStatusText()
  el.dataset.state = (app.engineStatus && app.engineStatus.state) || 'idle'
}
function engineBadgeInfo() {
  const st = app.engineStatus || { state: 'idle', detail: '' }
  if (st.state === 'unavailable') {
    return {
      cls: ' is-unavailable',
      text: t('engineOnBadgeUnavailable'),
      title: t('engineOnBadgeUnavailableTitle'),
    }
  }
  if (st.state === 'available') {
    return { cls: '', text: t('engineOnBadge'), title: t('engineOnBadgeTitle') }
  }
  return {
    cls: ' is-checking',
    text: t('engineOnBadgeChecking'),
    title: t('engineOnBadgeCheckingTitle'),
  }
}
function updateEngineBadgeDom() {
  const el = document.querySelector('[data-engine-badge]')
  if (!el) return
  const info = engineBadgeInfo()
  el.className = 'engine-on-badge' + info.cls
  el.title = info.title
  el.setAttribute('aria-label', info.title)
  el.innerHTML = esc(info.text)
}
const ENGINE_FAILURE_KEY = 'tsumego.engine-failure'
function loadEngineFailure() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(ENGINE_FAILURE_KEY) || 'null')
    if (raw && typeof raw.detail === 'string' && raw.detail.trim()) {
      return { detail: raw.detail.trim().slice(0, 1000), at: Number(raw.at) || 0 }
    }
  } catch (e) { /* ignore storage errors */ }
  return null
}
function markEngineFailure(detail) {
  const message = String(detail || t('engineNotDetected')).trim().slice(0, 1000)
  app.engineLastFailure = { detail: message, at: Date.now() }
  app.engineStatus = { state: 'unavailable', detail: message }
  try { window.localStorage.setItem(ENGINE_FAILURE_KEY, JSON.stringify(app.engineLastFailure)) } catch (e) { /* ignore */ }
  updateEngineStatusDom()
  updateEngineBadgeDom()
}
function clearEngineFailure() {
  app.engineLastFailure = null
  try { window.localStorage.removeItem(ENGINE_FAILURE_KEY) } catch (e) { /* ignore */ }
}
function markEngineAvailable() {
  clearEngineFailure()
  app.engineStatus = { state: 'available', detail: '' }
  updateEngineStatusDom()
  updateEngineBadgeDom()
}
async function fetchEngineStatus(timeoutMs = 8000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const r = await fetch('__engine/status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...engineRequestConfig(), enabled: engineEnabled() }),
      signal: controller.signal,
    })
    const body = await r.json().catch(() => null)
    if (r.ok && body && body.ok) {
      if (body.available) return { state: 'available', detail: '' }
      return {
        state: 'unavailable',
        detail: (body.missing && body.missing.length ? body.missing.join(', ') : body.error) || '',
      }
    }
    return { state: 'unavailable', detail: (body && body.error) || `HTTP ${r.status}` }
  } catch (e) {
    return { state: 'unavailable', detail: e && e.name === 'AbortError' ? t('engineStatusTimeout') : t('engineNotDetected') }
  } finally {
    clearTimeout(timer)
  }
}
async function checkEngineStatus() {
  if (app.engineChecking) return
  const token = {}
  app.engineStatusToken = token
  app.engineStatus = { state: 'checking', detail: '' }
  updateEngineStatusDom()
  updateEngineBadgeDom()
  const result = await fetchEngineStatus()
  if (app.engineStatusToken !== token) return
  if (result.state === 'available') {
    app.engineStatus = app.engineLastFailure
      ? { state: 'unavailable', detail: app.engineLastFailure.detail }
      : { state: 'available', detail: '' }
  } else {
    markEngineFailure(result.detail)
    return
  }
  updateEngineStatusDom()
  updateEngineBadgeDom()
}
async function enableEngineAfterCheck() {
  if (app.engineChecking) return
  app.engineChecking = true
  app.engineEnableError = ''
  app.engineTestMessage = ''
  const token = {}
  app.engineStatusToken = token
  app.engineStatus = { state: 'checking', detail: '' }
  render()
  const result = await fetchEngineStatus()
  if (app.engineStatusToken !== token) { app.engineChecking = false; return }
  app.engineStatus = result
  app.engineChecking = false
  if (result.state !== 'available') {
    app.store.settings.engine.enabled = false
    app.engineEnableError = t('engineEnableFail', { msg: result.detail || t('engineNotDetected') })
    markEngineFailure(result.detail || t('engineNotDetected'))
    saveStore()
    render()
    return
  }
  app.store.settings.engine.enabled = true
  app.engineEnableError = ''
  markEngineAvailable()
  saveStore()
  render()
}
async function testEngine() {
  if (app.engineChecking) return
  app.engineChecking = true
  app.engineEnableError = ''
  app.engineTestMessage = ''
  app.engineStatus = { state: 'checking', detail: '' }
  render()
  try {
    const result = await postEngineJson('__engine/test', engineRequestConfig())
    markEngineAvailable()
    app.engineTestMessage = t('engineTestOk', { name: result.name || 'KataGo', version: result.version || '' })
  } catch (e) {
    const message = String((e && e.message) || e || '')
    markEngineFailure(message)
    app.engineEnableError = t('engineTestFail', { msg: message })
  }
  app.engineChecking = false
  render()
}
function scheduleEngineStatusCheck(delay = 500) {
  clearTimeout(app.engineStatusTimer)
  app.engineStatusTimer = setTimeout(() => { app.engineStatusTimer = null; checkEngineStatus() }, delay)
}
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
  pass: '<path d="M5 12h14"/><path d="M15 8l4 4-4 4"/>',
  flag: '<path d="M5 21V4M5 5h13l-2 4 2 4H5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>',
  pencil: '<path d="M4 20h4L19.5 8.5a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/>',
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

// ---------------------------------------------------------------- imported collections
/** Rebuild the live problem bank = built-in dataset + browser-imported collections. */
function rebuildDataset() {
  const problems = []
  const sgf = {}
  if (DATA && Array.isArray(DATA.problems)) {
    for (const p of DATA.problems) { problems.push(p); sgf[p.id] = DATA.sgf ? DATA.sgf[p.id] : undefined }
  }
  for (const c of IMPORTED) {
    for (const p of c.problems || []) {
      if (!p || !p.id || sgf[p.id] !== undefined) continue
      problems.push(p)
      sgf[p.id] = (c.sgf || {})[p.id]
    }
  }
  PROBLEMS = problems
  SGF = sgf
  PROBLEM_BY_ID.clear()
  for (const p of PROBLEMS) PROBLEM_BY_ID.set(p.id, p)
  if (app.puzzleCache) app.puzzleCache.clear()
}

function uniqueSuggestedSetId(base) {
  let root = SET_ID_RE.test(base) ? base : 'imported'
  let id = root
  let n = 2
  while (PROBLEMS.some((p) => p.set === id)) id = `${root}-${n++}`
  return id
}

function readImportFiles(fileList) {
  return Promise.all(Array.from(fileList || []).filter((f) => f && /\.sgf$/i.test(f.name)).map(async (f) => {
    const rel = String(f.webkitRelativePath || f.name).replace(/\\/g, '/')
    let buf
    if (typeof f.arrayBuffer === 'function') buf = await f.arrayBuffer()
    else buf = await new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(r.result); r.onerror = () => reject(r.error || new Error('read failed'))
      r.readAsArrayBuffer(f)
    })
    return { rel, name: f.name, bytes: new Uint8Array(buf) }
  }))
}

function recomputeImportPreview() {
  const st = app.importState
  if (!st) return
  if (!st.files.length) { st.preview = null; return }
  const previewId = SET_ID_RE.test(String(st.setId || '')) ? st.setId : 'import'
  try {
    st.preview = buildImportedCollection({
      setId: previewId,
      setTitle: String(st.title || '').trim() || previewId,
      profile: st.profile || 'strict',
      files: st.files,
    })
    st.error = null
  } catch (e) {
    st.preview = null
    st.error = t('importError', { message: e.message })
  }
}

function openImportDialog() {
  app.importState = {
    files: [], rootName: '', title: '', setId: '', profile: 'strict',
    busy: false, error: null, preview: null,
  }
  app.modal = 'import'
  render()
}

async function handleImportFolder(fileList) {
  const st = app.importState
  if (!st) return
  st.busy = true; st.error = null; render()
  let files = []
  try { files = await readImportFiles(fileList) } catch (e) {
    st.busy = false; st.files = []; st.preview = null; st.error = t('importReadError', { message: e.message }); render(); return
  }
  if (!files.length) {
    st.busy = false; st.files = []; st.preview = null; st.error = t('importNoSgf'); render(); return
  }
  files.sort((a, b) => a.rel.localeCompare(b.rel, undefined, { numeric: true }))
  const root = files[0].rel.includes('/') ? files[0].rel.split('/')[0] : ''
  const title = root || t('importDefaultTitle')
  st.files = files
  st.rootName = root
  st.title = title
  st.setId = uniqueSuggestedSetId(suggestSetId(root || title))
  st.busy = false
  recomputeImportPreview()
  render()
}

async function commitImport() {
  const st = app.importState
  if (!st || st.busy) return
  if (!st.files.length) { st.error = t('importChooseFirst'); render(); return }
  const title = String(st.title || '').trim() || st.rootName || t('importDefaultTitle')
  const setId = String(st.setId || '').trim()
  if (!SET_ID_RE.test(setId)) { st.error = t('importIdInvalid'); render(); return }
  const builtin = new Set((DATA && Array.isArray(DATA.problems) ? DATA.problems : []).map((p) => p.set))
  if (builtin.has(setId)) { st.error = t('importIdBuiltin', { id: setId }); render(); return }
  const existing = IMPORTED.find((c) => c.setId === setId)
  if (existing && !window.confirm(t('importReplaceConfirm', { id: setId, title: existing.title || setId }))) return
  st.busy = true; st.error = null; render()
  await new Promise((resolve) => setTimeout(resolve, 30)) // let "Importing…" paint
  let res
  try {
    res = buildImportedCollection({ setId, setTitle: title, profile: st.profile || 'strict', files: st.files })
  } catch (e) {
    st.busy = false; st.error = t('importError', { message: e.message }); render(); return
  }
  if (!res.stats.accepted) {
    st.busy = false
    st.preview = res
    st.error = t('importNoAccepted')
    render(); return
  }
  try { await saveImportedCollection(res.collection) } catch (e) {
    st.busy = false; st.error = t('importStoreError', { message: e.message }); render(); return
  }
  IMPORTED = IMPORTED.filter((c) => c.setId !== setId).concat([res.collection])
  rebuildDataset()
  pruneUnknownProblems(app.store, (id) => PROBLEM_BY_ID.has(id))
  saveStore()
  const wasCurrent = app.currentId && !PROBLEM_BY_ID.has(app.currentId)
  if (existing || wasCurrent) {
    app.currentId = null; app.session = null; app.finished = true
    app.feedback = null; app.hint = null; app.wrongGuess = null
    app.skipped.clear(); app.roundDone.clear()
  }
  app.importState = null
  app.modal = 'deck'
  app.deckSet = setId
  showToast(t('importDoneToast', { n: res.stats.accepted, title }))
  render()
}

async function removeImportedCollection(setId) {
  const c = IMPORTED.find((x) => x.setId === setId)
  if (!c) return
  const title = c.title || setId
  const n = (c.problems || []).length
  if (!window.confirm(t('removeImportedConfirm', { title, n }))) return
  try { await deleteImportedCollection(setId) } catch (e) {
    showToast(t('removeImportedFailed', { message: e.message }))
    return
  }
  IMPORTED = IMPORTED.filter((x) => x.setId !== setId)
  const removedIds = new Set((c.problems || []).map((p) => p.id))
  for (const p of Object.values(app.store.progress || {})) {
    if (p && p.prefs && p.prefs.collection === setId) p.prefs.collection = 'all'
  }
  rebuildDataset()
  pruneUnknownProblems(app.store, (id) => PROBLEM_BY_ID.has(id))
  saveStore()
  for (const id of removedIds) { app.skipped.delete(id); app.roundDone.delete(id) }
  if (app.currentId && !PROBLEM_BY_ID.has(app.currentId)) {
    app.currentId = null; app.session = null; app.finished = true
    app.feedback = null; app.hint = null; app.wrongGuess = null
    app.skipped.clear(); app.roundDone.clear()
  }
  if (app.deckSet === setId) app.deckSet = null
  showToast(t('removeImportedDone', { title }))
  render()
}

/** Next card id according to the user's "next problem" policy, or null when done. */
function nextCardId() {
  const p = prog()
  return chooseNextId({
    problems: scopedProblems(), progress: p, now: now(),
    skipped: app.skipped, roundDone: app.roundDone,
    mode: p.prefs.pickMode || 'sequence',
  })
}
function stats() {
  const ts = now()
  const today = dayKey(ts)
  const p = prog()
  const cards = p.cards
  const scoped = scopedProblems()
  const scopedIds = new Set(scoped.map((x) => x.id))
  let due = 0, learning = 0, review = 0, seen = 0, introducedToday = 0
  // The daily new allowance is per user across the whole bank, not per set.
  for (const c of Object.values(cards)) {
    if (c && c.introducedOn === today) introducedToday += 1
  }
  for (const id of Object.keys(cards)) {
    if (!scopedIds.has(id)) continue
    const c = cards[id]
    if (!c || !c.phase || c.phase === 'new') continue
    seen += 1
    if (c.phase === 'learning') learning += 1
    if (c.phase === 'review') review += 1
    if (c.due <= ts) due += 1
  }
  const unseen = scoped.filter((x) => !cards[x.id]).length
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
  cancelEngineWait()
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
  cancelEngineWait()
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
  if (!s || app.engineThinking) return
  if (app.hint) {
    app.hintVisible = !app.hintVisible
    render()
    return
  }
  const p = s.hint()
  if (!p) return
  const [dx, dy] = transformPoint(app.form, p.x, p.y, s.puzzle.size)
  app.hint = { x: dx, y: dy }
  app.hintVisible = true
  app.wrongGuess = null
  app.feedback = { kind: 'hint' }
  render()
}
function doReveal() {
  const s = app.session
  if (!s || app.engineThinking) return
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
  const pending = cancelEngineWait()
  if (s.undo()) { app.hint = null; app.wrongGuess = null; app.feedback = null; render() }
  else if (pending) { app.feedback = null; render() }
}
function doRetry() {
  const s = app.session
  if (!s) return
  cancelEngineWait()
  if (s.retry()) { app.hint = null; app.wrongGuess = null; app.feedback = null; render() }
}
function doNextProblem() {
  const s = app.session
  if (!s || !app.currentId) return
  // Solved but not rated yet: "Next" records the default "Good" rating and moves on.
  if (s.isSolved) { rate('good'); return }
  // Still solving (or reviewing a refutation): skip the card for this round; no rating is recorded.
  app.skipped.add(app.currentId)
  startNext()
}
function restartRound() {
  app.skipped.clear()
  app.roundDone.clear()
  startNext()
}

function cancelEngineWait() {
  const had = !!(app.engineThinking || app.engineRequestToken)
  app.engineThinking = false
  app.engineRequestToken = null
  return had
}

function handleMoveResult(s, x, y, res) {
  switch (res.type) {
    case 'ignored':
      return
    case 'illegal':
      app.hint = null
      app.feedback = { kind: 'illegal', reason: res.reason || '' }
      render()
      return
    case 'wrong-line':
      // Still inside the recorded refutation: keep the neutral board, no X yet.
      app.hint = null
      app.wrongGuess = null
      app.feedback = null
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

/** Build the engine payload from the session's SGF-coordinate history. */
function buildEnginePosition(s, geom, extraMoves = []) {
  const moves = []
  const add = (mv) => {
    if (!mv) return
    if (mv.pass) { moves.push({ color: mv.color, pass: true }); return }
    const [mx, my] = transformPoint(app.form, mv.x, mv.y, s.puzzle.size)
    moves.push({ color: mv.color, x: mx - geom.x0, y: my - geom.y0 })
  }
  for (const h of s.history) add(h.move)
  for (const mv of extraMoves) add(mv)
  return { sgfText: buildInitialCropSgf(s.puzzle, geom, inferRoles(s.puzzle), { forEngine: true }), moves }
}

async function postEngineJson(path, body) {
  const r = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  let data = null
  try { data = await r.json() } catch (e) { /* non-JSON response */ }
  if (!r.ok || !data || !data.ok) {
    const err = new Error((data && data.error) || `HTTP ${r.status}`)
    if (data && Array.isArray(data.gtpLog)) err.gtpLog = data.gtpLog
    throw err
  }
  return data
}

function setGtpLog(s, log) {
  if (!s) return
  if (Array.isArray(log)) s.gtpLog = log.join('\n')
  else if (typeof log === 'string') s.gtpLog = log
  if (s.gtpLog.length > 24000) s.gtpLog = s.gtpLog.slice(-24000)
}

function beginEngineWait(feedbackKind) {
  const token = {}
  app.engineThinking = true
  app.engineRequestToken = token
  app.feedback = { kind: feedbackKind }
  app.hint = null
  app.wrongGuess = null
  render()
  return token
}

function runEngineMoveRequest({ s, geom, snapshot, payload, engineColor, fallback }) {
  const token = beginEngineWait('engineThinking')
  postEngineJson('__engine/move', { ...engineRequestConfig(), ...payload, color: engineColor }).then((result) => {
    if (app.engineRequestToken !== token || app.session !== s) return
    markEngineAvailable()
    setGtpLog(s, result.gtpLog)
    if (result.resign) {
      app.engineRequestToken = null
      app.engineThinking = false
      s.recordEngineResult({ winner: 'user', reason: 'engine-resign' })
      app.feedback = null
      app.hint = null
      app.wrongGuess = null
      requestEngineOwnership(s, geom)
      return
    }
    app.engineRequestToken = null
    app.engineThinking = false
    let engineMove
    if (result.pass) {
      engineMove = { color: engineColor, pass: true }
    } else {
      const [edx, edy] = [geom.x0 + result.x, geom.y0 + result.y]
      const [eox, eoy] = inversePoint(app.form, edx, edy, s.puzzle.size)
      engineMove = { color: engineColor, x: eox, y: eoy }
    }
    const applied = s.applyEngineReply(engineMove)
    if (!applied.ok) {
      s.restoreTurnSnapshot(snapshot)
      app.feedback = {
        kind: 'engineError',
        message: applied.phase === 'engine' ? 'KataGo returned an illegal move' : (applied.reason || 'invalid move'),
      }
      render()
      return
    }
    if (s.consecutivePasses() >= 2) {
      requestEngineScore(s, geom, snapshot)
      return
    }
    app.feedback = result.pass ? { kind: 'enginePassed' } : null
    app.hint = null
    app.wrongGuess = null
    render()
  }).catch((err) => {
    if (app.engineRequestToken !== token || app.session !== s) return
    app.engineRequestToken = null
    app.engineThinking = false
    const message = String((err && err.message) || err || '')
    s.restoreTurnSnapshot(snapshot)
    setGtpLog(s, err && err.gtpLog)
    markEngineFailure(message)
    if (s.engineActive) {
      app.feedback = { kind: 'engineError', message }
      render()
      return
    }
    if (typeof fallback === 'function') {
      fallback(message)
      showToast(t('engineFallbackNotice', { msg: message }))
    }
    else {
      app.feedback = { kind: 'engineError', message }
      render()
    }
  })
}

async function requestEngineTurn(s, probe, ox, oy, x, y, geom) {
  const [dx, dy] = transformPoint(app.form, ox, oy, s.puzzle.size)
  if (dx < geom.x0 || dx >= geom.x0 + geom.cols || dy < geom.y0 || dy >= geom.y0 + geom.rows) {
    showToast(t('engineOutsideCrop'))
    return
  }
  let unavailable = null
  if (app.engineLastFailure) {
    unavailable = app.engineLastFailure.detail
  } else if (app.engineStatus.state === 'unavailable') {
    unavailable = app.engineStatus.detail || t('engineNotDetected')
  } else if (app.engineStatus.state !== 'available') {
    // Unknown status: do a short status check before applying a move.
    const token = {}
    app.engineRequestToken = token
    app.engineThinking = true
    const checked = await fetchEngineStatus(4000)
    if (app.engineRequestToken !== token || app.session !== s) return
    app.engineRequestToken = null
    app.engineThinking = false
    if (checked.state === 'available') {
      markEngineAvailable()
    } else {
      markEngineFailure(checked.detail || t('engineNotDetected'))
      unavailable = checked.detail || t('engineNotDetected')
    }
  }
  if (unavailable) {
    if (s.engineActive) {
      app.feedback = { kind: 'engineError', message: unavailable }
      render()
      return
    }
    showToast(t('engineFallbackNotice', { msg: unavailable }))
    handleMoveResult(s, x, y, s.tryMove(ox, oy))
    return
  }
  const engineColor = probe.color === 'B' ? 'W' : 'B'
  // Engine games use the cropped board as their boundary, so captures at an
  // artificial crop edge must be evaluated on the same crop in the session.
  s.setEngineCrop(s.puzzle.view && s.puzzle.view.crop)
  let payload
  try {
    payload = buildEnginePosition(s, geom, [{ color: probe.color, x: ox, y: oy }])
  } catch (e) {
    showToast(t('engineError', { msg: String(e && e.message || e) }))
    return
  }
  const snapshot = s.takeTurnSnapshot()
  // Show the user's move immediately, then let KataGo choose the other side.
  const userApplied = s.applyEngineUserMove(ox, oy)
  if (!userApplied.ok) {
    showToast(t('engineError', { msg: userApplied.reason || 'invalid move' }))
    return
  }
  runEngineMoveRequest({
    s, geom, snapshot, payload, engineColor,
    fallback: () => {
      // Unavailable/failed engine: behave exactly like the normal trainer.
      handleMoveResult(s, x, y, s.tryMove(ox, oy))
    },
  })
}

/** Use KataGo ownership to remove engine-confirmed dead stones from the final board. */
function removeDeadStonesFromScore(s, geom, ownership) {
  if (!Array.isArray(ownership)) return 0
  const points = []
  const size = s.puzzle.size
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sign = s.board.get([x, y])
      if (!sign) continue
      const [dx, dy] = transformPoint(app.form, x, y, size)
      const lx = dx - geom.x0
      const ly = dy - geom.y0
      if (lx < 0 || ly < 0 || ly >= ownership.length || lx >= ownership[ly].length) continue
      const white = ownership[ly][lx]
      if ((sign === 1 && white > 0.5) || (sign === -1 && white < -0.5)) points.push({ x, y })
    }
  }
  return s.removeDeadStones(points)
}

function requestEngineScore(s, geom, snapshot) {
  let payload
  try {
    payload = buildEnginePosition(s, geom)
  } catch (e) {
    if (snapshot) s.restoreTurnSnapshot(snapshot)
    app.feedback = { kind: 'engineError', message: String(e && e.message || e) }
    render()
    return
  }
  const token = beginEngineWait('engineScoring')
  postEngineJson('__engine/score', { ...engineRequestConfig(), ...payload }).then((result) => {
    if (app.engineRequestToken !== token || app.session !== s) return
    markEngineAvailable()
    app.engineRequestToken = null
    app.engineThinking = false
    setGtpLog(s, result.gtpLog)
    const userColor = s.puzzle.toPlay
    const winner = result.winnerColor ? (result.winnerColor === userColor ? 'user' : 'engine') : 'draw'
    const recorded = s.recordEngineResult({
      winner, reason: 'passes', score: result.score || '',
      winnerColor: result.winnerColor || null, margin: result.margin,
    })
    if (!recorded.ok) {
      if (snapshot) s.restoreTurnSnapshot(snapshot)
      app.feedback = { kind: 'engineError', message: recorded.reason || 'invalid result' }
      render()
      return
    }
    removeDeadStonesFromScore(s, geom, result.ownership)
    app.feedback = null
    app.hint = null
    app.wrongGuess = null
    render()
  }).catch((err) => {
    if (app.engineRequestToken !== token || app.session !== s) return
    app.engineRequestToken = null
    app.engineThinking = false
    if (snapshot) s.restoreTurnSnapshot(snapshot)
    setGtpLog(s, err && err.gtpLog)
    markEngineFailure(String((err && err.message) || err || ''))
    app.feedback = { kind: 'engineError', message: String((err && err.message) || err || '') }
    render()
  })
}

/** After resignation the winner is already decided, but still fetch ownership to clear dead stones. */
function requestEngineOwnership(s, geom) {
  if (!s || !s.engineGameOver) { render(); return }
  let payload
  try {
    payload = buildEnginePosition(s, geom)
  } catch (e) {
    render()
    return
  }
  const token = {}
  app.engineRequestToken = token
  app.engineThinking = true
  render()
  postEngineJson('__engine/score', { ...engineRequestConfig(), ...payload }).then((result) => {
    if (app.engineRequestToken !== token || app.session !== s) return
    app.engineRequestToken = null
    app.engineThinking = false
    markEngineAvailable()
    setGtpLog(s, result.gtpLog)
    removeDeadStonesFromScore(s, geom, result.ownership)
    render()
  }).catch((err) => {
    if (app.engineRequestToken !== token || app.session !== s) return
    app.engineRequestToken = null
    app.engineThinking = false
    markEngineFailure(String((err && err.message) || err || ''))
    setGtpLog(s, err && err.gtpLog)
    render()
  })
}

function doPass() {
  const s = app.session
  if (!s || app.modal || app.engineThinking || !engineEnabled()) return
  if (!s.engineActive || s.engineGameOver) return
  if (app.engineLastFailure || app.engineStatus.state === 'unavailable') {
    app.feedback = { kind: 'engineError', message: (app.engineLastFailure && app.engineLastFailure.detail) || app.engineStatus.detail || t('engineNotDetected') }
    render()
    return
  }
  const geom = boardGeometry(s.puzzle, 'crop', app.form)
  const previousPass = s.consecutivePasses() >= 1
  const snapshot = s.takeTurnSnapshot()
  const applied = s.applyEngineUserPass()
  if (!applied.ok) {
    showToast(t('engineError', { msg: applied.reason || 'invalid pass' }))
    return
  }
  if (previousPass) {
    requestEngineScore(s, geom, snapshot)
    return
  }
  let payload
  try {
    payload = buildEnginePosition(s, geom)
  } catch (e) {
    s.restoreTurnSnapshot(snapshot)
    showToast(t('engineError', { msg: String(e && e.message || e) }))
    return
  }
  runEngineMoveRequest({
    s, geom, snapshot, payload, engineColor: s.turn, fallback: null,
  })
}

function doResign() {
  const s = app.session
  if (!s || app.modal || app.engineThinking || !s.engineActive || s.engineGameOver) return
  s.recordEngineResult({ winner: 'engine', reason: 'user-resign' })
  app.feedback = null
  app.hint = null
  app.wrongGuess = null
  requestEngineOwnership(s, boardGeometry(s.puzzle, 'crop', app.form))
}

function handleBoardPoint(x, y) {
  const s = app.session
  if (!s || app.modal || app.engineThinking) return
  // x,y are display coordinates in the current orientation → map back to SGF coords
  const [ox, oy] = inversePoint(app.form, x, y, s.puzzle.size)
  if (engineEnabled()) {
    if (s.engineActive) {
      const probe = s.probeUserMove(ox, oy)
      if (!probe.ok) {
        if (probe.type === 'illegal') {
          app.hint = null
          app.feedback = { kind: 'illegal', reason: probe.reason || '' }
          render()
        }
        return
      }
      requestEngineTurn(s, probe, ox, oy, x, y, boardGeometry(s.puzzle, 'crop', app.form))
      return
    }
    const probe = s.probeUserMove(ox, oy)
    // KataGo only takes over moves that leave the SGF tree. Recorded wrong
    // branches stay interactive: the user plays their side along the refutation
    // line and only the opponent's replies are auto-played.
    if (probe.ok && !probe.inTree) {
      const geom = boardGeometry(s.puzzle, 'crop', app.form)
      const [dx, dy] = transformPoint(app.form, ox, oy, s.puzzle.size)
      if (dx >= geom.x0 && dx < geom.x0 + geom.cols && dy >= geom.y0 && dy < geom.y0 + geom.rows) {
        requestEngineTurn(s, probe, ox, oy, x, y, geom)
        return
      }
    }
  } else if (s.engineActive) {
    showToast(t('engineTurnedOff'))
    return
  }
  handleMoveResult(s, x, y, s.tryMove(ox, oy))
}

function showToast(text) {
  const token = {}
  app.toast = { text, token }
  render()
  setTimeout(() => {
    if (app.toast && app.toast.token === token) {
      app.toast = null
      // Removing the toast does not change any other part of the screen; a full
      // re-render here would replace an open dialog (and swallow in-flight clicks).
      const el = appEl && appEl.querySelector('.toast')
      if (el) el.remove()
    }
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
  cancelEngineWait()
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
      ${engineEnabled() ? (() => {
        const info = engineBadgeInfo()
        return `<button type="button" class="engine-on-badge${info.cls}" data-action="open-settings" data-engine-badge title="${esc(info.title)}" aria-label="${esc(info.title)}">${esc(info.text)}</button>`
      })() : ''}
      <button class="btn ghost" data-action="open-deck" aria-label="${esc(t('library'))}">${icon('grid')}<span>${esc(t('library'))}</span></button>
      <button class="btn ghost" data-action="open-leaderboard" aria-label="${esc(t('leaderboard'))}">${icon('trophy')}<span>${esc(t('leaderboard'))}</span></button>
      <div class="view-switch lang-switch" role="group" aria-label="${esc(t('setLanguage'))}">
        <button class="view-option${lang() === 'zh' ? ' is-active' : ''}" data-action="set-main-language" data-lang="zh" aria-pressed="${lang() === 'zh'}" title="${esc(t('setLanguage'))}" lang="zh-CN">中文</button>
        <button class="view-option${lang() === 'en' ? ' is-active' : ''}" data-action="set-main-language" data-lang="en" aria-pressed="${lang() === 'en'}" title="${esc(t('setLanguage'))}" lang="en">EN</button>
      </div>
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
  const total = scopedProblems().length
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
      ${p.unresolvedVariations && p.unresolvedVariations.length ? `<p class="micro">${esc(t('unknownVariationsNote', { n: p.unresolvedVariations.length }))}</p>` : ''}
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
  if (s.engineResult) {
    const r = s.engineResult
    let kind = 'info'
    let mark = '½'
    let title = t('engineDraw')
    if (r.winner === 'user') { kind = 'ok'; mark = '✓'; title = t('engineWin') }
    else if (r.winner === 'engine') { kind = 'bad'; mark = '✗'; title = t('engineLose') }
    if (r.winner === 'engine') {
      const color = r.winnerColor || (puzzle.toPlay === 'B' ? 'W' : 'B')
      return card('bad', '✗', t(color === 'B' ? 'engineBlackWins' : 'engineWhiteWins'), '')
    }
    let body = ''
    if (r.reason === 'passes') {
      body = t('engineBothPassed')
      if (r.score) body += ' ' + t('engineFinalScore', { score: r.score })
    } else if (r.reason === 'engine-resign') {
      body = t('engineResigned')
    } else if (r.reason === 'user-resign') {
      body = t('engineUserResigned')
    }
    if (r.deadRemoved) body += ' ' + t('engineDeadRemoved', { n: r.deadRemoved })
    return card(kind, mark, title, body)
  }
  switch (fb.kind) {
    case 'correct':
      return card('ok', '✓', t('correctShort'), '')
    case 'solved':
      return card('ok', '✓', t('solvedTitle'), t('solvedBody'), quote(fb.comment))
    case 'revealed':
      return card('info', '◎', t('solvedByReveal'), t('revealedNote') + (s.answerCaptures > 0 ? ` ${t('answerTotalCaptures', { n: s.answerCaptures })}` : ''), quote(fb.comment))
    case 'hint':
      return card('info', '?', t('hintUsed'), '')
    case 'engineThinking':
      return card('info', '…', t('engineThinkingTitle'), t('engineThinkingBody'))
    case 'engineScoring':
      return card('info', '…', t('engineScoringTitle'), t('engineScoringBody'))
    case 'enginePassed':
      return card('info', '…', t('enginePassedTitle'), t('enginePassedBody'))
    case 'engineError':
      return card('bad', '!', t('engineErrorTitle'), t('engineError', { msg: fb.message || '' }))
    case 'wrongOff':
      return card('bad', '✗', t('wrongOffTree'), '')
    case 'refuted':
      return card('bad', '✗', t('wrongRefuted'), t('refuteNote'), quote(fb.comment))
    case 'illegal':
      return card('bad', '!', t('illegal', { reason: illegalReason(fb.reason) }), '')
    default:
      if (s.engineActive) return card('info', '⚙', t('engineModeTitle'), t('engineModeBody'))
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
  const interactive = !s.isSolved && !s.isRefuting && !app.engineThinking && !s.engineGameOver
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
    puzzle, board: displayBoard, geom, interactive, lastMove: s.engineGameOver ? null : toDisplayMove(s.lastMove()),
    hint: app.hintVisible ? app.hint : null, wrongGuess: app.wrongGuess, numbers: boardNumbers,
  })
  app.geom = geom
  app.interactive = interactive
  const chipColor = s.engineActive ? s.turn : p.toPlay
  const sideLabel = s.engineGameOver
    ? t('engineGameOverChip')
    : s.engineActive
    ? (app.engineThinking
      ? t('engineThinkingTurn', { side: chipColor === 'B' ? t('roleBlack') : t('roleWhite') })
      : t('engineYourTurn', { side: chipColor === 'B' ? t('roleBlack') : t('roleWhite') }))
    : (p.toPlay === 'B' ? t('blackToPlay') : t('whiteToPlay'))
  return `<section class="board-column">
    <div class="board-top">
      <div class="turn-chip ${chipColor === 'B' ? 'dark' : 'light'}"><span class="stone-dot ${chipColor === 'B' ? 'b' : 'w'}"></span>${esc(sideLabel)}</div>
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

function buildInitialCropSgf(puzzle, geom, roles, options = {}) {
  const initialMap = Array.from({ length: puzzle.size }, () => new Array(puzzle.size).fill(0))
  for (const stone of puzzle.setup) initialMap[stone.y][stone.x] = stone.color === 'B' ? 1 : -1
  const setupMap = transformSignMap(initialMap, app.form, puzzle.size)
  const ab = []
  const aw = []
  for (let y = geom.y0; y < geom.y0 + geom.rows; y += 1) {
    for (let x = geom.x0; x < geom.x0 + geom.cols; x += 1) {
      const sign = setupMap[y] ? setupMap[y][x] : 0
      if (!sign) continue
      const code = String.fromCharCode(97 + x - geom.x0) + String.fromCharCode(97 + y - geom.y0)
      if (sign > 0) ab.push(code)
      else aw.push(code)
    }
  }
  const sizeLabel = geom.cols === geom.rows ? String(geom.cols) : `${geom.cols}:${geom.rows}`
  // Komi uses the visible/base setup only (AB+AW before hidden reinforcement).
  const komi = signedKomiForCrop(geom.cols, geom.rows, roles.defender, ab.length + aw.length)
  const side = puzzle.toPlay === 'W' ? 'W' : 'B'
  // Engine-only hidden reinforcement: when the player is the attacker and
  // KataGo defends, fortify the open/outside sides of the crop in the feed SGF
  // (sides whose border line has no initial stone). The board itself never
  // draws these stones.
  if (options.forEngine && roles && roles.attacker === side && roles.defender && roles.defender !== side) {
    const extra = outsideFortificationCodes({
      cols: geom.cols, rows: geom.rows,
      occupied: new Set([...ab, ...aw]),
    })
    if (extra.length) {
      if (side === 'B') ab.push(...extra)
      else aw.push(...extra)
    }
  }
  let sgfText = `(;FF[4]GM[1]CA[UTF-8]SZ[${sizeLabel}]KM[${komi}]RU[Chinese]PL[${side}]`
  if (ab.length) sgfText += `AB[${ab.join('][')}]`
  if (aw.length) sgfText += `AW[${aw.join('][')}]`
  return sgfText + ')'
}

function reportTagLabels(raw) {
  if (!raw) return []
  const collection = IMPORTED.find((c) => c.setId === raw.set)
  const defs = new Map((((collection || {}).taxonomy || {}).tags || []).map((tag) => [tag.id, tag]))
  const ids = []
  if (raw.primaryTag) ids.push(raw.primaryTag)
  for (const id of raw.tags || []) if (id && !ids.includes(id)) ids.push(id)
  const language = lang() === 'zh' ? 'zh' : 'en'
  const labels = ids.map((id) => {
    const def = defs.get(id)
    let label = id
    if (def) {
      const l = def.labels
      if (typeof l === 'string') label = l
      else if (l && typeof l === 'object') label = l[language] || l.en || l.zh || id
      else if (def.label) label = def.label
    }
    return { label: String(label), primary: id === raw.primaryTag }
  })
  if (!labels.length) {
    const difficultyKey = { easy: 'difficultyEasy', intermediate: 'difficultyIntermediate', hard: 'difficultyHard' }[String(raw.difficulty || '').toLowerCase()]
    if (difficultyKey) labels.push({ label: t(difficultyKey), primary: false })
    if (raw.toPlay === 'B' || raw.toPlay === 'W') labels.push({ label: t(raw.toPlay === 'B' ? 'blackToPlay' : 'whiteToPlay'), primary: false })
  }
  return labels
}

function renderBoardReportCard() {
  const s = app.session
  if (!s || app.finished) return ''
  if (app.store && app.store.settings && app.store.settings.showReport === false) return ''
  const puzzle = s.puzzle
  const roles = inferRoles(puzzle)
  const attackerLabel = roles.attacker ? t(roles.attacker === 'B' ? 'roleBlack' : 'roleWhite') : t('reportRoleUnclear')
  const defenderLabel = roles.defender ? t(roles.defender === 'B' ? 'roleBlack' : 'roleWhite') : t('reportRoleUnclear')
  const roleBasis = t({
    prompt: 'reportRoleBasisPrompt', comments: 'reportRoleBasisComments',
    setup: 'reportRoleBasisSetup', unclear: 'reportRoleBasisUnclear',
  }[roles.basis] || 'reportRoleBasisUnclear')
  const geom = boardGeometry(puzzle, 'crop', app.form)
  // Counts describe the board as it is right now…
  const liveMap = transformSignMap(s.displayBoard.signMap, app.form, puzzle.size)
  let black = 0
  let white = 0
  for (const row of liveMap) {
    for (const sign of row) {
      if (sign > 0) black += 1
      else if (sign < 0) white += 1
    }
  }
  // …while the SGF is the puzzle's initial setup only (moves do not change it).
  // Board report shows the SGF that is actually sent to the engine, including
  // any engine-only hidden attacker reinforcement stones (not drawn on board).
  const sgfText = buildInitialCropSgf(puzzle, geom, roles, { forEngine: true })
  const rawProblem = PROBLEM_BY_ID.get(app.currentId)
  const tags = reportTagLabels(rawProblem)
  return `<aside class="board-report" role="note" aria-label="${esc(t('reportBoard'))}">
    <div class="board-report-head">${esc(t('reportBoard'))}</div>
    <div class="board-report-row"><span>${esc(t('reportCropSize'))}</span><strong data-report="crop-size">${geom.cols} × ${geom.rows}</strong></div>
    <div class="board-report-role-line">
      <span><span class="board-report-role-label">${esc(t('reportAttacker'))}</span> <strong data-report="attacker">${esc(attackerLabel)}</strong></span>
      <span><span class="board-report-role-label">${esc(t('reportDefender'))}</span> <strong data-report="defender">${esc(defenderLabel)}</strong></span>
    </div>
    <p class="board-report-role-basis" data-report="role-basis">${esc(roleBasis)}</p>
    <div class="board-report-stones">
      <span class="board-report-stone"><i class="stone-dot b"></i>${esc(t('reportBlack'))} <strong data-report="black">${black}</strong></span>
      <span class="board-report-stone"><i class="stone-dot w"></i>${esc(t('reportWhite'))} <strong data-report="white">${white}</strong></span>
    </div>
    <div class="board-report-tags">
      <span class="board-report-tags-label">${esc(t('reportTagsLabel'))}</span>
      <span class="board-report-tag-list" data-report="tags">${tags.length
        ? tags.map((tag) => `<span class="board-report-tag${tag.primary ? ' is-primary' : ''}">${esc(tag.label)}</span>`).join('')
        : `<span class="board-report-tag is-empty">${esc(t('reportTagsNone'))}</span>`}</span>
    </div>
    <label class="board-report-sgf-label" for="board-report-sgf">${esc(t('reportSgfLabel'))}</label>
    <textarea class="board-report-sgf" id="board-report-sgf" data-report="sgf" readonly rows="4" spellcheck="false" autocomplete="off" wrap="soft">${esc(sgfText)}</textarea>
    <label class="board-report-sgf-label" for="board-report-gtp">${esc(t('reportGtpLabel'))}</label>
    <textarea class="board-report-sgf board-report-gtp" id="board-report-gtp" data-report="gtp" readonly rows="5" spellcheck="false" autocomplete="off" wrap="off" placeholder="${esc(t('reportGtpEmpty'))}">${esc(s.gtpLog || '')}</textarea>
  </aside>`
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
      <button class="btn soft wide next-btn" data-action="next-problem" title="${esc(t('nextProblemHint'))}">
        <span>${esc(t('nextProblemBtn'))} <span aria-hidden="true">→</span></span>
        <small class="next-sub">${esc(t('nextProblemSub'))}</small>
      </button>
      <p class="micro center">${esc(t('shortcutsBody'))}</p>
    </section>`
  } else if (s.isRefuting) {
    controls = `<div class="control-stack">
      <button class="btn solid wide" data-action="retry">${icon('refresh')}<span>${esc(t('retry'))}</span></button>
      <button class="btn text wide" data-action="next-problem" title="${esc(t('nextProblemHint'))}">${esc(t('nextProblemBtn'))}</button>
    </div>`
  } else if (s.engineGameOver) {
    controls = `<div class="control-stack">
      <button class="btn text wide" data-action="next-problem" title="${esc(t('nextProblemHint'))}">${esc(t('nextProblemBtn'))} <span aria-hidden="true">→</span></button>
    </div>`
  } else {
    const engineMode = s.engineActive
    controls = `<div class="control-stack">
      ${engineMode || s.isWrongLine ? '' : `<div class="controls-grid">
        <button class="btn soft" data-action="hint" aria-pressed="${!!(app.hint && app.hintVisible)}">${icon('bulb')}<span>${esc(t(app.hint && app.hintVisible ? 'hideHint' : 'hint'))}</span></button>
        <button class="btn soft" data-action="show-solution">${icon('eye')}<span>${esc(t('showSolution'))}</span></button>
      </div>`}
      <div class="controls-grid two">
        <button class="btn text" data-action="undo" ${s.history.length && !s.isWrongLine ? '' : 'disabled'}>${icon('undo')}<span>${esc(t('undo'))}</span></button>
        <button class="btn text" data-action="next-problem" title="${esc(t('nextProblemHint'))}">${icon('skip')}<span>${esc(t('nextProblemBtn'))}</span></button>
      </div>
      ${engineMode ? `<div class="controls-grid two">
        <button class="btn soft" data-action="engine-pass" ${app.engineThinking ? 'disabled' : ''}>${icon('pass')}<span>${esc(t('pass'))}</span></button>
        <button class="btn text" data-action="engine-resign" ${app.engineThinking ? 'disabled' : ''}>${icon('flag')}<span>${esc(t('resign'))}</span></button>
      </div>` : ''}
      ${engineMode ? `<p class="micro center">${esc(t('engineModeHint'))}</p>` : ''}
    </div>`
  }
  return `<aside class="side action-col">${fb}${answerCard}<div class="control-stack">${controls}</div>
    ${s.isSolved || s.engineActive || s.isWrongLine ? '' : `<p class="micro howto">${esc(t('shortcutsPlay'))}</p>`}
    ${renderBoardReportCard()}
  </aside>`
}

function renderDone() {
  const st = stats()
  const ts = now()
  const skippedCount = app.skipped.size
  const randomRound = (prog().prefs.pickMode || 'sequence') === 'random' && app.roundDone.size > 0
  const canRestart = skippedCount > 0 || randomRound
  let notes = []
  if (activeCollection()) notes.push(t('doneScope', { name: activeCollectionTitle() }))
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

// ---------------------------------------------------------------- puzzle editor
function editorErrorText(err) {
  if (err.code === 'parse') return t('editorErrParse', { detail: err.detail || '' })
  if (err.code === 'illegal') return t('editorErrIllegal', { detail: err.detail || '' })
  const map = {
    rootSuccess: 'editorErrRootSuccess', setupBlack: 'editorErrSetupBlack', setupWhite: 'editorErrSetupWhite',
    noMoves: 'editorErrNoMoves', notBlack: 'editorErrNotBlack', noSuccess: 'editorErrNoSuccess',
    mainNotSuccess: 'editorErrMainNotSuccess', noBranch: 'editorErrNoBranch', successChildren: 'editorErrSuccessChildren',
  }
  return t(map[err.code] || 'editorErrGeneric')
}
function editorWarningText(w) { return t(w.code === 'noWrongBranch' ? 'editorWarnNoWrong' : 'editorErrGeneric') }

function editorCheckContent(ed, validation) {
  const v = validation || validateEditorState(ed)
  const warnings = v.warnings.map((w) => `<li class="editor-warn">${esc(editorWarningText(w))}</li>`).join('')
  if (v.ok) return `<p class="editor-ok">✓ ${esc(t('editorReady'))}</p>${warnings ? `<ul class="editor-warnings">${warnings}</ul>` : ''}`
  const errors = v.errors.map((e) => `<li>${esc(editorErrorText(e))}</li>`).join('')
  return `<ul class="editor-errors">${errors}</ul>${warnings ? `<ul class="editor-warnings">${warnings}</ul>` : ''}`
}

function editorSetGroups() {
  return problemSetGroups()
}
function editorNewSetMode(ed) {
  return ed.setChoice === '__new__' || !PROBLEMS.some((p) => p.set === ed.setChoice)
}
function editorSetTarget(ed) {
  if (!editorNewSetMode(ed)) {
    const g = editorSetGroups().find((x) => x.id === ed.setChoice)
    if (g) return { setId: g.id, setTitle: g.title }
  }
  return { setId: String(ed.newSetId || '').trim(), setTitle: String(ed.newSetTitle || '').trim() }
}

function openEditor() {
  const ed = newEditorState()
  app.editor = {
    ...ed, mode: 'setup', tool: 'B', undoStack: [], redoStack: [], dirty: false,
    serverAvailable: null, setChoice: '__new__', newSetId: 'my-tsumego', newSetTitle: 'My tsumego',
    saving: false, saveError: null, saved: null,
  }
  app.modal = 'editor'
  app.editorGeom = null
  app.editorBoard = null
  render()
  fetch('__author/status', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no authoring endpoint'))))
    .then((j) => {
      if (!app.editor) return
      app.editor.serverAvailable = !!(j && j.ok && j.authoring)
      if (app.modal === 'editor') render()
    })
    .catch(() => {
      if (!app.editor) return
      app.editor.serverAvailable = false
      if (app.modal === 'editor') render()
    })
}

function closeEditor() {
  if (app.editor && app.editor.dirty && !window.confirm(t('editorDiscardConfirm'))) return
  app.editor = null
  app.editorGeom = null
  app.editorBoard = null
  app.modal = 'deck'
  render()
}

function editorRecordChange(before) {
  const ed = app.editor
  if (!ed) return
  ed.undoStack.push(before)
  if (ed.undoStack.length > 100) ed.undoStack.shift()
  ed.redoStack = []
  ed.dirty = true
  ed.saved = null
  ed.saveError = null
}

function editorUndo() {
  const ed = app.editor
  if (!ed || !ed.undoStack.length) return
  ed.redoStack.push(editorSnapshot(ed))
  restoreEditorSnapshot(ed, ed.undoStack.pop())
  ed.dirty = true
  ed.saved = null
  ed.saveError = null
  render()
}

function editorRedo() {
  const ed = app.editor
  if (!ed || !ed.redoStack.length) return
  ed.undoStack.push(editorSnapshot(ed))
  restoreEditorSnapshot(ed, ed.redoStack.pop())
  ed.dirty = true
  ed.saved = null
  ed.saveError = null
  render()
}

function editorBoardError(res) {
  const code = res.code || ''
  let msg = t('editorErrGeneric')
  if (code === 'afterSuccess') msg = t('editorAfterSuccess')
  else if (code === 'invalidPosition') msg = t('editorInvalidPosition', { detail: res.detail || '' })
  else if (code === 'occupied') msg = t('editorOccupied')
  else if (code === 'outOfBoard') msg = t('editorOutOfBoard')
  else if (code === 'illegal') msg = t('editorIllegal', { detail: res.detail || '' })
  showToast(msg)
}

function editorBoardAt(x, y, button = 'left') {
  const ed = app.editor
  if (!ed) return
  if (ed.mode === 'setup') {
    const tool = button === 'right' ? 'erase' : ed.tool
    const before = editorSnapshot(ed)
    const res = editorSetupClick(ed, x, y, tool)
    if (res.changed) { editorRecordChange(before); render() }
    return
  }
  const before = editorSnapshot(ed)
  const res = editorPlayClick(ed, x, y)
  if (!res.ok) { editorBoardError(res); return }
  if (res.created) editorRecordChange(before)
  render()
}

function editorRefreshValidationDom() {
  const ed = app.editor
  if (!ed) return
  const v = validateEditorState(ed)
  const body = document.getElementById('editor-check-body')
  if (body) body.innerHTML = editorCheckContent(ed, v)
  const dl = document.querySelector('[data-action="editor-download"]')
  if (dl) dl.disabled = !(v.ok && !ed.saving)
  const sv = document.querySelector('[data-action="editor-save-library"]')
  if (sv) sv.disabled = !(v.ok && ed.serverAvailable === true && !ed.saving)
  const cls = document.getElementById('editor-cls-badge')
  if (cls) {
    const cur = editorPath(ed).at(-1)
    const c = cur.id === ed.root.id ? 'neutral' : classifyComment(cur.comment)
    cls.textContent = t(c === 'success' ? 'editorClassSuccess' : c === 'failure' ? 'editorClassFailure' : 'editorClassNeutral')
    cls.className = `editor-cls editor-cls-${c}`
  }
}

function editorDownloadSgf() {
  const ed = app.editor
  if (!ed) return
  const v = validateEditorState(ed)
  if (!v.ok) { render(); return }
  const target = editorSetTarget(ed)
  const base = EDITOR_SET_ID_RE.test(target.setId) ? target.setId : 'tsumego'
  const blob = new Blob([v.sgfText], { type: 'application/x-go-sgf;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = editorDownloadName(base)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  showToast(t('editorDownloaded'))
}

function editorSaveToLibrary() {
  const ed = app.editor
  if (!ed || ed.saving) return
  const target = editorSetTarget(ed)
  if (!EDITOR_SET_ID_RE.test(target.setId)) { ed.saveError = t('editorErrSetId'); ed.saved = null; render(); return }
  if (editorNewSetMode(ed) && !target.setTitle) { ed.saveError = t('editorErrSetTitle'); ed.saved = null; render(); return }
  if (ed.serverAvailable !== true) { showToast(t('editorServerUnavailable')); return }
  const v = validateEditorState(ed)
  if (!v.ok) { render(); return }
  ed.saving = true
  ed.saveError = null
  ed.saved = null
  render()
  fetch('__author/save', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sgfText: v.sgfText, setId: target.setId, setTitle: target.setTitle }),
  }).then(async (r) => {
    let body = null
    try { body = await r.json() } catch (e) { /* non-JSON error */ }
    if (!r.ok || !body || !body.ok) throw new Error((body && body.error) || `HTTP ${r.status}`)
    return body
  }).then((res) => {
    if (!app.editor) return
    app.editor.saving = false
    app.editor.saved = res
    app.editor.dirty = false
    render()
    showToast(t('editorSaved', { id: res.id }))
    setTimeout(() => { if (app.modal === 'editor') location.reload() }, 1200)
  }).catch((err) => {
    if (!app.editor) return
    app.editor.saving = false
    app.editor.saveError = t('editorSaveFailed', { msg: String((err && err.message) || err) })
    render()
  })
}

function renderEditorModal() {
  const ed = app.editor
  if (!ed) return ''
  const replay = replayEditor(ed)
  const path = replay.path
  const cur = path[path.length - 1]
  const moveNo = path.length - 1
  const validation = validateEditorState(ed)
  const puzzleStub = {
    size: EDITOR_SIZE, toPlay: 'B',
    view: {
      crop: { x0: 0, y0: 0, x1: EDITOR_SIZE - 1, y1: EDITOR_SIZE - 1 },
      full: { x0: 0, y0: 0, x1: EDITOR_SIZE - 1, y1: EDITOR_SIZE - 1 },
    },
  }
  const geom = boardGeometry(puzzleStub, 'full', 0)
  app.editorGeom = geom
  app.editorBoard = replay.board
  app.editorTurn = replay.turn
  const boardSvg = renderBoardSvg({
    puzzle: puzzleStub, board: replay.board, geom, interactive: false,
    lastMove: replay.lastMove, hint: null, wrongGuess: null, numbers: null,
  }).svg
  const mode = ed.mode === 'play' ? 'play' : 'setup'
  const tool = ed.tool === 'W' || ed.tool === 'erase' ? ed.tool : 'B'
  const curInfo = moveNo === 0
    ? t('editorAtRoot')
    : t('editorMoveInfo', { n: moveNo, color: cur.move.color === 'B' ? t('editorColorB') : t('editorColorW'), coord: colLabel(cur.move.x) + rowLabel(cur.move.y, EDITOR_SIZE) })
  const curCls = cur.id === ed.root.id ? 'neutral' : classifyComment(cur.comment)
  const children = cur.children || []
  const childHtml = children.length
    ? children.map((c, i) => {
      const m = c.move
      const cls = classifyComment(c.comment)
      return `<div class="editor-var${i === 0 ? ' is-main' : ''}">
        <button type="button" class="editor-var-go" data-action="editor-go" data-id="${c.id}" title="${esc(t('editorGoChild'))}">
          <span>${esc(m.color)} ${esc(colLabel(m.x) + rowLabel(m.y, EDITOR_SIZE))}</span>${cls === 'success' ? ' <span class="editor-var-ok" title="' + esc(t('editorClassSuccess')) + '">✓</span>' : ''}${i === 0 ? ` <span class="editor-var-main">${esc(t('editorMain'))}</span>` : ''}
        </button>
        ${i > 0 ? `<button type="button" class="editor-var-btn" data-action="editor-make-main" data-id="${c.id}" title="${esc(t('editorMakeMain'))}" aria-label="${esc(t('editorMakeMain'))}">↑</button>` : ''}
        <button type="button" class="editor-var-btn" data-action="editor-delete-node" data-id="${c.id}" title="${esc(t('editorDeleteBranch'))}" aria-label="${esc(t('editorDeleteBranch'))}">✕</button>
      </div>`
    }).join('')
    : `<p class="micro editor-empty">${esc(t('editorNoChildren'))}</p>`

  const groups = editorSetGroups()
  const isNew = editorNewSetMode(ed)
  const setOptions = `<option value="__new__"${isNew ? ' selected' : ''}>${esc(t('editorNewSetOption'))}</option>` +
    groups.map((g) => `<option value="${esc(g.id)}"${g.id === ed.setChoice ? ' selected' : ''}>${esc(g.title)} (${g.count})</option>`).join('')
  const newSetFields = isNew ? `
    <div class="editor-field"><label for="editor-set-id">${esc(t('editorSetId'))}</label><input id="editor-set-id" class="text-input" data-editor-field="newSetId" value="${esc(ed.newSetId)}" maxlength="64" spellcheck="false" autocomplete="off"></div>
    <p class="micro">${esc(t('editorSetIdHint'))}</p>
    <div class="editor-field"><label for="editor-set-title">${esc(t('editorSetTitle'))}</label><input id="editor-set-title" class="text-input" data-editor-field="newSetTitle" value="${esc(ed.newSetTitle)}" maxlength="120" autocomplete="off"></div>` : ''
  const serverState = ed.serverAvailable
  const serverText = serverState === null ? t('editorServerChecking') : serverState ? t('editorServerAvailable') : t('editorServerUnavailable')
  const canSave = validation.ok && serverState === true && !ed.saving
  const canDownload = validation.ok && !ed.saving
  const isCorrect = /^Correct\b/i.test(cur.comment || '')
  const isAlso = /^(?:Also correct|This is also correct)\b/i.test(cur.comment || '')
  const curPrompt = cur.id === ed.root.id

  return `<div class="overlay editor-overlay">
    <div class="modal editor-modal" role="dialog" aria-modal="true" aria-label="${esc(t('editorTitle'))}">
      <div class="modal-head editor-head">
        <div><h2>${esc(t('editorTitle'))}</h2><p class="modal-sub">${esc(t('editorSubtitle'))}</p></div>
        <button type="button" class="icon-btn" data-action="editor-close" aria-label="${esc(t('close'))}">✕</button>
      </div>
      <div class="editor-grid">
        <div class="editor-board-col">
          <div class="editor-board" role="group" aria-label="${esc(t('editorBoardLabel'))}">${boardSvg}</div>
          <p class="micro editor-board-hint">${esc(mode === 'setup' ? t('editorSetupHint') : t('editorPlayHint'))}</p>
        </div>
        <aside class="editor-side">
          <section class="editor-panel">
            <div class="view-switch editor-switch" role="group">
              <button type="button" class="view-option${mode === 'setup' ? ' is-active' : ''}" data-action="editor-mode" data-mode="setup" aria-pressed="${mode === 'setup'}">${esc(t('editorModeSetup'))}</button>
              <button type="button" class="view-option${mode === 'play' ? ' is-active' : ''}" data-action="editor-mode" data-mode="play" aria-pressed="${mode === 'play'}">${esc(t('editorModePlay'))}</button>
            </div>
            ${mode === 'setup'
    ? `<div class="view-switch editor-switch editor-tools" role="group">
                <button type="button" class="view-option${tool === 'B' ? ' is-active' : ''}" data-action="editor-tool" data-tool="B" aria-pressed="${tool === 'B'}">${esc(t('editorToolBlack'))}</button>
                <button type="button" class="view-option${tool === 'W' ? ' is-active' : ''}" data-action="editor-tool" data-tool="W" aria-pressed="${tool === 'W'}">${esc(t('editorToolWhite'))}</button>
                <button type="button" class="view-option${tool === 'erase' ? ' is-active' : ''}" data-action="editor-tool" data-tool="erase" aria-pressed="${tool === 'erase'}">${esc(t('editorToolErase'))}</button>
              </div>`
    : `<p class="editor-turn"><span class="stone-dot ${replay.turn === 'B' ? 'b' : 'w'}"></span>${esc(replay.turn === 'B' ? t('blackToPlay') : t('whiteToPlay'))}</p>`}
          </section>
          <section class="editor-panel">
            <h3>${esc(t('editorTree'))}</h3>
            <div class="editor-current" title="${esc(t('editorTree'))}">${esc(curInfo)}</div>
            <div class="editor-nav" role="group">
              <button type="button" class="btn soft small" data-action="editor-first" title="${esc(t('editorNavFirst'))}" aria-label="${esc(t('editorNavFirst'))}"${moveNo === 0 ? ' disabled' : ''}>⏮</button>
              <button type="button" class="btn soft small" data-action="editor-back" title="${esc(t('editorNavBack'))}" aria-label="${esc(t('editorNavBack'))}"${moveNo === 0 ? ' disabled' : ''}>←</button>
              <button type="button" class="btn soft small" data-action="editor-next" title="${esc(t('editorNavNext'))}" aria-label="${esc(t('editorNavNext'))}"${children.length ? '' : ' disabled'}>→</button>
              <button type="button" class="btn soft small" data-action="editor-undo" title="${esc(t('editorUndo'))}" aria-label="${esc(t('editorUndo'))}"${ed.undoStack.length ? '' : ' disabled'}>↶</button>
              <button type="button" class="btn soft small" data-action="editor-redo" title="${esc(t('editorRedo'))}" aria-label="${esc(t('editorRedo'))}"${ed.redoStack.length ? '' : ' disabled'}>↷</button>
            </div>
            <div class="editor-var-head">${esc(t('editorVariations'))}</div>
            <div class="editor-vars">${childHtml}</div>
            ${cur.id !== ed.root.id ? `<button type="button" class="btn danger-ghost small" data-action="editor-delete-node" data-id="${cur.id}">${esc(t('editorDeleteCurrent'))}</button>` : ''}
          </section>
          <section class="editor-panel">
            <h3>${esc(curPrompt ? t('editorPrompt') : t('editorComment'))}</h3>
            <textarea class="text-input editor-textarea" data-editor-field="${curPrompt ? 'prompt' : 'comment'}" data-role="editor-text" rows="3" maxlength="2000" spellcheck="false">${esc(cur.comment)}</textarea>
            <p class="micro">${esc(curPrompt ? t('editorPromptHint') : t('editorCommentHint'))}</p>
            ${!curPrompt ? `<div class="btn-row editor-mark-row">
              <button type="button" class="btn soft small${isAlso ? ' is-on' : ''}" data-action="editor-mark" data-kind="also">${esc(t('editorMarkAlso'))}</button>
              <button type="button" class="btn soft small${isCorrect ? ' is-on' : ''}" data-action="editor-mark" data-kind="correct">${esc(t('editorMarkCorrect'))}</button>
              <button type="button" class="btn text small" data-action="editor-mark" data-kind="none">${esc(t('editorMarkClear'))}</button>
            </div>
            <p class="micro editor-class">${esc(t('editorClass'))}: <span id="editor-cls-badge" class="editor-cls editor-cls-${curCls}">${esc(t(curCls === 'success' ? 'editorClassSuccess' : curCls === 'failure' ? 'editorClassFailure' : 'editorClassNeutral'))}</span></p>` : ''}
          </section>
          <section class="editor-panel editor-check">
            <h3>${esc(t('editorCheck'))}</h3>
            <div id="editor-check-body">${editorCheckContent(ed, validation)}</div>
          </section>
          <section class="editor-panel editor-save">
            <h3>${esc(t('editorSave'))}</h3>
            <div class="editor-field"><label for="editor-set-choice">${esc(t('editorSaveTo'))}</label><select id="editor-set-choice" class="editor-select" data-editor-field="setChoice">${setOptions}</select></div>
            ${newSetFields}
            <p class="micro editor-server-state">${esc(serverText)}</p>
            ${ed.saveError ? `<p class="editor-save-error">${esc(ed.saveError)}</p>` : ''}
            ${ed.saved ? `<p class="editor-saved">${esc(t('editorSaved', { id: ed.saved.id }))}</p>` : ''}
            <div class="btn-row">
              <button type="button" class="btn solid small" data-action="editor-save-library"${canSave ? '' : ' disabled'}>${esc(ed.saving ? t('editorSaving') : t('editorSaveLibrary'))}</button>
              <button type="button" class="btn soft small" data-action="editor-download"${canDownload ? '' : ' disabled'}>${esc(t('editorDownload'))}</button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  </div>`
}

function makeVirtualId() {
  let id
  do {
    id = 'virtual-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
  } while (virtualCollectionById(id))
  return id
}

function openVirtualModal(id = null) {
  const existing = id ? virtualCollectionById(id) : null
  app.virtualDraft = existing
    ? { id: existing.id, name: existing.name, tags: [...(existing.tags || [])], match: existing.match || 'any' }
    : { id: null, name: '', tags: [], match: 'any' }
  app.virtualError = ''
  app.virtualSearch = ''
  app.modal = 'virtual'
  render()
}

function saveVirtualDraft() {
  const d = app.virtualDraft
  if (!d) return
  const name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (!name) { app.virtualError = t('virtualNeedName'); render(); return }
  const tags = [...new Set((d.tags || []).filter((tag) => typeof tag === 'string' && tag))]
  if (!tags.length) { app.virtualError = t('virtualNeedTag'); render(); return }
  if (virtualCollections().some((v) => v.id !== d.id && v.name.toLowerCase() === name.toLowerCase())) {
    app.virtualError = t('virtualNameDup')
    render()
    return
  }
  const existing = d.id ? virtualCollectionById(d.id) : null
  let vc
  if (existing) {
    existing.name = name
    existing.tags = tags
    existing.match = d.match === 'all' ? 'all' : 'any'
    vc = existing
  } else {
    vc = { id: makeVirtualId(), name, tags, match: d.match === 'all' ? 'all' : 'any' }
    app.store.settings.virtualCollections = [...virtualCollections(), vc]
  }
  saveStore()
  app.virtualDraft = null
  app.virtualError = ''
  app.virtualSearch = ''
  app.modal = 'deck'
  app.deckSet = vc.id
  render()
}

function deleteVirtualCollection(id) {
  const vc = virtualCollectionById(id)
  if (!vc) return
  if (!window.confirm(t('deleteVirtualConfirm', { name: vc.name }))) return
  app.store.settings.virtualCollections = virtualCollections().filter((v) => v.id !== id)
  for (const p of Object.values(app.store.progress || {})) {
    if (p && p.prefs && p.prefs.collection === id) p.prefs.collection = 'all'
  }
  saveStore()
  if (app.deckSet === id) app.deckSet = null
  showToast(t('virtualDeleted'))
  render()
}

function renderVirtualModal() {
  const d = app.virtualDraft || { id: null, name: '', tags: [], match: 'any' }
  const selected = new Set(d.tags || [])
  const query = String(app.virtualSearch || '').trim().toLowerCase()
  const catalog = virtualTagCatalog()
  const visible = catalog.filter((tag) => !query || tag.label.toLowerCase().includes(query) || tag.id.toLowerCase().includes(query))
  const groups = []
  for (const tag of visible) {
    let g = groups[groups.length - 1]
    if (!g || g.facet !== tag.facet) { g = { facet: tag.facet, tags: [] }; groups.push(g) }
    g.tags.push(tag)
  }
  const count = virtualCollectionProblems({ tags: d.tags || [], match: d.match || 'any' }).length
  const groupHtml = groups.length ? groups.map((g) => `<div class="virtual-tag-group">
      <div class="virtual-tag-facet">${esc(virtualFacetLabel(g.facet))}</div>
      <div class="virtual-tag-list">${g.tags.map((tag) => `<button type="button" class="virtual-tag-chip${selected.has(tag.id) ? ' is-selected' : ''}" data-action="virtual-toggle-tag" data-tag="${esc(tag.id)}" data-virtual-tag-label="${esc((tag.label + ' ' + tag.id).toLowerCase())}" aria-pressed="${selected.has(tag.id)}">${esc(tag.label)} <span>${tag.count}</span></button>`).join('')}</div>
    </div>`).join('') : `<p class="micro">${esc(t('virtualNoTags'))}</p>`
  return `<div class="overlay" data-action="backdrop">
    <div class="modal virtual-modal" role="dialog" aria-modal="true" aria-label="${esc(t(d.id ? 'virtualEditTitle' : 'virtualNewTitle'))}">
      <div class="modal-head">
        <div><h2>${esc(t(d.id ? 'virtualEditTitle' : 'virtualNewTitle'))}</h2><p class="modal-sub">${esc(t('virtualModalSub'))}</p></div>
        <button class="icon-btn" data-action="virtual-cancel" aria-label="${esc(t('close'))}">✕</button>
      </div>
      <div class="form-row"><label for="virtual-name">${esc(t('virtualName'))}</label><input id="virtual-name" class="text-input" data-role="virtual-name" maxlength="60" value="${esc(d.name || '')}" placeholder="${esc(t('virtualNamePh'))}" autocomplete="off"></div>
      <div class="form-row"><label>${esc(t('virtualMatchLabel'))}</label><div class="view-switch" role="group" aria-label="${esc(t('virtualMatchLabel'))}">
        <button type="button" class="view-option${d.match !== 'all' ? ' is-active' : ''}" data-action="virtual-match" data-match="any" aria-pressed="${d.match !== 'all'}">${esc(t('virtualMatchAny'))}</button>
        <button type="button" class="view-option${d.match === 'all' ? ' is-active' : ''}" data-action="virtual-match" data-match="all" aria-pressed="${d.match === 'all'}">${esc(t('virtualMatchAll'))}</button>
      </div></div>
      <p class="micro virtual-preview" data-virtual-preview>${esc(t('virtualPreview', { n: count }))}</p>
      ${app.virtualError ? `<p class="form-error" data-virtual-error>${esc(app.virtualError)}</p>` : ''}
      <input class="text-input virtual-search" data-role="virtual-search" value="${esc(app.virtualSearch || '')}" placeholder="${esc(t('virtualSearchPh'))}" aria-label="${esc(t('virtualSearchPh'))}" autocomplete="off">
      <div class="virtual-tag-groups">${groupHtml}<p class="micro" data-virtual-no-match${groups.length ? ' hidden' : ''}>${esc(t('virtualNoTags'))}</p></div>
      <div class="modal-foot">
        <button class="btn text" data-action="virtual-cancel">${esc(t('cancel'))}</button>
        <button class="btn solid" data-action="virtual-save">${esc(t(d.id ? 'virtualSaveEdit' : 'virtualSaveNew'))}</button>
      </div>
    </div>
  </div>`
}

function renderDeckModal() {
  const ts = now()
  const cards = prog().cards
  const active = activeCollection()
  const groups = []
  for (const p of PROBLEMS) {
    let g = groups[groups.length - 1]
    if (!g || g.set !== p.set) {
      g = { set: p.set, id: p.set, title: p.setTitle, items: [] }
      groups.push(g)
    }
    g.items.push(p)
  }
  for (const vc of virtualCollections()) {
    groups.push({ set: vc.id, id: vc.id, title: vc.name, items: virtualCollectionProblems(vc), virtual: vc })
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
  const scopeRow = `<div class="deck-scope-row">
    <span class="eyebrow">${esc(t('trainingCollection'))}</span>
    <strong>${esc(activeCollectionTitle())}</strong>
    ${active ? `<button type="button" class="btn link small" data-action="train-set" data-set="all">${esc(t('allCollections'))}</button>` : ''}
  </div>`
  const newButton = `<button type="button" class="btn soft small" data-action="open-editor">＋ ${esc(t('editorNew'))}</button>`
  const importButton = `<button type="button" class="btn soft small" data-action="open-import">${esc(t('importCollection'))}</button>`
  const virtualButton = `<button type="button" class="btn soft small" data-action="open-virtual">＋ ${esc(t('virtualNew'))}</button>`
  const closeButton = `<button type="button" class="icon-btn" data-action="close-modal" aria-label="${esc(t('close'))}">✕</button>`
  const legend = `<div class="deck-legend">
    <span><i class="lg new"></i>${esc(t('deckLegendNew'))}</span>
    <span><i class="lg learning"></i>${esc(t('deckLegendLearning'))}</span>
    <span><i class="lg due"></i>${esc(t('deckLegendDue'))}</span>
    <span><i class="lg scheduled"></i>${esc(t('deckLegendScheduled'))}</span>
  </div>`

  // One collection at a time: this page is only that collection's puzzle grid.
  const viewGroup = app.deckSet ? groups.find((g) => g.id === app.deckSet) : null
  if (viewGroup) {
    const done = viewGroup.items.filter((p) => cards[p.id]).length
    const isActive = active === viewGroup.id
    const isImported = IMPORTED.some((c) => c.setId === viewGroup.id)
    const isVirtual = !!viewGroup.virtual
    return `<div class="overlay" data-action="backdrop">
      <div class="modal deck-modal" role="dialog" aria-modal="true" aria-label="${esc(t('deckTitle'))}">
        <div class="modal-head">
          <div>
            <button type="button" class="btn link small deck-back" data-action="deck-collections">← ${esc(t('deckBack'))}</button>
            <h2>${esc(viewGroup.title)}</h2>
            <p class="modal-sub">${esc(t('deckSetMeta', { done, total: viewGroup.items.length }))}${isVirtual ? ` · ${esc(t('virtualBadge'))}` : ''}</p>
            ${isVirtual ? `<p class="micro virtual-criteria">${esc(virtualCriteriaText(viewGroup.virtual))}</p>` : ''}
          </div>
          <div class="modal-head-actions">
            <button type="button" class="btn soft small deck-train-btn${isActive ? ' is-on' : ''}" data-action="train-set" data-set="${esc(viewGroup.id)}" aria-pressed="${isActive}">${isActive ? '✓ ' : ''}${esc(isActive ? t('training') : t('trainSet'))}</button>
            ${isVirtual ? `<button type="button" class="btn soft small" data-action="edit-virtual" data-id="${esc(viewGroup.id)}">${icon('pencil', 16)} ${esc(t('editVirtual'))}</button><button type="button" class="btn danger-ghost small" data-action="delete-virtual" data-id="${esc(viewGroup.id)}">${esc(t('removeCollection'))}</button>` : isImported ? `<button type="button" class="btn danger-ghost small" data-action="delete-imported" data-set="${esc(viewGroup.id)}">${esc(t('removeCollection'))}</button>` : ''}
            ${importButton}
            ${virtualButton}
            ${newButton}
            ${closeButton}
          </div>
        </div>
        ${scopeRow}
        ${legend}
        <section class="deck-set deck-single" data-set="${esc(viewGroup.id)}">
          <div class="deck-grid">${viewGroup.items.map(cellFor).join('')}</div>
        </section>
        <p class="micro center">${esc(t('deckHint'))}</p>
      </div>
    </div>`
  }

  // Collection-selection page: a long vertical list, no puzzle grids.
  const rows = groups.map((g) => {
    const done = g.items.filter((p) => cards[p.id]).length
    const isActive = active === g.id
    const isImported = IMPORTED.some((c) => c.setId === g.id)
    const isVirtual = !!g.virtual
    return `<div class="collection-row-wrap">
      <button type="button" class="collection-row${isActive ? ' is-active' : ''}" data-action="open-collection" data-set="${esc(g.id)}">
      <span class="collection-row-body">
        <span class="collection-row-title">${esc(g.title)}</span>
        <span class="collection-row-meta">${esc(t('deckSetMeta', { done, total: g.items.length }))}${isVirtual ? ` · ${esc(t('virtualBadge'))}` : ''}</span>
      </span>
      <span class="collection-row-side">${isActive ? `<span class="collection-row-badge">✓ ${esc(t('training'))}</span>` : ''}<span class="collection-row-arrow" aria-hidden="true">→</span></span>
      </button>
      ${isVirtual ? `<button type="button" class="icon-btn" data-action="edit-virtual" data-id="${esc(g.id)}" title="${esc(t('editVirtual'))}" aria-label="${esc(t('editVirtual') + ': ' + g.title)}">${icon('pencil', 16)}</button><button type="button" class="icon-btn danger collection-remove" data-action="delete-virtual" data-id="${esc(g.id)}" title="${esc(t('removeCollection'))}" aria-label="${esc(t('removeCollection') + ': ' + g.title)}">✕</button>` : isImported ? `<button type="button" class="icon-btn danger collection-remove" data-action="delete-imported" data-set="${esc(g.id)}" title="${esc(t('removeCollection'))}" aria-label="${esc(t('removeCollection') + ': ' + g.title)}">✕</button>` : ''}
    </div>`
  }).join('')
  return `<div class="overlay" data-action="backdrop">
    <div class="modal deck-modal" role="dialog" aria-modal="true" aria-label="${esc(t('deckTitle'))}">
      <div class="modal-head">
        <div><h2>${esc(t('deckTitle'))}</h2><p class="modal-sub">${esc(t('deckPickCollection', { n: groups.length, total: PROBLEMS.length }))}</p></div>
        <div class="modal-head-actions">${importButton}${virtualButton}${newButton}${closeButton}</div>
      </div>
      ${scopeRow}
      <div class="deck-collections">${rows}</div>
      <p class="micro center">${esc(t('deckCollectionsHint'))}</p>
    </div>
  </div>`
}

function importSkipLabel(code) {
  const keys = {
    parse: 'importSkipParse', noSuccess: 'importSkipNoSuccess', noSetup: 'importSkipNoSetup',
    illegal: 'importSkipIllegal', convert: 'importSkipConvert', encoding: 'importSkipEncoding',
  }
  return t(keys[code] || 'importSkipOther')
}

function renderImportModal() {
  const st = app.importState || { files: [], rootName: '', title: '', setId: '', profile: 'strict', busy: false, error: null, preview: null }
  const preview = st.preview
  const stats = preview && preview.stats
  const skipped = (preview && preview.skipped) || []
  const canImport = !st.busy && !!(stats && stats.accepted > 0 && st.files.length)
  const skipCounts = stats
    ? Object.entries(stats.skipped || {}).filter(([, n]) => n > 0).map(([code, n]) => `${importSkipLabel(code)} ×${n}`).join(' · ')
    : ''
  const skipRows = skipped.slice(0, 6).map((s) => `<li><code>${esc(s.file)}</code> — ${esc(importSkipLabel(s.code))}</li>`).join('')
  const profile = st.profile === 'answer-line' ? 'answer-line' : 'strict'
  return `<div class="overlay" data-action="backdrop">
    <div class="modal import-modal" role="dialog" aria-modal="true" aria-label="${esc(t('importCollection'))}">
      <div class="modal-head">
        <div><h2>${esc(t('importCollection'))}</h2><p class="modal-sub">${esc(t('importCollectionSub'))}</p></div>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="${esc(t('close'))}">✕</button>
      </div>
      <p class="body-text">${esc(t('importIntro'))}</p>
      <input type="file" id="import-folder" webkitdirectory multiple hidden>
      <div class="import-pick-row">
        <button type="button" class="btn soft" data-action="import-choose-folder" ${st.busy ? 'disabled' : ''}>${esc(t('importChooseFolder'))}</button>
        ${st.files.length ? `<span class="import-files">${esc(t('importFileSummary', { n: st.files.length, folder: st.rootName || '—' }))}</span>` : ''}
      </div>
      ${st.files.length ? `<div class="import-fields">
        <div class="form-row"><label for="import-title">${esc(t('importName'))}</label><input id="import-title" class="text-input" data-import-field="title" maxlength="80" value="${esc(st.title || '')}"></div>
        <div class="form-row"><label for="import-set-id">${esc(t('importSetId'))}</label><input id="import-set-id" class="text-input" data-import-field="setId" maxlength="64" value="${esc(st.setId || '')}"></div>
        <p class="micro">${esc(t('importSetIdHint'))}</p>
        <div class="form-row"><label for="import-profile">${esc(t('importProfile'))}</label><select id="import-profile" data-import-profile>
          <option value="strict" ${profile === 'strict' ? 'selected' : ''}>${esc(t('importProfileStrict'))}</option>
          <option value="answer-line" ${profile === 'answer-line' ? 'selected' : ''}>${esc(t('importProfileAnswerLine'))}</option>
        </select></div>
        <p class="micro">${esc(profile === 'answer-line' ? t('importProfileAnswerLineHint') : t('importProfileStrictHint'))}</p>
      </div>` : ''}
      ${preview ? `<section class="import-preview">
        <div class="import-preview-grid">
          <div><span class="import-stat-num">${stats.files}</span><span class="import-stat-label">${esc(t('importStatScanned'))}</span></div>
          <div><span class="import-stat-num">${stats.accepted}</span><span class="import-stat-label">${esc(t('importStatAccepted'))}</span></div>
          <div><span class="import-stat-num">${stats.whiteToPlay}</span><span class="import-stat-label">${esc(t('importStatWhite'))}</span></div>
          <div><span class="import-stat-num">${stats.themeTags}</span><span class="import-stat-label">${esc(t('importStatThemes'))}</span></div>
        </div>
        <p class="micro">${esc(t('importPreviewLine', { converted: stats.convertedAnswerLines, linear: stats.linear, tags: preview.collection.taxonomy.tags.length }))}</p>
        ${stats.unknownVariations ? `<p class="micro">${esc(t('importUnknownVariations', { lines: stats.unknownVariations, files: stats.unknownVariationFiles }))}</p>` : ''}
        ${stats.promptPlaceholders ? `<p class="micro">${esc(t('importPromptPlaceholders', { n: stats.promptPlaceholders }))}</p>` : ''}
        ${skipped.length ? `<div class="import-skipped"><p class="micro">${esc(t('importSkippedSummary', { n: skipped.length }))}${skipCounts ? ` — ${esc(skipCounts)}` : ''}</p><ul class="import-skip-list">${skipRows}</ul>${skipped.length > 6 ? `<p class="micro">${esc(t('importSkippedMore', { n: skipped.length - 6 }))}</p>` : ''}</div>` : ''}
        ${stats.accepted === 0 ? `<p class="form-error">${esc(t('importNoAccepted'))}</p>` : ''}
      </section>` : ''}
      ${st.error ? `<p class="form-error">${esc(st.error)}</p>` : ''}
      <div class="modal-foot">
        <span class="modal-version">${st.busy ? esc(t('importScanning')) : ''}</span>
        <button type="button" class="btn ghost" data-action="close-modal">${esc(t('cancel'))}</button>
        <button type="button" class="btn solid" data-action="import-run" ${canImport && !st.busy ? '' : 'disabled'}>${esc(t('importRun', { n: stats ? stats.accepted : 0 }))}</button>
      </div>
    </div>
  </div>`
}

function renderChooseUserModal() {
  const ts = now()
  const rows = app.store.users.map((u) => {
    const perf = performanceSummary(app.store.progress[u.id], ts)
    const isActive = u.id === app.store.activeUserId
    return `<button type="button" class="user-row choose-user-row${isActive ? ' is-active' : ''}" data-action="choose-user" data-id="${esc(u.id)}" data-user-id="${esc(u.id)}">
      <span class="avatar" style="background:${esc(u.color)}">${esc(initialOf(u.name))}</span>
      <span class="user-info">
        <span class="user-name-line"><span class="user-row-name">${esc(u.name)}</span>${isActive ? `<span class="you-badge">${esc(t('currentUser'))}</span>` : ''}</span>
        <span class="user-perf"><span>${esc(t('perfAttempts'))} ${perf.attempts}</span><span>${esc(t('perfCleanRate'))} ${esc(fmtPercent(perf.cleanRate))}</span></span>
      </span>
      <span class="btn soft small">${esc(t('chooseUserStart'))} →</span>
    </button>`
  }).join('')
  return `<div class="overlay" data-action="backdrop">
    <div class="modal choose-user-modal" role="dialog" aria-modal="true" aria-label="${esc(t('chooseUserTitle'))}">
      <div class="modal-head"><div><h2>${esc(t('chooseUserTitle'))}</h2><p class="modal-sub">${esc(t('chooseUserSub'))}</p></div></div>
      <div class="user-list">${rows}</div>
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
        <button class="btn ghost" data-action="open-leaderboard">${icon('trophy', 16)} ${esc(t('leaderboard'))}</button>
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
      <div class="modal-foot"><button class="btn ghost" data-action="open-users">${esc(t('usersTitle'))}</button><button class="btn ghost" data-action="open-leaderboard">${icon('trophy', 16)} ${esc(t('leaderboard'))}</button><button class="btn solid" data-action="close-modal">${esc(t('close'))}</button></div>
    </div>
  </div>`
}

function renderLeaderboardModal() {
  const rows = buildLeaderboard(app.store, PROBLEMS, now())
  const total = PROBLEMS.length
  const bodyRows = rows.map((row) => {
    const isYou = row.userId === app.store.activeUserId
    return `<tr class="leaderboard-row${isYou ? ' is-you' : ''}" data-user-id="${esc(row.userId)}" data-rank="${row.rank}">
      <td><span class="leaderboard-rank${row.rank === 1 ? ' is-first' : ''}">${row.rank}</span></td>
      <td><div class="leaderboard-player"><span class="avatar avatar-sm" style="background:${esc(row.color)}">${esc(initialOf(row.name))}</span><span class="leaderboard-name">${esc(row.name)}</span>${isYou ? `<span class="you-badge">${esc(t('currentUser'))}</span>` : ''}</div></td>
      <td class="num"><span class="leaderboard-solved">${row.solved}</span> <small>/ ${total}</small></td>
      <td class="num">${esc(fmtPercent(row.cleanRate))}</td>
      <td class="num">${esc(t('daysUnit', { n: row.streak }))}</td>
      <td class="num">${row.attempts}</td>
    </tr>`
  }).join('')
  return `<div class="overlay" data-action="backdrop">
    <div class="modal leaderboard-modal" role="dialog" aria-modal="true" aria-label="${esc(t('leaderboard'))}">
      <div class="modal-head">
        <div><h2>${esc(t('leaderboard'))}</h2><p class="modal-sub">${esc(t('leaderboardSub'))}</p></div>
        <button class="icon-btn" data-action="close-modal" aria-label="${esc(t('close'))}">✕</button>
      </div>
      <div class="leaderboard-table-wrap">
        <table class="leaderboard-table">
          <thead><tr>
            <th scope="col">${esc(t('leaderboardRank'))}</th>
            <th scope="col">${esc(t('leaderboardPlayer'))}</th>
            <th scope="col" class="num">${esc(t('leaderboardSolved'))}</th>
            <th scope="col" class="num">${esc(t('perfCleanRate'))}</th>
            <th scope="col" class="num">${esc(t('perfStreak'))}</th>
            <th scope="col" class="num">${esc(t('perfAttempts'))}</th>
          </tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
      <p class="micro leaderboard-note">${esc(t('leaderboardNote', { total }))}</p>
      <div class="modal-foot">
        <button class="btn ghost" data-action="open-users">${esc(t('usersTitle'))}</button>
        <button class="btn solid" data-action="close-modal">${esc(t('close'))}</button>
      </div>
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
  const themeOpts = [['light', t('themeLight')], ['medium', t('themeMedium')], ['dark', t('themeDark')]]
    .map(([v, label]) => `<option value="${v}" ${(s.theme || 'light') === v ? 'selected' : ''}>${esc(label)}</option>`).join('')
  const pickOpts = [['sequence', t('pickModeSequence')], ['random', t('pickModeRandom')]]
    .map(([v, label]) => `<option value="${v}" ${(prefs.pickMode || 'sequence') === v ? 'selected' : ''}>${esc(label)}</option>`).join('')
  const eng = s.engine || {}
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
      <div class="form-row"><label for="set-collection">${esc(t('trainingCollection'))}</label><select id="set-collection" data-setting="collection">${collectionOptionsHtml()}</select></div>
      <p class="micro">${esc(t('setCollectionHint'))}</p>
      <div class="form-row"><label for="set-lang">${esc(t('setLanguage'))}</label><select id="set-lang" data-setting="language">${langOpts}</select></div>
      <div class="form-row"><label for="set-view">${esc(t('setView'))}</label><select id="set-view" data-setting="view">${viewOpts}</select></div>
      <p class="micro">${esc(t('setViewHint'))}</p>
      <div class="form-row"><label for="set-theme">${esc(t('setTheme'))}</label><select id="set-theme" data-setting="theme">${themeOpts}</select></div>
      <p class="micro">${esc(t('setThemeHint'))}</p>
      <div class="form-row"><label for="set-report-on">${esc(t('setShowReport'))}</label><label class="engine-toggle"><input type="checkbox" id="set-report-on" data-setting="showReport"${s.showReport !== false ? ' checked' : ''}><span>${esc(s.showReport !== false ? t('engineOn') : t('engineOff'))}</span></label></div>
      <p class="micro">${esc(t('setShowReportHint'))}</p>
      <hr class="sep">
      <h3>${esc(t('engineSection'))}</h3>
      <div class="form-row"><label for="set-engine-on">${esc(t('engineEnable'))}</label><label class="engine-toggle"><input type="checkbox" id="set-engine-on" data-setting="engineEnabled"${eng.enabled ? ' checked' : ''}${app.engineChecking ? ' disabled' : ''}><span>${esc(app.engineChecking ? t('engineCheckingLabel') : (eng.enabled ? t('engineOn') : t('engineOff')))}</span></label></div>
      <p class="micro">${esc(t('engineEnableHint'))}</p>
      ${app.engineEnableError ? `<p class="form-error" data-engine-enable-error>${esc(app.engineEnableError)}</p>` : ''}
      ${app.engineTestMessage ? `<p class="micro engine-test-ok" data-engine-test-ok>${esc(app.engineTestMessage)}</p>` : ''}
      <div class="engine-fields">
        <div class="form-row"><label for="set-engine-path">${esc(t('enginePath'))}</label><input id="set-engine-path" class="text-input" data-engine-field="path" value="${esc(eng.path || '')}" spellcheck="false" autocomplete="off"></div>
        <div class="form-row"><label for="set-engine-model">${esc(t('engineModel'))}</label><input id="set-engine-model" class="text-input" data-engine-field="model" value="${esc(eng.model || '')}" spellcheck="false" autocomplete="off"></div>
        <div class="form-row"><label for="set-engine-config">${esc(t('engineConfig'))}</label><input id="set-engine-config" class="text-input" data-engine-field="config" value="${esc(eng.config || '')}" spellcheck="false" autocomplete="off"></div>
        <div class="form-row"><label for="set-engine-visits">${esc(t('engineVisits'))}</label><input id="set-engine-visits" class="text-input engine-number" type="number" min="1" max="100000" step="1" data-engine-field="maxVisits" value="${esc(eng.maxVisits ?? 100)}"></div>
        <p class="micro engine-status" data-engine-status data-state="${esc((app.engineStatus && app.engineStatus.state) || 'idle')}">${esc(engineStatusText())}</p>
        <div class="btn-row engine-test-row"><button class="btn soft small" data-action="test-engine" ${app.engineChecking ? 'disabled' : ''}>${esc(t(app.engineChecking ? 'engineTesting' : 'engineTestBtn'))}</button></div>
        <p class="micro">${esc(t('engineDefaultsNote'))}</p>
      </div>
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
  ${app.modal === 'choose-user' ? renderChooseUserModal() : app.modal === 'virtual' ? renderVirtualModal() : app.modal === 'editor' ? renderEditorModal() : app.modal === 'deck' ? renderDeckModal() : app.modal === 'settings' ? renderSettingsModal() : app.modal === 'users' ? renderUsersModal() : app.modal === 'performance' ? renderPerformanceModal() : app.modal === 'leaderboard' ? renderLeaderboardModal() : app.modal === 'import' ? renderImportModal() : ''}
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
  const theme = app.store && app.store.settings ? app.store.settings.theme : 'light'
  document.documentElement.dataset.theme = ['medium', 'dark'].includes(theme) ? theme : 'light'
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
      if (app.modal === 'editor' && app.editor && svg.closest('.editor-board')) {
        const p = pointFromEvent(e, svg, app.editorGeom)
        if (p) editorBoardAt(p.x, p.y)
        return
      }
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
      if (target === el) {
        if (app.modal === 'editor' || app.modal === 'choose-user') return
        app.modal = null
        render()
      }
      return
    }
    switch (action) {
      case 'open-deck': app.modal = 'deck'; app.deckSet = null; render(); break
      case 'open-collection': {
        const id = el.dataset.set
        if (id && (PROBLEMS.some((p) => p.set === id) || virtualCollectionById(id))) { app.deckSet = id; render() }
        break
      }
      case 'open-virtual': openVirtualModal(); break
      case 'edit-virtual': openVirtualModal(el.dataset.id); break
      case 'delete-virtual': deleteVirtualCollection(el.dataset.id); break
      case 'virtual-toggle-tag': {
        const d = app.virtualDraft
        if (!d) break
        const tag = el.dataset.tag
        if (!tag) break
        d.tags = Array.isArray(d.tags) ? d.tags : []
        d.tags = d.tags.includes(tag) ? d.tags.filter((x) => x !== tag) : [...d.tags, tag]
        app.virtualError = ''
        render()
        break
      }
      case 'virtual-match': {
        if (!app.virtualDraft) break
        app.virtualDraft.match = el.dataset.match === 'all' ? 'all' : 'any'
        app.virtualError = ''
        render()
        break
      }
      case 'virtual-save': saveVirtualDraft(); break
      case 'virtual-cancel': app.modal = 'deck'; app.virtualError = ''; render(); break
      case 'deck-collections': app.deckSet = null; render(); break
      case 'open-editor': openEditor(); break
      case 'open-import': openImportDialog(); break
      case 'editor-close': closeEditor(); break
      case 'editor-mode': {
        if (app.editor) {
          app.editor.mode = el.dataset.mode === 'play' ? 'play' : 'setup'
          if (app.editor.mode === 'setup') app.editor.currentId = app.editor.root.id
          render()
        }
        break
      }
      case 'editor-tool': {
        if (app.editor && ['B', 'W', 'erase'].includes(el.dataset.tool)) { app.editor.tool = el.dataset.tool; render() }
        break
      }
      case 'editor-go': {
        if (app.editor && editorGo(app.editor, Number(el.dataset.id))) render()
        break
      }
      case 'editor-back': {
        if (app.editor && editorBack(app.editor)) render()
        break
      }
      case 'editor-first': {
        if (app.editor) { editorFirst(app.editor); render() }
        break
      }
      case 'editor-next': {
        if (app.editor && editorNext(app.editor)) render()
        break
      }
      case 'editor-undo': editorUndo(); break
      case 'editor-redo': editorRedo(); break
      case 'editor-make-main': {
        if (!app.editor) break
        const before = editorSnapshot(app.editor)
        if (editorMakeMain(app.editor, Number(el.dataset.id))) { editorRecordChange(before); render() }
        break
      }
      case 'editor-delete-node': {
        if (!app.editor) break
        const id = el.dataset.id ? Number(el.dataset.id) : app.editor.currentId
        const before = editorSnapshot(app.editor)
        if (editorDeleteNode(app.editor, id)) { editorRecordChange(before); render() }
        break
      }
      case 'editor-mark': {
        if (!app.editor || !app.editor.currentId) break
        const before = editorSnapshot(app.editor)
        if (editorMark(app.editor, app.editor.currentId, el.dataset.kind)) { editorRecordChange(before); render() }
        break
      }
      case 'editor-save-library': editorSaveToLibrary(); break
      case 'editor-download': editorDownloadSgf(); break
      case 'open-settings': app.modal = 'settings'; render(); checkEngineStatus(); break
      case 'set-main-language': {
        const next = el.dataset.lang === 'zh' ? 'zh' : 'en'
        if (app.store.settings.language !== next) { app.store.settings.language = next; saveStore(); render() }
        break
      }
      case 'open-users': openUsersModal(); break
      case 'open-performance': app.modal = 'performance'; app.renamingId = null; app.userError = null; render(); break
      case 'open-leaderboard': app.modal = 'leaderboard'; app.renamingId = null; app.userError = null; render(); break
      case 'switch-user': switchToUser(el.dataset.id); break
      case 'choose-user': switchToUser(el.dataset.id); break
      case 'add-user': submitNewUser(); break
      case 'rename-user': beginRenameUser(el.dataset.id); break
      case 'save-rename': submitRenameUser(); break
      case 'cancel-rename': cancelRenameUser(); break
      case 'delete-user': confirmDeleteUser(el.dataset.id); break
      case 'close-modal': app.modal = null; render(); break
      case 'start-card': {
        const id = el.dataset.id
        if (!id) break
        const picked = PROBLEM_BY_ID.get(id)
        const curScope = activeCollection()
        // Picking any card in the Library adopts its collection as the training
        // collection — including when the current scope is "all". Otherwise the
        // next card after rating would fall back to bank order (built-in sets
        // first) instead of staying in the collection the user just chose.
        const deckVirtual = app.deckSet ? virtualCollectionById(app.deckSet) : null
        const targetScope = deckVirtual ? app.deckSet : picked && picked.set
        if (picked && targetScope && curScope !== targetScope) {
          prog().prefs.collection = targetScope
          app.skipped.clear()
          app.roundDone.clear()
          saveStore()
        }
        startCard(id)
        break
      }
      case 'train-set': {
        const id = el.dataset.set === 'all' ? 'all' : el.dataset.set
        if (id !== 'all' && !PROBLEMS.some((p) => p.set === id) && !virtualCollectionById(id)) break
        prog().prefs.collection = id
        app.skipped.clear()
        app.roundDone.clear()
        saveStore()
        app.modal = null
        startNext()
        break
      }
      case 'set-view': {
        const next = el.dataset.view === 'full' ? 'full' : 'crop'
        if (app.store.settings.view !== next) { app.store.settings.view = next; saveStore(); render() }
        break
      }
      case 'hint': doHint(); break
      case 'show-solution': doReveal(); break
      case 'undo': doUndo(); break
      case 'engine-pass': doPass(); break
      case 'engine-resign': doResign(); break
      case 'test-engine': testEngine(); break
      case 'skip':
      case 'next-problem': doNextProblem(); break
      case 'retry': doRetry(); break
      case 'rate': { const r = el.dataset.rating; if (RATINGS.includes(r)) rate(r); break }
      case 'restart-round': restartRound(); break
      case 'export': exportProgress(); break
      case 'import': { const f = document.getElementById('import-file'); if (f) f.click(); break }
      case 'import-choose-folder': { const f = document.getElementById('import-folder'); if (f) f.click(); break }
      case 'import-run': commitImport(); break
      case 'delete-imported': removeImportedCollection(el.dataset.set); break
      case 'reset': resetProgress(); break
      default: break
    }
  })

  document.addEventListener('pointermove', (e) => {
    const ghost = document.getElementById('ghost')
    if (!ghost) return
    if (app.modal === 'editor' && app.editor) {
      if (e.pointerType === 'touch') { ghost.style.opacity = 0; return }
      const esvg = e.target.closest && e.target.closest('.editor-board svg.goban-svg')
      if (!esvg || !app.editorGeom || !app.editorBoard) { ghost.style.opacity = 0; return }
      if (app.editor.mode === 'setup' && app.editor.tool === 'erase') { ghost.style.opacity = 0; return }
      const gp = ghostPosition(e, esvg, app.editorGeom)
      if (!gp || app.editorBoard.get([gp.x, gp.y]) !== 0) { ghost.style.opacity = 0; return }
      const color = app.editor.mode === 'setup' ? app.editor.tool : app.editorTurn
      ghost.setAttribute('fill', color === 'W' ? 'url(#whiteStone)' : 'url(#blackStone)')
      ghost.setAttribute('cx', gp.ux)
      ghost.setAttribute('cy', gp.uy)
      ghost.style.opacity = 0.5
      return
    }
    if (e.pointerType === 'touch') { ghost.style.opacity = 0; return }
    const svg = e.target.closest && e.target.closest('svg.goban-svg')
    if (!svg || !app.interactive || !app.session || app.modal) { ghost.style.opacity = 0; return }
    const gp = ghostPosition(e, svg, app.geom)
    if (!gp) { ghost.style.opacity = 0; return }
    const [ox, oy] = inversePoint(app.form, gp.x, gp.y, app.session.puzzle.size)
    if (app.session.displayBoard.get([ox, oy]) !== 0) { ghost.style.opacity = 0; return }
    ghost.setAttribute('fill', app.session.puzzle.toPlay === 'W' ? 'url(#whiteStone)' : 'url(#blackStone)')
    ghost.setAttribute('cx', gp.ux)
    ghost.setAttribute('cy', gp.uy)
    ghost.style.opacity = 0.55
  })

  document.addEventListener('contextmenu', (e) => {
    if (app.modal !== 'editor' || !app.editor || app.editor.mode !== 'setup') return
    const svg = e.target.closest && e.target.closest('.editor-board svg.goban-svg')
    if (!svg) return
    e.preventDefault()
    const p = pointFromEvent(e, svg, app.editorGeom)
    if (p) editorBoardAt(p.x, p.y, 'right')
  })

  document.addEventListener('change', (e) => {
    const tgt = e.target
    if (app.modal === 'import' && app.importState) {
      if (tgt && tgt.id === 'import-folder') {
        const files = tgt.files
        handleImportFolder(files)
        try { tgt.value = '' } catch (err) { /* noop */ }
        return
      }
      if (tgt && tgt.matches && tgt.matches('[data-import-profile]')) {
        app.importState.profile = tgt.value === 'answer-line' ? 'answer-line' : 'strict'
        recomputeImportPreview()
        render()
        return
      }
    }
    if (app.modal === 'editor' && app.editor && tgt && tgt.dataset && tgt.dataset.editorField === 'setChoice') {
      app.editor.setChoice = tgt.value
      render()
      return
    }
    if (tgt && tgt.matches && tgt.matches('[data-setting]')) {
      const key = tgt.dataset.setting
      let val = tgt.type === 'checkbox' ? tgt.checked : tgt.value
      if (key === 'newPerDay') val = parseInt(val, 10) || 0
      if (key === 'view' && !['crop', 'full'].includes(val)) val = 'crop'
      if (key === 'theme' && !['light', 'medium', 'dark'].includes(val)) val = 'light'
      if (key === 'language' && !['auto', 'zh', 'en'].includes(val)) val = 'auto'
      if (key === 'pickMode' && !['sequence', 'random'].includes(val)) val = 'sequence'
      if (key === 'collection' && val !== 'all' && !PROBLEMS.some((p) => p.set === val) && !virtualCollectionById(val)) val = 'all'
      if (key === 'engineEnabled') {
        if (app.engineChecking) { render(); return }
        if (!app.store.settings.engine) app.store.settings.engine = {}
        if (val === true) { enableEngineAfterCheck(); return }
        app.store.settings.engine.enabled = false
        app.engineEnableError = ''
        app.engineTestMessage = ''
        clearEngineFailure()
        app.engineStatus = { state: 'idle', detail: '' }
        updateEngineStatusDom()
        updateEngineBadgeDom()
        saveStore()
        render()
        return
      }
      if (key === 'newPerDay') prog().prefs.newPerDay = NEW_OPTIONS.includes(val) ? val : 10
      else if (key === 'pickMode') {
        if ((prog().prefs.pickMode || 'sequence') !== val) {
          prog().prefs.pickMode = val
          // a different strategy starts a fresh round (skipped / done cards reset)
          app.roundDone.clear()
          app.skipped.clear()
        }
      } else if (key === 'collection') {
        if ((prog().prefs.collection || 'all') !== val) {
          prog().prefs.collection = val
          app.skipped.clear()
          app.roundDone.clear()
        }
      } else app.store.settings[key] = val
      saveStore()
      if ((key === 'newPerDay' || key === 'pickMode' || key === 'collection') && app.finished) startNext(); else render()
      return
    }
    if (tgt && tgt.id === 'import-file') {
      const f = tgt.files && tgt.files[0]
      if (f) importProgressFile(f)
    }
  })

  document.addEventListener('input', (e) => {
    if (app.modal === 'virtual' && e.target && e.target.dataset) {
      const role = e.target.dataset.role
      if (role === 'virtual-name') {
        if (app.virtualDraft) app.virtualDraft.name = e.target.value
        return
      }
      if (role === 'virtual-search') {
        app.virtualSearch = e.target.value
        const q = String(app.virtualSearch || '').trim().toLowerCase()
        let anyVisible = false
        for (const group of document.querySelectorAll('.virtual-tag-group')) {
          let groupVisible = false
          for (const chip of group.querySelectorAll('[data-virtual-tag-label]')) {
            const show = !q || String(chip.dataset.virtualTagLabel || '').includes(q)
            chip.hidden = !show
            if (show) groupVisible = true
          }
          group.hidden = !groupVisible
          if (groupVisible) anyVisible = true
        }
        const none = document.querySelector('[data-virtual-no-match]')
        if (none) none.hidden = anyVisible
        return
      }
    }
    if (app.modal === 'import' && app.importState && e.target && e.target.dataset && e.target.dataset.importField) {
      const field = e.target.dataset.importField
      if (field === 'title') app.importState.title = e.target.value
      else if (field === 'setId') app.importState.setId = e.target.value
      return
    }
    if (app.modal === 'settings' && e.target && e.target.dataset && e.target.dataset.engineField) {
      const field = e.target.dataset.engineField
      if (!app.store.settings.engine) app.store.settings.engine = {}
      const eng = app.store.settings.engine
      if (field === 'maxVisits') {
        const n = Math.trunc(Number(e.target.value))
        if (Number.isFinite(n) && n >= 1) eng.maxVisits = Math.min(n, 100000)
      } else if (field === 'path' || field === 'model' || field === 'config') {
        eng[field] = e.target.value
      } else return
      saveStore()
      clearEngineFailure()
      app.engineStatus = { state: 'idle', detail: '' }
      app.engineEnableError = ''
      app.engineTestMessage = ''
      const errEl = document.querySelector('[data-engine-enable-error]')
      if (errEl) errEl.remove()
      const okEl = document.querySelector('[data-engine-test-ok]')
      if (okEl) okEl.remove()
      updateEngineStatusDom()
      updateEngineBadgeDom()
      scheduleEngineStatusCheck(600)
      return
    }
    const ed = app.editor
    if (!ed || app.modal !== 'editor') return
    const tgt = e.target
    const field = tgt && tgt.dataset ? tgt.dataset.editorField : null
    if (!field) return
    if (field === 'comment') {
      const cur = editorPath(ed).at(-1)
      editorSetComment(ed, cur.id, tgt.value)
      ed.dirty = true
      ed.saved = null
      editorRefreshValidationDom()
    } else if (field === 'prompt') {
      editorSetComment(ed, ed.root.id, tgt.value)
      ed.dirty = true
      ed.saved = null
      editorRefreshValidationDom()
    } else if (field === 'newSetId') {
      ed.newSetId = tgt.value
    } else if (field === 'newSetTitle') {
      ed.newSetTitle = tgt.value
    }
  })

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && app.modal === 'editor') { e.preventDefault(); closeEditor(); return }
    if (e.key === 'Escape' && app.modal === 'import') { e.preventDefault(); app.modal = null; app.importState = null; render(); return }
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
    if (e.key === 'Escape') { if (app.modal && app.modal !== 'choose-user') { app.modal = null; render() } return }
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
async function boot() {
  if (!appEl) return
  if (!DATA || !Array.isArray(DATA.problems) || !DATA.problems.length) {
    appEl.innerHTML = `<div class="fatal"><h1>Tsumego</h1><p>Problem data not found. This repository ships without a puzzle collection. See “Problem data” in README.md, import a compatible SGF set into <code>problems/</code>, then reload.</p></div>`
    return
  }
  try { IMPORTED = await loadImportedCollections() } catch (e) { IMPORTED = [] }
  rebuildDataset()
  app.store = loadStore(window.localStorage, navigator.language)
  pruneUnknownProblems(app.store, (id) => PROBLEM_BY_ID.has(id))
  app.engineLastFailure = loadEngineFailure()
  if (app.engineLastFailure) {
    app.engineStatus = { state: 'unavailable', detail: app.engineLastFailure.detail }
  }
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
        wrongLine: !!(app.session && app.session.isWrongLine),
        engineActive: !!(app.session && app.session.engineActive),
        engineGameOver: !!(app.session && app.session.engineGameOver),
        engineResult: app.session && app.session.engineResult ? { ...app.session.engineResult } : null,
        engineThinking: !!app.engineThinking,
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
        importedCollections: IMPORTED.map((c) => ({ setId: c.setId, title: c.setTitle, count: (c.problems || []).length, profile: c.profile, tags: ((c.taxonomy && c.taxonomy.tags) || []).length })),
        totalProblems: PROBLEMS.length,
        leaderboard: buildLeaderboard(app.store, PROBLEMS, now()),
        form: app.form,
        formNumber: app.form + 1,
        stats: stats(),
      }
    },
    getStore: () => JSON.parse(JSON.stringify(app.store)),
    getImportedCollection: (setId) => {
      const c = IMPORTED.find((x) => x.setId === setId)
      return c ? JSON.parse(JSON.stringify({ setId: c.setId, title: c.setTitle, profile: c.profile, taxonomy: c.taxonomy, problems: c.problems })) : null
    },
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
    refutationAnswer: () => {
      const s = app.session
      if (!s || !s.isWrongLine) return null
      const c = (s.node.children || [])[0]
      const m = c ? nodeMove(c) : null
      if (!m || m.color !== s.puzzle.toPlay) return null
      const [x, y] = transformPoint(app.form, m.x, m.y, s.puzzle.size)
      return { x, y, color: m.color, originalX: m.x, originalY: m.y }
    },
    // Test hook: the exact engine payload (including engine-only hidden
    // reinforcement stones) for the current session/position.
    enginePosition: () => {
      const s = app.session
      if (!s || !app.geom) return null
      return buildEnginePosition(s, app.geom)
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

  if (app.store.users.length > 1) {
    app.modal = 'choose-user'
    render()
  } else {
    startNext()
  }
  if (engineEnabled()) checkEngineStatus()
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
