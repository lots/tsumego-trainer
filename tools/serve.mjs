#!/usr/bin/env node
// Tiny zero-dependency static server for local development / preview.
//   node tools/serve.mjs [port]      (default 8080)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
  const { onLiveClients = null, liveSignal = false } = options
  const liveClients = new Set()
  const notifyLive = () => {
    if (!onLiveClients) return
    try { onLiveClients(liveClients.size) } catch (e) { /* ignore listener errors */ }
  }
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://localhost')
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
