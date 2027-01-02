#!/usr/bin/env node
// End-to-end UI verification in headless Chrome (real mouse clicks via CDP).
// Run: node tools/e2e.mjs       (needs Chrome or Edge; uses a random local port)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { startServer } from './serve.mjs'
import { launchAndConnect } from './cdp.mjs'

// Optional sample data is not shipped with this repo; these checks are keyed to
// the author's local set. Skip cleanly instead of failing on a fresh clone.
const DATA_FILE = new URL('../problems/problems-data.js', import.meta.url)
if (!fs.existsSync(DATA_FILE) || !fs.readFileSync(DATA_FILE, 'utf8').includes('ggg-easy-001')) {
  console.log('e2e skipped: the Go Game Guru sample set (ggg-easy ids) is not installed.')
  console.log('See README > Problem data to import a compatible SGF collection.')
  process.exit(0)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const SHOTS = 'preview'
fs.mkdirSync(SHOTS, { recursive: true })

const { server, port } = await startServer(0)
const base = `http://127.0.0.1:${port}/`
const cdp = await launchAndConnect({ url: 'about:blank', width: 1440, height: 1100 })
let passed = 0
function ok(cond, msg) {
  assert.ok(cond, msg)
  passed += 1
  console.log('  ✓', msg)
}

try {
  await cdp.navigate(base)
  ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000), 'app boots straight to the board (no separate language page)')

  const state = () => cdp.evaluate(`window.__tsumego.getState()`)
  const next = () => cdp.evaluate(`window.__tsumego.nextAnswer()`)
  const wrong = () => cdp.evaluate(`window.__tsumego.wrongAnswer()`)
  async function clickPoint(p) {
    const c = await cdp.evaluate(`window.__tsumego.pointToClient(${p.x}, ${p.y})`)
    assert.ok(c, 'point maps to client coords')
    await cdp.click(c.x, c.y)
    await sleep(120)
  }
  async function followRefutation() {
    let guard = 0
    for (;;) {
      const st = await state()
      if (!st.wrongLine) return st
      const a = await cdp.evaluate(`window.__tsumego.refutationAnswer()`)
      assert.ok(a, 'there is a next user move on the refutation line')
      await clickPoint({ x: a.x, y: a.y })
      guard += 1
      assert.ok(guard < 80, 'refutation-line loop terminates')
    }
  }
  async function solveCurrent() {
    let guard = 0
    for (;;) {
      const st = await state()
      if (st.solved) return guard
      assert.ok(!st.refuting, 'not in refuting mode while solving')
      const a = await next()
      assert.ok(a, 'there is a next expected user move')
      await clickPoint(a)
      guard += 1
      assert.ok(guard < 80, 'solve loop terminates')
    }
  }
  async function clickAction(action, extra = '') {
    await cdp.clickSelector(`[data-action="${action}"]${extra}`)
    await sleep(150)
  }

  let st = await state()
  ok(st.currentId === 'ggg-easy-001', 'starts with the first problem')
  ok(st.stats.due === 0 && st.stats.newAvail === 10 && st.stats.unseen === 420, 'fresh start: 0 due, 10 new today, 420 unseen')
  ok((await cdp.evaluate(`document.querySelectorAll('.stone').length`)) > 10, 'setup stones rendered')
  ok(await cdp.evaluate(`(() => { const el = document.querySelector('.board-report'); const layout = document.querySelector('main.layout'); if (!el || !layout) return false; const cs = getComputedStyle(el); return layout.contains(el) && cs.position === 'static' && cs.bottom === 'auto' })()`), 'the board report card sits in the page flow under the controls and scrolls with the app')
  ok(await cdp.evaluate(`document.querySelectorAll('.board-report-row').length === 1 && !document.querySelector('[data-report="board-size"]') && !document.querySelector('[data-report="view-size"]')`), 'board report shows only one size row')
  ok(await cdp.evaluate(`(() => { const lines = Array.from(document.querySelectorAll('svg.goban-svg line')); const cols = lines.filter((l) => l.getAttribute('x1') === l.getAttribute('x2')).length; const rows = lines.filter((l) => l.getAttribute('y1') === l.getAttribute('y2')).length; return document.querySelector('[data-report="crop-size"]').textContent === cols + ' × ' + rows })()`), 'board report cropped board size matches the rendered crop')
  ok(await cdp.evaluate(`(() => { const svg = document.querySelector('svg.goban-svg'); const b = svg.querySelectorAll('.stone.b').length; const w = svg.querySelectorAll('.stone.w').length; return Number(document.querySelector('[data-report="black"]').textContent) === b && Number(document.querySelector('[data-report="white"]').textContent) === w })()`), 'board report black/white stone counts match the board')
  ok(await cdp.evaluate(`(() => { const el = document.querySelector('[data-report="tags"]'); return !!el && el.querySelectorAll('.board-report-tag').length >= 2 && el.textContent.includes('Easy') && el.textContent.includes('Black to play') })()`), 'board report shows the puzzle tags (difficulty and side for an untagged built-in puzzle)')
  ok(await cdp.evaluate(`document.querySelector('[data-report="attacker"]')?.textContent === 'Black' && document.querySelector('[data-report="defender"]')?.textContent === 'White'`), 'board report shows inferred attacker and defender')
  ok((await cdp.evaluate(`document.querySelector('[data-report="role-basis"]').textContent`)).toLowerCase().includes('setup'), 'roles are marked as inferred from the setup when no task text is present')
  ok(await cdp.evaluate(`(() => { const el = document.querySelector('[data-report="sgf"]'); return !!el && el.tagName === 'TEXTAREA' && el.readOnly && el.value.startsWith('(;FF[4]GM[1]CA[UTF-8]SZ[') && el.value.endsWith(')') })()`), 'board report contains a read-only SGF textbox for the cropped view')
  ok((await cdp.evaluate(`document.querySelector('[data-report="sgf"]').value`)).includes('RU[Chinese]'), 'cropped SGF declares Chinese rules for KataGo')
  const fort = await cdp.evaluate(`(() => {
    const pos = window.__tsumego.enginePosition && window.__tsumego.enginePosition()
    const report = document.querySelector('[data-report="sgf"]').value
    if (!pos) return null
    const coords = (txt, prop) => {
      const at = txt.indexOf(prop + '[')
      if (at < 0) return []
      let i = at + prop.length
      const out = []
      while (txt[i] === '[') { out.push(txt.slice(i + 1, i + 3)); i += 4 }
      return out
    }
    const ab = coords(report, 'AB'), aw = coords(report, 'AW')
    const black = Number(document.querySelector('[data-report="black"]').textContent)
    const white = Number(document.querySelector('[data-report="white"]').textContent)
    return {
      same: pos.sgfText === report,
      hasRu: report.includes('RU[Chinese]'),
      ab: ab.length, aw: aw.length, black, white,
      hiddenAdded: ab.length - black,
    }
  })()`)
  ok(fort && fort.same && fort.hasRu, 'board report shows the engine-feed SGF (including hidden reinforcement stones) when the player attacks and KataGo defends')
  ok(fort && fort.hiddenAdded > 0, 'the board-report SGF includes hidden attacker-colour (Black) reinforcement stones')
  ok(fort && fort.aw === fort.white && fort.ab === fort.black + fort.hiddenAdded, 'hidden stones do not change the visible board counts (White matches, Black = visible + hidden)')
  ok(await cdp.evaluate(`(() => { const g = document.querySelector('[data-report="gtp"]'); const s = document.querySelector('[data-report="sgf"]'); if (!g || !s) return false; return g.tagName === 'TEXTAREA' && g.readOnly && g.value === '' && g.getBoundingClientRect().top >= s.getBoundingClientRect().bottom - 1 })()`), 'board report has a read-only GTP console textbox below the SGF box')
  ok(await cdp.evaluate(`(() => {
    const sgf = document.querySelector('[data-report="sgf"]').value
    const at = sgf.indexOf('SZ[')
    const end = sgf.indexOf(']', at)
    if (at < 0 || end < 0) return false
    const parts = sgf.slice(at + 3, end).split(':').map(Number)
    const cols = parts[0]
    const rows = parts[1] || parts[0]
    const coords = (prop) => {
      const p = sgf.indexOf(prop + '[')
      if (p < 0) return []
      let i = p + prop.length
      const list = []
      while (sgf[i] === '[') { list.push(sgf.slice(i + 1, i + 3)); i += 4 }
      return list
    }
    const ab = coords('AB')
    const aw = coords('AW')
    const dims = document.querySelector('[data-report="crop-size"]').textContent.split(' × ').map(Number)
    const black = Number(document.querySelector('[data-report="black"]').textContent)
    const white = Number(document.querySelector('[data-report="white"]').textContent)
    const inside = (list) => list.every((xy) => xy.charCodeAt(0) - 97 < cols && xy.charCodeAt(1) - 97 < rows)
    return cols === dims[0] && rows === dims[1] && ab.length >= black && aw.length === white && inside(ab) && inside(aw)
  })()`), 'SGF uses the cropped board size, contains the visible stones and any hidden attacker edge stones')
  ok(await cdp.evaluate(`(() => {
    const sgf = document.querySelector('[data-report="sgf"]').value
    const at = sgf.indexOf('KM[')
    const end = sgf.indexOf(']', at)
    if (at < 0 || end < 0) return false
    const komi = Number(sgf.slice(at + 3, end))
    const dims = document.querySelector('[data-report="crop-size"]').textContent.split(' × ').map(Number)
    const area = dims[0] * dims[1]
    const black = Number(document.querySelector('[data-report="black"]').textContent)
    const white = Number(document.querySelector('[data-report="white"]').textContent)
    const defender = document.querySelector('[data-report="defender"]').textContent
    const sign = defender === 'Black' ? -1 : 1
    return komi === sign * (area - black - white)
  })()`), 'SGF komi = crop area - initial visible stones, signed for the defender (attacker pays)')
  const initialSgf = await cdp.evaluate(`document.querySelector('[data-report="sgf"]').value`)
  ok(await cdp.evaluate(`(() => { const ws = Array.from(document.querySelectorAll('svg.goban-svg line')).map((l) => Number(l.getAttribute('stroke-width'))); return Math.max(...ws) === 3 && Math.min(...ws) === 1.15 } )()`), 'goban outer border lines are slightly thicker than inner grid lines (3 vs 1.15)')
  ok((await cdp.evaluate(`document.querySelector('.footer-who').textContent`)).includes('Player 1'), 'footer shows who the current user is')
  ok((await cdp.evaluate(`document.querySelector('.footer-version').textContent`)).includes('Tsumego Trainer'), 'footer shows the app name')
  ok((await cdp.evaluate(`document.querySelector('.footer-version').textContent`)).includes('v0.3.13'), 'footer shows the app version v0.3.13')
  ok((await cdp.evaluate(`document.querySelector('.footer-credit').textContent`)).includes('Go Game Guru'), 'footer credits the Go Game Guru problem set')
  ok((await cdp.evaluate(`document.querySelector('.footer-credit').getAttribute('href')`)) === 'https://github.com/gogameguru/go-problems', 'footer credit links to the source repository')
  // ---- bilingual main-page toggle (same segmented style as the Local/Full switch)
  ok((await cdp.evaluate(`document.querySelectorAll('.lang-switch .view-option').length`)) === 2, 'the main page offers a two-option language toggle (中文 / EN)')
  ok((await cdp.evaluate(`!!document.querySelector('.topbar .top-actions .lang-switch')`)), 'the language toggle is in the top bar action group, next to Library and Settings')
  ok((await cdp.evaluate(`!!document.querySelector('.top-actions .lang-switch') && !!document.querySelector('.top-actions [data-action="open-settings"]')`)), 'Library, the language toggle and Settings share the top-right action cluster')
  ok((await cdp.evaluate(`document.querySelectorAll('.board-foot .lang-switch').length`)) === 0, 'the language toggle is no longer in the board footer')
  ok(await cdp.evaluate(`document.querySelector('.lang-switch .view-option[data-lang="en"]').classList.contains('is-active') && document.querySelector('.lang-switch .view-option[data-lang="zh"]').getAttribute('aria-pressed') === 'false'`), 'English is highlighted as the current language by default')
  ok((await cdp.evaluate(`document.querySelector('.turn-chip').textContent`)).includes('Black to play'), 'UI is in English initially')
  await cdp.clickSelector('.lang-switch [data-lang="zh"]')
  await sleep(250)
  st = await state()
  ok(st.settings.language === 'zh', 'clicking 中文 switches the interface language to Chinese')
  ok(await cdp.evaluate(`document.querySelector('.lang-switch .view-option[data-lang="zh"]').classList.contains('is-active') && document.querySelector('.lang-switch .view-option[data-lang="en"]').getAttribute('aria-pressed') === 'false'`), '中文 becomes the highlighted current language')
  ok((await cdp.evaluate(`document.querySelector('.turn-chip').textContent`)).includes('黑先'), 'board UI now shows Chinese labels')
  await cdp.screenshot(`${SHOTS}/00-language-toggle-zh.png`)
  await cdp.clickSelector('.lang-switch [data-lang="en"]')
  await sleep(250)
  st = await state()
  ok(st.settings.language === 'en', 'clicking EN switches back to English')
  ok((await cdp.evaluate(`document.querySelector('.turn-chip').textContent`)).includes('Black to play'), 'board UI is English again')
  await cdp.screenshot(`${SHOTS}/01-initial.png`)

  // ---- wrong move → interactive refutation line → X at the end → retry
  let w = await wrong()
  ok(w && typeof w.x === 'number', 'a wrong candidate move exists at the root')
  await clickPoint(w)
  st = await state()
  ok(st.wrongLine === true && st.refuting === false && st.mistakes === 0 && st.historyLength > 0, 'wrong branch starts an interactive refutation line')
  ok(await cdp.evaluate(`!document.querySelector('.feedback-card.fb-bad') && !document.querySelector('[data-action="retry"]')`), 'no X feedback or retry panel while the refutation line continues')
  await followRefutation()
  st = await state()
  ok(st.refuting === true && st.wrongLine === false && st.mistakes === 1, 'the refutation line ends in the wrong state after the user plays their moves')
  ok(await cdp.evaluate(`!!document.querySelector('.feedback-card.fb-bad') && !!document.querySelector('[data-action="retry"]')`), 'X feedback and retry appear only at the end')
  await cdp.screenshot(`${SHOTS}/02-refuted.png`)
  await clickAction('retry')
  st = await state()
  ok(st.refuting === false && st.wrongLine === false && st.mistakes === 1 && st.historyLength === 0, 'retry restores the position; the mistake stays counted')
  ok(await cdp.evaluate(`!document.querySelector('.feedback-card.fb-bad')`), 'feedback returns to neutral after retry')

  // ---- hint
  await clickAction('hint')
  st = await state()
  ok(st.hintsUsed === 1, 'hint increments hint count')
  ok(await cdp.evaluate(`!!document.querySelector('.hint-ring')`), 'hint ring is drawn on the board')
  await cdp.screenshot(`${SHOTS}/03-hint.png`)
  await cdp.key('h', 'KeyH')
  await sleep(150)
  st = await state()
  ok(st.hintsUsed === 1, 'H toggles the hint off without counting another hint')
  ok(await cdp.evaluate(`!document.querySelector('.hint-ring')`), 'hint ring is hidden by pressing H again')
  await cdp.key('h', 'KeyH')
  await sleep(150)
  st = await state()
  ok(st.hintsUsed === 1 && await cdp.evaluate(`!!document.querySelector('.hint-ring')`), 'H shows the same hint again without counting it twice')

  // ---- solve along the recorded tree
  const steps = await solveCurrent()
  st = await state()
  ok(st.solved === true && st.mistakes === 1, `solved problem 1 in ${steps} own moves (after 1 mistake)`)
  ok((await cdp.evaluate(`document.querySelector('[data-report="sgf"]').value`)) === initialSgf, 'the SGF textbox stays at the initial position after moves')
  ok(await cdp.evaluate(`!!document.querySelector('.rating-grid')`), 'rating panel appears after solving')
  ok(await cdp.evaluate(`document.querySelector('.feedback-card').classList.contains('fb-ok')`), 'success feedback card shown')
  ok((await cdp.evaluate(`document.querySelectorAll('.answer-number').length`)) === 0, 'no answer-order overlay when solved normally (without Show answer)')
  await cdp.screenshot(`${SHOTS}/04-solved.png`)

  // ---- rate Good → review 1 day
  const before = Date.now()
  await clickAction('rate', '[data-rating="good"]')
  st = await state()
  ok(st.currentId === 'ggg-easy-002', 'after rating, the next new problem opens')
  ok(st.cards['ggg-easy-001'].phase === 'review' && st.cards['ggg-easy-001'].interval === 1, 'Good on a new card graduates to review (1 day)')
  ok(st.cards['ggg-easy-001'].due - before > 23 * 3600e3, 'due date is ~1 day ahead')
  ok(st.daily[Object.keys(st.daily)[0]].solved === 1 && st.daily[Object.keys(st.daily)[0]].clean === 0, 'daily stats: 1 solved, 0 clean (hint + mistake)')

  // ---- wrong branch + solve + rate Easy
  w = await wrong()
  await clickPoint(w)
  await followRefutation()
  st = await state()
  ok(st.refuting === true && st.mistakes === 1, 'problem 2: the refutation line ends wrong')
  await clickAction('retry')
  await solveCurrent()
  st = await state()
  ok(st.solved, 'problem 2 solved after a wrong branch')
  await clickAction('rate', '[data-rating="easy"]')
  st = await state()
  ok(st.currentId === 'ggg-easy-003', 'problem 3 opens next')
  const c2 = st.cards['ggg-easy-002']
  ok(c2.phase === 'review' && c2.interval === 3, 'Easy on a new card graduates to review (3 days)')

  // ---- show answer → rate Again → learning
  await clickAction('show-solution')
  st = await state()
  ok(st.solved === true, 'show answer solves the problem state')
  ok(await cdp.evaluate(`!!document.querySelector('.feedback-card.fb-info')`), 'revealed feedback is styled as info')
  ok((await cdp.evaluate(`document.querySelectorAll('.stone').length`)) > 10, 'solution stones are on the board')
  // numbered answer diagram + capture information
  ok((await cdp.evaluate(`document.querySelectorAll('.answer-number').length`)) === 4, 'surviving answer stones carry move numbers (4 of 5; move 3 was captured later)')
  ok((await cdp.evaluate(`[...document.querySelectorAll('.answer-number')].map(e => e.textContent).sort().join(',')`)) === '1,2,4,5', 'board numbers are 1,2,4,5 (no floating number on the empty captured point)')
  ok((await cdp.evaluate(`[...document.querySelectorAll('.answer-move .answer-no')].map(e => e.textContent).join(',')`)) === '1,2,3,4,5', 'answer-order list shows 1..5 in sequence')
  ok((await cdp.evaluate(`document.querySelectorAll('.answer-move').length`)) === 5, 'answer-order list has 5 moves')
  ok((await cdp.evaluate(`document.querySelectorAll('.answer-cap').length`)) === 1, 'exactly one revealed move is flagged as a capture (move 4)')
  ok((await cdp.evaluate(`document.querySelector('.answer-cap').textContent`)).includes('captures 2'), 'capture chip states how many stones were captured')
  ok((await cdp.evaluate(`document.querySelectorAll('.capture-badge').length`)) === 1, 'a +N capture badge is drawn on the board')
  ok((await cdp.evaluate(`document.querySelector('.capture-badge text').textContent`)) === '+2', 'capture badge shows +2')
  ok((await cdp.evaluate(`document.querySelector('.answer-total').textContent`)).includes('Stones captured: 2'), 'answer card shows the capture total')
  ok((await cdp.evaluate(`document.querySelectorAll('.last-dot').length`)) === 0, 'last-move dot is replaced by move numbers')
  await cdp.screenshot(`${SHOTS}/05-revealed.png`)
  await clickAction('rate', '[data-rating="again"]')
  st = await state()
  const c3 = st.cards['ggg-easy-003']
  ok(c3.phase === 'learning' && c3.interval === 0 && c3.due - Date.now() <= 61000, 'Again puts the card into learning, due in ~1 minute')
  ok(st.currentId === 'ggg-easy-004', 'next new card opens after rating Again')

  // ---- library modal: collection selection page → one collection at a time
  await cdp.clickSelector('.topbar [data-action="open-deck"]')
  await sleep(250)
  st = await state()
  ok(st.modal === 'deck', 'library modal opens on the collection-selection page')
  ok((await cdp.evaluate(`document.querySelectorAll('.collection-row').length`)) === 3, 'collection selection is a list of three collections')
  ok((await cdp.evaluate(`[...document.querySelectorAll('.collection-row-title')].map(e => e.textContent.trim()).join('|')`)) === 'Go Game Guru · Easy|Go Game Guru · Intermediate|Go Game Guru · Hard', 'collection list is Easy, Intermediate, Hard in order')
  ok((await cdp.evaluate(`document.querySelectorAll('.deck-cell').length`)) === 0, 'the collection-selection page shows no puzzle grids')
  ok((await cdp.evaluate(`document.querySelector('.deck-scope-row strong').textContent`)) === 'All collections', 'training collection starts as All collections')
  await cdp.screenshot(`${SHOTS}/06-deck.png`)
  await cdp.clickSelector('.collection-row[data-set="ggg-easy"]')
  await sleep(200)
  ok((await cdp.evaluate(`document.querySelectorAll('.deck-cell').length`)) === 140, 'opening Easy shows only its 140 problems')
  ok((await cdp.evaluate(`document.querySelectorAll('.deck-set').length`)) === 1 && (await cdp.evaluate(`document.querySelector('.deck-set').dataset.set`)) === 'ggg-easy', 'only the chosen collection grid is present')
  ok((await cdp.evaluate(`document.querySelectorAll('.deck-cell.st-scheduled').length`)) === 2, 'two scheduled cells (1d + 3d) coloured')
  ok((await cdp.evaluate(`document.querySelectorAll('.deck-cell.st-learning').length`)) === 1, 'one learning cell coloured')
  ok(await cdp.evaluate(`!!document.querySelector('[data-action="deck-collections"]')`), 'the puzzle page has a back link to collections')
  await cdp.screenshot(`${SHOTS}/06b-deck-easy.png`)
  await cdp.clickSelector('[data-action="deck-collections"]')
  await sleep(200)
  ok((await cdp.evaluate(`document.querySelectorAll('.collection-row').length`)) === 3 && (await cdp.evaluate(`document.querySelectorAll('.deck-cell').length`)) === 0, 'the back link returns to the collection list')
  await cdp.clickSelector('.collection-row[data-set="ggg-hard"]')
  await sleep(200)
  ok((await cdp.evaluate(`document.querySelectorAll('.deck-cell').length`)) === 140 && (await cdp.evaluate(`document.querySelector('.deck-set').dataset.set`)) === 'ggg-hard', 'Hard page shows only its 140 problems')
  // ---- training collection scope
  await cdp.clickSelector('.deck-train-btn[data-set="ggg-hard"]')
  await sleep(200)
  st = await state()
  ok(st.currentId === 'ggg-hard-001' && st.prefs.collection === 'ggg-hard', 'Train this set restricts the queue to that collection')
  ok(!(await cdp.evaluate(`!!document.querySelector('.deck-modal')`)), 'Train this set closes the library and opens the first eligible problem')
  await cdp.clickSelector('.topbar [data-action="open-deck"]')
  await sleep(250)
  ok((await cdp.evaluate(`document.querySelector('.deck-scope-row strong').textContent`)) === 'Go Game Guru · Hard', 'library shows the active training collection')
  ok((await cdp.evaluate(`document.querySelector('.collection-row[data-set="ggg-hard"] .collection-row-badge')?.textContent || ''`)).includes('Training'), 'the active collection is marked in the list')
  await cdp.clickSelector('.deck-scope-row [data-action="train-set"][data-set="all"]')
  await sleep(200)
  st = await state()
  ok(st.currentId === 'ggg-easy-004' && st.prefs.collection === 'all', 'All collections restores the whole-bank queue')
  const noFort = await cdp.evaluate(`(() => {
    const p = window.__tsumego.enginePosition()
    const report = document.querySelector('[data-report="sgf"]').value
    const coords = (prop) => { const at = report.indexOf(prop + '['); if (at < 0) return 0; let i = at + prop.length; let n = 0; while (report[i] === '[') { n++; i += 4 } return n }
    return {
      id: window.__tsumego.getState().currentId,
      same: !!p && p.sgfText === report,
      ab: coords('AB'), aw: coords('AW'),
      black: Number(document.querySelector('[data-report="black"]').textContent),
      white: Number(document.querySelector('[data-report="white"]').textContent),
    }
  })()`)
  ok(noFort.id === 'ggg-easy-004' && noFort.same && noFort.ab === noFort.black && noFort.aw === noFort.white, 'no hidden reinforcement when the player is the defender and KataGo is the attacker')
  await cdp.clickSelector('.topbar [data-action="open-deck"]')
  await sleep(250)
  await cdp.clickSelector('.collection-row[data-set="ggg-easy"]')
  await sleep(200)
  // pick a multi-move problem for the undo check
  await cdp.clickSelector('.deck-cell[data-id="ggg-easy-028"]')
  await sleep(200)
  st = await state()
  ok(st.currentId === 'ggg-easy-028' && st.modal === null, 'clicking a cell starts that problem and closes the modal')
  ok(st.prefs.collection === 'ggg-easy', 'picking a Library problem adopts its collection as the training collection')
  ok(await cdp.evaluate(`document.querySelector('[data-report="attacker"]')?.textContent === 'Black' && document.querySelector('[data-report="defender"]')?.textContent === 'White'`), 'the task prompt sets the inferred attacker and defender')
  ok((await cdp.evaluate(`document.querySelector('[data-report="role-basis"]').textContent`)).toLowerCase().includes('task'), 'task text is preferred as the role cue when present')

  // ---- undo test (easy-028 has several user moves)
  let a = await next()
  await clickPoint(a)
  st = await state()
  ok(st.historyLength >= 1 && !st.solved, 'first correct move accepted (problem has more moves)')
  // keyboard 'u' → undo
  await cdp.key('u', 'KeyU')
  await sleep(150)
  st = await state()
  ok(st.historyLength === 0 && st.solved === false, 'keyboard U undoes back to the start')

  // ---- settings modal: new per day, language, view
  await cdp.clickSelector('.topbar [data-action="open-settings"]')
  await sleep(200)
  st = await state()
  ok(st.modal === 'settings', 'settings modal opens')
  ok(await cdp.evaluate(`!!document.querySelector('#set-report-on')?.checked`), 'the board report card is on by default in Settings')
  await cdp.evaluate(`document.querySelector('#set-report-on').click()`)
  await sleep(120)
  ok(await cdp.evaluate(`!document.querySelector('#set-report-on')?.checked && !document.querySelector('.board-report')`), 'turning the board report card off hides it')
  await cdp.evaluate(`document.querySelector('#set-report-on').click()`)
  await sleep(120)
  ok(await cdp.evaluate(`document.querySelector('#set-report-on')?.checked && !!document.querySelector('.board-report')`), 'turning the board report card back on shows it again')
  await cdp.screenshot(`${SHOTS}/07-settings.png`)
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="newPerDay"]'); el.value = '20'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(150)
  st = await state()
  ok(st.settings.newPerDay === 20, 'newPerDay setting persists in state')
  ok(st.modal === 'settings', 'settings modal stays open after changing a setting')
  ok((await cdp.evaluate(`document.querySelector('.modal-version').textContent`)).includes('v0.3.13'), 'settings modal shows the app version')
  ok((await cdp.evaluate(`document.querySelector('.settings-modal').textContent`)).includes('An Younggil'), 'settings credits the Go Game Guru authors')
  ok(await cdp.evaluate(`!!document.querySelector('.settings-modal a[href="https://creativecommons.org/licenses/by-nc-sa/4.0/"]')`), 'settings links to the CC BY-NC-SA 4.0 licence')
  ok((await cdp.evaluate(`document.querySelector('select[data-setting="pickMode"]').value`)) === 'sequence', 'next-problem setting defaults to bank order')
  ok((await cdp.evaluate(`document.querySelector('select[data-setting="collection"]').value`)) === 'ggg-easy', 'settings exposes the training collection adopted from the picked problem')
  ok(await cdp.evaluate(`!!document.querySelector('#set-engine-on') && !document.querySelector('#set-engine-on').checked`), 'KataGo is off by default in Settings')
  ok(await cdp.evaluate(`!!document.querySelector('[data-engine-field="path"]') && !!document.querySelector('[data-engine-field="model"]') && !!document.querySelector('[data-engine-field="config"]') && !!document.querySelector('[data-engine-field="maxVisits"]') && !!document.querySelector('[data-engine-status]')`), 'Settings exposes KataGo executable, model, GTP config, visits and status')
  await cdp.evaluate(`document.querySelector('#set-engine-on').click()`)
  ok(await cdp.waitFor(`!!document.querySelector('.engine-on-badge') && document.querySelector('#set-engine-on')?.checked === true && !document.querySelector('#set-engine-on')?.disabled`, 5000), 'turning KataGo on shows an on-screen indicator after the availability check')
  await cdp.evaluate(`document.querySelector('#set-engine-on').click()`)
  await sleep(120)
  ok(await cdp.evaluate(`!document.querySelector('.engine-on-badge') && document.querySelector('#set-engine-on')?.checked === false`), 'turning KataGo off hides the indicator')
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="pickMode"]'); el.value = 'random'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(150)
  st = await state()
  ok(st.prefs.pickMode === 'random' && st.modal === 'settings', 'random next-problem mode can be selected and the modal stays open')
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="pickMode"]'); el.value = 'sequence'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(150)
  st = await state()
  ok(st.prefs.pickMode === 'sequence', 'switching back to bank order works')

  const cropWidth = await cdp.evaluate(`document.querySelector('svg.goban-svg').getAttribute('viewBox')`)
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="view"]'); el.value = 'full'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(150)
  const fullWidth = await cdp.evaluate(`document.querySelector('svg.goban-svg') ? document.querySelector('svg.goban-svg').getAttribute('viewBox') : ''`)
  ok(fullWidth !== cropWidth && fullWidth.startsWith('0 0 '), 'full-board view changes the board geometry')
  ok((await cdp.evaluate(`document.querySelectorAll('.stone').length`)) > 10, 'stones still render in full-board view')
  await cdp.screenshot(`${SHOTS}/08-fullboard.png`)
  // back to crop
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="view"]'); el.value = 'crop'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(150)

  // ---- themes: Light (default), Medium, Dark — Settings → Theme
  ok((await cdp.evaluate(`document.querySelector('select[data-setting="theme"]').value`)) === 'light', 'theme setting defaults to Light')
  ok((await cdp.evaluate(`document.documentElement.dataset.theme`)) === 'light', 'Light theme is applied by default')
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="theme"]'); el.value = 'medium'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(200)
  st = await state()
  ok(st.settings.theme === 'medium' && (await cdp.evaluate(`document.documentElement.dataset.theme`)) === 'medium', 'Medium theme applies immediately and is saved in settings')
  ok((await cdp.evaluate(`getComputedStyle(document.querySelector('.card')).backgroundColor`)) === 'rgb(233, 227, 211)', 'Medium theme changes the card surface colour')
  await cdp.screenshot(`${SHOTS}/34-theme-medium-settings.png`)
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="theme"]'); el.value = 'dark'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(200)
  st = await state()
  ok(st.settings.theme === 'dark' && (await cdp.evaluate(`document.documentElement.dataset.theme`)) === 'dark', 'Dark theme applies immediately and is saved in settings')
  ok((await cdp.evaluate(`getComputedStyle(document.body).color`)) === 'rgb(236, 230, 216)', 'Dark theme switches body text to warm ivory')
  ok((await cdp.evaluate(`getComputedStyle(document.querySelector('.modal')).backgroundColor`)) === 'rgb(31, 40, 35)', 'Dark theme recolours the settings modal')
  await cdp.screenshot(`${SHOTS}/35-theme-dark-settings.png`)
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="theme"]'); el.value = 'light'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(200)
  st = await state()
  ok(st.settings.theme === 'light' && (await cdp.evaluate(`document.documentElement.dataset.theme`)) === 'light', 'switching back to Light restores the default theme')

  // language → zh
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="language"]'); el.value = 'zh'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(200)
  ok((await cdp.evaluate(`document.querySelector('.feedback-card .fb-title').textContent`)).includes('黑先') || (await cdp.evaluate(`document.body.textContent`)).includes('设置'), 'switching to Chinese re-renders the UI')
  await cdp.screenshot(`${SHOTS}/09-settings-zh.png`)
  // close settings via Escape
  await cdp.key('Escape', 'Escape')
  await sleep(150)
  st = await state()
  ok(st.modal === null, 'Escape closes the modal')
  await cdp.screenshot(`${SHOTS}/10-board-zh.png`)
  // back to English for the rest
  await cdp.clickSelector('.topbar [data-action="open-settings"]')
  await sleep(150)
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="language"]'); el.value = 'en'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(150)
  await cdp.key('Escape', 'Escape')
  await sleep(150)

  // ---- reload: state persists, next new card offered
  await cdp.reload()
  ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000), 'reload boots the app')
  st = await state()
  ok(Object.keys(st.cards).length === 3, 'reload keeps 3 rated cards in storage')
  ok(st.currentId === 'ggg-easy-004', 'reload resumes at the next unseen problem')
  ok(st.settings.newPerDay === 20, 'settings survive reload')
  ok(st.daily[Object.keys(st.daily)[0]].solved === 3, 'daily solved count survives reload')

  // ---- reset progress (confirm overridden in page)
  await cdp.evaluate(`window.confirm = () => true`)
  await cdp.clickSelector('.topbar [data-action="open-settings"]')
  await sleep(150)
  await cdp.clickSelector('[data-action="reset"]')
  await sleep(300)
  st = await state()
  ok(Object.keys(st.cards).length === 0 && st.currentId === 'ggg-easy-001', 'reset clears progress and restarts at problem 1')
  ok(st.settings.newPerDay === 20, 'reset keeps the per-user new-per-day preference')

  // ---- done screen: today's new allowance is used up, nothing due
  await cdp.evaluate(`(() => {
    const st = JSON.parse(localStorage.getItem('tsumego.v2'))
    const now = Date.now(); const d = new Date()
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    const p2 = st.progress[st.activeUserId]
    for (const pr of window.TSUMEGO_DATA.problems.slice(0, 10)) {
      p2.cards[pr.id] = { phase: 'review', due: now + 86400000, interval: 1, ease: 2.5, reps: 1, lapses: 0, introducedOn: key, lastRating: 'good', lastReviewedAt: now }
    }
    p2.daily = {}; p2.daily[key] = { solved: 10, clean: 8, newCards: 10, again: 0 }
    p2.prefs.newPerDay = 10
    localStorage.setItem('tsumego.v2', JSON.stringify(st))
  })()`)
  await cdp.reload()
  ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('.done-card')`, 15000), 'done card appears when nothing is due and the new allowance is used up')
  st = await state()
  ok(st.finished === true && st.currentId === null, 'finished state: no current problem')
  ok((await cdp.evaluate(`document.querySelector('.done-card').textContent`)).includes('All done'), 'done card uses the done title')
  ok((await cdp.evaluate(`document.querySelectorAll('.deck-cell').length`)) === 0, 'no library open at this point')
  await cdp.screenshot(`${SHOTS}/12-done.png`)

  // from the done screen, raising the allowance immediately starts a new card
  await cdp.clickSelector('.done-card [data-action="open-settings"]')
  await sleep(200)
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="newPerDay"]'); el.value = '20'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(250)
  st = await state()
  ok(st.finished === false && st.currentId === 'ggg-easy-011', 'raising the daily new count on the done screen starts the next unseen problem')

  // reset again, then exercise export & import
  await cdp.evaluate(`window.confirm = () => true`)
  await cdp.clickSelector('.topbar [data-action="open-settings"]')
  await sleep(150)
  await cdp.clickSelector('.settings-modal [data-action="reset"]')
  await sleep(300)
  st = await state()
  ok(Object.keys(st.cards).length === 0, 'reset from the settings modal clears cards again')
  await cdp.clickSelector('.topbar [data-action="open-settings"]')
  await sleep(150)
  await cdp.clickSelector('.settings-modal [data-action="export"]')
  await sleep(300)
  ok((await cdp.evaluate(`(document.querySelector('.toast') || {}).textContent || ''`)).toLowerCase().includes('exported'), 'export shows a confirmation toast')
  ok(!!(await cdp.evaluate(`document.querySelector('.settings-modal')`)), 'settings modal stays open after exporting')
  // import a tiny backup (one review card, newPerDay 15)
  const payload = {
    app: 'tsumego-trainer', version: 1,
    store: {
      version: 1,
      cards: { 'ggg-easy-005': { phase: 'review', due: Date.now() + 86400000, interval: 1, ease: 2.5, reps: 1, lapses: 0, introducedOn: '2026-01-01', lastRating: 'good', lastReviewedAt: Date.now() } },
      daily: {}, settings: { newPerDay: 15, language: 'en', view: 'crop' },
    },
  }
  await cdp.evaluate(`(() => {
    const payload = ${JSON.stringify(payload)};
    const input = document.getElementById('import-file');
    const dt = new DataTransfer();
    dt.items.add(new File([JSON.stringify(payload)], 'progress.json', { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  await sleep(400)
  st = await state()
  ok(Object.keys(st.cards).length === 1 && st.cards['ggg-easy-005'].phase === 'review', 'import replaces progress with the backup card')
  ok(st.settings.newPerDay === 15, 'import restores settings from the backup')
  ok(st.currentId === 'ggg-easy-001' && st.modal === null, 'after import the queue restarts at the first unseen problem')
  ok(st.users.length === 1 && st.users[0].name === 'Player 1', 'a legacy v1 backup is migrated into a single user')
  // reset for clean screenshots
  await cdp.clickSelector('.topbar [data-action="open-settings"]')
  await sleep(150)
  await cdp.clickSelector('.settings-modal [data-action="reset"]')
  await sleep(300)

  // view switch: both options are always shown, the active one is the current state
  ok((await cdp.evaluate(`document.querySelectorAll('.view-switch:not(.lang-switch) .view-option').length`)) === 2, 'the view switch always shows both options (Local + Full board)')
  ok(await cdp.evaluate(`document.querySelector('.view-option[data-view="crop"]').classList.contains('is-active') && document.querySelector('.view-option[data-view="crop"]').getAttribute('aria-pressed') === 'true'`), 'Local is highlighted as the current state by default')
  ok(await cdp.evaluate(`!document.querySelector('.view-option[data-view="full"]').classList.contains('is-active') && document.querySelector('.view-option[data-view="full"]').getAttribute('aria-pressed') === 'false'`), 'Full board stays visible as the other option, not active')
  await cdp.clickSelector('[data-action="set-view"][data-view="full"]')
  await sleep(250)
  st = await state()
  ok(st.settings.view === 'full', 'clicking Full board switches the view')
  ok(await cdp.evaluate(`document.querySelector('.view-option[data-view="full"]').classList.contains('is-active') && document.querySelector('.view-option[data-view="crop"]').getAttribute('aria-pressed') === 'false'`), 'Full board becomes the highlighted current state; Local remains shown as the next option')
  await cdp.screenshot(`${SHOTS}/13-fullboard.png`)
  await cdp.clickSelector('[data-action="set-view"][data-view="crop"]')
  await sleep(200)
  ok(await cdp.evaluate(`document.querySelector('.view-option[data-view="crop"]').classList.contains('is-active')`), 'clicking Local returns to the cropped view')

  // ---- multi-user: add, switch, independent progress, rename, delete, performance
  st = await state()
  ok(st.users.length === 1 && st.activeUserName === 'Player 1', 'after import/reset: one default user')
  const uid1 = st.activeUserId
  ok((await cdp.evaluate(`document.querySelector('.user-chip .avatar').textContent`)) === 'P', 'user chip shows the user initial')
  await cdp.clickSelector('.user-chip')
  await sleep(200)
  st = await state()
  ok(st.modal === 'users', 'user chip opens the Users modal')
  ok((await cdp.evaluate(`document.querySelectorAll('.user-row').length`)) === 1, 'one user row is listed')
  await cdp.screenshot(`${SHOTS}/14-users-empty.png`)

  // empty-name validation
  await cdp.clickSelector('[data-action="add-user"]')
  await sleep(150)
  ok(await cdp.evaluate(`!!document.querySelector('.form-error')`), 'adding an empty name shows a validation error')
  ok((await state()).users.length === 1, 'empty add does not create a user')
  // add Alice
  await cdp.evaluate(`document.querySelector('[data-role="new-user-name"]').value = 'Alice'`)
  await cdp.clickSelector('[data-action="add-user"]')
  await sleep(300)
  st = await state()
  ok(st.users.length === 2 && st.activeUserName === 'Alice' && st.modal === null, 'adding a user switches to them and closes the modal')
  ok(Object.keys(st.cards).length === 0 && st.stats.unseen === 420, 'new user has empty, independent progress')
  ok((await cdp.evaluate(`document.querySelector('.footer-who').textContent`)).includes('Alice'), 'footer updates to the newly active user')
  const aliceId = st.activeUserId

  // duplicate name is rejected (case-insensitive)
  await cdp.clickSelector('.user-chip')
  await sleep(200)
  await cdp.evaluate(`document.querySelector('[data-role="new-user-name"]').value = 'alice'`)
  await cdp.clickSelector('[data-action="add-user"]')
  await sleep(150)
  ok((await cdp.evaluate(`(document.querySelector('.form-error')||{}).textContent||''`)).toLowerCase().includes('already'), 'duplicate names are rejected (case-insensitive)')
  ok((await state()).users.length === 2, 'rejected duplicate does not create a user')
  await cdp.key('Escape', 'Escape')
  await sleep(150)
  ok((await state()).modal === null, 'Escape closes the users modal')

  // Alice solves #1 clean → rate Good
  await solveCurrent()
  await clickAction('rate', '[data-rating="good"]')
  st = await state()
  ok(st.activeUserName === 'Alice' && st.cards['ggg-easy-001'].phase === 'review', 'Alice solved problem 1')
  ok(st.performance.attempts === 1 && st.performance.clean === 1 && st.performance.cleanRate === 1, 'Alice performance: one clean attempt')
  ok(st.history.length === 1 && st.history[0].problemId === 'ggg-easy-001' && st.history[0].clean === true, 'history record stored for Alice')
  ok(typeof st.history[0].elapsedMs === 'number' && st.history[0].elapsedMs >= 0, 'solve time recorded')
  ok(st.cards['ggg-easy-001'].attempts === 1 && st.cards['ggg-easy-001'].cleanCount === 1, 'per-problem performance counters updated')

  // Alice #2: one wrong branch → solve → rate Hard
  w = await wrong()
  await clickPoint(w)
  await followRefutation()
  await clickAction('retry')
  await solveCurrent()
  await clickAction('rate', '[data-rating="hard"]')
  st = await state()
  ok(st.history.length === 2 && st.history[1].mistakes === 1 && st.history[1].clean === false, 'second attempt records a mistake')
  ok(st.performance.attempts === 2 && st.performance.clean === 1 && st.performance.mistakes === 1, 'Alice performance aggregates: 2 attempts, 1 clean, 1 mistake')
  ok(st.performance.ratings.good === 1 && st.performance.ratings.hard === 1, 'ratings distribution tracked')
  ok(st.performance.avgMs > 0, 'average solve time computed')

  // performance modal
  await cdp.clickSelector('.progress-card [data-action="open-performance"]')
  await sleep(200)
  st = await state()
  ok(st.modal === 'performance', 'performance modal opens from the deck progress card')
  ok((await cdp.evaluate(`document.querySelectorAll('.perf-tile').length`)) === 9, 'performance modal shows 9 metric tiles')
  ok((await cdp.evaluate(`document.querySelectorAll('.attempt-row').length`)) === 2, 'two recent attempts are listed')
  await cdp.screenshot(`${SHOTS}/15-performance.png`)
  await cdp.key('Escape', 'Escape')
  await sleep(150)
  ok((await state()).modal === null, 'Escape closes the performance modal')

  // switch to Player 1 → independent (empty) progress
  await cdp.clickSelector('.user-chip')
  await sleep(200)
  await cdp.screenshot(`${SHOTS}/14-users.png`)
  await cdp.evaluate(`document.querySelector('.user-row[data-user-id="${uid1}"] [data-action="switch-user"]').click()`)
  await sleep(300)
  st = await state()
  ok(st.activeUserName === 'Player 1' && Object.keys(st.cards).length === 0 && st.performance.attempts === 0, 'switching users shows that user’s own (empty) progress')
  ok(st.users.find((u) => u.id === aliceId).name === 'Alice', 'the other user remains listed')

  // leaderboard: every local user, ranked across the whole bank
  ok(!!(await cdp.evaluate(`!!document.querySelector('.topbar [data-action="open-leaderboard"]')`)), 'the top bar has a Leaderboard button')
  await cdp.clickSelector('.topbar [data-action="open-leaderboard"]')
  await sleep(200)
  st = await state()
  ok(st.modal === 'leaderboard', 'Leaderboard opens from the top bar')
  ok(st.leaderboard.length === 2 && st.leaderboard[0].name === 'Alice' && st.leaderboard[0].rank === 1 && st.leaderboard[0].solved === 2 && st.leaderboard[0].attempts === 2 && st.leaderboard[0].cleanRate === 0.5, 'leaderboard ranks Alice first (2 solved, 2 attempts, 50% clean)')
  ok(st.leaderboard[1].name === 'Player 1' && st.leaderboard[1].rank === 2 && st.leaderboard[1].solved === 0 && st.leaderboard[1].cleanRate === null, 'leaderboard lists the empty current user second')
  ok((await cdp.evaluate(`Array.from(document.querySelectorAll('.leaderboard-row')).map((r) => r.dataset.rank + ':' + r.querySelector('.leaderboard-name').textContent).join('|')`)) === '1:Alice|2:Player 1', 'leaderboard rows are rendered in rank order')
  ok((await cdp.evaluate(`document.querySelector('.leaderboard-row[data-rank="1"] .leaderboard-solved').textContent.trim()`)) === '2', 'leaderboard shows the distinct solved count')
  ok(await cdp.evaluate(`document.querySelector('.leaderboard-row.is-you')?.dataset.userId === ${JSON.stringify(uid1)} && document.querySelector('.leaderboard-row.is-you .you-badge')?.textContent === 'Current'`), 'the active user is highlighted as current in the table')
  ok((await cdp.evaluate(`document.querySelector('.leaderboard-note').textContent`)).includes('distinct problems solved'), 'leaderboard explains its ranking rule')
  await cdp.screenshot(`${SHOTS}/15b-leaderboard.png`)
  await cdp.key('Escape', 'Escape')
  await sleep(150)
  ok((await state()).modal === null, 'Escape closes the leaderboard')

  // rename a non-active user: Alice → Alicia (inline edit)
  await cdp.clickSelector('.user-chip')
  await sleep(200)
  await cdp.evaluate(`document.querySelector('.user-row[data-user-id="${aliceId}"] [data-action="rename-user"]').click()`)
  await sleep(150)
  ok(!!(await cdp.evaluate(`document.querySelector('[data-role="rename-input"]')`)), 'rename opens an inline input')
  await cdp.evaluate(`document.querySelector('[data-role="rename-input"]').value = 'Alicia'`)
  await cdp.clickSelector('[data-action="save-rename"]')
  await sleep(250)
  st = await state()
  ok(st.users.some((u) => u.name === 'Alicia') && !st.users.some((u) => u.name === 'Alice') && st.modal === 'users', 'renaming a user updates the list')
  // duplicate rename (Player 1 → alicia) rejected
  await cdp.evaluate(`document.querySelector('.user-row[data-user-id="${uid1}"] [data-action="rename-user"]').click()`)
  await sleep(150)
  await cdp.evaluate(`document.querySelector('[data-role="rename-input"]').value = 'alicia'`)
  await cdp.clickSelector('[data-action="save-rename"]')
  await sleep(150)
  ok((await cdp.evaluate(`(document.querySelector('.form-error')||{}).textContent||''`)).toLowerCase().includes('already'), 'duplicate rename shows an error')
  st = await state()
  ok(st.users.find((u) => u.id === uid1).name === 'Player 1', 'duplicate rename leaves the name unchanged')
  // valid rename Player 1 → Bob
  await cdp.evaluate(`document.querySelector('[data-role="rename-input"]').value = 'Bob'`)
  await cdp.clickSelector('[data-action="save-rename"]')
  await sleep(250)
  st = await state()
  ok(st.activeUserName === 'Bob' && st.users.some((u) => u.name === 'Alicia'), 'rename commits the new name')

  // switch to Alicia: her progress & performance survived the rename
  await cdp.evaluate(`document.querySelector('.user-row[data-user-id="${aliceId}"] [data-action="switch-user"]').click()`)
  await sleep(300)
  st = await state()
  ok(st.activeUserName === 'Alicia' && Object.keys(st.cards).length === 2 && st.performance.attempts === 2 && st.performance.clean === 1, 'Alicia’s progress survives rename and switching')

  // reload with two users: the player chooser must come before the puzzle
  await cdp.reload()
  ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('.choose-user-row')`, 15000), 'reload with multiple users shows the player chooser before a puzzle')
  st = await state()
  ok(st.modal === 'choose-user' && st.users.length === 2, 'the player chooser is open and lists both users')
  await cdp.key('Escape', 'Escape')
  await sleep(120)
  ok((await state()).modal === 'choose-user', 'the player chooser cannot be dismissed without choosing a player')
  await cdp.evaluate(`document.querySelector('.choose-user-row[data-user-id="${uid1}"]').click()`)
  await sleep(300)
  st = await state()
  ok(st.modal === null && st.activeUserName === 'Bob' && !!st.currentId, 'choosing a different player starts the puzzle as that player')
  // reload again and choose Alicia so the rest of the checks keep their user
  await cdp.reload()
  ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('.choose-user-row')`, 15000), 'the chooser appears again after another reload')
  await cdp.evaluate(`document.querySelector('.choose-user-row[data-user-id="${aliceId}"]').click()`)
  await sleep(300)
  await cdp.evaluate(`window.confirm = () => true`)
  st = await state()
  ok(st.activeUserName === 'Alicia' && st.users.length === 2 && st.history.length === 2 && st.performance.clean === 1, 'choosing Alicia restores her progress after reload')

  // delete Bob (non-active) via users modal
  await cdp.clickSelector('.user-chip')
  await sleep(200)
  await cdp.evaluate(`document.querySelector('.user-row[data-user-id="${uid1}"] [data-action="delete-user"]').click()`)
  await sleep(250)
  st = await state()
  ok(st.users.length === 1 && st.users[0].name === 'Alicia' && st.modal === 'users' && st.activeUserName === 'Alicia', 'deleting a non-active user keeps the current user and the modal')
  // delete the active (last) user → fresh default user
  await cdp.evaluate(`document.querySelector('.user-row[data-user-id="${aliceId}"] [data-action="delete-user"]').click()`)
  await sleep(300)
  st = await state()
  ok(st.users.length === 1 && st.activeUserName === 'Player 1' && Object.keys(st.cards).length === 0 && st.modal === null, 'deleting the last user creates a fresh default user')
  ok(st.performance.attempts === 0, 'fresh user has no performance history')

  // ---- mobile viewport
  await cdp.setSize(390, 844, 2, true)
  await sleep(300)
  await cdp.screenshot(`${SHOTS}/11-mobile.png`)
  const overflow = await cdp.evaluate(`document.documentElement.scrollWidth - window.innerWidth`)
  ok(overflow <= 1, `mobile layout does not overflow horizontally (delta ${overflow}px)`)

  // ---- "4 corners, 8 variations": every orientation is playable via real clicks
  await cdp.setSize(1440, 1100, 1, false)
  await sleep(200)
  await cdp.clickSelector('.topbar [data-action="open-deck"]')
  await sleep(200)
  await cdp.clickSelector('.collection-row[data-set="ggg-easy"]')
  await sleep(200)
  await cdp.clickSelector('.deck-cell[data-id="ggg-easy-001"]')
  await sleep(200)
  st = await state()
  ok(st.currentId === 'ggg-easy-001' && st.form >= 0 && st.form < 8, 'a random form (0..7) is assigned to each presented problem')
  ok((await cdp.evaluate(`document.querySelector('.problem-card').textContent.replace(/\\s+/g, ' ')`)).includes(`${st.form + 1} / 8`), 'the info panel shows the active form')
  const seenForms = []
  for (let f = 0; f < 8; f += 1) {
    await cdp.evaluate(`window.__tsumego.forceForm(${f})`)
    await sleep(70)
    st = await state()
    ok(st.form === f && st.formNumber === f + 1 && st.currentId === 'ggg-easy-001', `form ${f + 1} is active`)
    ok((await cdp.evaluate(`document.querySelector('.problem-card').textContent.replace(/\\s+/g, ' ')`)).includes(`${f + 1} / 8`), `info panel shows Form ${f + 1} / 8`)
    seenForms.push(st.form)
    if (f === 1) await cdp.screenshot(`${SHOTS}/16-form2-rotated.png`)
    await solveCurrent()
    st = await state()
    ok(st.solved === true && st.mistakes === 0, `form ${f + 1} can be solved by clicking the transformed board`)
    if (f < 7) {
      await cdp.evaluate(`window.__tsumego.restartCurrent()`)
      await sleep(120)
    }
  }
  ok(new Set(seenForms).size === 8, 'all eight forms exercised on the same problem')
  // show answer must follow the orientation too (numbers, captures, coordinates)
  await cdp.evaluate(`window.__tsumego.restartCurrent()`)
  await sleep(120)
  await cdp.evaluate(`window.__tsumego.forceForm(4)`) // mirror left-right
  await sleep(70)
  await clickAction('show-solution')
  st = await state()
  ok(st.solved === true && st.form === 4, 'show answer works in a reflected orientation')
  ok((await cdp.evaluate(`document.querySelectorAll('.answer-number').length`)) === 3, 'answer numbers (surviving stones) are still drawn in a reflected orientation')
  ok((await cdp.evaluate(`document.querySelectorAll('.capture-badge').length`)) === 0, 'no capture badge where the line has no captures (reflected)')
  ok((await cdp.evaluate(`document.querySelectorAll('.answer-cap').length`)) === 0, 'no capture chip where the line has no captures (reflected)')
  await cdp.screenshot(`${SHOTS}/17-reflected-answer.png`)

  // ---- random next-problem mode: functional check of both pools
  await cdp.evaluate(`window.confirm = () => true`)
  await cdp.clickSelector('.topbar [data-action="open-settings"]')
  await sleep(150)
  await cdp.evaluate(`(() => { const el = document.querySelector('select[data-setting="pickMode"]'); el.value = 'random'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(150)
  await cdp.clickSelector('.settings-modal [data-action="reset"]')
  await sleep(350)
  st = await state()
  ok(st.modal === null && Object.keys(st.cards).length === 0 && !!st.currentId, 'after reset in random mode a fresh problem opens')
  ok(st.prefs.pickMode === 'random', 'random mode is active')
  const firstRandomId = st.currentId
  await solveCurrent()
  await clickAction('rate', '[data-rating="good"]')
  st = await state()
  ok(st.cards[firstRandomId] && st.cards[firstRandomId].phase === 'review', 'random mode: the solved problem is rated and scheduled as usual')
  ok(!!st.currentId && st.currentId !== firstRandomId && !st.cards[st.currentId], 'random mode: with no review pool, the next problem is another unseen problem (new-pool pick)')
  // inject an older, much-mistaken card, then force the 25% review branch via Math.random = 0.9
  await cdp.evaluate(`(() => {
    const st = JSON.parse(localStorage.getItem('tsumego.v2'))
    const p = st.progress[st.activeUserId]
    p.cards['ggg-easy-090'] = { phase: 'review', due: Date.now() + 86400000, interval: 3, ease: 2.5, reps: 3, lapses: 0, introducedOn: '2026-12-01', lastRating: 'good', lastReviewedAt: Date.now(), attempts: 3, cleanCount: 0, mistakesTotal: 5 }
    localStorage.setItem('tsumego.v2', JSON.stringify(st))
  })()`)
  const addScript = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: 'Math.random = () => 0.9;' })
  await cdp.reload()
  ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000), 'reload in random mode boots')
  st = await state()
  ok(st.prefs.pickMode === 'random', 'random mode setting survives reload')
  ok(st.currentId === 'ggg-easy-090', 'random mode (25% branch): the injected mistake-heavy card is chosen from the review pool')
  await cdp.screenshot(`${SHOTS}/18-random-mode.png`)
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: addScript.identifier })

  // ---- "Next problem" button: skip while solving / default Good after solving
  ok((await cdp.evaluate(`!!document.querySelector('.action-col [data-action="next-problem"]')`)), 'a "Next problem" button is available while solving')
  ok((await cdp.evaluate(`document.querySelectorAll('.action-col [data-action="next-problem"]').length`)) === 1, 'there is one Next button in the action column')
  await clickAction('next-problem')
  st = await state()
  ok(st.skipped.includes('ggg-easy-090'), 'Next while unsolved skips the current card for this round')
  ok(!!st.currentId && st.currentId !== 'ggg-easy-090', 'Next while unsolved opens another card')
  ok(st.cards['ggg-easy-090'].attempts === 3 && st.cards['ggg-easy-090'].mistakesTotal === 5, 'skipping does not change the card rating / attempts')
  const solvedForNext = st.currentId
  await solveCurrent()
  st = await state()
  ok(st.solved === true && !st.cards[solvedForNext], 'solving alone does not record a rating yet')
  ok((await cdp.evaluate(`!!document.querySelector('.rating-card [data-action="next-problem"]')`)), 'a "Next problem" button is shown in the rating panel after solving')
  ok((await cdp.evaluate(`document.querySelector('.rating-card .next-btn').textContent`)).includes('Good'), 'the rating-panel Next button explains it counts as Good when unrated')
  await clickAction('next-problem')
  st = await state()
  ok(st.cards[solvedForNext] && st.cards[solvedForNext].lastRating === 'good', 'Next after solving records the attempt as Good when no rating was chosen')
  ok(st.cards[solvedForNext].phase === 'review' && st.cards[solvedForNext].interval === 1, 'the default Good rating graduates a new card to a 1-day review')
  ok(!!st.currentId && st.currentId !== solvedForNext, 'Next after solving opens the following problem')

  const exc = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown')
  ok(exc.length === 0, `no uncaught page exceptions (${exc.length})`)

  // deployable build in dist/ (only if `npm run site` was run first)
  if (fs.existsSync('dist/index.html')) {
    await cdp.navigate(`${base}dist/`)
    ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000), 'dist/ static build boots on its own')
    ok(!!(await cdp.evaluate(`window.__tsumego.getState().activeUserId`)), 'dist/ build shares the origin storage and has an active user')
    ok((await cdp.evaluate(`window.TSUMEGO_DATA.problems.length`)) === 420, 'dist/ ships the 420-problem Go Game Guru set')
  }

  // ---- in-app SGF folder import: real dialog flow with synthetic files
  await cdp.clickSelector('.topbar [data-action="open-deck"]')
  await sleep(200)
  await cdp.clickSelector('[data-action="open-import"]')
  await sleep(200)
  ok(await cdp.evaluate(`!!document.querySelector('.import-modal')`), 'Library opens the Import collection dialog')
  ok(await cdp.evaluate(`document.querySelector('.import-modal [data-action="import-run"]').disabled`), 'Import is disabled before files are chosen')
  ok((await cdp.evaluate(`document.querySelector('.import-modal .body-text').textContent`)).includes('nothing is uploaded'), 'import dialog says files stay in the browser')
  const importFiles = [
    ['my-test-set/theme-one/0001.sgf', '(;SZ[19]AB[aa][bb]AW[cc][dd]C[黑先白死（初级）];B[ee];W[ff])'],
    ['my-test-set/theme-one/0002.sgf', '(;SZ[19]AB[aa][bb]AW[cc][dd]C[黑先劫（中级）];B[ee];W[ff])'],
    ['my-test-set/theme-two/0003.sgf', '(;SZ[19]AB[aa][bb]AW[cc][dd]C[白先活（高级）];W[ee];B[ff]C[Correct])'],
    ['my-test-set/bad/0004.sgf', '(;SZ[19]AB[aa]AW[bb]C[黑先];B[cc];W[aa]C[Correct])'],
  ]
  await cdp.evaluate(`(() => {
    const files = ${JSON.stringify(importFiles)};
    const dt = new DataTransfer();
    for (const [rel, text] of files) {
      const f = new File([text], rel.split('/').pop(), { type: 'application/x-go-sgf' });
      Object.defineProperty(f, 'webkitRelativePath', { value: rel });
      dt.items.add(f);
    }
    const inp = document.getElementById('import-folder');
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  ok(await cdp.waitFor(`!!document.querySelector('.import-preview')`, 15000), 'choosing a folder produces an import preview')
  await sleep(250)
  const importStats = () => cdp.evaluate(`Array.from(document.querySelectorAll('.import-preview-grid .import-stat-num')).map((el) => el.textContent.trim())`)
  ok(JSON.stringify(await importStats()) === JSON.stringify(['4', '1', '1', '1']), 'strict profile preview: 4 SGFs, 1 accepted, 1 White-to-play, 1 theme tag')
  ok((await cdp.evaluate(`document.querySelector('#import-title').value`)) === 'my-test-set', 'collection name defaults to the picked folder name')
  ok((await cdp.evaluate(`document.querySelector('#import-set-id').value`)) === 'my-test-set', 'a unique set id is suggested')
  await cdp.evaluate(`(() => { const el = document.querySelector('#import-profile'); el.value = 'answer-line'; el.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(450)
  ok(JSON.stringify(await importStats()) === JSON.stringify(['4', '3', '1', '2']), 'answer-line profile preview: 3 accepted (both colours), 1 illegal skipped, 2 theme tags')
  ok((await cdp.evaluate(`document.querySelector('.import-preview').textContent`)).includes('Answer-line conversions: 3'), 'preview reports the answer-line conversions')
  ok((await cdp.evaluate(`document.querySelector('.import-preview .form-error') ? true : false`)) === false, 'no error is shown for a partially accepted folder')
  await cdp.screenshot(`${SHOTS}/21-import-dialog.png`)
  await clickAction('import-run')
  await cdp.waitFor(`!!document.querySelector('.deck-modal .deck-single')`, 15000)
  await sleep(300)
  st = await state()
  ok(st.totalProblems === 423 && st.importedCollections.length === 1 && st.importedCollections[0].setId === 'my-test-set' && st.importedCollections[0].count === 3, 'import adds 3 problems to the live bank')
  ok(st.importedCollections[0].profile === 'answer-line' && st.importedCollections[0].tags === 10, 'imported collection remembers its profile and taxonomy size')
  ok(st.modal === 'deck' && (await cdp.evaluate(`document.querySelectorAll('.deck-single .deck-cell').length`)) === 3, 'after import the Library shows the new collection with 3 cells')
  ok((await cdp.evaluate(`document.querySelector('.deck-modal h2').textContent`)).includes('my-test-set'), 'the new collection is titled after the folder')
  const importedMeta = await cdp.evaluate(`window.__tsumego.getImportedCollection('my-test-set')`)
  ok(importedMeta.problems.map((p) => p.id).join(',') === 'my-test-set-001,my-test-set-002,my-test-set-003', 'imported ids are stable (setId-NNN)')
  ok(importedMeta.problems.map((p) => p.primaryTag).join(',') === 'my-test-set-theme-01,my-test-set-theme-01,my-test-set-theme-02', 'sub-folders become theme tags and primaryTag')
  ok(JSON.stringify(importedMeta.problems[0].tags) === JSON.stringify(['my-test-set-theme-01', 'side-black', 'goal-kill-white', 'level-beginner']), 'folder + side + goal + difficulty tags are attached')
  ok(JSON.stringify(importedMeta.problems[2].tags) === JSON.stringify(['my-test-set-theme-02', 'side-white', 'goal-live', 'level-advanced']), 'White-to-play problems keep their side tag')
  ok(importedMeta.taxonomy.tags.some((t) => t.id === 'my-test-set-theme-01' && t.labels.zh === 'theme-one'), 'folder tags have labels and a facet in the taxonomy')
  await cdp.screenshot(`${SHOTS}/22-imported-library.png`)
  ok((await cdp.evaluate(`(document.querySelector('.toast') || {}).textContent || ''`)).includes('Imported 3 problems'), 'a toast confirms the import')

  // persistence: IndexedDB survives a reload; the converted line is playable
  await cdp.reload()
  ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000), 'reload after import boots')
  st = await state()
  ok(st.totalProblems === 423 && st.importedCollections.length === 1 && st.importedCollections[0].setId === 'my-test-set', 'imported collection survives a reload (IndexedDB)')
  await cdp.clickSelector('.topbar [data-action="open-deck"]')
  await sleep(200)
  ok((await cdp.evaluate(`Array.from(document.querySelectorAll('.collection-row')).some((r) => r.textContent.includes('my-test-set'))`)), 'the Library lists the imported collection after reload')
  await cdp.clickSelector('.collection-row[data-set="my-test-set"]')
  await sleep(200)
  await cdp.clickSelector('.deck-cell[data-id="my-test-set-001"]')
  await sleep(250)
  st = await state()
  ok(st.currentId === 'my-test-set-001' && st.modal === null, 'clicking an imported cell starts that imported problem')
  ok(st.prefs.collection === 'my-test-set', 'selecting a problem from an imported collection makes it the training collection')
  await solveCurrent()
  st = await state()
  ok(st.solved === true, 'the answer-line converted imported puzzle can be solved')
  ok((await cdp.evaluate(`document.querySelector('.answer-cap') ? true : false`)) === false, 'no bogus capture info on the imported result')
  await clickAction('rate', '[data-rating="good"]')
  await sleep(250)
  st = await state()
  ok(st.prefs.collection === 'my-test-set' && !!st.currentId && st.currentId.startsWith('my-test-set-') && st.currentId !== 'my-test-set-001', 'after rating, the next problem stays in the imported collection')

  // ---- remove an imported collection
  await cdp.evaluate(`window.confirm = () => true`)
  await cdp.clickSelector('.topbar [data-action="open-deck"]')
  await sleep(200)
  ok(await cdp.evaluate(`Array.from(document.querySelectorAll('.collection-row-wrap')).some((r) => r.querySelector('.collection-row[data-set="my-test-set"]') && !!r.querySelector('.collection-remove'))`), 'the Library shows a Remove button for the imported collection')
  ok(await cdp.evaluate(`Array.from(document.querySelectorAll('.collection-row[data-set^="ggg-"]')).every((r) => !r.parentElement.querySelector('.collection-remove'))`), 'built-in collections have no Remove button')
  await cdp.clickSelector('.collection-row-wrap .collection-remove[data-set="my-test-set"]')
  await cdp.waitFor(`(() => { const s = window.__tsumego.getState(); return s.totalProblems === 420 && s.importedCollections.length === 0 })()`, 8000)
  st = await state()
  ok(st.totalProblems === 420 && st.importedCollections.length === 0, 'removing the imported collection deletes its 3 problems from the bank')
  ok(st.currentId === null && st.finished === true, 'the removed collection\'s active problem is cleared')
  ok(st.prefs.collection === 'all', 'removing the training collection falls back to All collections')
  ok(!(await cdp.evaluate(`document.querySelector('.collection-row[data-set="my-test-set"]')`)), 'the collection disappears from the Library list')
  ok(!!(await cdp.evaluate(`document.querySelector('.modal.deck-modal')`)), 'the Library stays open after removal')
  ok((await cdp.evaluate(`(document.querySelector('.toast') || {}).textContent || ''`)).includes('Removed'), 'a toast confirms the removal')
  await cdp.reload()
  ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000), 'reload after removal boots')
  st = await state()
  ok(st.totalProblems === 420 && st.importedCollections.length === 0, 'removal survives a reload (IndexedDB)')

  // ---- virtual collection from tags across folders
  await cdp.evaluate(`document.querySelector('.topbar [data-action="open-deck"]').click()`)
  ok(await cdp.waitFor(`!!document.querySelector('.deck-modal [data-action="open-virtual"]')`, 5000), 'the Library opens with the New virtual collection button')
  await cdp.evaluate(`document.querySelector('[data-action="open-virtual"]').click()`)
  await cdp.waitFor(`!!document.querySelector('.virtual-modal')`, 5000)
  ok((await state()).modal === 'virtual', 'the New virtual collection button opens the builder')
  await cdp.evaluate(`(() => { const el = document.querySelector('[data-role="virtual-name"]'); el.value = 'Easy black virtual'; el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await cdp.evaluate(`document.querySelector('[data-action="virtual-match"][data-match="all"]').click()`)
  await sleep(120)
  for (const tag of ['difficulty-easy', 'side-black']) {
    await cdp.evaluate(`document.querySelector('[data-action="virtual-toggle-tag"][data-tag="${tag}"]').click()`)
    await sleep(120)
  }
  ok((await cdp.evaluate(`document.querySelector('[data-virtual-preview]').textContent`)).includes('140'), 'the builder previews the number of problems matching all selected tags')
  await cdp.evaluate(`document.querySelector('[data-action="virtual-save"]').click()`)
  await cdp.waitFor(`!!document.querySelector('.deck-single') && document.querySelectorAll('.deck-single .deck-cell').length === 140`, 5000)
  st = await state()
  const virtualId = st.settings.virtualCollections[0]?.id
  ok(st.settings.virtualCollections.length === 1 && st.settings.virtualCollections[0].name === 'Easy black virtual' && Array.isArray(st.settings.virtualCollections[0].tags), 'saving stores the virtual collection definition')
  ok(st.settings.virtualCollections[0].tags.includes('difficulty-easy') && st.settings.virtualCollections[0].tags.includes('side-black') && st.settings.virtualCollections[0].match === 'all', 'the virtual collection keeps its tag criteria and match mode')
  ok((await cdp.evaluate(`document.querySelector('.deck-modal h2').textContent`)) === 'Easy black virtual' && (await cdp.evaluate(`document.querySelectorAll('.deck-single .deck-cell').length`)) === 140, 'the new virtual collection page shows its 140 matching problems')
  await cdp.evaluate(`document.querySelector('.deck-train-btn[data-set="${virtualId}"]').click()`)
  await sleep(350)
  st = await state()
  ok(st.modal === null && st.prefs.collection === virtualId && st.currentId.startsWith('ggg-easy-'), 'Train this set on a virtual collection scopes the queue to its matching problems')
  await cdp.evaluate(`window.confirm = () => true`)
  await cdp.evaluate(`document.querySelector('.topbar [data-action="open-deck"]').click()`)
  ok(await cdp.waitFor(`!!document.querySelector('.collection-row-wrap [data-action="delete-virtual"]')`, 5000), 'the Library lists the virtual collection with an edit/delete control')
  await cdp.evaluate(`document.querySelector('.collection-row-wrap [data-action="delete-virtual"][data-id="${virtualId}"]').click()`)
  await cdp.waitFor(`(() => window.__tsumego.getState().settings.virtualCollections.length === 0)()`, 5000)
  st = await state()
  ok(st.prefs.collection === 'all', 'deleting the active virtual collection falls back to All collections')
  ok(!(await cdp.evaluate(`document.querySelector('.collection-row[data-set="${virtualId}"]')`)), 'the deleted virtual collection disappears from the Library list')

  const excAfter = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown')
  ok(excAfter.length === 0, `no uncaught page exceptions after importing (${excAfter.length})`)

  if (exc.length) console.log(exc.map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text).join('\n'))

  console.log(`\nAll ${passed} checks passed. Screenshots in ${SHOTS}/`)
} finally {
  await cdp.close()
  server.close()
}
