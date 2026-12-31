// Shared SGF-collection conversion core for the in-app importer AND the Node
// tools. No Node-only APIs here (no fs/path/crypto): bytes in, dataset out, so
// the same code runs in the browser bundle and under `node --test`.
//
// Two conversion profiles:
//   strict      — accept an SGF only if the app can already judge it (both
//                 colours in setup, a success marker on the main line, every
//                 branch legal). Black or White to play; branching or not.
//   answer-line — for answer-only books: keep only each file's first-child main
//                 line, mark its terminal node `Correct` (replacing any old
//                 terminal comment that could conflict), allow either side.
//                 Other variations are dropped.
import GoBoard from '@sabaki/go-board'
import sgf from '@sabaki/sgf'
import { buildPuzzle, nodeMove, nodeComment, classifyComment } from './puzzle-model.js'

export const IMPORT_PROFILES = ['strict', 'answer-line']
export const SET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/

// Universal facets shared by imported collections. `theme` tags are namespaced
// per imported set (`<setId>-theme-NN`) and come from the source sub-folders.
export const SIDE_TAGS = {
  B: ['side-black', 'Black to play', '黑先'],
  W: ['side-white', 'White to play', '白先'],
}
export const TASK_TAGS = {
  '白死': ['goal-kill-white', 'Kill White', '杀白'],
  '活': ['goal-live', 'Make life', '做活'],
  '劫': ['goal-ko', 'Ko', '劫'],
  '胜': ['goal-win', 'Win the fight', '取胜'],
  '黑死': ['goal-kill-black', 'Kill Black', '杀黑'],
  '万年劫': ['goal-eternal-ko', 'Eternal ko', '万年劫'],
  '双活': ['goal-seki', 'Seki', '双活'],
  '冲入白地': ['goal-invade', "Invade White's territory", '冲入白地'],
  '白半死': ['goal-white-half-dead', 'White half-dead', '白半死'],
  '白不死': ['goal-white-not-dead', 'White not dead', '白不死'],
}
export const LEVEL_TAGS = {
  '初级': ['level-beginner', 'Beginner', '初级'],
  '中级': ['level-intermediate', 'Intermediate', '中级'],
  '高级': ['level-advanced', 'Advanced', '高级'],
}
export const UNKNOWN_PROMPT = 'Unknown'
export const UNKNOWN_GOAL_TAG = 'goal-unknown'
export const UNKNOWN_VARIATION_TAG = 'variation-outcome-unknown'

const FACETS = {
  theme: { zh: '手筋类型（原书章节）', en: 'Theme (book chapter)' },
  side: { zh: '先手方', en: 'To play' },
  goal: { zh: '题目任务', en: 'Task' },
  difficulty: { zh: '难度', en: 'Difficulty' },
  annotation: { zh: '标注', en: 'Annotation' },
}

function tagDef(id, facet, en, zh, extra = {}) {
  return { id, facet, labels: { zh, en }, ...extra }
}

/** Decode SGF bytes: strict UTF-8 first, then the GB18030 superset of GBK. */
export function decodeSgfBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '')
    return { text, encoding: 'utf-8' }
  } catch (e) { /* not UTF-8 → try GBK */ }
  // Legacy SGFs declare their charset in the ASCII CA[...] root property. Honour
  // Big5 (used by MultiGo exports) before falling back to GBK/GB18030.
  const head = Array.from(bytes.subarray(0, Math.min(bytes.length, 2048))).map((b) => String.fromCharCode(b)).join('')
  const declared = ((head.match(/CA\s*\[([^\]]+)\]/i) || [])[1] || '').trim().toLowerCase()
  if (['big5', 'big5-hkscs', 'cp950'].includes(declared)) {
    try {
      const text = new TextDecoder('big5').decode(bytes).replace(/^\uFEFF/, '')
      return { text, encoding: 'big5' }
    } catch (e) { /* fall through to GB18030 */ }
  }
  const text = new TextDecoder('gb18030').decode(bytes).replace(/^\uFEFF/, '')
  return { text, encoding: 'gb18030' }
}

/** Replay every branch; returns a list of illegal move messages. */
export function replayIssues(puzzle) {
  const issues = []
  const start = GoBoard.fromDimensions(puzzle.size)
  for (const s of puzzle.setup) start.set([s.x, s.y], s.color === 'B' ? 1 : -1)
  const seen = new Set()
  ;(function walk(node, board, depth) {
    for (const child of node.children || []) {
      if (seen.has(child)) continue
      seen.add(child)
      const m = nodeMove(child)
      let nb = board
      if (m) {
        try {
          nb = board.makeMove(m.color === 'B' ? 1 : -1, [m.x, m.y], {
            preventOverwrite: true, preventSuicide: true, preventKo: false,
          })
        } catch (e) {
          issues.push(`move ${depth + 1}: ${m.color}[${m.x},${m.y}] ${e.message}`)
          continue
        }
      }
      walk(child, nb, depth + 1)
    }
  })(puzzle.root, start, 0)
  return issues
}

/**
 * Classify an SGF for the trainer. Both colours to play and both branching and
 * single-line trees are accepted now; a recognised success marker on the main
 * line is still required (the answer-line profile synthesises it).
 * @returns {{ok:true,puzzle:any,stats:any}|{ok:false,codes:string[],errors:string[],puzzle?:any}}
 */
export function classifySgfForApp(sgfText) {
  let puzzle
  try {
    puzzle = buildPuzzle({ id: '', sgfText })
  } catch (e) {
    return { ok: false, codes: ['parse'], errors: [e.message] }
  }
  const errors = []
  const codes = []
  if (!puzzle.hasSuccessMarkers) { errors.push('no success marker (Correct / Also correct / 恭喜答对 …)'); codes.push('noSuccess') }
  if (!puzzle.mainLine.some((n) => puzzle.meta.get(n)?.cls === 'success')) {
    errors.push('main line has no success marker'); codes.push('noSuccess')
  }
  if (!puzzle.setup.some((s) => s.color === 'B') || !puzzle.setup.some((s) => s.color === 'W')) {
    errors.push('needs both black and white setup stones'); codes.push('noSetup')
  }
  const illegal = replayIssues(puzzle)
  if (illegal.length) { errors.push(...illegal.slice(0, 3)); codes.push('illegal') }
  if (errors.length) return { ok: false, codes: [...new Set(codes)], errors, puzzle }
  return {
    ok: true,
    puzzle,
    stats: {
      boardSize: puzzle.size,
      toPlay: puzzle.toPlay,
      prompt: puzzle.prompt,
      solutionKind: puzzle.solutionKind,
      mainLineLength: puzzle.mainLine.filter((n) => nodeMove(n)).length,
      moveNodes: puzzle.moveNodes,
      branchNodes: puzzle.branchNodes,
      alternativeCorrectNodes: puzzle.alternativeNodes,
      hasSuccessMarkers: puzzle.hasSuccessMarkers,
    },
  }
}

/** Strict wrapper (used by the portable-bundle code); throws on rejection. */
export function analyseSgfForApp(sgfText) {
  const res = classifySgfForApp(sgfText)
  if (!res.ok) throw new Error(res.errors.join('; '))
  return { puzzle: res.puzzle, stats: res.stats }
}

/**
 * Answer-line conversion: keep the first-child chain only, drop all other
 * variations, and replace the terminal comment with `Correct`.
 */
export function convertToAnswerLineSgf(sgfText) {
  const trees = sgf.parse(sgfText)
  if (trees.length !== 1) throw new Error(`expected exactly one game tree, got ${trees.length}`)
  const root = trees[0]
  let node = root
  let moves = 0
  let guard = 0
  while (node.children && node.children.length) {
    const first = node.children[0]
    node.children = [first]
    node = first
    if (nodeMove(node)) moves += 1
    guard += 1
    if (guard > 50000) throw new Error('SGF main line is unreasonably long')
  }
  if (!moves) throw new Error('no moves on the main line')
  node.data = node.data || {}
  // Keep an existing terminal explanation/outcome (e.g. 万年劫, 变化) when it is
  // neutral; put the synthesized success marker first so classifyComment sees it
  // (English "Correct" is only recognised at the start of a comment).
  const oldText = nodeComment(node).trim()
  const oldCls = classifyComment(oldText)
  if (oldCls === 'success') node.data.C = [oldText]
  else if (oldCls === 'neutral' && oldText) node.data.C = [`Correct\n${oldText}`]
  else node.data.C = ['Correct']
  return '(' + sgf.stringify(root) + ')'
}

/**
 * The book prompts are short task labels such as `黑先白死（中级）`. Read the
 * root prompt first, then GN (some files put the prompt there). Returns null
 * when neither looks like a task label.
 */
export function parseTaskInfo(prompt, gn) {
  const norm = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim()
  for (const raw of [prompt, gn]) {
    const text = norm(raw)
    const m = text.match(/^(黑先|白先)\s*(.+?)(?:\s*（(初级|中级|高级)）)?$/)
    if (m && m[2] && m[2].trim()) return { side: m[1] === '黑先' ? 'B' : 'W', task: m[2].trim(), level: m[3] || null, text }
  }
  return null
}

export function mergeTaxonomies(taxonomies) {
  const facets = {}
  const tags = new Map()
  for (const tax of taxonomies || []) {
    if (!tax || typeof tax !== 'object') continue
    if (tax.facets && typeof tax.facets === 'object') Object.assign(facets, tax.facets)
    for (const t of tax.tags || []) if (t && t.id && !tags.has(t.id)) tags.set(t.id, t)
  }
  return { version: 1, facets, tags: [...tags.values()] }
}

/** Suggest an ASCII set id from a title; falls back to `imported`. */
export function suggestSetId(title, fallback = 'imported') {
  const s = String(title || '').toLowerCase().normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return SET_ID_RE.test(s) ? s : fallback
}

function compareRel(a, b) {
  const key = (s) => String(s).replace(/\d+/g, (m) => m.padStart(12, '0'))
  const ka = key(a); const kb = key(b)
  return ka < kb ? -1 : ka > kb ? 1 : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
}

function folderLabel(dir) {
  const leaf = String(dir).split('/').filter(Boolean).pop() || ''
  return leaf.replace(/^\d+[\s、.．_\-]*/, '').trim() || leaf
}

/**
 * Extra (non-main-line) leaves of an answer-only SGF, stored as `Unknown`
 * outcome placeholders until an editor lets the user confirm or reject them.
 * Each entry keeps the complete move sequence from the root, e.g.
 * `{ outcome: 'unknown', moves: ['B[ee]', 'W[gg]', 'B[ff]'] }`.
 */
export function collectUnresolvedVariations(puzzle) {
  const out = []
  const coord = (n) => String.fromCharCode(97 + n)
  ;(function walk(node, moves, onMain) {
    const children = node.children || []
    if (!children.length) {
      if (!onMain && moves.length) {
        const entry = { outcome: 'unknown', moves: moves.slice() }
        const comment = nodeComment(node).trim()
        if (comment) entry.comment = comment
        out.push(entry)
      }
      return
    }
    children.forEach((child, i) => {
      const m = nodeMove(child)
      const followMain = onMain && i === 0
      if (m) moves.push(`${m.color}[${coord(m.x)}${coord(m.y)}]`)
      walk(child, moves, followMain)
      if (m) moves.pop()
    })
  })(puzzle.root, [], true)
  return out
}

/**
 * Turn a folder of SGF files (already read into bytes) into an importable
 * user collection: problems + SGF text + taxonomy + tags, with per-file skip
 * reasons. Never throws for rejected files; throws only for invalid arguments.
 *
 * @param {{setId:string,setTitle?:string,profile?:string,files:Array<{rel:string,bytes:Uint8Array|ArrayBuffer}>,now?:number}} o
 * @returns {{collection:any,stats:any,skipped:Array<{file:string,code:string,message:string}>}}
 */
export function buildImportedCollection({ setId, setTitle, profile = 'strict', files = [], now = Date.now() } = {}) {
  if (!SET_ID_RE.test(String(setId || ''))) throw new Error('invalid set id (letters, digits and dashes only)')
  if (!IMPORT_PROFILES.includes(profile)) throw new Error('unknown import profile')
  const title = String(setTitle || '').trim() || setId
  const list = (Array.isArray(files) ? files : [])
    .filter((f) => f && /\.sgf$/i.test(String(f.rel || f.name || '')))
    .slice()
    .sort((a, b) => compareRel(a.rel || a.name, b.rel || b.name))

  const skipped = []
  const accepted = []
  const skip = (file, code, message) => skipped.push({ file, code, message: String(message || '').slice(0, 300) })
  const stats = {
    files: list.length, accepted: 0, whiteToPlay: 0, linear: 0, convertedAnswerLines: 0,
    encodings: { 'utf-8': 0, gb18030: 0, big5: 0 },
    skipped: { parse: 0, noSuccess: 0, noSetup: 0, illegal: 0, convert: 0, encoding: 0, other: 0 },
    themeTags: 0, unknownVariations: 0, unknownVariationFiles: 0, promptPlaceholders: 0,
  }

  for (const f of list) {
    const rel = String(f.rel || f.name || '').replace(/\\/g, '/')
    let decoded
    try { decoded = decodeSgfBytes(f.bytes) } catch (e) { skip(rel, 'encoding', e.message); continue }
    let text = decoded.text
    let unresolved = []
    if (profile === 'answer-line') {
      try {
        const originalPuzzle = buildPuzzle({ id: '', sgfText: decoded.text })
        unresolved = collectUnresolvedVariations(originalPuzzle)
        text = convertToAnswerLineSgf(text)
      } catch (e) { skip(rel, 'convert', e.message); continue }
    }
    const res = classifySgfForApp(text)
    if (!res.ok) { skip(rel, res.codes[0] || 'other', res.errors.join('; ')); continue }
    const puzzle = res.puzzle
    const rootData = (puzzle.root && puzzle.root.data) || {}
    const gn = Array.isArray(rootData.GN) ? rootData.GN.join(' ') : ''
    const ev = Array.isArray(rootData.EV) ? rootData.EV.join(' ') : ''
    const taskInfo = parseTaskInfo(puzzle.prompt, gn)
    let prompt = taskInfo ? taskInfo.text : (puzzle.prompt || '')
    let promptPlaceholder = false
    if (!taskInfo) {
      const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim()
      const cText = clean(puzzle.prompt); const gnText = clean(gn); const evText = clean(ev)
      if (cText) {
        prompt = /^(黑先|白先)$/.test(cText) && evText ? `${cText} · ${evText}` : cText
      } else if (/^(黑先|白先)(?:\s|$)/.test(gnText)) {
        prompt = evText ? `${gnText} · ${evText}` : gnText
      } else if (evText) {
        prompt = evText
      } else {
        prompt = UNKNOWN_PROMPT; promptPlaceholder = true
      }
    }
    const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
    accepted.push({ rel, text, stats: res.stats, puzzle, toPlay: res.stats.toPlay, taskInfo, prompt, promptPlaceholder, unresolved, dir, encoding: decoded.encoding })
    if (decoded.encoding !== 'utf-8') stats.encodings[decoded.encoding] = (stats.encodings[decoded.encoding] || 0) + 1
  }

  // Theme tags: one per source sub-folder (the folder path inside the picked folder).
  const dirs = [...new Set(accepted.map((a) => a.dir).filter(Boolean))].sort(compareRel)
  const themeTags = dirs.map((dir, i) => tagDef(
    `${setId}-theme-${String(i + 1).padStart(2, '0')}`, 'theme', folderLabel(dir), folderLabel(dir), { sourceFolder: dir },
  ))
  const themeByDir = new Map(dirs.map((dir, i) => [dir, themeTags[i].id]))
  const usedSide = new Set(); const usedGoal = new Set(); const usedLevel = new Set()
  let usedUnknownVariation = false

  const width = Math.max(3, String(list.length).length)
  const problems = []
  const sgfById = {}
  for (const a of accepted) {
    const index = problems.length + 1
    const id = `${setId}-${String(index).padStart(width, '0')}`
    const tags = []
    const primaryTag = a.dir ? themeByDir.get(a.dir) : null
    if (primaryTag) tags.push(primaryTag)
    const side = SIDE_TAGS[a.toPlay]
    if (side) { tags.push(side[0]); usedSide.add(side[0]) }
    let goalId = null
    if (a.taskInfo) {
      const goal = TASK_TAGS[a.taskInfo.task]
      if (goal) goalId = goal[0]
    } else if (a.promptPlaceholder) goalId = UNKNOWN_GOAL_TAG
    if (goalId) { tags.push(goalId); usedGoal.add(goalId) }
    if (a.taskInfo) {
      const level = a.taskInfo.level ? LEVEL_TAGS[a.taskInfo.level] : null
      if (level) { tags.push(level[0]); usedLevel.add(level[0]) }
    }
    if (a.unresolved && a.unresolved.length) { tags.push(UNKNOWN_VARIATION_TAG); usedUnknownVariation = true }
    const p = {
      id, index, file: `${setId}/${String(index).padStart(width, '0')}.sgf`,
      set: setId, setTitle: title, label: `#${index}`,
      source: { file: a.rel, number: (String(a.rel).split('/').pop().match(/(\d+)/) || [])[1] || null, title, folder: a.dir || null },
      boardSize: a.stats.boardSize,
      toPlay: a.toPlay,
      prompt: a.prompt,
      solutionKind: a.stats.solutionKind,
      mainLineLength: a.stats.mainLineLength,
      moveNodes: a.stats.moveNodes,
      branchNodes: a.stats.branchNodes,
      alternativeCorrectNodes: a.stats.alternativeCorrectNodes,
      hasSuccessMarkers: a.stats.hasSuccessMarkers,
      tags,
    }
    if (primaryTag) p.primaryTag = primaryTag
    if (a.promptPlaceholder) p.promptPlaceholder = true
    if (a.unresolved && a.unresolved.length) p.unresolvedVariations = a.unresolved
    problems.push(p)
    sgfById[id] = a.text
  }

  const tagIdDef = {
    ...Object.fromEntries(Object.values(SIDE_TAGS).map((v) => [v[0], v])),
    ...Object.fromEntries(Object.values(TASK_TAGS).map((v) => [v[0], v])),
    ...Object.fromEntries(Object.values(LEVEL_TAGS).map((v) => [v[0], v])),
    [UNKNOWN_GOAL_TAG]: [UNKNOWN_GOAL_TAG, 'Unknown', '未知'],
  }
  const tagDefFor = (id, facet) => {
    const row = tagIdDef[id]
    return tagDef(id, facet, row[1], row[2])
  }
  const tags = [
    ...themeTags,
    ...[...usedSide].map((id) => tagDefFor(id, 'side')),
    ...[...usedGoal].map((id) => tagDefFor(id, 'goal')),
    ...[...usedLevel].map((id) => tagDefFor(id, 'difficulty')),
    ...(usedUnknownVariation ? [tagDef(UNKNOWN_VARIATION_TAG, 'annotation', 'Variation outcome: Unknown', '变化结果：未知')] : []),
  ]
  const taxonomy = { version: 1, facets: { ...FACETS }, tags }

  stats.accepted = problems.length
  stats.whiteToPlay = accepted.filter((a) => a.toPlay === 'W').length
  stats.linear = accepted.filter((a) => a.stats.solutionKind === 'line').length
  stats.convertedAnswerLines = profile === 'answer-line' ? accepted.length : 0
  stats.themeTags = themeTags.length
  stats.unknownVariations = accepted.reduce((n, a) => n + ((a.unresolved && a.unresolved.length) || 0), 0)
  stats.unknownVariationFiles = accepted.filter((a) => a.unresolved && a.unresolved.length).length
  stats.promptPlaceholders = accepted.filter((a) => a.promptPlaceholder).length
  for (const s of skipped) stats.skipped[s.code] = (stats.skipped[s.code] || 0) + 1

  const collection = {
    format: 'tsumego.user-collection',
    version: 1,
    setId, setTitle: title, profile,
    importedAt: new Date(now).toISOString(),
    problems, sgf: sgfById, taxonomy,
  }
  return { collection, stats, skipped }
}
