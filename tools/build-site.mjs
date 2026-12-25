#!/usr/bin/env node
// Assemble a clean, self-contained static site in dist/ (deploy this folder).
// This repository ships without a puzzle collection, so problems/ must be built
// locally first (see README > Problem data).
//   node tools/build-site.mjs   (run `node tools/build.mjs` first)
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const DIST = path.join(ROOT, 'dist')

function copy(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
}

const dataFile = path.join(ROOT, 'problems', 'problems-data.js')
if (!fs.existsSync(dataFile)) {
  console.error([
    'No puzzle data found at problems/problems-data.js.',
    'This repository ships without a puzzle collection.',
    'Import a compatible SGF set first (see README > Problem data), e.g.:',
    '  node tools/import.mjs --source "<your SGF folder>" --limit 100',
  ].join('\n'))
  process.exit(1)
}

fs.rmSync(DIST, { recursive: true, force: true })
fs.mkdirSync(DIST, { recursive: true })

const files = ['index.html', 'app.js', 'styles.css', 'LICENSE']
for (const f of files) {
  const src = path.join(ROOT, f)
  if (!fs.existsSync(src)) { console.error(`missing ${f} — run node tools/build.mjs first`); process.exit(1) }
  copy(src, path.join(DIST, f))
}
// Everything the app reads: the generated data bundle, manifest and SGF snapshot
// for whatever set(s) the local importer produced.
fs.cpSync(path.join(ROOT, 'problems'), path.join(DIST, 'problems'), { recursive: true })
// A short deploy note travels with the artifact.
fs.writeFileSync(path.join(DIST, 'DEPLOY.md'), [
  '# Tsumego Trainer — static build',
  '',
  'Deploy this folder to any static host (GitHub Pages, Netlify, Cloudflare Pages, …).',
  'Entry point: index.html. No server, no build step, no external requests.',
  '',
  'Progress is stored in each visitor’s browser localStorage. Export/Import is in Settings.',
  'For cross-device sync you would need to add a backend later.',
  '',
  'This build contains the puzzle data that was present in problems/ at build time.',
  'Puzzle content is not covered by the app’s MIT licence — make sure you have the',
  'right to redistribute it before publishing.',
  '',
].join('\n'), 'utf8')

const size = fs.readdirSync(DIST, { recursive: true }).reduce((sum, f) => {
  try { return sum + fs.statSync(path.join(DIST, f)).size } catch (e) { return sum }
}, 0)
console.log(`built static site: dist/  (${(size / 1024).toFixed(0)} KB)`)
