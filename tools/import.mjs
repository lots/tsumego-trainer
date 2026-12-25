#!/usr/bin/env node
// Import a compatible SGF collection into problems/ (which is gitignored and NOT
// part of the public repo — bring your own, legally redistributable collection).
// The source library is read-only; outputs live in problems/ only.
//
//   node tools/import.mjs --source <dir> [--limit 100]
//                         [--set-id local] [--set-title "My problems"]
//
// A puzzle is kept when it is black to play, has a branching answer tree, its
// main line ends in an explicit success comment, and every branch is legal.
//
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import GoBoard from '@sabaki/go-board'
import {
  buildPuzzle, nodeMove, firstCorrectChild, mainLineTerminalComment,
} from '../src/puzzle-model.js'

const ROOT = path.resolve(import.meta.dirname, '..')

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const USAGE = 'Usage: node tools/import.mjs --source <SGF folder> [--limit 100] [--set-id local] [--set-title "My problems"]'
const SOURCE_ARG = arg('source', '')
if (!SOURCE_ARG) {
  console.error('Missing --source <dir>.\n' + USAGE)
  process.exit(1)
}
const SOURCE = path.resolve(SOURCE_ARG)
const LIMIT = parseInt(arg('limit', '100'), 10)
const SET_ID = arg('set-id', 'local')
const SET_TITLE = arg('set-title', 'My problems')
if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(SET_ID)) {
  console.error(`Invalid --set-id "${SET_ID}": use letters, digits and dashes only.`)
  process.exit(1)
}
if (!Number.isFinite(LIMIT) || LIMIT < 1) {
  console.error(`Invalid --limit "${arg('limit', '100')}": use a positive integer.`)
  process.exit(1)
}

function walkSgf(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkSgf(p))
    else if (entry.name.toLowerCase().endsWith('.sgf')) out.push(p)
  }
  return out
}

/** Replay every branch of the puzzle tree; returns list of illegal moves. */
function checkLegality(puzzle) {
  const issues = []
  const start = GoBoard.fromDimensions(puzzle.size)
  for (const s of puzzle.setup) start.set([s.x, s.y], s.color === 'B' ? 1 : -1)
  const seen = new Set()
  ;(function walk(node, board, depth, trail) {
    const next = (node.children || []).map((child) => {
      const m = nodeMove(child)
      if (!m) return [child, board, depth, trail]
      let nb = board
      try {
        nb = board.makeMove(m.color === 'B' ? 1 : -1, [m.x, m.y], {
          preventOverwrite: true, preventSuicide: true, preventKo: false,
        })
      } catch (e) {
        issues.push({ move: m, depth: depth + 1, error: e.message, trail: [...trail, `${m.color}${m.x},${m.y}`] })
        return [child, board, depth + 1, trail]
      }
      return [child, nb, depth + 1, trail]
    })
    for (const [child, nb, d, t] of next) {
      if (seen.has(child)) continue
      seen.add(child)
      walk(child, nb, d, t)
    }
  })(puzzle.root, start, 0, [])
  return issues
}

function main() {
  if (!fs.existsSync(SOURCE)) {
    console.error(`Source folder not found: ${SOURCE}`)
    process.exit(1)
  }
  const sourceFiles = walkSgf(SOURCE).sort((a, b) => path.basename(a).localeCompare(path.basename(b)))
  console.log(`source: ${SOURCE}`)
  console.log(`found ${sourceFiles.length} SGF files`)

  const outDir = path.join(ROOT, 'problems', SET_ID)
  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir, { recursive: true })

  const problems = []
  const sgfById = {}
  const skip = { noSuccess: 0, noBranch: 0, illegal: 0, notBlack: 0 }

  for (const file of sourceFiles) {
    if (problems.length >= LIMIT) break
    const rel = path.relative(SOURCE, file).split(path.sep).join('/')
    const sgfText = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    let puzzle
    try {
      puzzle = buildPuzzle({ id: rel, sgfText })
    } catch (e) {
      console.warn(`  skip (parse) ${rel}: ${e.message}`)
      skip.illegal += 1
      continue
    }
    if (puzzle.toPlay !== 'B') { skip.notBlack += 1; continue }

    // Must have a branching answer tree (wrong-answer refutations included).
    const pathNodes = [puzzle.root, ...puzzle.mainLine]
    if (!pathNodes.some((n) => (n.children || []).length > 1)) { skip.noBranch += 1; continue }

    // The main line must end in an explicit success marker so the trainer can
    // judge the answer unambiguously.
    const terminalClass = puzzle.meta.get(puzzle.mainLine[puzzle.mainLine.length - 1])?.cls
    if (terminalClass !== 'success') { skip.noSuccess += 1; continue }

    // Verify setup and every branch.
    const issues = checkLegality(puzzle)
    if (issues.length) {
      console.warn(`  skip (illegal move ×${issues.length}) ${rel}: ${issues[0].error}`)
      skip.illegal += 1
      continue
    }
    if (!puzzle.setup.some((s) => s.color === 'B') || !puzzle.setup.some((s) => s.color === 'W')) {
      skip.illegal += 1
      continue
    }

    const index = problems.length + 1
    const id = `${SET_ID}-${String(index).padStart(3, '0')}`
    const fileName = `${String(index).padStart(3, '0')}.sgf`
    fs.writeFileSync(path.join(outDir, fileName), sgfText.endsWith('\n') ? sgfText : sgfText + '\n', 'utf8')
    sgfById[id] = sgfText

    const mainLen = puzzle.mainLine.filter((n) => nodeMove(n)).length
    problems.push({
      id,
      index,
      file: `${SET_ID}/${fileName}`,
      set: SET_ID,
      setTitle: SET_TITLE,
      label: `#${index}`,
      source: { file: rel, number: /(\d+)/.exec(path.basename(file))?.[1] ?? null, title: 'tom 棋圣道场死活练习 · 初级' },
      boardSize: puzzle.size,
      toPlay: puzzle.toPlay,
      prompt: puzzle.prompt,
      solutionKind: puzzle.solutionKind,
      mainLineLength: mainLen,
      moveNodes: puzzle.moveNodes,
      branchNodes: puzzle.branchNodes,
      alternativeCorrectNodes: puzzle.alternativeNodes,
      hasSuccessMarkers: puzzle.hasSuccessMarkers,
      sha1: crypto.createHash('sha1').update(sgfText).digest('hex'),
    })
  }

  if (problems.length < LIMIT) {
    console.error(`Only ${problems.length} problems matched; need ${LIMIT}.`)
    process.exit(1)
  }

  const generatedAt = new Date().toISOString()
  const manifest = {
    meta: {
      generator: 'tools/import.mjs',
      generatedAt,
      count: problems.length,
      seed: { limit: LIMIT, source: path.basename(SOURCE), sourceFiles: sourceFiles.length },
      note: 'Derived snapshot for personal study. Problem content © original authors; app code MIT.',
    },
    problems,
  }
  fs.writeFileSync(path.join(ROOT, 'problems', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  fs.writeFileSync(path.join(ROOT, 'problems', 'problems-data.js'),
    '// Generated by tools/import.mjs — do not edit by hand.\n' +
    'window.TSUMEGO_DATA = ' + JSON.stringify({ meta: manifest.meta, problems, sgf: sgfById }) + ';\n', 'utf8')

  console.log(`imported ${problems.length} problems -> problems/${SET_ID}/`)
  console.log(`skipped:`, skip)
  const alt = problems.filter((p) => p.alternativeCorrectNodes > 0).length
  console.log(`with alternative correct lines: ${alt}; remaining candidates: ${sourceFiles.length - problems.length - Object.values(skip).reduce((a, b) => a + b, 0)}`)
}

main()
