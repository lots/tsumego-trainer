// The in-app puzzle editor's local save path: tools/authoring.mjs + the
// /__author/* endpoints in tools/serve.mjs. Uses temp datasets only.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { saveAuthoredPuzzle } from '../tools/authoring.mjs'
import { readAppDataset } from '../tools/interchange.mjs'
import { startServer } from '../tools/serve.mjs'

const SGF = `(;FF[4]GM[1]CA[UTF-8]SZ[19]AB[dd][de]AW[pp][pq]PL[B]C[Black to play.]
(;B[jj]
  (;W[kk];B[ll]C[Correct])
  (;W[ll];B[kk]C[Also correct.]))
(;B[kk]
  (;W[jj];B[mm]C[Black is dead.])))
`

function tmpdir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `tsumego-${tag}-`))
}

function readDataFile(dir) {
  const txt = fs.readFileSync(path.join(dir, 'problems-data.js'), 'utf8')
  return JSON.parse(txt.slice(txt.indexOf('=') + 1).trim().replace(/;\s*$/, ''))
}

test('saveAuthoredPuzzle appends problems and keeps manifest/data in sync', () => {
  const dir = tmpdir('author')
  try {
    const r1 = saveAuthoredPuzzle({ problemsDir: dir, sgfText: SGF, setId: 'my-easy', setTitle: 'My Easy', now: 1 })
    assert.deepEqual([r1.id, r1.index, r1.set, r1.setTitle, r1.file], ['my-easy-001', 1, 'my-easy', 'My Easy', 'my-easy/001.sgf'])
    assert.ok(fs.existsSync(path.join(dir, 'my-easy', '001.sgf')))
    const r2 = saveAuthoredPuzzle({ problemsDir: dir, sgfText: SGF.replace('Black to play.', 'Black to play. #2'), setId: 'my-easy', setTitle: 'ignored for existing', now: 2 })
    assert.equal(r2.id, 'my-easy-002')
    assert.equal(r2.index, 2)
    assert.equal(r2.setTitle, 'My Easy')
    const r3 = saveAuthoredPuzzle({ problemsDir: dir, sgfText: SGF, setId: 'other', setTitle: 'Other set', now: 3 })
    assert.equal(r3.id, 'other-001')
    assert.equal(r3.index, 1)

    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
    assert.equal(manifest.meta.count, 3)
    assert.deepEqual(manifest.meta.collections.map((c) => [c.id, c.title, c.count]), [['my-easy', 'My Easy', 2], ['other', 'Other set', 1]])
    assert.ok(manifest.meta.generator && manifest.meta.seed && Number.isFinite(manifest.meta.seed.sourceFiles))
    assert.equal(manifest.problems.length, 3)
    assert.equal(manifest.problems[0].id, 'my-easy-001')
    assert.equal(manifest.problems[0].source.title, 'Puzzle editor')
    assert.ok(manifest.problems[0].sha1 && manifest.problems[0].sha256)
    const d = readDataFile(dir)
    assert.equal(d.problems.length, 3)
    assert.equal(d.meta.count, 3)
    assert.ok(d.sgf['my-easy-001'].includes('Correct'))
    assert.equal(d.sgf['other-001'], d.sgf['my-easy-001'])
    const ds = readAppDataset(dir)
    assert.equal(ds.manifest.problems.length, 3)
    assert.equal(ds.sgfById.get('my-easy-002'), fs.readFileSync(path.join(dir, 'my-easy', '002.sgf'), 'utf8'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('saveAuthoredPuzzle rejects incompatible SGFs and bad ids without writing', () => {
  const dir = tmpdir('author-bad')
  try {
    assert.throws(() => saveAuthoredPuzzle({ problemsDir: dir, sgfText: '(;FF[4]GM[1]SZ[19]AB[dd]AW[pp];B[jj];W[kk];B[ll])', setId: 'x', setTitle: 'X' }), /success marker/i)
    assert.throws(() => saveAuthoredPuzzle({ problemsDir: dir, sgfText: SGF, setId: 'bad id!', setTitle: 'X' }), /set id/i)
    assert.throws(() => saveAuthoredPuzzle({ problemsDir: dir, sgfText: SGF, setId: 'newset' }), /title/i)
    assert.equal(fs.existsSync(path.join(dir, 'manifest.json')), false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the local server exposes /__author/status and POST /__author/save', async () => {
  const dir = tmpdir('author-http')
  const { server, port } = await startServer(0, { problemsDir: dir })
  try {
    const status = await fetch(`http://127.0.0.1:${port}/__author/status`).then((r) => r.json())
    assert.deepEqual(status, { ok: true, authoring: true })
    const res = await fetch(`http://127.0.0.1:${port}/__author/save`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sgfText: SGF, setId: 'http-set', setTitle: 'HTTP set' }),
    })
    const body = await res.json()
    assert.equal(res.status, 200)
    assert.equal(body.ok, true)
    assert.equal(body.id, 'http-set-001')
    assert.equal(body.count, 1)
    const ds = readAppDataset(dir)
    assert.equal(ds.manifest.problems.length, 1)
    assert.equal(ds.manifest.problems[0].setTitle, 'HTTP set')
    // a non-POST request is refused; an invalid SGF returns a JSON error
    assert.equal((await fetch(`http://127.0.0.1:${port}/__author/save`)).status, 405)
    const bad = await fetch(`http://127.0.0.1:${port}/__author/save`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sgfText: 'nope', setId: 'x' }),
    })
    assert.equal(bad.status, 400)
    assert.equal((await bad.json()).ok, false)
    // bad origin is forbidden
    const forbidden = await fetch(`http://127.0.0.1:${port}/__author/save`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' },
      body: JSON.stringify({ sgfText: SGF, setId: 'x', setTitle: 'x' }),
    })
    assert.equal(forbidden.status, 403)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
