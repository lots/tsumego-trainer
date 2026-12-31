// Local-only helper behind the in-app puzzle editor: validate an authored SGF
// and append it as a new problem to problems/ (manifest + problems-data.js).
// Used by tools/serve.mjs (`POST /__author/save`); never part of the static dist.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { analyseSgfForApp, readAppDataset } from './interchange.mjs'
import { EDITOR_SET_ID_RE } from '../src/editor-model.js'

const sha1 = (data) => crypto.createHash('sha1').update(data).digest('hex')
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')

/**
 * @param {{problemsDir:string, sgfText:string, setId:string, setTitle?:string, now?:number}} o
 * @returns {{id:string,index:number,set:string,setTitle:string,file:string,count:number}}
 */
export function saveAuthoredPuzzle({ problemsDir, sgfText, setId, setTitle = '', now = Date.now() } = {}) {
  if (!problemsDir || typeof problemsDir !== 'string') throw new Error('problemsDir is required')
  if (typeof sgfText !== 'string' || !sgfText.trim()) throw new Error('the SGF is empty')
  if (typeof setId !== 'string' || !EDITOR_SET_ID_RE.test(setId)) throw new Error('invalid set id: use letters, digits and dashes only')
  const title = String(setTitle ?? '').trim()
  const dir = path.resolve(problemsDir)
  fs.mkdirSync(dir, { recursive: true })

  // Same validation the importer uses: FF[4] SGF must be playable/judgeable by this app.
  const analysed = analyseSgfForApp(sgfText)
  const storedText = sgfText.endsWith('\n') ? sgfText : sgfText + '\n'

  let manifest
  let sgfById
  const manifestPath = path.join(dir, 'manifest.json')
  if (fs.existsSync(manifestPath)) {
    const ds = readAppDataset(dir)
    manifest = ds.manifest
    sgfById = ds.sgfById
  } else {
    manifest = {
      meta: {
        generator: 'puzzle-editor',
        generatedAt: new Date(now).toISOString(),
        count: 0,
        collections: [],
        seed: { limit: 0, source: 'Puzzle editor', sourceFiles: 0 },
      },
      problems: [],
    }
    sgfById = new Map()
  }
  if (!manifest.meta || typeof manifest.meta !== 'object') manifest.meta = {}
  const meta = manifest.meta

  // Keep meta.collections in sync, deriving it from existing problems for old datasets.
  if (!Array.isArray(meta.collections)) {
    meta.collections = []
    for (const p of manifest.problems) {
      if (!meta.collections.some((g) => g.id === p.set)) {
        meta.collections.push({ id: p.set, title: p.setTitle || p.set, count: 0, index: meta.collections.length + 1 })
      }
    }
    for (const g of meta.collections) g.count = manifest.problems.filter((p) => p.set === g.id).length
  }
  let group = meta.collections.find((g) => g && g.id === setId)
  if (!group) {
    if (!title) throw new Error('set title is required for a new set')
    group = { id: setId, title, count: 0, index: meta.collections.length + 1 }
    meta.collections.push(group)
  } else if (!group.title) group.title = title || setId

  const usedIds = new Set(manifest.problems.map((p) => p.id))
  const usedFiles = new Set(manifest.problems.map((p) => p.file))
  let maxIndex = 0
  for (const p of manifest.problems) if (p.set === setId) maxIndex = Math.max(maxIndex, Number(p.index) || 0)
  let index = maxIndex + 1
  let id, file
  for (;;) {
    id = `${setId}-${String(index).padStart(3, '0')}`
    file = `${setId}/${String(index).padStart(3, '0')}.sgf`
    if (!usedIds.has(id) && !usedFiles.has(file) && !fs.existsSync(path.join(dir, file))) break
    index += 1
  }

  const s = analysed.stats
  const entry = {
    id,
    index,
    file,
    set: setId,
    setTitle: group.title,
    label: `#${index}`,
    source: { title: 'Puzzle editor' },
    boardSize: s.boardSize,
    toPlay: s.toPlay,
    prompt: s.prompt,
    solutionKind: s.solutionKind,
    mainLineLength: s.mainLineLength,
    moveNodes: s.moveNodes,
    branchNodes: s.branchNodes,
    alternativeCorrectNodes: s.alternativeCorrectNodes,
    hasSuccessMarkers: s.hasSuccessMarkers,
    sha1: sha1(storedText),
    sha256: sha256(storedText),
  }

  // Write everything only after all validation succeeded.
  const dest = path.join(dir, ...file.split('/'))
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, storedText, 'utf8')
  manifest.problems.push(entry)
  sgfById.set(id, storedText)
  group.count = manifest.problems.filter((p) => p.set === setId).length
  meta.count = manifest.problems.length
  meta.updatedAt = new Date(now).toISOString()
  if (!meta.generator) meta.generator = 'puzzle-editor'
  if (!meta.seed) meta.seed = { limit: 0, source: 'Puzzle editor', sourceFiles: 0 }

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  fs.writeFileSync(path.join(dir, 'problems-data.js'),
    '// Updated by the puzzle editor — do not edit by hand.\n' +
    'window.TSUMEGO_DATA = ' + JSON.stringify({ meta, problems: manifest.problems, sgf: Object.fromEntries(sgfById) }) + ';\n',
    'utf8')

  return { id, index, set: setId, setTitle: group.title, file, count: manifest.problems.length }
}
