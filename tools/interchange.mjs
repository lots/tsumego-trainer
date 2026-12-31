// Portable collection / progress interchange for Tsumego Trainer.
// Node-only library shared by export-collection, import-collection,
// export-progress, import-progress and tests.
//
// Formats (see docs/portable-bundles.md):
//   tsumego.collection  — a folder: collection.json + taxonomy.json + raw SGFs
//                          + licence files + checksums.sha256
//   tsumego.progress    — one JSON file: per-profile attempt log + summary +
//                          optional scheduling state for this app
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { analyseSgfForApp } from '../src/collection-core.js'
export { analyseSgfForApp }
import { APP_NAME, APP_VERSION } from '../src/version.js'
import {
  STORE_VERSION, USER_NAME_MAX, cleanUserName, addUser, emptyStats, emptyProgress,
  makeBackup, normalizeStore, parseBackup,
} from '../src/users.js'

export const COLLECTION_FORMAT = 'tsumego.collection'
export const PROGRESS_FORMAT = 'tsumego.progress'
export const FORMAT_VERSION = 1
export const SRS_KEY = 'tsumego-srs-v2'
const RATINGS = ['again', 'hard', 'good', 'easy']
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
const SET_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/
const SHA256_RE = /^[0-9a-f]{64}$/

// ------------------------------------------------------------------ small helpers
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d }
const clone = (v) => JSON.parse(JSON.stringify(v))
const sha256Hex = (data) => crypto.createHash('sha256').update(data).digest('hex')
const sha1Hex = (data) => crypto.createHash('sha1').update(data).digest('hex')
const iso = (ms) => (ms != null && Number.isFinite(Number(ms)) ? new Date(Number(ms)).toISOString() : null)
const ms = (value) => { if (value == null) return null; const t = Date.parse(value); return Number.isFinite(t) ? t : null }
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)

function safeRel(rel, label = 'path') {
  if (typeof rel !== 'string' || !rel) throw new Error(`${label}: missing relative path`)
  if (rel.includes('\0')) throw new Error(`${label}: invalid path`)
  const norm = rel.replace(/\\/g, '/')
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(norm)) throw new Error(`${label}: absolute paths are not allowed (${rel})`)
  const parts = norm.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..')) throw new Error(`${label}: unsafe path (${rel})`)
  return norm
}
const safeJoin = (base, rel, label) => path.join(base, ...safeRel(rel, label).split('/'))

export function sha256File(file) {
  return sha256Hex(fs.readFileSync(file))
}

// ------------------------------------------------------------------ app dataset
/** Read problems/manifest.json + every referenced SGF. */
export function readAppDataset(problemsDir) {
  const manifestPath = path.join(problemsDir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) throw new Error(`manifest not found: ${manifestPath}`)
  let manifest
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) } catch (e) { throw new Error(`cannot read manifest: ${e.message}`) }
  if (!manifest || !Array.isArray(manifest.problems) || !manifest.problems.length) throw new Error('manifest has no problems')
  const sgfById = new Map()
  for (const p of manifest.problems) {
    if (!p || typeof p.id !== 'string' || !ID_RE.test(p.id)) throw new Error(`invalid problem id in manifest: ${p && p.id}`)
    if (sgfById.has(p.id)) throw new Error(`duplicate problem id in manifest: ${p.id}`)
    const rel = safeRel(p.file, `problem ${p.id}`)
    const text = fs.readFileSync(safeJoin(problemsDir, rel, `problem ${p.id}`), 'utf8')
    sgfById.set(p.id, text)
  }
  return { manifest, sgfById }
}

function groupsFromManifest(manifest) {
  const metaById = new Map((manifest.meta && manifest.meta.collections || []).map((c) => [c.id, c]))
  const map = new Map()
  for (const p of manifest.problems) {
    const setId = p.set || 'default'
    if (!map.has(setId)) {
      const mc = metaById.get(setId) || {}
      const g = { id: setId, title: p.setTitle || mc.title || setId, count: 0 }
      if (typeof mc.difficulty === 'string') g.difficulty = mc.difficulty
      else if (typeof p.difficulty === 'string') g.difficulty = p.difficulty
      map.set(setId, g)
    }
    map.get(setId).count += 1
  }
  return [...map.values()]
}

export function validateTaxonomy(taxonomy) {
  if (!isObj(taxonomy) || !Array.isArray(taxonomy.tags)) throw new Error('taxonomy must be an object with a tags array')
  if (taxonomy.facets != null && !isObj(taxonomy.facets)) throw new Error('taxonomy.facets must be an object')
  const ids = new Set()
  for (const tag of taxonomy.tags) {
    if (!isObj(tag) || typeof tag.id !== 'string' || !tag.id.trim()) throw new Error('taxonomy tag without an id')
    if (ids.has(tag.id)) throw new Error(`duplicate taxonomy tag: ${tag.id}`)
    ids.add(tag.id)
  }
  return ids
}

function referencedMetaFiles(collection) {
  const rels = new Set()
  if (isObj(collection.license) && typeof collection.license.file === 'string') rels.add(safeRel(collection.license.file, 'license.file'))
  if (isObj(collection.credit)) {
    if (typeof collection.credit.licenseFile === 'string') rels.add(safeRel(collection.credit.licenseFile, 'credit.licenseFile'))
    if (typeof collection.credit.attributionFile === 'string') rels.add(safeRel(collection.credit.attributionFile, 'credit.attributionFile'))
  }
  return [...rels]
}

function writeChecksums(dir, rels) {
  const files = [...new Set(rels)].sort()
  const text = files.map((rel) => `${sha256Hex(fs.readFileSync(safeJoin(dir, rel)))}  ${rel}`).join('\n') + '\n'
  fs.writeFileSync(path.join(dir, 'checksums.sha256'), text, 'utf8')
}

// ------------------------------------------------------------------ export collection
/**
 * Build a portable collection folder from an app dataset (problems/ + manifest).
 * @param {{problemsDir:string,outDir:string,id?:string,name?:string,force?:boolean,now?:number}} o
 */
export function exportCollectionBundle({ problemsDir, outDir, id, name, force = false, now = Date.now() } = {}) {
  if (!problemsDir || !outDir) throw new Error('problemsDir and outDir are required')
  const problemsAbs = path.resolve(problemsDir)
  const outAbs = path.resolve(outDir)
  if (outAbs === problemsAbs || outAbs.startsWith(problemsAbs + path.sep)) throw new Error('output folder must not be inside the problems folder')
  const { manifest, sgfById } = readAppDataset(problemsAbs)

  const sourceName = manifest.meta?.source?.name || manifest.meta?.credit?.attribution || manifest.meta?.attribution || 'Tsumego collection'
  const bundleName = name || sourceName
  const bundleId = id || slugify(bundleName) || 'collection'
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(bundleId)) throw new Error(`invalid bundle id: ${bundleId}`)

  const groups = groupsFromManifest(manifest)
  const levels = []
  for (const g of groups) if (typeof g.difficulty === 'string' && !levels.includes(g.difficulty)) levels.push(g.difficulty)
  for (const p of manifest.problems) if (typeof p.difficulty === 'string' && !levels.includes(p.difficulty)) levels.push(p.difficulty)
  const scaleId = slugify(manifest.meta?.difficultyScaleId || sourceName) || bundleId
  const difficultyScales = levels.length ? { [scaleId]: { name: sourceName, levels } } : {}

  // taxonomy: problems/taxonomy.json if present, otherwise an empty v1 vocabulary
  let taxonomyText = null
  let tagIds = new Set()
  const taxPath = path.join(problemsAbs, 'taxonomy.json')
  if (fs.existsSync(taxPath)) {
    taxonomyText = fs.readFileSync(taxPath, 'utf8')
    let tax
    try { tax = JSON.parse(taxonomyText) } catch (e) { throw new Error(`invalid taxonomy.json: ${e.message}`) }
    tagIds = validateTaxonomy(tax)
  } else {
    const tax = { version: 1, facets: {}, tags: [] }
    taxonomyText = JSON.stringify(tax, null, 2) + '\n'
    tagIds = validateTaxonomy(tax)
  }

  const entries = []
  const sources = []
  for (const p of manifest.problems) {
    const sgfText = sgfById.get(p.id)
    const sha256 = sha256Hex(sgfText)
    const entry = {
      id: p.id,
      sgf: `problems/${p.id}.sgf`,
      sha256,
      collections: [p.set || 'default'],
      source: p.source ? clone(p.source) : null,
      prompt: typeof p.prompt === 'string' ? p.prompt : '',
    }
    if (typeof p.label === 'string') entry.label = p.label
    if (typeof p.difficulty === 'string' && levels.includes(p.difficulty)) {
      entry.difficulty = { scale: scaleId, raw: p.difficulty, rank: levels.indexOf(p.difficulty) + 1, basis: 'collection' }
    } else if (isObj(p.difficultyDetail)) {
      entry.difficulty = clone(p.difficultyDetail)
    }
    if (Array.isArray(p.tags) && p.tags.length) {
      entry.tags = p.tags.map(String)
      for (const tag of entry.tags) if (!tagIds.has(tag)) throw new Error(`problem ${p.id} uses tag "${tag}" which is not in taxonomy.json`)
    }
    if (typeof p.primaryTag === 'string') {
      if (!tagIds.has(p.primaryTag)) throw new Error(`problem ${p.id} has primaryTag "${p.primaryTag}" which is not in taxonomy.json`)
      if (entry.tags && !entry.tags.includes(p.primaryTag)) throw new Error(`problem ${p.id} primaryTag is not one of its tags`)
      entry.primaryTag = p.primaryTag
    }
    entries.push(entry)
    sources.push(sgfText)
  }

  const refFiles = referencedMetaFiles(manifest.meta || {})
  for (const rel of refFiles) {
    if (!fs.existsSync(safeJoin(problemsAbs, rel))) throw new Error(`referenced licence/attribution file is missing from problems/: ${rel}`)
  }
  let noticesText = null
  const noticesPath = path.join(path.dirname(problemsAbs), 'THIRD_PARTY_NOTICES.md')
  if (fs.existsSync(noticesPath)) noticesText = fs.readFileSync(noticesPath, 'utf8')

  const sorted = entries.slice().sort((a, b) => a.id.localeCompare(b.id))
  const bundleVersion = 'sha256:' + sha256Hex(sorted.map((e) => `${e.id}\t${e.sha256}`).join('\n'))

  const collection = {
    format: COLLECTION_FORMAT,
    formatVersion: FORMAT_VERSION,
    id: bundleId,
    name: bundleName,
    bundleVersion,
    exportedAt: new Date(now).toISOString(),
    generator: { app: APP_NAME, version: APP_VERSION, tool: 'tools/export-collection.mjs' },
    collections: groups,
    difficultyScales,
    taxonomy: 'taxonomy.json',
    source: manifest.meta?.source ?? null,
    license: manifest.meta?.license ?? null,
    credit: manifest.meta?.credit ?? null,
    attribution: manifest.meta?.attribution ?? '',
    modifications: manifest.meta?.modifications ?? '',
    note: manifest.meta?.note ?? '',
    problems: entries,
  }

  // Guard: never silently replace an existing non-empty output folder.
  if (fs.existsSync(outAbs) && fs.readdirSync(outAbs).length && !force) {
    throw new Error(`output folder is not empty: ${outAbs} — pass --force to replace it`)
  }
  fs.rmSync(outAbs, { recursive: true, force: true })
  fs.mkdirSync(path.join(outAbs, 'problems'), { recursive: true })

  for (let i = 0; i < entries.length; i += 1) {
    const dest = safeJoin(outAbs, entries[i].sgf, `problem ${entries[i].id}`)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, sources[i], 'utf8')
  }
  fs.writeFileSync(path.join(outAbs, 'taxonomy.json'), taxonomyText, 'utf8')
  for (const rel of refFiles) {
    const dest = safeJoin(outAbs, rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(safeJoin(problemsAbs, rel), dest)
  }
  if (noticesText != null) fs.writeFileSync(path.join(outAbs, 'THIRD_PARTY_NOTICES.md'), noticesText, 'utf8')
  fs.writeFileSync(path.join(outAbs, 'collection.json'), JSON.stringify(collection, null, 2) + '\n', 'utf8')

  const checksumRels = ['collection.json', 'taxonomy.json', ...entries.map((e) => e.sgf), ...refFiles]
  if (noticesText != null) checksumRels.push('THIRD_PARTY_NOTICES.md')
  writeChecksums(outAbs, checksumRels)

  return { collection, outDir: outAbs, count: entries.length, warnings: [] }
}

// ------------------------------------------------------------------ read / validate collection
/**
 * Read and validate a collection folder. Returns { collection, entries, taxonomy }.
 * `entries[i]` is the manifest entry plus sgfText and the resolved absolute sgfPath.
 */
export function readCollectionBundle(bundleDir, { verifyChecksums = true } = {}) {
  const dir = path.resolve(bundleDir)
  const manifestPath = path.join(dir, 'collection.json')
  if (!fs.existsSync(manifestPath)) throw new Error(`collection.json not found in ${dir}`)
  let collection
  try { collection = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) } catch (e) { throw new Error(`collection.json: ${e.message}`) }
  if (!isObj(collection) || collection.format !== COLLECTION_FORMAT) throw new Error('not a tsumego.collection bundle')
  if (collection.formatVersion !== FORMAT_VERSION) throw new Error(`unsupported collection formatVersion ${collection.formatVersion} (expected ${FORMAT_VERSION})`)
  if (typeof collection.id !== 'string' || !collection.id.trim()) throw new Error('collection.id is missing')
  if (!Array.isArray(collection.problems) || !collection.problems.length) throw new Error('collection.problems is empty')

  // taxonomy (optional if no tags are used)
  let taxonomy = null
  let taxonomyRel = null
  if (typeof collection.taxonomy === 'string' && collection.taxonomy) taxonomyRel = safeRel(collection.taxonomy, 'taxonomy')
  else if (fs.existsSync(path.join(dir, 'taxonomy.json'))) taxonomyRel = 'taxonomy.json'
  if (taxonomyRel) {
    const taxPath = safeJoin(dir, taxonomyRel, 'taxonomy')
    if (!fs.existsSync(taxPath)) throw new Error(`taxonomy file is missing: ${taxonomyRel}`)
    try { taxonomy = JSON.parse(fs.readFileSync(taxPath, 'utf8')) } catch (e) { throw new Error(`taxonomy.json: ${e.message}`) }
    validateTaxonomy(taxonomy)
  }
  const tagIds = taxonomy ? new Set(taxonomy.tags.map((t) => t.id)) : null

  // referenced licence/attribution files
  for (const rel of referencedMetaFiles(collection)) {
    if (!fs.existsSync(safeJoin(dir, rel))) throw new Error(`referenced licence/attribution file is missing: ${rel}`)
  }

  if (verifyChecksums && fs.existsSync(path.join(dir, 'checksums.sha256'))) {
    const text = fs.readFileSync(path.join(dir, 'checksums.sha256'), 'utf8')
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      const m = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line)
      if (!m) throw new Error(`checksums.sha256: malformed line: ${line.slice(0, 120)}`)
      const rel = safeRel(m[2].trim(), 'checksums.sha256')
      const file = safeJoin(dir, rel, 'checksums.sha256')
      if (!fs.existsSync(file)) throw new Error(`checksums.sha256 lists a missing file: ${rel}`)
      if (sha256Hex(fs.readFileSync(file)) !== m[1].toLowerCase()) throw new Error(`checksum mismatch: ${rel}`)
    }
  }

  const seen = new Set()
  const entries = []
  for (const raw of collection.problems) {
    if (!isObj(raw) || typeof raw.id !== 'string' || !ID_RE.test(raw.id)) throw new Error(`invalid problem id: ${raw && raw.id}`)
    if (seen.has(raw.id)) throw new Error(`duplicate problem id: ${raw.id}`)
    seen.add(raw.id)
    const sgfRel = safeRel(raw.sgf, `problem ${raw.id}.sgf`)
    const sgfPath = safeJoin(dir, sgfRel, `problem ${raw.id}.sgf`)
    if (!fs.existsSync(sgfPath)) throw new Error(`missing SGF file: ${sgfRel}`)
    const sgfBytes = fs.readFileSync(sgfPath)
    if (typeof raw.sha256 !== 'string' || !SHA256_RE.test(raw.sha256)) throw new Error(`problem ${raw.id}: sha256 is missing or malformed`)
    if (sha256Hex(sgfBytes) !== raw.sha256) throw new Error(`problem ${raw.id}: SGF sha256 does not match collection.json`)
    const sgfText = sgfBytes.toString('utf8')

    const collections = Array.isArray(raw.collections) && raw.collections.length
      ? raw.collections.map(String)
      : (typeof raw.set === 'string' && raw.set ? [raw.set] : [collection.id])
    if (collections.some((c) => !c)) throw new Error(`problem ${raw.id}: empty collection id`)
    const tags = raw.tags == null ? [] : raw.tags
    if (!Array.isArray(tags) || tags.some((t) => typeof t !== 'string')) throw new Error(`problem ${raw.id}: tags must be an array of strings`)
    if (tags.length && !tagIds) throw new Error(`problem ${raw.id}: tags are used but the bundle has no taxonomy`)
    for (const tag of tags) if (tagIds && !tagIds.has(tag)) throw new Error(`problem ${raw.id}: unknown tag "${tag}"`)
    if (raw.primaryTag != null) {
      if (typeof raw.primaryTag !== 'string' || !tags.includes(raw.primaryTag)) throw new Error(`problem ${raw.id}: primaryTag must be one of its tags`)
      if (tagIds && !tagIds.has(raw.primaryTag)) throw new Error(`problem ${raw.id}: unknown primaryTag "${raw.primaryTag}"`)
    }
    entries.push({ ...raw, collections, tags, sgfText, sgfPath, sgfRel })
  }
  return { collection, entries, taxonomy, taxonomyRel }
}

// ------------------------------------------------------------------ install collection into an app dataset
/**
 * Validate a bundle and install it as the active app dataset (problems/).
 * Replaces the target folder; refuses a non-empty target unless `replace: true`.
 * @param {{bundleDir:string, problemsDir:string, replace?:boolean, dryRun?:boolean, now?:number}} o
 */
export function installCollectionBundle({ bundleDir, problemsDir, replace = false, dryRun = false, now = Date.now() } = {}) {
  if (!bundleDir || !problemsDir) throw new Error('bundleDir and problemsDir are required')
  const bundle = readCollectionBundle(bundleDir)
  const { collection, entries, taxonomyRel } = bundle
  const target = path.resolve(problemsDir)
  if (!dryRun && fs.existsSync(target) && fs.readdirSync(target).length && !replace) {
    throw new Error(`target dataset is not empty: ${target} — pass --replace (or use --dry-run)`)
  }

  const collectionTitle = new Map((Array.isArray(collection.collections) ? collection.collections : [])
    .filter(isObj).map((g) => [g.id, { title: g.title, difficulty: g.difficulty }]))

  const setIdMap = new Map()
  const usedSetIds = new Set()
  const mapSetId = (orig) => {
    if (setIdMap.has(orig)) return setIdMap.get(orig)
    const raw = String(orig || collection.id || 'imported')
    let base = SET_RE.test(raw) ? raw : (slugify(raw) || 'imported')
    let candidate = base
    let n = 2
    while (usedSetIds.has(candidate)) candidate = `${base}-${n++}`
    usedSetIds.add(candidate)
    setIdMap.set(orig, candidate)
    return candidate
  }

  const groups = []
  const groupBySafeId = new Map()
  const problems = []
  const sgfById = {}
  const errors = []

  for (const entry of entries) {
    let analysed
    try { analysed = analyseSgfForApp(entry.sgfText) } catch (e) {
      errors.push(`${entry.id}: ${e.message}`)
      continue
    }
    const origSet = entry.collections[0] || collection.id
    const safeSet = mapSetId(origSet)
    let g = groupBySafeId.get(safeSet)
    if (!g) {
      const meta = collectionTitle.get(origSet)
      g = { id: safeSet, title: meta?.title || collection.name || safeSet, count: 0 }
      if (typeof meta?.difficulty === 'string') g.difficulty = meta.difficulty
      groupBySafeId.set(safeSet, g)
      groups.push(g)
    }
    g.count += 1
    const index = g.count
    const file = `${safeSet}/${String(index).padStart(3, '0')}.sgf`
    const sha1 = sha1Hex(entry.sgfText)
    const sha256 = sha256Hex(entry.sgfText)

    const p = {
      id: entry.id,
      index,
      file,
      set: safeSet,
      setTitle: g.title,
      label: typeof entry.label === 'string' ? entry.label : `#${index}`,
      difficulty: null,
      source: isObj(entry.source) ? clone(entry.source) : { file: entry.sgf, title: collection.name || collection.id },
      boardSize: analysed.stats.boardSize,
      toPlay: analysed.stats.toPlay,
      prompt: Object.prototype.hasOwnProperty.call(entry, 'prompt') ? String(entry.prompt) : analysed.stats.prompt,
      solutionKind: analysed.stats.solutionKind,
      mainLineLength: analysed.stats.mainLineLength,
      moveNodes: analysed.stats.moveNodes,
      branchNodes: analysed.stats.branchNodes,
      alternativeCorrectNodes: analysed.stats.alternativeCorrectNodes,
      hasSuccessMarkers: analysed.stats.hasSuccessMarkers,
      sha1,
      sha256,
    }
    if (typeof entry.difficulty === 'string') p.difficulty = entry.difficulty
    else if (isObj(entry.difficulty)) {
      p.difficulty = typeof entry.difficulty.raw === 'string' ? entry.difficulty.raw : null
      p.difficultyDetail = clone(entry.difficulty)
    }
    if (entry.tags.length) p.tags = [...entry.tags]
    if (entry.primaryTag) p.primaryTag = entry.primaryTag
    problems.push(p)
    sgfById[p.id] = entry.sgfText
  }

  if (errors.length) throw new Error(`bundle is not fully compatible with Tsumego Trainer:\n  ${errors.slice(0, 20).join('\n  ')}${errors.length > 20 ? `\n  … and ${errors.length - 20} more` : ''}`)

  // Build the app manifest. It keeps the bundle's provenance/licence metadata
  // so export can round-trip it and the in-app credits can display it.
  const meta = {
    generator: 'tools/import-collection.mjs',
    generatedAt: new Date(now).toISOString(),
    count: problems.length,
    collections: groups.map((g, i) => ({ id: g.id, title: g.title, count: g.count, index: i + 1, ...(typeof g.difficulty === 'string' ? { difficulty: g.difficulty } : {}) })),
    source: isObj(collection.source) ? clone(collection.source) : null,
    license: isObj(collection.license) ? clone(collection.license) : null,
    credit: isObj(collection.credit) ? clone(collection.credit) : null,
    attribution: collection.attribution || '',
    modifications: collection.modifications || '',
    note: collection.note || '',
    difficultyScales: isObj(collection.difficultyScales) ? clone(collection.difficultyScales) : {},
    bundle: {
      format: COLLECTION_FORMAT, formatVersion: FORMAT_VERSION,
      id: collection.id, bundleVersion: collection.bundleVersion || null, exportedAt: collection.exportedAt || null,
    },
    seed: { limit: problems.length, source: collection.id, sourceFiles: problems.length },
  }
  if (taxonomyRel) meta.taxonomy = 'taxonomy.json'

  if (dryRun) return { meta, problems, outDir: target, count: problems.length }

  // All validation passed — replace the target dataset. The caller opted in
  // via --replace (or the folder did not exist / was empty).
  fs.rmSync(target, { recursive: true, force: true })
  fs.mkdirSync(target, { recursive: true })
  for (const p of problems) {
    const dest = safeJoin(target, p.file, `problem ${p.id}`)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, sgfById[p.id], 'utf8')
  }
  if (taxonomyRel) fs.writeFileSync(path.join(target, 'taxonomy.json'), fs.readFileSync(safeJoin(bundleDir, taxonomyRel, 'taxonomy')), 'utf8')
  for (const rel of referencedMetaFiles(collection)) {
    const dest = safeJoin(target, rel, `licence/attribution ${rel}`)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(safeJoin(bundleDir, rel, `licence/attribution ${rel}`), dest)
  }
  if (fs.existsSync(path.join(bundleDir, 'THIRD_PARTY_NOTICES.md'))) {
    fs.copyFileSync(path.join(bundleDir, 'THIRD_PARTY_NOTICES.md'), path.join(target, 'THIRD_PARTY_NOTICES.md'))
  }
  fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify({ meta, problems }, null, 2) + '\n', 'utf8')
  fs.writeFileSync(path.join(target, 'problems-data.js'),
    '// Generated by tools/import-collection.mjs — do not edit by hand.\n' +
    'window.TSUMEGO_DATA = ' + JSON.stringify({ meta, problems, sgf: sgfById }) + ';\n', 'utf8')
  return { meta, problems, outDir: target, count: problems.length }
}

// ------------------------------------------------------------------ progress format
function validateProgressDoc(doc) {
  if (!isObj(doc)) throw new Error('progress file must be a JSON object')
  if (doc.format !== PROGRESS_FORMAT) throw new Error(`not a ${PROGRESS_FORMAT} file`)
  if (doc.formatVersion !== FORMAT_VERSION) throw new Error(`unsupported progress formatVersion ${doc.formatVersion} (expected ${FORMAT_VERSION})`)
  if (!Array.isArray(doc.profiles)) throw new Error('progress.profiles must be an array')
  return doc
}

function attemptFromHistory(h, problemHashes) {
  const a = {
    eventId: null, problemId: h.problemId,
    problemSha256: problemHashes ? (problemHashes[h.problemId] ?? null) : null,
    finishedAt: iso(h.ts), result: h.revealed ? 'revealed' : 'solved',
    rating: h.rating, clean: !!h.clean, revealed: !!h.revealed,
    mistakes: num(h.mistakes), hints: num(h.hints),
    elapsedMs: h.elapsedMs != null && Number.isFinite(Number(h.elapsedMs)) ? Number(h.elapsedMs) : null,
    wasNew: !!h.wasNew,
  }
  a.eventId = progressEventId(a)
  return a
}

export function progressEventId(a) {
  const payload = JSON.stringify([a.problemId, a.finishedAt, a.rating, !!a.clean, !!a.revealed, num(a.mistakes), num(a.hints), a.elapsedMs == null ? null : Number(a.elapsedMs), !!a.wasNew])
  return 'evt-' + sha256Hex(payload).slice(0, 24)
}

function portableSummary(st) {
  const s = isObj(st) ? st : {}
  const ratings = isObj(s.ratings) ? s.ratings : {}
  return {
    attempts: num(s.attempts), clean: num(s.clean), revealed: num(s.revealed),
    mistakes: num(s.mistakes), hints: num(s.hints), totalMs: num(s.totalMs), timed: num(s.timed),
    ratings: { again: num(ratings.again), hard: num(ratings.hard), good: num(ratings.good), easy: num(ratings.easy) },
    firstAt: iso(s.firstAt), lastAt: iso(s.lastAt),
  }
}

function statsFromSummary(summary) {
  if (!isObj(summary)) return null
  const r = isObj(summary.ratings) ? summary.ratings : {}
  return {
    attempts: num(summary.attempts), clean: num(summary.clean), revealed: num(summary.revealed),
    mistakes: num(summary.mistakes), hints: num(summary.hints), totalMs: num(summary.totalMs), timed: num(summary.timed),
    ratings: { again: num(r.again), hard: num(r.hard), good: num(r.good), easy: num(r.easy) },
    firstAt: ms(summary.firstAt), lastAt: ms(summary.lastAt),
  }
}

function statsFromAttempts(history) {
  const st = emptyStats()
  for (const h of history) {
    st.attempts += 1
    if (h.clean) st.clean += 1
    if (h.revealed) st.revealed += 1
    st.mistakes += num(h.mistakes)
    st.hints += num(h.hints)
    if (RATINGS.includes(h.rating)) st.ratings[h.rating] += 1
    if (h.elapsedMs != null && !h.revealed) { st.totalMs += num(h.elapsedMs); st.timed += 1 }
    if (st.firstAt == null || h.ts < st.firstAt) st.firstAt = h.ts
    if (st.lastAt == null || h.ts > st.lastAt) st.lastAt = h.ts
  }
  return st
}

function uniqueImportedName(store, wanted) {
  const base = cleanUserName(wanted) || 'Imported player'
  const names = new Set(store.users.map((u) => u.name.toLocaleLowerCase()))
  const make = (suffix) => {
    const chars = Array.from(base)
    return chars.slice(0, Math.max(0, USER_NAME_MAX - Array.from(suffix).length)).join('') + suffix
  }
  let candidate = base
  if (!names.has(candidate.toLocaleLowerCase())) return candidate
  for (let n = 1; n < 1000; n += 1) {
    candidate = make(n === 1 ? ' (imported)' : ` (imported ${n})`)
    if (!names.has(candidate.toLocaleLowerCase())) return candidate
  }
  throw new Error('cannot find a free profile name')
}

/**
 * Build a portable progress document from the app's full backup object
 * (the JSON produced by Settings → Export backup).
 */
export function portableProgressFromBackup(backup, { collectionRef = null, problemHashes = null, profileFilter = null, now = Date.now() } = {}) {
  const store = parseBackup(backup)
  if (!store) throw new Error('not a valid tsumego-trainer backup')
  let users = store.users
  if (Array.isArray(profileFilter) && profileFilter.length) {
    const wanted = new Set(profileFilter.map(String))
    users = users.filter((u) => wanted.has(u.id) || wanted.has(u.name))
    if (!users.length) throw new Error(`no profile matches: ${profileFilter.join(', ')}`)
  } else if (typeof profileFilter === 'string' && profileFilter) {
    users = users.filter((u) => u.id === profileFilter || u.name === profileFilter)
    if (!users.length) throw new Error(`no profile matches: ${profileFilter}`)
  }
  const profiles = []
  const warnings = []
  for (const u of users) {
    const p = store.progress[u.id] || emptyProgress()
    const attempts = (p.history || []).map((h) => {
      if (problemHashes && !Object.prototype.hasOwnProperty.call(problemHashes, h.problemId)) {
        warnings.push(`${u.name}: attempt for unknown problem ${h.problemId} (kept, sha256 null)`)
      }
      return attemptFromHistory(h, problemHashes)
    })
    const sched = { cards: clone(p.cards || {}), prefs: clone(p.prefs || { newPerDay: 10, pickMode: 'sequence' }) }
    profiles.push({
      profileId: u.id,
      name: u.name,
      attempts,
      summary: portableSummary(p.stats),
      daily: clone(p.daily || {}),
      scheduling: { [SRS_KEY]: sched },
    })
  }
  const doc = {
    format: PROGRESS_FORMAT,
    formatVersion: FORMAT_VERSION,
    exportedAt: new Date(now).toISOString(),
    creator: { app: APP_NAME, version: APP_VERSION },
    collection: collectionRef ? { id: collectionRef.id, bundleVersion: collectionRef.bundleVersion } : null,
    profiles,
  }
  return { doc, warnings }
}

/**
 * Add the profiles from a portable progress document to an app backup as
 * NEW local profiles (existing profiles are untouched). Returns a new backup
 * that can be imported with Settings → Import backup.
 */
export function mergePortableProgressIntoBackup(backup, progressDoc, { problemHashes = null, collectionRef = null, now = Date.now() } = {}) {
  validateProgressDoc(progressDoc)
  const store = parseBackup(backup)
  if (!store) throw new Error('not a valid tsumego-trainer backup')
  const report = {
    profilesAdded: 0, attemptsImported: 0, attemptsSkippedUnresolved: 0,
    attemptsSkippedHashMismatch: 0, attemptsSkippedDuplicate: 0,
    attemptsDroppedOverLimit: 0, cardsImported: 0, warnings: [],
  }
  if (progressDoc.collection && collectionRef) {
    const a = progressDoc.collection.id, b = collectionRef.id
    if (a && b && a !== b) report.warnings.push(`progress references collection ${a}, but the provided bundle is ${b}`)
  }

  for (const profile of progressDoc.profiles) {
    if (!isObj(profile)) continue
    const name = uniqueImportedName(store, profile.name || 'Imported player')
    const user = addUser(store, name, { now })
    const history = []
    const seen = new Set()
    for (const raw of Array.isArray(profile.attempts) ? profile.attempts : []) {
      if (!isObj(raw) || typeof raw.problemId !== 'string' || !raw.problemId) { report.attemptsSkippedUnresolved += 1; continue }
      const finished = ms(raw.finishedAt)
      if (finished == null) { report.warnings.push(`${name}: attempt ${raw.eventId || '?'} has an invalid finishedAt — skipped`); report.attemptsSkippedUnresolved += 1; continue }
      if (problemHashes) {
        if (!Object.prototype.hasOwnProperty.call(problemHashes, raw.problemId)) { report.attemptsSkippedUnresolved += 1; continue }
        if (raw.problemSha256 && raw.problemSha256 !== problemHashes[raw.problemId]) { report.attemptsSkippedHashMismatch += 1; continue }
      }
      const rating = RATINGS.includes(raw.rating) ? raw.rating : 'good'
      const h = {
        problemId: raw.problemId, ts: finished, rating,
        clean: !!raw.clean, revealed: !!raw.revealed,
        mistakes: num(raw.mistakes), hints: num(raw.hints),
        elapsedMs: raw.elapsedMs != null && Number.isFinite(Number(raw.elapsedMs)) ? Number(raw.elapsedMs) : null,
        wasNew: !!raw.wasNew,
      }
      const eventId = typeof raw.eventId === 'string' && raw.eventId ? raw.eventId : progressEventId({ ...h, finishedAt: iso(h.ts) })
      if (seen.has(eventId)) { report.attemptsSkippedDuplicate += 1; continue }
      seen.add(eventId)
      history.push(h)
    }
    history.sort((a, b) => a.ts - b.ts)
    if (history.length > 500) {
      report.attemptsDroppedOverLimit += history.length - 500
      history.splice(0, history.length - 500)
    }
    report.attemptsImported += history.length

    const fromSummary = statsFromSummary(profile.summary)
    const stats = fromSummary || statsFromAttempts(history)
    const cards = isObj(profile.scheduling) && isObj(profile.scheduling[SRS_KEY]) && isObj(profile.scheduling[SRS_KEY].cards)
      ? clone(profile.scheduling[SRS_KEY].cards) : {}
    report.cardsImported += Object.keys(cards).length
    const prefs = isObj(profile.scheduling) && isObj(profile.scheduling[SRS_KEY]) && isObj(profile.scheduling[SRS_KEY].prefs)
      ? clone(profile.scheduling[SRS_KEY].prefs) : { newPerDay: 10, pickMode: 'sequence' }
    const daily = isObj(profile.daily) ? clone(profile.daily) : {}
    store.progress[user.id] = normalizeStore({ ...store, progress: { ...store.progress, [user.id]: { cards, daily, history, stats, prefs } } }).progress[user.id]
    report.profilesAdded += 1
  }
  const normalized = normalizeStore(store)
  return { backup: makeBackup(normalized, now), report }
}

/** Build an index of problem hashes from a validated collection bundle. */
export function problemHashesFromBundle(bundle) {
  return Object.fromEntries(bundle.entries.map((e) => [e.id, e.sha256]))
}
