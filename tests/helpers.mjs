import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { buildPuzzle } from '../src/puzzle-model.js'

export const ROOT = path.resolve(import.meta.dirname, '..')
export const DATA_FILE = path.join(ROOT, 'problems', 'problems-data.js')
/** Puzzle data is optional: the public repo ships without a collection. */
export const HAS_DATA = fs.existsSync(DATA_FILE)
/** Some suites are keyed to the bundled sample set (Go Game Guru ids). */
export const HAS_SAMPLE = HAS_DATA && (() => {
  try { return loadData().problems.some((p) => p.id === 'ggg-easy-001') } catch { return false }
})()
/** True only for the exact 420-problem Go Game Guru dataset. */
export const HAS_GGG = HAS_DATA && (() => {
  try {
    const d = loadData()
    return d.problems.length === 420 && d.problems.some((p) => p.id === 'ggg-easy-001')
  } catch { return false }
})()

export function loadData() {
  if (!HAS_DATA) {
    throw new Error('Optional puzzle data not found at problems/problems-data.js — see README › Problem data.')
  }
  const txt = fs.readFileSync(DATA_FILE, 'utf8')
  return JSON.parse(txt.slice(txt.indexOf('=') + 1).trim().replace(/;\s*$/, ''))
}

export function puzzleById(id) {
  const d = loadData()
  return buildPuzzle({ id, sgfText: d.sgf[id] })
}

function skipUnless(condition, reason) {
  return condition ? test : (name, fn) => test(name, { skip: reason }, fn)
}

/** For tests that run against whatever local data set is installed. */
export const dataTest = skipUnless(HAS_DATA, 'puzzle data not installed (problems/problems-data.js)')
/** For tests that use ids from the bundled Go Game Guru sample set. */
export const sampleTest = skipUnless(HAS_SAMPLE, 'sample puzzle set (Go Game Guru ids) not installed')
export const gggTest = skipUnless(HAS_GGG, 'exact Go Game Guru 420-problem dataset not installed')
