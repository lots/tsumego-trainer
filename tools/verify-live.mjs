#!/usr/bin/env node
// Integration check for the auto-close lifecycle:
//   Start Tsumego.bat --no-browser --port N
//   → open http://127.0.0.1:N/ in headless Chrome
//   → reload: the server must survive the short presence grace period
//   → close Chrome: the launcher (and the cmd/batch process running it) must exit
// Usage (needs Chrome/Edge, normal process access):
//   node tools/verify-live.mjs
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { launchAndConnect } from './cdp.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
// Optional sample data is not shipped with this repo; skip cleanly on a fresh clone.
const DATA_FILE = path.join(ROOT, 'problems', 'problems-data.js')
if (!fs.existsSync(DATA_FILE) || !fs.readFileSync(DATA_FILE, 'utf8').includes('tom-chuji-001')) {
  console.log('verify-live skipped: the optional local sample puzzle set (tom-chuji ids) is not installed.')
  process.exit(0)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function probe(port, pathname = '/') {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathname, timeout: 700 }, (res) => {
      res.resume()
      resolve({ ok: res.statusCode === 200, status: res.statusCode })
    })
    req.on('error', () => resolve({ ok: false }))
    req.on('timeout', () => { req.destroy(); resolve({ ok: false }) })
  })
}

async function freePort(start = 8200) {
  for (let p = start; p < start + 200; p += 1) {
    const r = await probe(p)
    if (!r.ok && r.status === undefined) return p
  }
  throw new Error('no free port')
}

const port = await freePort(8200 + Math.floor(Math.random() * 200))
const child = spawn('cmd', ['/c', 'Start Tsumego.bat', '--no-browser', '--port', String(port)], {
  cwd: ROOT, stdio: 'ignore', windowsHide: true,
})
let exited = false
let exitCode = null
child.on('exit', (code) => { exited = true; exitCode = code })
const killTree = () => {
  if (exited) return
  try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch (e) { /* ignore */ }
}

let cdp = null
try {
  // wait for the launcher's server
  let up = false
  for (let i = 0; i < 80 && !up; i += 1) {
    await sleep(100)
    up = (await probe(port)).ok
  }
  assert.ok(up, 'batch/launcher started the local server')

  cdp = await launchAndConnect({ url: 'about:blank', width: 1200, height: 800 })
  await cdp.navigate(`http://127.0.0.1:${port}/`)
  assert.ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000), 'app boots from the launcher-served page')
  await sleep(600) // let the EventSource connect and be counted

  // reload: connection drops then reconnects; the 1.5 s grace must keep the server alive
  await cdp.reload()
  assert.ok(await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000), 'app boots after reload')
  await sleep(3300)
  assert.ok((await probe(port)).ok, 'server survives a page reload (grace period + reconnect)')

  // closing the page/browser must make the launcher exit
  await cdp.close()
  cdp = null
  const t0 = Date.now()
  while (!exited && Date.now() - t0 < 7000) await sleep(100)
  assert.ok(exited, 'launcher/batch process exit after the last tab closed')
  const closed = await probe(port)
  assert.equal(closed.ok, false, 'server stops answering after the tab closed')
  console.log(`verify-live: OK — launcher exited ${Date.now() - t0} ms after the tab closed (exit code ${exitCode}); server survived reload`)
} catch (e) {
  console.error('verify-live: FAILED —', e.message)
  process.exitCode = 1
} finally {
  if (cdp) { try { await cdp.close() } catch (e) { /* ignore */ } }
  killTree()
  await sleep(300)
  const left = await probe(port)
  if (left.ok) console.error(`verify-live: warning — port ${port} still answering after cleanup`)
}
