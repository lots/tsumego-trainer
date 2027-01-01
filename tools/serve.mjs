#!/usr/bin/env node
// Tiny zero-dependency static server for local development / preview.
//   node tools/serve.mjs [port]      (default 8080)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { saveAuthoredPuzzle } from './authoring.mjs'
import { EngineService } from './engine-service.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.sgf': 'application/x-go-sgf; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
}

/**
 * @param {number} port
 * @param {{ onLiveClients?: (count:number)=>void, liveSignal?: boolean }} [options]
 *   onLiveClients is called whenever the number of open "/__live" connections
 *   changes. The launcher uses it to close the server (and its console window)
 *   when the last Tsumego tab/window is closed.
 *   liveSignal injects a small marker into index.html so only launcher-served
 *   pages open that channel (plain `npm start` / static hosting do not).
 */
export function startServer(port = 0, options = {}) {
  const { onLiveClients = null, liveSignal = false, problemsDir = null, authoring = true, engine = true } = options
  const authorDir = problemsDir || path.join(ROOT, 'problems')
  const engineService = engine ? new EngineService() : null
  const liveClients = new Set()
  const sendJson = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const readJsonBody = (req, limit = 2 * 1024 * 1024) => new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) { reject(new Error('request too large')); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch (e) { reject(new Error('invalid JSON body')) }
    })
    req.on('error', reject)
  })
  async function handleAuthorSave(req, res) {
    // Only same-origin local requests may write; the server is bound to 127.0.0.1.
    if (req.headers.origin) {
      let originHost = null
      try { originHost = new URL(req.headers.origin).host } catch (e) { /* invalid origin */ }
      if (originHost !== req.headers.host) { sendJson(res, 403, { ok: false, error: 'forbidden origin' }); return }
    }
    try {
      const body = await readJsonBody(req)
      if (!body || typeof body.sgfText !== 'string' || typeof body.setId !== 'string') {
        sendJson(res, 400, { ok: false, error: 'sgfText and setId are required' }); return
      }
      const result = saveAuthoredPuzzle({
        problemsDir: authorDir,
        sgfText: body.sgfText,
        setId: body.setId,
        setTitle: typeof body.setTitle === 'string' ? body.setTitle : '',
      })
      sendJson(res, 200, { ok: true, ...result })
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message })
    }
  }
  const originAllowed = (req) => {
    if (!req.headers.origin) return true
    try { return new URL(req.headers.origin).host === req.headers.host } catch (e) { return false }
  }
  async function handleEngineStatus(req, res) {
    if (!originAllowed(req)) { sendJson(res, 403, { ok: false, error: 'forbidden origin' }); return }
    try {
      const body = await readJsonBody(req)
      sendJson(res, 200, engineService.status(body))
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message })
    }
  }
  async function handleEngineMove(req, res) {
    if (!originAllowed(req)) { sendJson(res, 403, { ok: false, error: 'forbidden origin' }); return }
    try {
      const body = await readJsonBody(req)
      const result = await engineService.generate(body)
      sendJson(res, 200, result)
    } catch (e) {
      sendJson(res, e && e.status ? e.status : 400, {
        ok: false,
        code: (e && e.code) || 'engine-error',
        error: (e && e.message) || String(e),
        gtpLog: Array.isArray(e && e.gtpLog) ? e.gtpLog : undefined,
      })
    }
  }
  async function handleEngineScore(req, res) {
    if (!originAllowed(req)) { sendJson(res, 403, { ok: false, error: 'forbidden origin' }); return }
    try {
      const body = await readJsonBody(req)
      const result = await engineService.finalScore(body)
      sendJson(res, 200, result)
    } catch (e) {
      sendJson(res, e && e.status ? e.status : 400, {
        ok: false,
        code: (e && e.code) || 'engine-error',
        error: (e && e.message) || String(e),
        gtpLog: Array.isArray(e && e.gtpLog) ? e.gtpLog : undefined,
      })
    }
  }
  async function handleEngineTest(req, res) {
    if (!originAllowed(req)) { sendJson(res, 403, { ok: false, error: 'forbidden origin' }); return }
    try {
      const body = await readJsonBody(req)
      const result = await engineService.test(body)
      sendJson(res, 200, result)
    } catch (e) {
      sendJson(res, e && e.status ? e.status : 400, {
        ok: false,
        code: (e && e.code) || 'engine-error',
        error: (e && e.message) || String(e),
        gtpLog: Array.isArray(e && e.gtpLog) ? e.gtpLog : undefined,
      })
    }
  }
  const notifyLive = () => {
    if (!onLiveClients) return
    try { onLiveClients(liveClients.size) } catch (e) { /* ignore listener errors */ }
  }
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://localhost')
        // Local-only KataGo bridge used by the board report.
        if (engineService && u.pathname === '/__engine/status') {
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST required' }); return }
          handleEngineStatus(req, res)
          return
        }
        if (engineService && u.pathname === '/__engine/move') {
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST required' }); return }
          handleEngineMove(req, res)
          return
        }
        if (engineService && u.pathname === '/__engine/score') {
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST required' }); return }
          handleEngineScore(req, res)
          return
        }
        if (engineService && u.pathname === '/__engine/test') {
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST required' }); return }
          handleEngineTest(req, res)
          return
        }
        // Local-only puzzle authoring API (the in-app editor's "Save to Library").
        // Static dist deployments do not have this endpoint.
        if (authoring && u.pathname === '/__author/status') {
          sendJson(res, 200, { ok: true, authoring: true })
          return
        }
        if (authoring && u.pathname === '/__author/save') {
          if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST required' }); return }
          handleAuthorSave(req, res)
          return
        }
        // Server-Sent Events presence channel used by the Windows launcher.
        if (u.pathname === '/__live') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no',
          })
          res.write(': connected\n\n')
          liveClients.add(res)
          notifyLive()
          const ping = setInterval(() => {
            try { res.write(': ping\n\n') } catch (e) { /* socket closed */ }
          }, 20000)
          let dropped = false
          const drop = () => {
            if (dropped) return
            dropped = true
            clearInterval(ping)
            if (liveClients.delete(res)) notifyLive()
          }
          req.on('close', drop)
          res.on('close', drop)
          res.on('error', drop)
          return
        }
        let p = decodeURIComponent(u.pathname)
        if (p.endsWith('/')) p += 'index.html'
        const file = path.resolve(ROOT, '.' + p)
        if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
          res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return
        }
        fs.readFile(file, (err, data) => {
          if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return }
          if (liveSignal && file === path.join(ROOT, 'index.html')) {
            // Must run before app.js: the app reads the marker during boot.
            data = Buffer.from(String(data).replace('<head>', '<head>\n  <script>window.__TSUMEGO_LIVE__=1</script>'))
          }
          res.writeHead(200, {
            'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-store',
          })
          res.end(data)
        })
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('Server error')
      }
    })
    server.on('error', reject)
    server.on('close', () => { if (engineService) engineService.stop() })
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, liveClients: () => liveClients.size }))
  })
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const wanted = Number(process.argv[2] || 8080)
  startServer(wanted).then(({ port }) => {
    console.log(`Tsumego preview: http://127.0.0.1:${port}/`)
  }).catch((e) => { console.error(e.message); process.exit(1) })
}
