import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { APP_NAME, APP_VERSION } from '../src/version.js'

const ROOT = path.resolve(import.meta.dirname, '..')

test('visible app name/version exist and match package.json', () => {
  assert.equal(APP_NAME, 'Tsumego Trainer')
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/)
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.version, APP_VERSION)
  assert.equal(pkg.name, 'tsumego-trainer')
})

test('the footer renders the current user and app version', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8')
  assert.match(src, /class="footer-who"/)
  assert.match(src, /currentUserLabel/)
  assert.match(src, /APP_NAME.*APP_VERSION|APP_VERSION.*APP_NAME/)
  assert.match(src, /v\$\{esc\(APP_VERSION\)\}/)
  assert.equal(src.includes("t('version')"), false, 'stale i18n version string is no longer used')
})
