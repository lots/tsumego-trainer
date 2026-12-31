import test from 'node:test'
import assert from 'node:assert/strict'
import { inferRoles } from '../src/role-inference.js'

function fakePuzzle({ prompt = '', toPlay = 'B', black = 0, white = 0, comments = [] } = {}) {
  const meta = new Map()
  const root = { data: {}, children: [] }
  meta.set(root, { cls: 'neutral', comment: prompt, hasPositive: false })
  for (const comment of comments) {
    const node = { data: {}, children: [] }
    meta.set(node, { cls: 'success', comment, hasPositive: true })
    root.children.push(node)
  }
  const setup = [
    ...Array.from({ length: black }, () => ({ color: 'B' })),
    ...Array.from({ length: white }, () => ({ color: 'W' })),
  ]
  return { prompt, toPlay, setup, root, meta }
}

test('prompt cues identify the side whose stones are the target as defender', () => {
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: "Can you find a way to capture White's two stones?" })), { attacker: 'B', defender: 'W', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'How can Black attack White A?' })), { attacker: 'B', defender: 'W', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'How can Black live?' })), { attacker: 'W', defender: 'B', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'How can Black connect his all stones?' })), { attacker: 'W', defender: 'B', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'How can Black prevent White from capturing at A while also winning the capturing race between B and C?' })), { attacker: 'W', defender: 'B', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: "White just played at A, to separate Black's stones. How can you foil her plan?" })), { attacker: 'W', defender: 'B', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'How should Black defend against White A?' })), { attacker: 'W', defender: 'B', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'If White A had been at B, Black would be dead. How about now?' })), { attacker: 'W', defender: 'B', basis: 'prompt' })
})

test('generic task wording uses the player to move', () => {
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'How can Black capture the cutting stones?' })), { attacker: 'B', defender: 'W', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'Can you capture the cutting stones?', toPlay: 'W' })), { attacker: 'W', defender: 'B', basis: 'prompt' })
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: "Can you find a way to live?", toPlay: 'W' })), { attacker: 'B', defender: 'W', basis: 'prompt' })
})

test('prompt boilerplate is ignored; the source URL and "to play" add no role', () => {
  assert.deepEqual(inferRoles(fakePuzzle({ prompt: 'Black to play. https://gogameguru.com/ How can Black deal with White A?', black: 3, white: 1 })), { attacker: 'B', defender: 'W', basis: 'setup' })
})

test('success comments can supply an outcome cue when the prompt is empty', () => {
  assert.deepEqual(inferRoles(fakePuzzle({ comments: ['Correct. White is dead.'] })), { attacker: 'B', defender: 'W', basis: 'comments' })
  assert.deepEqual(inferRoles(fakePuzzle({ comments: ['Black lives in seki.'] })), { attacker: 'W', defender: 'B', basis: 'comments' })
  assert.deepEqual(inferRoles(fakePuzzle({ comments: ['Also correct. White can capture two stones at A next, but the corner was already alive, so those two stones weren\'t very important.'] })), { attacker: null, defender: null, basis: 'unclear' })
})

test('conflicting comments are not trusted; setup majority is the fallback', () => {
  assert.deepEqual(inferRoles(fakePuzzle({ comments: ['White is dead.', 'Black is dead.'], black: 4, white: 2 })), { attacker: 'B', defender: 'W', basis: 'setup' })
  assert.deepEqual(inferRoles(fakePuzzle({ comments: ['White is dead.', 'Black is dead.'], black: 2, white: 2 })), { attacker: null, defender: null, basis: 'unclear' })
})

test('setup-size fallback guesses the smaller side as defender', () => {
  assert.deepEqual(inferRoles(fakePuzzle({ black: 4, white: 2 })), { attacker: 'B', defender: 'W', basis: 'setup' })
  assert.deepEqual(inferRoles(fakePuzzle({ black: 2, white: 5 })), { attacker: 'W', defender: 'B', basis: 'setup' })
  assert.deepEqual(inferRoles(fakePuzzle({ black: 2, white: 2 })), { attacker: null, defender: null, basis: 'unclear' })
})
