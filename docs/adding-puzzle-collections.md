# Adding puzzle collections

Maintainer guide for loading SGF problem sets into your **local** copy of Tsumego
Trainer. The public repository ships **without** puzzle data; `problems/` is
gitignored and must never be committed or published without redistribution rights.

There are two importers:

| Importer | Use it for |
|---|---|
| `tools/import-ggg.mjs` | The canonical **Go Game Guru Weekly Go Problems** set — 420 problems in three collections (easy / intermediate / hard). This is what the README's Quick start uses. |
| `tools/import.mjs` | Any other SGF folder (success markers; either colour; line or tree; `--profile answer-line` for answer-only books). The in-app **Library → Import collection** runs the same core without Node. This guide covers the CLI and how to add sets. |

Both write the generated data into the gitignored `problems/` folder only.

## 1. Loading the Go Game Guru set (the standard dataset)

Full details, source revision and licence are in the README section
[“Go Game Guru collections”](../README.md#go-game-guru-collections-toolsimport-gggmjs)
and [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

```powershell
npm install
git clone --depth 1 https://github.com/gogameguru/go-problems.git C:\src\go-problems
node tools/import-ggg.mjs --source C:\src\go-problems
npm run build
npm start
```

`import-ggg.mjs` is deliberately strict: it accepts only the complete 420-file
source (140 per difficulty), replays every tree, and writes:

```
problems/
  manifest.json         # meta.collections, meta.source, meta.license, meta.credit …
  problems-data.js      # window.TSUMEGO_DATA = { meta, problems, sgf }
  ggg-easy/001.sgf … 140.sgf
  ggg-intermediate/…    ggg-hard/…
  license/CC-BY-NC-SA-4.0.txt
  ATTRIBUTION.md
```

It replaces the active dataset with those three collections. Running it again is
the supported way to regenerate the Go Game Guru dataset.

## 2. Loading another compatible SGF collection

From the repository root (Node.js required):

```powershell
# 1) dry run — scan and print counts; writes nothing
node tools/import.mjs --source "D:\sgf\my-tsumego" --set-id my-set --set-title "My tsumego" --dry-run

# 2) import it (limit = maximum accepted problems; default 100)
node tools/import.mjs --source "D:\sgf\my-tsumego" --set-id my-set --set-title "My tsumego" --limit 300

# 3) run the app
npm start            # http://127.0.0.1:8080/
```

The dry run prints how many files would be accepted plus a skip summary:

```
skipped: { parse: 0, noSuccess: 12, noSetup: 2, illegal: 2, convert: 0, other: 0 }
```

See [Troubleshooting](#7-troubleshooting) for what those mean.

### What `tools/import.mjs` accepts

It walks the source folder recursively (subfolders OK), reads bytes and auto-detects
UTF-8 / GB18030 / Big5 (`CA[big5]`), and keeps a file only when **all** of these hold:

1. It parses with `@sabaki/sgf` / `@sabaki/go-board`.
2. Both colours have setup stones.
3. The main line contains a comment classified as **success** by
   `classifyComment()` in `src/puzzle-model.js`: Chinese `恭喜`, `答对`, `佩服`, …, or
   English `Correct` / `Also correct`.
4. Every move in every branch replays legally.

**Either colour to play** (Black or White) and **one-line or branching** trees are
accepted. Wrong-answer branches are optional per node, but they are what powers
refutation feedback. Wrong leaves usually end in comments such as `被吃啦`, `失败，重来吧`,
`不对`, `不行`; the full keyword lists live in `classifyComment()`.

For answer-only books use `--profile answer-line`: the same core keeps each file's
first-child main line, drops other variations and puts `Correct` at its terminal node
(replacing a conflicting terminal comment). This is the same conversion the in-app
**Library → Import collection** dialog offers (no Node needed; data stays in the
browser's IndexedDB and sub-folder names become tags). Collections using a different
success/failure convention still need a code change (section 8).

### Options (`tools/import.mjs`)

| Option | Default | Meaning |
|---|---|---|
| `--source <dir>` | *(required)* | Folder searched recursively for `*.sgf` |
| `--limit <n>` | `100` | **Maximum** accepted problems; if fewer match, all matches are imported |
| `--profile <name>` | `strict` | `strict` = use the SGF answer tree as-is; `answer-line` = keep only the first-child main line and add `Correct` (allows White-to-play) |
| `--set-id <id>` | `local` | Set folder and id prefix: letters, digits and `-` only |
| `--set-title <title>` | `My problems` | Title shown in the UI and problem card |
| `--dry-run` | off | Scan and print counts only; nothing is written |
| `--add` | off | Merge into the existing local dataset instead of replacing it |

Exit codes: `0` on success (including a dry run); `1` for a missing source folder,
invalid options, unreadable existing data, or when no file matched at all.

### Output and ids

```
problems/
  manifest.json          # metadata + every problem's manifest entry
  problems-data.js       # what the app loads: { meta, problems, sgf }
  my-set/001.sgf
  my-set/002.sgf
  ...
```

Problem ids are `<set-id>-001`, `<set-id>-002`, … in scan order (files sorted by
basename). `index` / `label` are assigned across the whole dataset so `#12 / 300`
always refers to one problem. Existing files of the same set folder are replaced
when all files for the new import have been scanned successfully.

## 3. Loading more collections later (`--add`)

Without `--add`, a run **replaces the whole active dataset** with the one set being
imported (folders from earlier sets may remain on disk, but they drop out of
`manifest.json` / `problems-data.js` and disappear from the app).

With **`--add`**, other sets in the current dataset are kept:

```powershell
# dataset = the current Go Game Guru set + my-set
node tools/import.mjs --source "D:\sgf\my-tsumego" --set-id my-set --set-title "My tsumego" --limit 300 --add

# dataset = the same + other-set
node tools/import.mjs --source "D:\sgf\other-set" --set-id other-set --set-title "Other set" --limit 300 --add

# replace only other-set with a newer version; the Go Game Guru set and my-set stay
node tools/import.mjs --source "D:\sgf\other-set-v2" --set-id other-set --set-title "Other set" --limit 300 --add
```

Rules for `--add`:

- Give each collection a **different `--set-id`** and a descriptive `--set-title`;
  the library dialog groups the deck by set.
- If `--set-id` already exists in the dataset, **that set is replaced** and every
  other set is kept. This is the intended way to re-import an updated version of
  one collection.
- The whole dataset is renumbered (`index` / `label` 1…N) so numbering stays
  continuous; problem **ids** keep their `<set-id>-<NNN>` form.
- Everything is read before writing; a dry run or a failed scan does not touch
  your existing data.
- Existing `meta` is preserved for `--add` — including Go Game Guru's `credit`,
  `license`, `source` and `attribution` fields — and the new set is appended to
  `meta.collections` when that list exists.

> **Credits when mixing sets.** The About panel and footer render only
> `DATA.meta.credit`. `--add` keeps the existing credit (Go Game Guru), so your
> additional set's licence/attribution is **not** shown automatically. Before
> sharing or publishing a build that mixes sets, update `meta.credit`,
> `THIRD_PARTY_NOTICES.md` and any licence files yourself, and honour both
> licences. Merging different-licence data in one build may have consequences
> (e.g. CC BY-NC-SA share-alike); check before publishing.

## 4. Progress and re-imports

- Browser progress (cards, SRS schedule, performance) lives in `localStorage` and
  is keyed by **problem id**.
- Re-importing the same source with the same `--set-id` keeps the ids of problems
  that remain in the same scan order, so their progress is kept. Changing the
  source order, filters or set id can create new ids; progress for ids no longer in
  the dataset is pruned on load. Export a JSON backup from Settings first.
- To start fresh, use Settings → reset progress, or clear the site's localStorage.

## 5. Verify after importing

```powershell
npm test             # unit tests; optional sample suites skip if their data is absent
npm run build        # only needed after changing src/ (app.js is committed)
npm start            # play a few problems
npm run site         # optional: dist/ with the referenced problem sets copied in
```

`tests/data.test.mjs` runs generic checks against whatever local dataset is
installed: manifest/data agreement, embedded SGF ↔ file consistency, parse and
legality, success markers, alternating colours, seed metadata. Two suites are tied
to the **exact 420-problem Go Game Guru dataset** (ids `ggg-easy-…`):
`tests/data.test.mjs` (last test) and sample cases in `puzzle-model`, `session`,
`symmetry`, `npm run e2e` and `npm run verify:live`. The exact-dataset test skips
when the dataset has more/fewer problems; the e2e/verify-live scripts expect that
dataset and exit with a skip message when `ggg-easy-001` is absent. **Adding extra
sets changes counts/order, so run `npm run e2e` before adding sets (or adjust its
expectations for your dataset).**

`npm run site` copies only the sets referenced by `manifest.json` plus any
licence/attribution files declared in `meta` (see `tools/build-site.mjs`).

## 6. A quick example: starting from a clean clone

```powershell
git clone https://github.com/lots/tsumego-trainer.git
cd tsumego-trainer
npm install

# Option A — the standard Go Game Guru dataset
git clone --depth 1 https://github.com/gogameguru/go-problems.git ..\go-problems
node tools/import-ggg.mjs --source ..\go-problems
npm start

# Option B — your own compatible set
node tools/import.mjs --source "D:\sgf\my-tsumego" --set-id my-set --set-title "My tsumego" --limit 300

# Optional: keep both the Go Game Guru set and your own
node tools/import-ggg.mjs --source ..\go-problems     # replaces the dataset with GGG
node tools/import.mjs --source "D:\sgf\my-tsumego" --set-id my-set --set-title "My tsumego" --limit 300 --add
npm start
```

Note the order: `import-ggg.mjs` always replaces the dataset, so run it **first**
and add other sets afterwards with `--add`.

## 7. Troubleshooting

`skipped: { ... }` tells you why files were rejected:

| Bucket | Meaning | What to do |
|---|---|---|
| `noSuccess` | The main line has no comment recognised as success | Fix the SGF comment, extend `classifyComment()`'s success words, or use `--profile answer-line` |
| `noSetup` | A colour has no setup stones | Add `AB[...]` / `AW[...]` to the root |
| `illegal` | An illegal move in some branch | Inspect the logged filename/message and repair the SGF |
| `parse` / `convert` | SGF could not be parsed, or the answer-line main line could not be taken (e.g. no moves) | Repair the SGF; check the logged message |

| Symptom | Cause / fix |
|---|---|
| `Missing --source <dir>` | Pass `--source "<folder>"`; there is no built-in default collection |
| `Invalid --set-id` | Use only letters, digits and dashes, starting with a letter or digit |
| `Invalid --limit` | Use a positive integer |
| `No compatible problems found` | All files were rejected — check the `skipped` counts above |
| `Could not read the existing dataset for --add` | `problems/` is corrupt/incomplete; fix it or delete `problems/` and re-import (without `--add` it is simply replaced) |
| Imported fewer than expected | `--limit` only caps accepted problems; check `skipped` and the `--source` path. A dry run with a high `--limit` shows the real count |
| App says “Problem data not found” | `problems/problems-data.js` is missing — run an importer, then reload |
| `import-ggg.mjs` rejects the source | It requires the canonical 420-file `weekly-go-problems` layout plus the repo `LICENSE`; clone the whole repo |

## 8. Adapting the importer to a new convention

Maintainer notes; mostly in `tools/import.mjs` unless stated:

- **Success/failure words** are in `src/puzzle-model.js` → `classifyComment()`.
  A child is treated as correct when its subtree contains a success leaf.
- **White-to-play / line-only** are now supported: the shared
  `src/collection-core.js` accepts either colour and line or tree, and the session
  already switches on `puzzle.toPlay`. Answer-only books use the `answer-line`
  profile; remember the UI shows no refutation playback for such sets.
- **Other board sizes** (13×13 etc.) work when the SGF declares `SZ`; the board view
  uses the puzzle size.
- **Go Game Guru specifics** live in `tools/import-ggg.mjs` (strict file list,
  renaming ids, stripping prompt URLs, licence metadata). If the upstream repo
  changes, update that importer and re-run `npm test`.
- After changing filters: run `--dry-run`, then import/`--add`, then `npm test`.

## 9. Rights and what not to commit

- **Go Game Guru Weekly Go Problems** data is © An Younggil and David Ormerod /
  Go Game Guru, licensed **CC BY-NC-SA 4.0**: non-commercial only; credit the
  authors, link the licence and source, note changes; adaptations of the problem
  data must stay under the same licence. See
  [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) and
  [`licenses/CC-BY-NC-SA-4.0.txt`](../licenses/CC-BY-NC-SA-4.0.txt).
- Check that you may use and redistribute any other SGF collection. Its licence is
  not changed by this app's MIT licence.
- Keep `problems/` local. The repository's `.gitignore` also excludes
  `docs/screenshots/`, `docs/tsumego-assessment.md` and `tools/assessment/` (study
  material derived from the author's private collection).
- `npm run site` copies `problems/` into `dist/`; do not publish a `dist/` build
  containing puzzle data unless your licence allows it.
- Never attach original SGFs or answer screenshots to issues/PRs.
