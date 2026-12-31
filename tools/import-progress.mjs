#!/usr/bin/env node
// Merge a portable tsumego.progress JSON into an app backup JSON as NEW profiles.
// Existing profiles are untouched (imported names get a " (imported)" suffix on
// collision). Import the resulting backup with Settings → Import backup.
//
//   node tools/import-progress.mjs --progress progress.json --backup target-backup.json
//                                  [--collection exports/my-collection] [--out merged-backup.json] [--dry-run]
import fs from 'node:fs'
import path from 'node:path'
import { mergePortableProgressIntoBackup, readCollectionBundle, problemHashesFromBundle } from './interchange.mjs'
import { parseArgs } from './cli-args.mjs'

const a = parseArgs(process.argv.slice(2))
if (!a.progress || !a.backup || a.help) {
  console.log('Usage: node tools/import-progress.mjs --progress <progress.json> --backup <target-app-backup.json> [--collection <bundle>] [--out <merged-backup.json>] [--dry-run]')
  process.exit(a.help ? 0 : 1)
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
try {
  const doc = readJson(a.progress)
  const backup = readJson(a.backup)
  let problemHashes = null
  let collectionRef = null
  if (typeof a.collection === 'string') {
    const bundle = readCollectionBundle(a.collection)
    collectionRef = { id: bundle.collection.id, bundleVersion: bundle.collection.bundleVersion }
    problemHashes = problemHashesFromBundle(bundle)
  }
  const { backup: merged, report } = mergePortableProgressIntoBackup(backup, doc, { problemHashes, collectionRef })
  console.log(`profiles added: ${report.profilesAdded}`)
  console.log(`attempts imported: ${report.attemptsImported}; skipped unresolved: ${report.attemptsSkippedUnresolved}; hash mismatch: ${report.attemptsSkippedHashMismatch}; duplicate: ${report.attemptsSkippedDuplicate}; over 500 cap: ${report.attemptsDroppedOverLimit}`)
  console.log(`scheduling cards imported: ${report.cardsImported}`)
  for (const w of report.warnings.slice(0, 10)) console.log(`  warning: ${w}`)
  if (report.warnings.length > 10) console.log(`  … and ${report.warnings.length - 10} more warnings`)
  if (!problemHashes) console.log('  note: no --collection bundle supplied; problem ids were not hash-checked')
  if (a['dry-run']) {
    console.log('dry run — nothing was written')
  } else {
    const out = path.resolve(a.out || 'merged-backup.json')
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, JSON.stringify(merged, null, 2) + '\n', 'utf8')
    console.log(`wrote merged backup -> ${out}`)
    console.log('Import it in the target app via Settings → Import backup.')
  }
} catch (e) {
  console.error(`import-progress failed: ${e.message}`)
  process.exit(1)
}
