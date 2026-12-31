// Minimal Chrome DevTools Protocol helper for local UI verification.
// Spawns headless Chrome, connects to the page target, exposes evaluate /
// screenshot / mouse / keyboard helpers. No npm dependencies (Node >= 22).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitForPage(port, timeoutMs = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page
    } catch (e) { /* not up yet */ }
    await sleep(120)
  }
  throw new Error('Chrome DevTools target did not appear')
}

export async function launchAndConnect({ url, width = 1440, height = 1100, port = 0, headless = true }) {
  const chrome = CHROME_CANDIDATES.find((p) => fs.existsSync(p))
  if (!chrome) throw new Error('Chrome/Edge not found (set CHROME_PATH)')
  if (!port) port = 9400 + Math.floor(Math.random() * 300)
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsumego-chrome-'))
  const args = [
    ...(headless ? ['--headless=new'] : []),
    '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ]
  const proc = spawn(chrome, args, { stdio: 'ignore', windowsHide: true })
  proc.on('error', () => {})
  let page
  try { page = await waitForPage(port) } catch (e) { proc.kill(); throw e }

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  let seq = 0
  const pending = new Map()
  const events = []
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result)
      return
    }
    events.push(msg)
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  // Headless clicks measure a selector and click its centre ~60 ms later; a
  // running modal animation can move the button out from under the pointer.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })

  const api = {
    proc,
    send,
    async evaluate(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
      return r.result.value
    },
    async navigate(targetUrl) {
      await send('Page.navigate', { url: targetUrl })
    },
    async waitFor(expression, timeoutMs = 15000) {
      const start = Date.now()
      while (Date.now() - start < timeoutMs) {
        try { if (await api.evaluate(expression)) return true } catch (e) { /* page may be reloading */ }
        await sleep(100)
      }
      return false
    },
    async screenshot(file) {
      let lastErr = null
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
          fs.mkdirSync(path.dirname(file), { recursive: true })
          fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
          return
        } catch (e) {
          lastErr = e
          await sleep(300)
        }
      }
      throw lastErr
    },
    async mouseMove(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' })
    },
    async click(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' })
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
    },
    async clickSelector(selector) {
      const p = await api.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
      if (!p) throw new Error(`selector not found: ${selector}`)
      await sleep(60)
      await api.click(p.x, p.y)
    },
    async key(key, code, modifiers = 0) {
      const vk = { Enter: 13, Escape: 27, ' ': 32 }[key] || key.toUpperCase().charCodeAt(0)
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, modifiers })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers })
    },
    async setSize(w, h, dpr = 1, mobile = false) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile })
    },
    async reload() {
      await send('Page.reload')
      await sleep(250)
    },
    async clearStorage() {
      await api.evaluate(`localStorage.clear()`)
    },
    async close() {
      try { ws.close() } catch (e) {}
      try { proc.kill() } catch (e) {}
      await sleep(200)
      try { fs.rmSync(userDataDir, { recursive: true, force: true }) } catch (e) {}
    },
    events,
  }
  return api
}
