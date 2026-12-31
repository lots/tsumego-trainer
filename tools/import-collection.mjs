#!/usr/bin/env node
// Validate a tsumego.collection folder and install it as the app's active
// dataset (problems/ by default). This replaces the current dataset; pass
// --replace when the target problems folder already has files.
//
//   node tools/import-collection.mjs --bundle exports/my-collection [--problems problems]
//                                    [--replace] [--dry-run]
import { installCollectionBundle } from './interchange.mjs'
import { parseArgs } from './cli-args.mjs'

const a = parseArgs(process.argv.slice(2))
if (!a.bundle || a.help) {
  console.log('Usage: node tools/import-collection.mjs --bundle <folder> [--problems <dir>] [--replace] [--dry-run]')
  process.exit(a.help ? 0 : 1)
}
try {
  const res = installCollectionBundle({
    bundleDir: a.bundle,
    problemsDir: a.problems || 'problems',
    replace: !!a.replace,
    dryRun: !!a['dry-run'],
  })
  console.log(`${a['dry-run'] ? 'validated (dry run)' : 'installed'} ${res.count} problems -> ${res.outDir}`)
  console.log(`  collections: ${res.meta.collections.map((g) => `${g.id} (${g.count})`).join(', ')}`)
  if (res.meta.bundle) console.log(`  bundle: ${res.meta.bundle.id} · ${res.meta.bundle.bundleVersion}`)
  if (a['dry-run']) console.log('  nothing was written')
} catch (e) {
  console.error(`import-collection failed: ${e.message}`)
  process.exit(1)
}
