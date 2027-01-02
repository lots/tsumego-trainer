// Local KataGo integration for the Tsumego trainer.
//
// The browser sends the report card's generated initial-position SGF and the
// moves played so far. The service starts one persistent KataGo GTP process,
// loads that SGF (board size, komi, setup stones, side to play), replays the
// moves, and asks GTP `genmove` for the side opposite the user.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sgf from '@sabaki/sgf'
import { GtpEngine } from './gtp.mjs'

export const GTP_COLUMNS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'
export const DEFAULT_ENGINE_CONFIG = Object.freeze({
  path: 'C:/katago/katago_v1.19_cuda/katago.exe',
  model: 'C:/katago/weights/kata1-tf3-b11c768-s12652M-d6659M.bin.gz',
  config: 'C:/katago/katago_v1.19_cuda/default_gtp.cfg',
  maxVisits: 100,
})

export function normalizeEngineConfig(input = {}) {
  const pick = (key) => typeof input[key] === 'string' ? input[key].trim() : DEFAULT_ENGINE_CONFIG[key]
  const mv = Math.trunc(Number(input.maxVisits))
  return {
    path: pick('path'),
    model: pick('model'),
    config: pick('config'),
    maxVisits: Number.isFinite(mv) && mv >= 1 ? Math.min(mv, 100000) : DEFAULT_ENGINE_CONFIG.maxVisits,
  }
}

function fileExists(p) {
  try { return fs.statSync(p).isFile() } catch (e) { return false }
}

export function missingEngineFiles(input = {}) {
  const cfg = normalizeEngineConfig(input)
  const missing = []
  if (!cfg.path || !fileExists(cfg.path)) missing.push('executable')
  if (!cfg.model || !fileExists(cfg.model)) missing.push('model')
  if (!cfg.config || !fileExists(cfg.config)) missing.push('config')
  return missing
}

export function parseCropDimensions(sgfText) {
  const trees = sgf.parse(String(sgfText || ''))
  if (!trees || !trees.length) throw new Error('the SGF has no game tree')
  const data = trees[0].data || {}
  const raw = data.SZ && data.SZ[0] ? String(data.SZ[0]) : '19'
  const parts = raw.split(':').map((v) => Number.parseInt(v, 10))
  const width = parts[0]
  const height = parts[1] || parts[0]
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 25 || height > 25) {
    throw new Error(`invalid SGF board size: ${raw}`)
  }
  return { width, height }
}

export function toGtp(x, y, height) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= GTP_COLUMNS.length || y >= height) {
    throw new Error('move is outside the board')
  }
  return `${GTP_COLUMNS[x]}${height - y}`
}

export function fromGtp(move, width, height) {
  const raw = String(move || '').trim()
  if (/^pass$/i.test(raw)) return { pass: true }
  const m = raw.match(/^([A-Za-z])(\d+)$/)
  if (!m) throw new Error(`KataGo returned an invalid move: ${raw}`)
  const x = GTP_COLUMNS.indexOf(m[1].toUpperCase())
  const row = Number.parseInt(m[2], 10)
  const y = height - row
  if (x < 0 || x >= width || !Number.isInteger(row) || y < 0 || y >= height) {
    throw new Error(`KataGo move is outside the board: ${raw}`)
  }
  return { x, y }
}

/** Parse GTP `final_score` output such as `B+3.5`, `W+0.5`, or a draw (`0`). */
export function parseFinalScore(text) {
  const raw = String(text || '').trim()
  if (!raw) throw new Error('KataGo returned an empty final score')
  const m = raw.match(/^([BW])\+([0-9]+(?:\.[0-9]+)?)$/i)
  if (m) return { score: raw, winnerColor: m[1].toUpperCase(), margin: Number(m[2]) }
  if (/^0(?:\.0+)?$/.test(raw) || /^draw$/i.test(raw)) return { score: raw.toLowerCase() === 'draw' ? '0' : raw, winnerColor: null, margin: 0 }
  throw new Error(`KataGo returned an invalid final score: ${raw}`)
}

/** Parse the `whiteOwnership` grid from `kata-raw-nn` (signed: +1 White, -1 Black). */
export function parseOwnership(text, width, height) {
  const lines = String(text || '').split(/\r?\n/)
  const at = lines.findIndex((line) => line.trim() === 'whiteOwnership')
  if (at < 0) return null
  const grid = []
  for (let y = 0; y < height; y += 1) {
    const vals = (lines[at + 1 + y] || '').trim().split(/\s+/).map(Number)
    if (vals.length < width || vals.slice(0, width).some((v) => !Number.isFinite(v))) return null
    grid.push(vals.slice(0, width))
  }
  return grid
}

function normalizeRequestMoves(input, size) {
  const moves = Array.isArray(input) ? input : []
  if (moves.length > 2000) throw makeError('too many moves', 400, 'bad-request')
  const out = []
  for (const mv of moves) {
    if (!mv || !['B', 'W'].includes(mv.color)) throw makeError('each move needs a colour', 400, 'bad-request')
    if (mv.pass) { out.push({ color: mv.color, pass: true }); continue }
    if (!Number.isInteger(mv.x) || !Number.isInteger(mv.y) || mv.x < 0 || mv.x >= size.width || mv.y < 0 || mv.y >= size.height) {
      throw makeError('a move is outside the cropped board', 400, 'bad-request')
    }
    out.push({ color: mv.color, x: mv.x, y: mv.y })
  }
  return out
}

async function recordGtp(transcript, engine, command, summarize, timeoutMs) {
  transcript.push(`> ${command}`)
  try {
    const out = await engine.command(command, timeoutMs)
    transcript.push(`< ${summarize ? summarize(out) : (out === '' ? '(ok)' : out)}`)
    return out
  } catch (e) {
    transcript.push(`! ${e && e.message ? e.message : e}`)
    throw e
  }
}

function makeError(message, status = 503, code = 'engine-unavailable') {
  const e = new Error(message)
  e.status = status
  e.code = code
  return e
}

export class EngineService {
  constructor({ tmpRoot } = {}) {
    this.tmpDir = fs.mkdtempSync(path.join(tmpRoot || os.tmpdir(), 'tsumego-gtp-'))
    this.engine = null
    this.signature = null
    this.tail = Promise.resolve()
    this.seq = 0
  }

  _signature(cfg) {
    return JSON.stringify([cfg.path, cfg.model, cfg.config, cfg.maxVisits])
  }

  status(input = {}) {
    const cfg = normalizeEngineConfig(input)
    const missing = missingEngineFiles(cfg)
    const running = !!(this.engine && this.engine.running && this.signature === this._signature(cfg))
    return {
      ok: true,
      available: missing.length === 0,
      running,
      missing,
      error: missing.length ? `KataGo files not found: ${missing.join(', ')}` : null,
    }
  }

  _enqueue(task) {
    const run = this.tail.then(task, task)
    this.tail = run.catch(() => {})
    return run
  }

  async _ensure(cfg) {
    const signature = this._signature(cfg)
    if (this.engine && this.engine.running && this.signature === signature) return this.engine
    if (this.engine) { this.engine.stop(); this.engine = null; this.signature = null }
    const engine = new GtpEngine({ exePath: cfg.path, model: cfg.model, config: cfg.config, maxVisits: cfg.maxVisits })
    await engine.start()
    this.engine = engine
    this.signature = signature
    return engine
  }

  /**
   * @param {{sgfText:string, moves?:Array<{color:'B'|'W',x?:number,y?:number,pass?:boolean}>,
   *   color:'B'|'W', path?:string, model?:string, config?:string, maxVisits?:number}} body
   * @returns {Promise<{ok:true,color:'B'|'W',pass?:true,x?:number,y?:number,gtp?:string}>}
   */
  generate(body = {}) {
    const cfg = normalizeEngineConfig(body)
    const missing = missingEngineFiles(cfg)
    if (missing.length) return Promise.reject(makeError(`KataGo is unavailable (${missing.join(', ')} missing)`, 503, 'engine-unavailable'))
    if (typeof body.sgfText !== 'string' || !body.sgfText.trim()) return Promise.reject(makeError('sgfText is required', 400, 'bad-request'))
    if (!['B', 'W'].includes(body.color)) return Promise.reject(makeError('color must be B or W', 400, 'bad-request'))
    let size
    try { size = parseCropDimensions(body.sgfText) } catch (e) { return Promise.reject(makeError(e.message, 400, 'bad-request')) }
    let normalizedMoves
    try { normalizedMoves = normalizeRequestMoves(body.moves, size) } catch (e) { return Promise.reject(e) }
    const engineColor = body.color
    return this._enqueue(async () => {
      const engine = await this._ensure(cfg)
      const file = path.join(this.tmpDir, `position-${process.pid}-${++this.seq}.sgf`)
      fs.writeFileSync(file, body.sgfText, 'utf8')
      const transcript = []
      try {
        await recordGtp(transcript, engine, 'clear_board')
        await recordGtp(transcript, engine, `loadsgf ${file}`)
        for (const mv of normalizedMoves) {
          await recordGtp(transcript, engine, `play ${mv.color} ${mv.pass ? 'pass' : toGtp(mv.x, mv.y, size.height)}`)
        }
        const raw = await recordGtp(transcript, engine, `genmove ${engineColor}`)
        const word = String(raw || '').trim().split(/\s+/)[0]
        if (/^resign$/i.test(word)) return { ok: true, color: engineColor, resign: true, gtpLog: transcript }
        const parsed = fromGtp(word, size.width, size.height)
        if (parsed.pass) return { ok: true, color: engineColor, pass: true, gtpLog: transcript }
        return { ok: true, color: engineColor, x: parsed.x, y: parsed.y, gtp: word.toUpperCase(), gtpLog: transcript }
      } catch (e) {
        const err = (e && e.status) ? e : makeError(`KataGo error: ${e && e.message ? e.message : e}`, 502, 'engine-error')
        err.gtpLog = transcript
        throw err
      } finally {
        try { fs.rmSync(file, { force: true }) } catch (e) { /* ignore */ }
      }
    })
  }

  /**
   * Score the position after both sides passed. Replays the same initial SGF +
   * move list and asks GTP `final_score`; the generated SGF declares
   * RU[Chinese], which KataGo's loadsgf applies (overriding the GTP
   * config's tromp-taylor default), together with the SGF's signed KM.
   * @param {{sgfText:string, moves?:Array<{color:'B'|'W',x?:number,y?:number,pass?:boolean}>}} body
   * @returns {Promise<{ok:true,score:string,winnerColor:'B'|'W'|null,margin:number}>}
   */
  finalScore(body = {}) {
    const cfg = normalizeEngineConfig(body)
    const missing = missingEngineFiles(cfg)
    if (missing.length) return Promise.reject(makeError(`KataGo is unavailable (${missing.join(', ')} missing)`, 503, 'engine-unavailable'))
    if (typeof body.sgfText !== 'string' || !body.sgfText.trim()) return Promise.reject(makeError('sgfText is required', 400, 'bad-request'))
    let size
    try { size = parseCropDimensions(body.sgfText) } catch (e) { return Promise.reject(makeError(e.message, 400, 'bad-request')) }
    let normalizedMoves
    try { normalizedMoves = normalizeRequestMoves(body.moves, size) } catch (e) { return Promise.reject(e) }
    return this._enqueue(async () => {
      const engine = await this._ensure(cfg)
      const file = path.join(this.tmpDir, `score-${process.pid}-${++this.seq}.sgf`)
      fs.writeFileSync(file, body.sgfText, 'utf8')
      const transcript = []
      try {
        await recordGtp(transcript, engine, 'clear_board')
        await recordGtp(transcript, engine, `loadsgf ${file}`)
        for (const mv of normalizedMoves) {
          await recordGtp(transcript, engine, `play ${mv.color} ${mv.pass ? 'pass' : toGtp(mv.x, mv.y, size.height)}`)
        }
        const raw = await recordGtp(transcript, engine, 'final_score')
        const score = parseFinalScore(raw)
        let ownership = null
        try {
          const rawNN = await recordGtp(transcript, engine, 'kata-raw-nn 0', (out) => `${String(out || '').split(/\r?\n/).length} lines (ownership grid parsed)`)
          ownership = parseOwnership(rawNN, size.width, size.height)
        } catch (e) { /* ownership is optional; the result still has the score */ }
        return { ok: true, ...score, ownership, gtpLog: transcript }
      } catch (e) {
        const err = (e && e.status) ? e : makeError(`KataGo scoring error: ${e && e.message ? e.message : e}`, 502, 'engine-error')
        err.gtpLog = transcript
        throw err
      } finally {
        try { fs.rmSync(file, { force: true }) } catch (e) { /* ignore */ }
      }
    })
  }

  /** Start/reuse KataGo and ask its GTP name/version to confirm it really runs. */
  test(body = {}) {
    const cfg = normalizeEngineConfig(body)
    const missing = missingEngineFiles(cfg)
    if (missing.length) return Promise.reject(makeError(`KataGo is unavailable (${missing.join(', ')} missing)`, 503, 'engine-unavailable'))
    return this._enqueue(async () => {
      const engine = await this._ensure(cfg)
      const transcript = []
      try {
        const name = await recordGtp(transcript, engine, 'name', null, 45000)
        const version = await recordGtp(transcript, engine, 'version', null, 45000)
        return {
          ok: true,
          name: String(name || '').trim(),
          version: String(version || '').trim(),
          gtpLog: transcript,
        }
      } catch (e) {
        const err = (e && e.status) ? e : makeError(`KataGo test failed: ${e && e.message ? e.message : e}`, 502, 'engine-error')
        err.gtpLog = transcript
        throw err
      }
    })
  }

  stop() {
    if (this.engine) this.engine.stop()
    this.engine = null
    this.signature = null
    try { fs.rmSync(this.tmpDir, { recursive: true, force: true }) } catch (e) { /* ignore */ }
  }
}
