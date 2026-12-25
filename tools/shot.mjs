// Dev helper: load the app in headless Chrome and take a screenshot.
//   node tools/shot.mjs [out.png] [width] [height]
import path from 'node:path'
import { startServer } from './serve.mjs'
import { launchAndConnect } from './cdp.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const out = process.argv[2] || 'preview/desktop.png'
const width = Number(process.argv[3] || 1440)
const height = Number(process.argv[4] || 1100)

const { server, port } = await startServer(0)
const cdp = await launchAndConnect({ url: 'about:blank', width, height })
try {
  await cdp.navigate(`http://127.0.0.1:${port}/`)
  const ok = await cdp.waitFor(`!!window.__tsumego && !!document.querySelector('svg.goban-svg')`, 15000)
  await sleep(500)
  await cdp.screenshot(out)
  const state = await cdp.evaluate(`window.__tsumego ? window.__tsumego.getState() : null`)
  const errors = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text)
  console.log('loaded:', ok, 'state:', JSON.stringify(state?.currentId), 'finished:', state?.finished, 'errors:', errors.length)
  if (errors.length) console.log(errors.join('\n'))
  console.log('saved', out)
} finally {
  await cdp.close()
  server.close()
}
