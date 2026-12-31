#!/usr/bin/env node
// Export the active local dataset as a portable tsumego.collection folder:
//   collection.json + taxonomy.json + raw SGFs + licence files + checksums.sha256
// The history is NOT included; export progress separately if wanted.
//
//   node tools/export-collection.mjs --out exports/my-collection [--problems problems]
//                                    [--id my-collection] [--name "My collection"] [--force]
import path from 'node:path'
import { exportCollectionBundle } from './interchange.mjs'
import { parseArgs } from './cli-args.mjs'

const a = parseArgs(process.argv.slice(2))
if (!a.out || a.help) {
  console.log('Usage: node tools/export-collection.mjs --out <folder> [--problems <dir>] [--id <id>] [--name <title>] [--force]')
  process.exit(a.help ? 0 : 1)
}
try {
  const res = exportCollectionBundle({
    problemsDir: a.problems || 'problems',
    outDir: a.out,
    id: typeof a.id === 'string' ? a.id : undefined,
    name: typeof a.name === 'string' ? a.name : undefined,
    force: !!a.force,
  })
  const c = res.collection
  console.log(`exported ${res.count} problems -> ${res.outDir}`)
  console.log(`  id: ${c.id}`)
  console.log(`  collections: ${c.collections.map((g) => `${g.id} (${g.count})`).join(', ')}`)
  console.log(`  bundleVersion: ${c.bundleVersion}`)
  console.log('  history: NOT included')
} catch (e) {
  console.error(`export-collection failed: ${e.message}`)
  process.exit(1)
}
