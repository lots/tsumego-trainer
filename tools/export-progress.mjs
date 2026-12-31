#!/usr/bin/env node
// Convert the app's full backup JSON (Settings → Export backup) into a portable
// tsumego.progress JSON. Pass --collection to attach the bundle reference and
// per-attempt problem hashes; use --profile to export selected profiles only.
//
//   node tools/export-progress.mjs --backup backup.json --out progress.json
//                                  [--collection exports/my-collection] [--profile "Player 1"]
import fs from 'node:fs'
import path from 'node:path'
import { portableProgressFromBackup, readCollectionBundle, problemHashesFromBundle } from './interchange.mjs'
import { parseArgs } from './cli-args.mjs'

const a = parseArgs(process.argv.slice(2))
if (!a.backup || a.help) {
  console.log('Usage: node tools/export-progress.mjs --backup <app-backup.json> --out <progress.json> [--collection <bundle>] [--profile <name-or-id>]…')
  process.exit(a.help ? 0 : 1)
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
try {
  const backup = readJson(a.backup)
  let collectionRef = null
  let problemHashes = null
  if (typeof a.collection === 'string') {
    const bundle = readCollectionBundle(a.collection)
    collectionRef = { id: bundle.collection.id, bundleVersion: bundle.collection.bundleVersion }
    problemHashes = problemHashesFromBundle(bundle)
  }
  const filter = a.profile == null ? null : [].concat(a.profile).flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean)
  const { doc, warnings } = portableProgressFromBackup(backup, { collectionRef, problemHashes, profileFilter: filter })
  const out = path.resolve(a.out || 'portable-progress.json')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(doc, null, 2) + '\n', 'utf8')
  console.log(`exported ${doc.profiles.length} profile(s), ${doc.profiles.reduce((n, p) => n + p.attempts.length, 0)} attempt event(s) -> ${out}`)
  if (collectionRef) console.log(`  collection: ${collectionRef.id} · ${collectionRef.bundleVersion}`)
  else console.log('  collection: (not attached — pass --collection to record problem hashes)')
  for (const w of warnings.slice(0, 10)) console.log(`  warning: ${w}`)
  if (warnings.length > 10) console.log(`  … and ${warnings.length - 10} more warnings`)
} catch (e) {
  console.error(`export-progress failed: ${e.message}`)
  process.exit(1)
}
