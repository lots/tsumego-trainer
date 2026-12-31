import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import {
  EngineService, DEFAULT_ENGINE_CONFIG, GTP_COLUMNS, normalizeEngineConfig, missingEngineFiles,
  parseCropDimensions, toGtp, fromGtp, parseFinalScore, parseOwnership,
} from '../tools/engine-service.mjs'
import { normalizeStore } from '../src/users.js'

const SGF = '(;FF[4]GM[1]CA[UTF-8]SZ[9:6]KM[28]PL[B]AB[ec][fc][gc][hc][ic][cd][ed][de][gf]AW[fd][gd][id][ee][ge][ie][ef])'

test('parseCropDimensions reads square and rectangular SGF sizes', () => {
  assert.deepEqual(parseCropDimensions(SGF), { width: 9, height: 6 })
  assert.deepEqual(parseCropDimensions('(;FF[4]GM[1]SZ[9])'), { width: 9, height: 9 })
  assert.throws(() => parseCropDimensions('(;FF[4]GM[1]SZ[0])'), /board size/i)
  assert.throws(() => parseCropDimensions('(;FF[4]GM[1]SZ[30])'), /board size/i)
})

test('GTP coordinates skip I and use rows counted from the bottom', () => {
  assert.equal(GTP_COLUMNS.includes('I'), false)
  assert.equal(toGtp(0, 0, 6), 'A6')
  assert.equal(toGtp(5, 0, 6), 'F6')
  assert.equal(toGtp(8, 5, 6), 'J1')
  assert.deepEqual(fromGtp('F6', 9, 6), { x: 5, y: 0 })
  assert.deepEqual(fromGtp('J1', 9, 6), { x: 8, y: 5 })
  assert.deepEqual(fromGtp('pass', 9, 6), { pass: true })
  assert.throws(() => fromGtp('K1', 9, 9), /outside|invalid/i)
  assert.throws(() => toGtp(0, 9, 9), /outside/i)
})

test('final_score parsing identifies the winner or a draw', () => {
  assert.deepEqual(parseFinalScore('B+3.5'), { score: 'B+3.5', winnerColor: 'B', margin: 3.5 })
  assert.deepEqual(parseFinalScore('w+0.5'), { score: 'w+0.5', winnerColor: 'W', margin: 0.5 })
  assert.deepEqual(parseFinalScore('0'), { score: '0', winnerColor: null, margin: 0 })
  assert.deepEqual(parseFinalScore('Draw'), { score: '0', winnerColor: null, margin: 0 })
  assert.throws(() => parseFinalScore('something else'), /invalid final score/i)
  assert.throws(() => parseFinalScore(''), /empty final score/i)
})

test('kata-raw-nn whiteOwnership output parses as a board-sized grid', () => {
  const raw = 'foo\nwhiteOwnership\n0.9 0.1\n0.2 0.8\nother\n'
  assert.deepEqual(parseOwnership(raw, 2, 2), [[0.9, 0.1], [0.2, 0.8]])
  assert.equal(parseOwnership('no ownership here', 2, 2), null)
  assert.equal(parseOwnership('whiteOwnership\n0.9\n', 2, 2), null)
})

test('engine config: local defaults, sanitising and missing-file reporting', () => {
  assert.equal(DEFAULT_ENGINE_CONFIG.maxVisits, 100)
  const cfg = normalizeEngineConfig({ path: '  /x/katago  ', maxVisits: 250.9 })
  assert.equal(cfg.path, '/x/katago')
  assert.equal(cfg.maxVisits, 250)
  assert.equal(cfg.model, DEFAULT_ENGINE_CONFIG.model)
  assert.equal(normalizeEngineConfig({ maxVisits: 'nope' }).maxVisits, 100)
  const missing = missingEngineFiles({ path: 'Z:/does-not-exist/katago.exe', model: 'Z:/nope.bin.gz', config: 'Z:/nope.cfg' })
  assert.deepEqual(missing, ['executable', 'model', 'config'])

  const store = normalizeStore({
    version: 2, users: [{ id: 'u1', name: 'A' }],
    settings: { engine: { enabled: true, path: 'X:/katago.exe', model: 'X:/m.bin.gz', config: 'X:/gtp.cfg', maxVisits: 999 } },
  }, 'en')
  assert.equal(store.settings.engine.enabled, true)
  assert.equal(store.settings.engine.path, 'X:/katago.exe')
  assert.equal(store.settings.engine.maxVisits, 999)
  const fallback = normalizeStore({ version: 2, users: [{ id: 'u1', name: 'A' }], settings: { engine: { maxVisits: -2 } } }, 'en')
  assert.equal(fallback.settings.engine.enabled, false)
  assert.equal(fallback.settings.engine.maxVisits, 100)
  assert.equal(fallback.settings.engine.path, DEFAULT_ENGINE_CONFIG.path)
})

test('EngineService.status reports missing files without starting KataGo', () => {
  const svc = new EngineService({ tmpRoot: os.tmpdir() })
  try {
    const status = svc.status({ path: 'Z:/no/katago.exe', model: 'Z:/no/model', config: 'Z:/no/cfg' })
    assert.equal(status.ok, true)
    assert.equal(status.available, false)
    assert.equal(status.running, false)
    assert.deepEqual(status.missing, ['executable', 'model', 'config'])
  } finally { svc.stop() }
})
