import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { STRINGS, translate, resolveLang, formatDueDelay } from '../src/i18n.js'

const ROOT = path.resolve(import.meta.dirname, '..')

test('English and Chinese dictionaries have the same keys and placeholders', () => {
  const en = Object.keys(STRINGS.en).sort()
  const zh = Object.keys(STRINGS.zh).sort()
  assert.deepEqual(en, zh)
  const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of en) {
    assert.deepEqual(placeholders(STRINGS.en[k]), placeholders(STRINGS.zh[k]), `placeholders differ for ${k}`)
    assert.ok(String(STRINGS.en[k]).length > 0, `empty en string: ${k}`)
    assert.ok(String(STRINGS.zh[k]).length > 0, `empty zh string: ${k}`)
  }
})

test('every static t() key used in the app exists in both dictionaries', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8')
  const keys = new Set()
  for (const m of src.matchAll(/\bt\('([a-zA-Z0-9_]+)'/g)) {
    if (m[1] === 'rating') continue // dynamic: 'rating' + ratingKey(...)
    keys.add(m[1])
  }
  for (const k of keys) {
    assert.ok(k in STRINGS.en, `missing en key: ${k}`)
    assert.ok(k in STRINGS.zh, `missing zh key: ${k}`)
  }
  // dynamic rating keys used via 'rating' + ratingKey(...)
  for (const r of ['Again', 'Hard', 'Good', 'Easy']) {
    assert.ok(('rating' + r) in STRINGS.en && ('rating' + r) in STRINGS.zh)
  }
  assert.ok(keys.size > 80)
})

test('translate substitutes variables and falls back sensibly', () => {
  assert.equal(translate('en', 'practiced', { n: 3, total: 100 }), '3 / 100 practiced')
  assert.equal(translate('zh', 'practiced', { n: 3, total: 100 }), '已练 3 / 100')
  assert.equal(translate('en', 'missing-key-xyz'), 'missing-key-xyz')
  assert.equal(translate('fr', 'ratingGood'), 'Good')
  assert.equal(resolveLang('zh', 'en-US'), 'zh')
  assert.equal(resolveLang('en', 'zh-CN'), 'en')
  assert.equal(resolveLang('auto', 'zh-CN'), 'zh')
  assert.equal(resolveLang('auto', 'en-US'), 'en')
  assert.equal(resolveLang('auto', 'fr-FR'), 'en')
  assert.equal(formatDueDelay('en', 30000), '1 min')
  assert.equal(formatDueDelay('en', 86400000), '1 d')
  assert.equal(formatDueDelay('zh', 86400000), '1 天')
})
