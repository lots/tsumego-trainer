// Minimal persistent GTP client used by the local KataGo integration.
// The UI follows the same idea as Sabaki's GTP engine layer: keep one engine
// process alive, send one command at a time, and read complete responses
// (= ... / ? ... terminated by a blank line) before sending the next.
import { spawn } from 'node:child_process'
import path from 'node:path'

export class GtpEngine {
  /**
   * @param {{exePath:string, model:string, config:string, maxVisits?:number,
   *   commandTimeoutMs?:number}} options
   */
  constructor({ exePath, model, config, maxVisits = 100, commandTimeoutMs = 120000 }) {
    this.exePath = exePath
    this.model = model
    this.config = config
    this.maxVisits = Number.isFinite(Number(maxVisits)) ? Math.max(1, Math.trunc(Number(maxVisits))) : 100
    this.commandTimeoutMs = commandTimeoutMs
    this.proc = null
    this.starting = null
    this.buffer = ''
    this.stderr = ''
    this.queue = []
    this.inFlight = null
    this.current = null
    this.stopping = false
  }

  get running() {
    return !!(this.proc && this.proc.exitCode === null && !this.proc.killed)
  }

  async start() {
    if (this.running) return
    if (this.starting) return this.starting
    this.starting = new Promise((resolve, reject) => {
      let settled = false
      const args = ['gtp', '-config', this.config, '-model', this.model]
      if (this.maxVisits > 0) args.push('-override-config', `maxVisits=${this.maxVisits}`)
      let child
      try {
        child = spawn(this.exePath, args, {
          cwd: path.dirname(this.exePath),
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        })
      } catch (e) {
        reject(e)
        return
      }
      this.proc = child
      this.stopping = false
      this.buffer = ''
      this.stderr = ''
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk) => this._onData(chunk))
      child.stderr.on('data', (chunk) => {
        this.stderr = (this.stderr + chunk).slice(-6000)
      })
      child.stdin.on('error', (e) => this._abort(e))
      child.on('spawn', () => { settled = true; this.starting = null; resolve() })
      child.on('error', (e) => {
        if (!settled) { settled = true; this.starting = null; reject(e) }
        this._abort(e)
      })
      child.on('exit', (code, signal) => {
        if (this.proc === child) this.proc = null
        if (!settled) {
          settled = true
          this.starting = null
          reject(new Error(`KataGo exited before starting (${signal || code}): ${this._tail()}`))
        }
        this._rejectAll(new Error(`KataGo stopped (${signal || code})${this._tail() ? `: ${this._tail()}` : ''}`))
      })
    })
    return this.starting
  }

  _tail() {
    const tail = this.stderr.trim().split(/\r?\n/).slice(-4).join(' | ')
    return tail.slice(0, 700)
  }

  _onData(chunk) {
    this.buffer += chunk
    let idx
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '')
      this.buffer = this.buffer.slice(idx + 1)
      this._onLine(line)
    }
  }

  _onLine(line) {
    if (!this.inFlight) return
    if (!this.current) {
      if (line.startsWith('=') || line.startsWith('?')) {
        this.current = { success: line[0] === '=', text: line.slice(1).trim() }
      }
      return
    }
    if (line.trim() === '') {
      const response = this.current
      this.current = null
      this._finishResponse(response)
      return
    }
    this.current.text += (this.current.text ? '\n' : '') + line.trim()
  }

  _finishResponse(response) {
    const job = this.inFlight
    if (!job) return
    this.inFlight = null
    clearTimeout(job.timer)
    if (response.success) job.resolve(response.text)
    else job.reject(new Error(response.text || 'KataGo rejected the command'))
    this._pump()
  }

  _pump() {
    if (this.inFlight || !this.queue.length) return
    if (!this.proc || !this.running) {
      const job = this.queue.shift()
      clearTimeout(job.timer)
      job.reject(new Error('KataGo is not running'))
      this._pump()
      return
    }
    const job = this.queue.shift()
    this.inFlight = job
    this.current = null
    job.timer = setTimeout(() => {
      this._abort(new Error(`KataGo command timed out: ${job.cmd}`))
    }, job.timeoutMs || this.commandTimeoutMs)
    try {
      this.proc.stdin.write(job.cmd + '\n', (e) => { if (e) this._abort(e) })
    } catch (e) {
      this._abort(e)
    }
  }

  _rejectAll(error) {
    if (this.inFlight) {
      clearTimeout(this.inFlight.timer)
      this.inFlight.reject(error)
      this.inFlight = null
    }
    while (this.queue.length) {
      const job = this.queue.shift()
      clearTimeout(job.timer)
      job.reject(error)
    }
    this.current = null
  }

  _abort(error) {
    this._rejectAll(error)
    if (this.proc) {
      const p = this.proc
      this.proc = null
      try { p.kill() } catch (e) { /* ignore */ }
    }
  }

  /** Send one GTP command and resolve with its response text. */
  command(cmd, timeoutMs = this.commandTimeoutMs) {
    if (!this.running) return Promise.reject(new Error('KataGo is not running'))
    return new Promise((resolve, reject) => {
      const job = { cmd, resolve, reject, timeoutMs, timer: null }
      this.queue.push(job)
      this._pump()
    })
  }

  stop() {
    if (this.stopping) return
    this.stopping = true
    this._rejectAll(new Error('KataGo was stopped'))
    if (this.proc) {
      const p = this.proc
      this.proc = null
      try { p.kill() } catch (e) { /* ignore */ }
    }
  }
}
