#!/usr/bin/env node
// Import Go Game Guru's Weekly Go Problems into problems/ as three collections:
// ggg-easy, ggg-intermediate and ggg-hard (140 SGFs each, 420 in total).
//
//   node tools/import-ggg.mjs --source <go-problems repo or weekly-go-problems dir>
//
// Source: https://github.com/gogameguru/go-problems
// License: CC BY-NC-SA 4.0 (see the LICENSE in the source repo; a copy is
// written to problems/license/). The app's own code stays MIT-licensed.
//
// The importer is deliberately strict: only the full, canonical 420-problem
// set is accepted, every tree is replayed with @sabaki/go-board, and the
// existing tom-chuji source files are left untouched (they are just no longer
// referenced by problems/manifest.json).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import GoBoard from '@sabaki/go-board'
import {
  buildPuzzle, nodeMove, firstCorrectChild,
} from '../src/puzzle-model.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const SOURCE_ARG = process.argv[process.argv.indexOf('--source') + 1]
if (!process.argv.includes('--source') || !SOURCE_ARG) {
  console.error('Usage: node tools/import-ggg.mjs --source <go-problems repo or weekly-go-problems dir>')
  process.exit(1)
}
const SOURCE_INPUT = path.resolve(SOURCE_ARG)

const COLLECTIONS = [
  { difficulty: 'easy', title: 'Go Game Guru · Easy' },
  { difficulty: 'intermediate', title: 'Go Game Guru · Intermediate' },
  { difficulty: 'hard', title: 'Go Game Guru · Hard' },
]
const EXPECTED_PER_SET = 140

// Accept either the repository root or its weekly-go-problems/ folder.
const weekly = fs.existsSync(path.join(SOURCE_INPUT, 'weekly-go-problems'))
  ? path.join(SOURCE_INPUT, 'weekly-go-problems')
  : SOURCE_INPUT
const licenceCandidates = [
  path.join(SOURCE_INPUT, 'LICENSE'),
  path.join(path.dirname(weekly), 'LICENSE'),
  path.join(weekly, 'LICENSE'),
]
const licenceFile = licenceCandidates.find((p) => fs.existsSync(p))
if (!fs.existsSync(weekly)) {
  console.error(`Source folder not found: ${weekly}`)
  process.exit(1)
}
if (!licenceFile) {
  console.error('LICENSE not found beside the weekly-go-problems folder — is this the Go Game Guru go-problems repo?')
  process.exit(1)
}

function listSgf(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.sgf'))
    .map((e) => e.name)
}

/** Replay every branch; list any illegal move (the same rules the app uses). */
function checkLegality(puzzle) {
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
          issues.push(`depth ${depth + 1}: ${m.color}[${m.x},${m.y}] ${e.message}`)
          continue
        }
      }
      walk(child, nb, depth + 1)
    }
  })(puzzle.root, start, 0)
  return issues
}

/** Root comments are "Black to play. <question> https://gogameguru.com/". The
 * board already says whose turn it is, and the URL is noise in the task row —
 * keep only the problem-specific question (may be empty). */
function cleanPrompt(rootComment) {
  return String(rootComment || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/^\s*black\s+to\s+play\.?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Read the checked-out commit without spawning git (works inside sandboxes). */
function gitRevision(dir) {
  let d = dir
  for (let depth = 0; depth < 5; depth += 1) {
    const git = path.join(d, '.git')
    if (fs.existsSync(git)) {
      const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim()
      if (/^[0-9a-f]{40,}$/i.test(head)) return head
      if (head.startsWith('ref:')) {
        const ref = head.slice(4).trim()
        const loose = path.join(git, ref)
        if (fs.existsSync(loose)) return fs.readFileSync(loose, 'utf8').trim()
        const packed = path.join(git, 'packed-refs')
        if (fs.existsSync(packed)) {
          const line = fs.readFileSync(packed, 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`))
          if (line) return line.split(' ')[0]
        }
      }
      break
    }
    const parent = path.dirname(d)
    if (parent === d) break
    d = parent
  }
  return null
}

const generatedAt = new Date().toISOString()
const outRoot = path.join(ROOT, 'problems')
fs.mkdirSync(outRoot, { recursive: true })

const problems = []
const sgfById = {}
const setsMeta = []

for (const { difficulty, title } of COLLECTIONS) {
  const setDirInput = path.join(weekly, difficulty)
  if (!fs.existsSync(setDirInput)) {
    console.error(`Missing source folder: ${setDirInput}`)
    process.exit(1)
  }
  const files = listSgf(setDirInput).sort((a, b) => Number(/(\d+)(?=\.sgf$)/i.exec(a)?.[1] || 0) - Number(/(\d+)(?=\.sgf$)/i.exec(b)?.[1] || 0))
  if (files.length !== EXPECTED_PER_SET) {
    console.error(`${difficulty}: expected ${EXPECTED_PER_SET} SGFs, found ${files.length}`)
    process.exit(1)
  }

  const setIndex = setsMeta.length + 1
  const setId = `ggg-${difficulty}`
  const outDir = path.join(outRoot, setId)
  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir, { recursive: true })

  for (let i = 0; i < files.length; i += 1) {
    const fileName = files[i]
    const sourceNumber = Number(/(\d+)(?=\.sgf$)/i.exec(fileName)?.[1] || 0)
    if (!sourceNumber) { console.error(`Cannot read problem number from ${fileName}`); process.exit(1) }
    const sgfText = fs.readFileSync(path.join(setDirInput, fileName), 'utf8').replace(/^\uFEFF/, '')
    let puzzle
    try {
      puzzle = buildPuzzle({ id: fileName, sgfText })
    } catch (e) {
      console.error(`${difficulty}/${fileName}: parse failed: ${e.message}`)
      process.exit(1)
    }
    const label = `${difficulty}/${fileName}`
    if (puzzle.toPlay !== 'B') { console.error(`${label}: expected black to play`); process.exit(1) }
    if (!puzzle.hasSuccessMarkers) { console.error(`${label}: no success markers`); process.exit(1) }
    if (puzzle.solutionKind !== 'tree' || puzzle.branchNodes < 1) { console.error(`${label}: not a branching tree`); process.exit(1) }
    if (!firstCorrectChild(puzzle, puzzle.root)) { console.error(`${label}: no correct first move`); process.exit(1) }
    const issues = checkLegality(puzzle)
    if (issues.length) {
      console.error(`${label}: illegal move(s): ${issues.slice(0, 3).join(' | ')}`)
      process.exit(1)
    }
    if (!puzzle.setup.some((s) => s.color === 'B') || !puzzle.setup.some((s) => s.color === 'W')) {
      console.error(`${label}: needs both black and white setup stones`)
      process.exit(1)
    }

    // Output names are the original problem numbers (01..140 → 001..140).
    const number = String(sourceNumber).padStart(3, '0')
    const id = `${setId}-${number}`
    const outName = `${number}.sgf`
    const outPath = path.join(outDir, outName)
    fs.writeFileSync(outPath, sgfText.endsWith('\n') ? sgfText : sgfText + '\n', 'utf8')
    sgfById[id] = sgfText

    problems.push({
      id,
      index: i + 1,
      file: `${setId}/${outName}`,
      set: setId,
      setTitle: title,
      label: `#${sourceNumber}`,
      difficulty,
      source: {
        file: `${difficulty}/${fileName}`,
        number: String(sourceNumber).padStart(2, '0'),
        title: 'Go Game Guru Weekly Go Problems',
        url: 'https://gogameguru.com/',
      },
      boardSize: puzzle.size,
      toPlay: puzzle.toPlay,
      prompt: cleanPrompt(puzzle.prompt),
      solutionKind: puzzle.solutionKind,
      mainLineLength: puzzle.mainLine.filter((n) => nodeMove(n)).length,
      moveNodes: puzzle.moveNodes,
      branchNodes: puzzle.branchNodes,
      alternativeCorrectNodes: puzzle.alternativeNodes,
      hasSuccessMarkers: puzzle.hasSuccessMarkers,
      sha1: crypto.createHash('sha1').update(sgfText).digest('hex'),
    })
  }
  setsMeta.push({ id: setId, title, difficulty, count: files.length, index: setIndex })
  console.log(`imported ${files.length} problems -> problems/${setId}/`)
}

// Keep the source LICENSE with the generated data (and make build-site able
// to ship it alongside the SGFs, as CC BY-NC-SA requires).
const licenceDir = path.join(outRoot, 'license')
fs.mkdirSync(licenceDir, { recursive: true })
fs.copyFileSync(licenceFile, path.join(licenceDir, 'CC-BY-NC-SA-4.0.txt'))

const meta = {
  generator: 'tools/import-ggg.mjs',
  generatedAt,
  count: problems.length,
  collections: setsMeta,
  source: {
    name: 'Go Game Guru Weekly Go Problems',
    authors: 'An Younggil (8 dan) and David Ormerod',
    url: 'https://gogameguru.com/',
    repository: 'https://github.com/gogameguru/go-problems',
    revision: gitRevision(SOURCE_INPUT),
    sourceFiles: problems.length,
  },
  license: {
    id: 'CC-BY-NC-SA-4.0',
    name: 'Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International',
    url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    file: 'license/CC-BY-NC-SA-4.0.txt',
  },
  attribution: 'Go Game Guru Weekly Go Problems by An Younggil (8 dan) and David Ormerod.',
  modifications: 'Split into easy/intermediate/hard collections, renumbered as ggg-<difficulty>-NNN, and trimmed prompts. SGF answer trees are unchanged.',
  credit: {
    attribution: 'Go Game Guru Weekly Go Problems by An Younggil (8 dan) and David Ormerod',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    sourceUrl: 'https://github.com/gogameguru/go-problems',
    licenseFile: 'license/CC-BY-NC-SA-4.0.txt',
    attributionFile: 'ATTRIBUTION.md',
  },
  seed: { limit: problems.length, source: 'weekly-go-problems', sourceFiles: problems.length },
  note: 'Puzzle content is CC BY-NC-SA 4.0 — non-commercial use only; share alike. App code is MIT. See THIRD_PARTY_NOTICES.md and problems/license/.',
}
const manifest = { meta, problems }
fs.writeFileSync(path.join(outRoot, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
fs.writeFileSync(path.join(outRoot, 'problems-data.js'),
  '// Generated by tools/import-ggg.mjs — do not edit by hand.\n' +
  'window.TSUMEGO_DATA = ' + JSON.stringify({ meta, problems, sgf: sgfById }) + ';\n', 'utf8')

// Human-readable attribution kept next to the generated data.
const attribution = [
  '# Go Game Guru Weekly Go Problems — attribution',
  '',
  'Source: [Go Game Guru Weekly Go Problems](https://github.com/gogameguru/go-problems)',
  'by An Younggil (8 dan) and David Ormerod / Go Game Guru — <https://gogameguru.com/>.',
  `Source revision: ${meta.source.revision || '(unknown)'}`,
  '',
  'License: [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-nc-sa/4.0/).',
  'Full license text: `license/CC-BY-NC-SA-4.0.txt` (copied verbatim from the source repository).',
  '',
  'Changes made for this app: the 420 problems are split into three collections',
  '(easy, intermediate, hard), renumbered `ggg-<difficulty>-NNN`, and their prompt',
  'comments have URLs and the repeated "Black to play." prefix removed. The SGF',
  'answer trees themselves are unchanged.',
  '',
  'The app code is MIT-licensed; this problem data remains CC BY-NC-SA 4.0 and may',
  'not be used commercially. Adaptations of the problem data must stay under the same license.',
  '',
].join('\n')
fs.writeFileSync(path.join(outRoot, 'ATTRIBUTION.md'), attribution, 'utf8')

console.log(`\nmanifest: ${problems.length} problems in ${setsMeta.length} collections`)
console.log(`sets: ${setsMeta.map((s) => `${s.id} (${s.count})`).join(', ')}`)
console.log(`license: problems/license/CC-BY-NC-SA-4.0.txt`)
