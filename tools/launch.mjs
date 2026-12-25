#!/usr/bin/env node
// One-click launcher used by "Start Tsumego.bat" (and `npm run launch`).
//
//  * If the app is already being served on the port, just opens it again.
//  * Otherwise starts a tiny static server on the first free port (8080+),
//    prints the URL and opens the default browser.
//  * Keeps running in the console window until the user closes it / Ctrl+C.
//
// Flags: --port <n>  --no-browser        Environment: TSUMEGO_PORT, TSUMEGO_NO_OPEN=1
import http from 'node:http'
import { spawn } from 'node:child_process'
import { startServer } from './serve.mjs'

const args = process.argv.slice(2)
const noBrowser = args.includes('--no-browser') || process.env.TSUMEGO_NO_OPEN === '1'
let wanted = Number(process.env.TSUMEGO_PORT || 8080)
const portIdx = args.indexOf('--port')
if (portIdx >= 0 && args[portIdx + 1]) wanted = Number(args[portIdx + 1])
if (!Number.isInteger(wanted) || wanted < 1 || wanted > 65535) wanted = 8080

function probe(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 900 }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { if (body.length < 4096) body += chunk })
      res.on('end', () => resolve(res.statusCode === 200 && /Tsumego/.test(body)))
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => { req.destroy(); resolve(false) })
  })
}

function openBrowser(url) {
  if (noBrowser) return
  try {
    let cmd, cmdArgs
    if (process.platform === 'win32') { cmd = 'cmd'; cmdArgs = ['/c', 'start', '', url] }
    else if (process.platform === 'darwin') { cmd = 'open'; cmdArgs = [url] }
    else { cmd = 'xdg-open'; cmdArgs = [url] }
    const child = spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true, windowsHide: true })
    child.on('error', () => {
      console.log(`Could not open a browser automatically. Open it manually: ${url}`)
    })
    child.unref()
  } catch (e) {
    console.log(`Could not open a browser automatically. Open it manually: ${url}`)
  }
}

async function main() {
  // 1) Already running? (e.g. the batch file was double-clicked twice)
  if (await probe(wanted)) {
    const url = `http://127.0.0.1:${wanted}/`
    console.log('')
    console.log(`  Tsumego Trainer is already running at: ${url}`)
    console.log('  Reopening it in your browser...')
    console.log('')
    openBrowser(url)
    // Give the browser command a moment to be dispatched, then exit.
    setTimeout(() => process.exit(0), 800)
    return
  }

  // 2) Start the static server; if the port is taken by something else, try next ports.
  let running = null
  let seenClient = false
  let shutdownTimer = null
  let shuttingDown = false

  function stop(code = 0) {
    if (shuttingDown) return
    shuttingDown = true
    if (shutdownTimer) { clearTimeout(shutdownTimer); shutdownTimer = null }
    try { if (running) running.server.close() } catch (e) { /* ignore */ }
    process.exit(code)
  }

  // The page keeps an SSE connection open while it is displayed. Once at least
  // one tab has connected, wait a short grace period after the last connection
  // drops (covers a page reload), then exit — which closes the batch window.
  function handleLiveClients(count) {
    if (shuttingDown) return
    if (count > 0) {
      seenClient = true
      if (shutdownTimer) { clearTimeout(shutdownTimer); shutdownTimer = null }
      return
    }
    if (seenClient && !shutdownTimer) {
      shutdownTimer = setTimeout(() => {
        shutdownTimer = null
        console.log('')
        console.log('  Last Tsumego tab/window closed - stopping the local server.')
        stop(0)
      }, 1500)
    }
  }

  for (let i = 0; i < 20 && wanted + i <= 65535; i += 1) {
    try {
      running = await startServer(wanted + i, { onLiveClients: handleLiveClients, liveSignal: true })
      break
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e
    }
  }
  if (!running) {
    console.error('Could not find a free port (tried 20 ports starting at ' + wanted + ').')
    process.exit(1)
  }

  const url = `http://127.0.0.1:${running.port}/`
  console.log('')
  console.log('  Tsumego Trainer is running at:  ' + url)
  console.log('')
  console.log('  This window closes automatically when the last Tsumego tab is closed.')
  console.log('  Reloading the page is fine. Press Ctrl+C to stop the server earlier.')
  console.log('')
  openBrowser(url)

  process.on('SIGINT', () => stop(0))
  process.on('SIGTERM', () => stop(0))
}

main().catch((e) => {
  console.error('Failed to start Tsumego Trainer: ' + (e && e.message ? e.message : e))
  process.exit(1)
})
