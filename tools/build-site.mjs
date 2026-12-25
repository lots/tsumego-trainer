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
const manifestFile = path.join(ROOT, 'problems', 'manifest.json')
if (!fs.existsSync(dataFile) || !fs.existsSync(manifestFile)) {
  console.error([
    'No puzzle data found at problems/problems-data.js.',
    'This repository ships without a puzzle collection.',
    'Import a licensed collection first (see README > Problem data), e.g.:',
    '  node tools/import-ggg.mjs --source "<clone of gogameguru/go-problems>"',
    'or:',
    '  node tools/import.mjs --source "<your SGF folder>" --limit 100',
  ].join('\n'))
  process.exit(1)
}
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
if (!Array.isArray(manifest.problems) || !manifest.problems.length) {
  console.error('problems/manifest.json has no problems — re-run the importer.')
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

// Only the pieces the app actually reads: the generated bundle, the manifest,
// the SGFs of the sets the manifest references, and any licence/attribution
// files those sets declare. Unreferenced local sets (e.g. the old tom-chuji
// study snapshot) stay out of the deployable build.
const problemsSrc = path.join(ROOT, 'problems')
const problemsDst = path.join(DIST, 'problems')
fs.mkdirSync(problemsDst, { recursive: true })
copy(dataFile, path.join(problemsDst, 'problems-data.js'))
copy(manifestFile, path.join(problemsDst, 'manifest.json'))

const setIds = [...new Set(manifest.problems.map((p) => p.set || String(p.file).split('/')[0]))]
for (const id of setIds) {
  const src = path.join(problemsSrc, id)
  if (!fs.existsSync(src)) { console.error(`missing problem set folder: problems/${id}`); process.exit(1) }
  fs.cpSync(src, path.join(problemsDst, id), { recursive: true })
}

const extras = new Set([
  manifest.meta?.license?.file,
  manifest.meta?.credit?.attributionFile,
].filter(Boolean))
for (const rel of extras) {
  const src = path.join(problemsSrc, rel)
  if (fs.existsSync(src)) copy(src, path.join(problemsDst, rel))
  else console.warn(`missing attribution/licence file: problems/${rel}`)
}
for (const rel of ['THIRD_PARTY_NOTICES.md']) {
  const src = path.join(ROOT, rel)
  if (fs.existsSync(src)) copy(src, path.join(DIST, rel))
}

// A short deploy note travels with the artifact.
const credit = manifest.meta && manifest.meta.credit
const deploy = [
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
]
if (credit) {
  deploy.push(
    `Puzzle data: ${credit.attribution} — ${credit.license}.`,
    `Source: ${credit.sourceUrl}`,
    `Licence: ${credit.licenseUrl}`,
    `Full licence text: problems/${credit.licenseFile || 'license/'}`,
    'Non-commercial use only; adaptations of the problem data must stay under the same licence.',
    '',
  )
}
fs.writeFileSync(path.join(DIST, 'DEPLOY.md'), deploy.join('\n'), 'utf8')

const size = fs.readdirSync(DIST, { recursive: true }).reduce((sum, f) => {
  try { return sum + fs.statSync(path.join(DIST, f)).size } catch (e) { return sum }
}, 0)
console.log(`built static site: dist/  (${(size / 1024).toFixed(0)} KB)`)
console.log(`problem sets: ${setIds.join(', ')}; licence: ${credit ? credit.license : 'see problems/'}`)
