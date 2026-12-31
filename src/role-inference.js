// Heuristic attacker/defender inference for the board report.
//
// "Attacker" = the side trying to kill/capture; "defender" = the side trying
// to live/save/escape. This is only an inference from the text and setup that
// the app has — not a rules-engine proof. Priority:
//   1. task / prompt wording (strongest signal),
//   2. extra explanations attached to success-marked nodes,
//   3. count of setup stones: the side with more stones is guessed to be the
//      attacker, the side with fewer stones the defender,
//   4. otherwise unclear.
// If a cue mentions both colours, that cue is treated as ambiguous and skipped.

const WORD = { B: 'black', W: 'white' }
const OTHER = { B: 'W', W: 'B' }
const COLORS = ['B', 'W']

const normalize = (text) => String(text || '')
  .replace(/[’‘]/g, "'")
  .replace(/\s+/g, ' ')
  .toLowerCase()

// Words that may sit between a colour and its life/death outcome:
// "Black's stones are captured", "Black would be dead", "White can escape".
// Deliberately does not cross another colour word or a sentence boundary.
const AUX = '(?:\\s+(?:is|are|was|were|will|would|could|can|cannot|can\'t|may|might|must|should|shall|has|have|had|be|been|being|still|already|eventually|also|just|likely|probably|surely|soon|later|to))*'
const PROMPT_OUTCOMES = 'live|lives|living|alive|survive|survives|survived|escape|escapes|escaped|connect|connects|connected|defend|defends|defended|save|saves|saved|dead|dies|died|captured|can\'t live|cannot live|can\'t escape|cannot escape'
const COMMENT_OUTCOMES = 'dead|dies|died|alive|lives|living|captured|can\'t live|cannot live|can\'t escape|cannot escape|survive|survives|survived|escape|escapes|escaped|would be dead'

function colorOutcomeCue(text, color, outcomes) {
  const w = WORD[color]
  // The optional noun is what lets "White's stones are captured" and
  // "Black's group is dead" read as outcomes, while "White can capture two
  // stones" (a move, not an outcome) does not.
  const noun = '(?:\\s+(?:outside\\s+)?(?:stones?|groups?))?'
  return new RegExp(`\\b${w}(?:'s)?${noun}${AUX}\\s+(?:${outcomes})\\b`).test(text)
}

function cleanPrompt(text) {
  return normalize(text)
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b(?:black|white)\s+to\s+play\b\.?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function successComments(puzzle) {
  const out = []
  const seen = new Set()
  const root = puzzle.root
  if (!root) return out
  ;(function walk(node) {
    if (!node || seen.has(node)) return
    seen.add(node)
    const meta = puzzle.meta && typeof puzzle.meta.get === 'function' ? puzzle.meta.get(node) : null
    if (meta && meta.cls === 'success') {
      const text = String(meta.comment || '')
        .replace(/^(?:this is\s+also\s+correct|also\s+correct|correct)\b[\s.,:;!-]*/i, '')
        .trim()
      if (text) out.push(text)
    }
    for (const child of node.children || []) walk(child)
  })(root)
  return out
}

/** Defender colour(s) mentioned as losing/surviving/being attacked in the prompt. */
function promptDefenderCues(prompt, toPlay) {
  const t = prompt
  const defs = new Set()
  if (!t) return defs
  for (const c of COLORS) {
    const w = WORD[c]
    const o = OTHER[c]
    // A named colour living, dying, escaping, connecting or defending: that
    // colour is normally the side whose group is at stake (the defender).
    if (colorOutcomeCue(t, c, PROMPT_OUTCOMES)) defs.add(c)
    // ...or a named target of capture/kill/attack is the defender.
    if (new RegExp(`\\b(?:capture|kill|attack)\\b[^.]{0,40}\\b${w}\\b`).test(t)) defs.add(c)
    // "Prevent White from ..." means the speaker's colour (the other one) defends.
    if (new RegExp(`\\bprevent\\s+${w}\\s+from\\b`).test(t)) defs.add(o)
    // "Separate Black's stones" puts Black on the defensive.
    if (new RegExp(`\\bseparate\\s+${w}(?:'s)?\\b`).test(t)) defs.add(c)
  }
  if (!defs.size) {
    // An unqualified objective is normally about the player being asked.
    if (/\b(?:capture|kill|attack)\b/.test(t)) defs.add(OTHER[toPlay])
    else if (/\b(?:live|lives|alive|survive|escape|connect|defend|save)\b/.test(t)) defs.add(toPlay)
  }
  return defs
}

/** Defender colour(s) stated by life/death outcome wording in success comments. */
function commentDefenderCues(comments) {
  const t = normalize(comments.join(' . '))
  const defs = new Set()
  if (!t) return defs
  for (const c of COLORS) {
    const w = WORD[c]
    if (colorOutcomeCue(t, c, COMMENT_OUTCOMES)) defs.add(c)
  }
  return defs
}

/**
 * @param {object} puzzle buildPuzzle() result
 * @returns {{attacker:'B'|'W'|null, defender:'B'|'W'|null, basis:'prompt'|'comments'|'setup'|'unclear'}}
 */
export function inferRoles(puzzle) {
  const toPlay = puzzle && puzzle.toPlay === 'W' ? 'W' : 'B'
  const promptSet = promptDefenderCues(cleanPrompt(puzzle && puzzle.prompt), toPlay)
  if (promptSet.size === 1) {
    const defender = [...promptSet][0]
    return { attacker: OTHER[defender], defender, basis: 'prompt' }
  }
  const commentSet = commentDefenderCues(successComments(puzzle || {}))
  if (commentSet.size === 1) {
    const defender = [...commentSet][0]
    return { attacker: OTHER[defender], defender, basis: 'comments' }
  }
  let black = 0
  let white = 0
  for (const stone of (puzzle && puzzle.setup) || []) {
    if (stone.color === 'B') black += 1
    else if (stone.color === 'W') white += 1
  }
  if (black !== white) {
    const defender = black > white ? 'W' : 'B'
    return { attacker: OTHER[defender], defender, basis: 'setup' }
  }
  return { attacker: null, defender: null, basis: 'unclear' }
}
