# SGF comment markers — classifier reference

The app has no custom SGF property for “this move is the answer”. Correctness is read from the
ordinary free-text comment (`C[...]`) on each node by `classifyComment()` in
[`src/puzzle-model.js`](../src/puzzle-model.js). This page lists every marker that function
recognises, with examples and the exact matching rule.

> **SGF FF[4] vs this classifier.** FF[4] is the SGF file-format standard; it defines that `C[...]`
> is a comment, nothing more. The markers below are an app convention, not part of SGF. Other SGF
> programs will simply show them as text. See the code at
> [`puzzle-model.js:15–23`](../src/puzzle-model.js#L15-L23).

## How the result is used

1. `nodeComment(node)` joins a node's `C` values and trims the text.
2. `classifyComment(comment)` returns `success`, `failure` or `neutral`.
3. `buildPuzzle()` stores `cls` on every node and a propagated `hasPositive` flag: true when the
   node **or any descendant** is `success`.
4. A clicked move is accepted when its child has `hasPositive`
   (`isCorrectChild()`); hints and “Show answer” follow the first child with `hasPositive`
   (`firstCorrectChild()`); the puzzle finishes when play reaches a `success` node.
5. Therefore a `success` marker at an internal node ends the puzzle there; any explanatory
   children below it are never played (Go Game Guru sometimes writes one).

### Precedence

| Result | Rule |
|---|---|
| `success` | `SUCCESS_RE` matches **and** `FAILURE_RE` does **not** match |
| `failure` | not success, and `FAILURE_RE` matches |
| `neutral` | neither regex matches; an empty/absent comment is also neutral |

`SUCCESS_RE` and `FAILURE_RE` are applied to the comment as a whole (case-insensitive for the
English words). A failure word vetoes a success match — this is why `Almost correct …` is not
read as a win.

## Success markers

Chinese markers may appear anywhere in the comment. English markers are anchored to the start of
the trimmed comment.

| Marker | Meaning | Where it must appear | Example `C[...]` |
|---|---|---|---|
| `恭喜` | congratulations / correct | anywhere | `恭喜答对！` |
| `答对` | answered correctly | anywhere | `您答对了！` · `成劫，恭喜答对` |
| `佩服` | “I admire it” / correct | anywhere | `恭喜答对！佩服佩服！` |
| `Correct` | correct answer | start of comment | `Correct` · `Correct. It's a ko.` |
| `Also correct` | alternative correct answer | start of comment | `Also correct.` |
| `This is also correct` | alternative correct answer | start of comment | `This is also correct.` |

Exact English pattern:

```regex
^(?:(?:this is\s+)?also\s+correct|correct)\b
```

Case-insensitive. `This is also correct.`, `Also correct, but …` and `Correct, …` all match;
`Correctly` does not (word boundary after `correct`); `Almost correct …` does not (not anchored
on a success word — and it is explicitly listed as a failure below).

### Occurrences in the current 420-problem Go Game Guru set

Measured on the generated data in this workspace (comments on nodes, including variations; not
distinct phrase variants):

| Marker | Nodes |
|---|---:|
| `Correct…` | 1855 |
| `Also correct…` | 58 |
| `This is also correct…` | 2 |
| Chinese markers (any) | 0 (they support the older tom 棋圣道场 convention) |

## Failure markers

| Marker | Language / source | Where it must appear | Example `C[...]` |
|---|---|---|---|
| `失败` | Chinese | anywhere | `失败，重来吧` |
| `没成功` | Chinese | anywhere | `双活，这次你没成功` |
| `不成功` | Chinese | anywhere | `不成功` |
| `未成功` | Chinese | anywhere | `未成功` |
| `重来` | Chinese | anywhere | `失败，重来吧` |
| `再做` | Chinese | anywhere | `请再做一遍！` |
| `再想` | Chinese | anywhere | `再想一想` |
| `换种` | Chinese | anywhere | `换种方法试试` |
| `换一种` | Chinese | anywhere | `换一种下法` |
| `不对` | Chinese | anywhere | `这样不对` |
| `不行` | Chinese | anywhere | `不行` |
| `错了` | Chinese | anywhere | `错了` |
| `被吃` | Chinese | anywhere | `被吃啦` |
| `自杀` | Chinese | anywhere | `自杀` |
| `Almost correct` | English | start of comment | `Almost correct, but Black can't atari now…` |
| `Almost got it` | English | start of comment | `Almost got it, have another go.` |
| `have another go` | English | anywhere | `Almost got it, have another go.` |
| `wrong` | English | start of comment | `Wrong move` |
| `incorrect` | English | start of comment | `Incorrect.` |
| `not correct` | English | anywhere (word-bounded) | `This is not correct.` |
| `try again` | English | anywhere | `Try again.` |

Exact English failure pattern (the Chinese alternatives are listed in the source):

```regex
^almost\s+correct\b|^almost\s+got\s+it\b|have another go|^wrong\b|^incorrect\b|\bnot correct\b|try again
```

Linked by the same `|` alternation with the Chinese words in `FAILURE_RE` at
[`puzzle-model.js:16`](../src/puzzle-model.js#L16).

### Occurrences in the current 420-problem Go Game Guru set

| Marker | Nodes |
|---|---:|
| `Almost correct…` | 4 |
| `Almost got it…` | 2 |
| `have another go` | (included in the two above) |
| all other English failure markers | 0 |
| Chinese failure markers | 0 (supported for other collections) |

## Boundary examples (why the precedence matters)

| `C[...]` | Result | Reason |
|---|---|---|
| `Correct` | success | success marker, no failure word |
| `Also correct.` | success | alternative correct line |
| `Correct. It's a ko.` | success | starts with `Correct` |
| `Almost correct, but Black can't atari now, so White lives.` | **failure** | `Almost correct` is a near miss |
| `Almost got it, have another go.` | **failure** | two failure phrases |
| `Correct. Black's unconditionally alive because White made a mistake with A.` | success | “mistake” is deliberately **not** a failure marker |
| `It's a ko, but Black can do better.` | neutral | no marker word |
| `This move is a mistake for White.` | neutral | explanatory text, not a verdict |
| `双活，这次你没成功` | failure | failure word present |
| `成劫杀，正解是无条件杀。请再做一遍！` | failure | contains “正解”, but also the failure word `再做` |
| `唯一的应手` | neutral | neither |
| *(no `C`, or empty)* | neutral | empty comment |

A node with a neutral or empty comment is not automatically wrong: in a tree that has success
markers, a child is correct when a **descendant** is `success` (`hasPositive`). The refutation
line of a wrong move may therefore be mostly unmarked prose.

## Where the classifier is used

| Place | Use |
|---|---|
| `src/puzzle-model.js` → `classifyComment`, `buildPuzzle` | parse → label every node → propagate `hasPositive` |
| `isCorrectChild()` / `firstCorrectChild()` | accept the clicked move / pick the hint or “Show answer” line |
| `src/session.js` | finish at a success node, show its comment; start refutation for wrong children |
| `tools/import-ggg.mjs`, `tools/import.mjs` | reject a problem with no success marker; validate the answer tree |
| `tests/puzzle-model.test.mjs`, `tests/data.test.mjs` | lock the marker classification and check every imported tree has a success marker |

## Maintenance

- The single source of truth is `SUCCESS_RE` / `FAILURE_RE` in
  [`src/puzzle-model.js`](../src/puzzle-model.js#L15-L16); update them together with
  `tests/puzzle-model.test.mjs`.
- After any change, run `npm test` and (with the data installed) `npm run e2e`. No SGF or
  `problems-data.js` regeneration is needed: classification happens at load time.
- The counts above describe the Go Game Guru set generated by `tools/import-ggg.mjs` at source
  revision `eee12b2e39d59dbe81a8b9eaa7d4f103978d9224` (measured 2026-12-25); they are illustrative,
  not a fixed requirement.
- Wording from a new collection that is not in this table classifies as `neutral`; add the
  phrase (and a test) rather than assuming it matches.
