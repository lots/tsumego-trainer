import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { startServer } from '../tools/serve.mjs'

const DATA_FILE = path.resolve(import.meta.dirname, '..', 'problems', 'problems-data.js')

function openLive(port) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/__live' }, (res) => {
      res.on('error', () => {})
      res.on('data', () => {})
      resolve({ req, res })
    })
    req.on('error', reject)
  })
}

function waitForCount(counts, n, timeout = 2500) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const check = () => {
      if (counts.length && counts[counts.length - 1] === n) return resolve()
      if (Date.now() - started > timeout) return reject(new Error(`timeout waiting for live count ${n}; saw [${counts.join(', ')}]`))
      setTimeout(check, 15)
    }
    check()
  })
}

test('static server serves the app and, when installed, the generated problem data', async () => {
  const { server, port } = await startServer(0)
  try {
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text()
    assert.match(html, /Tsumego/)
    assert.equal(html.includes('__TSUMEGO_LIVE__'), false, 'plain server does not inject the live marker')
    const js = await fetch(`http://127.0.0.1:${port}/app.js`)
    assert.equal(js.status, 200)
    if (fs.existsSync(DATA_FILE)) {
      const res = await fetch(`http://127.0.0.1:${port}/problems/problems-data.js`)
      assert.equal(res.status, 200)
      assert.match(await res.text(), /TSUMEGO_DATA/)
    }
    const missing = await fetch(`http://127.0.0.1:${port}/does-not-exist`)
    assert.equal(missing.status, 404)
  } finally {
    server.close()
  }
})

test('liveSignal mode injects the live-close marker only into index.html', async () => {
  const { server, port } = await startServer(0, { liveSignal: true })
  try {
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text()
    assert.equal(html.includes('window.__TSUMEGO_LIVE__=1'), true)
    const js = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text()
    assert.equal(js.includes('__TSUMEGO_LIVE__=1'), false, 'only the HTML marker is injected')
  } finally {
    server.close()
  }
})

test('live presence channel reports client count (one tab closing leaves the other; reload reconnects)', async () => {
  const counts = []
  const { server, port, liveClients } = await startServer(0, { onLiveClients: (n) => counts.push(n) })
  try {
    assert.equal(liveClients(), 0)
    const a = await openLive(port)
    assert.match(a.res.headers['content-type'], /text\/event-stream/)
    await waitForCount(counts, 1)
    const b = await openLive(port)
    await waitForCount(counts, 2)
    // closing one tab leaves the other connected
    a.req.destroy()
    await waitForCount(counts, 1)
    assert.equal(liveClients(), 1)
    // "reload": the last client goes away, then a new one connects
    b.req.destroy()
    await waitForCount(counts, 0)
    const c = await openLive(port)
    await waitForCount(counts, 1)
    c.req.destroy()
    await waitForCount(counts, 0)
    assert.equal(liveClients(), 0)
  } finally {
    server.close()
  }
})
