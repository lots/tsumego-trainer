# How to make your own tsumego collection

A practical guide for Tsumego Trainer · last checked against v0.3.14

This guide takes you from a folder of SGF files to a playable, shareable collection.
The short version is: **make valid SGF puzzles → import them → check them → (optionally)
add tags/licence → export a portable bundle**. You do not need to write code.

---

## 1. Before you start

You need:

- **Node.js** — to run the importer and export tools (`npm install` once in the project folder).
- **Tsumego Trainer** — this project folder.
- **Your SGF puzzle files** — made by you, or collected under a licence that permits reuse.
- Optional: an SGF editor such as **Sabaki**, CGoban, or your Go server's export, to create
  and inspect game trees. A plain text editor also works for small edits.

> **Rights first.** “Free to play” is not the same as “free to republish.” You may use your
> own problems, public-domain classical problems, or collections with a licence that allows
> redistribution. Record the author, source and licence for anything you share. When mixing
> with the bundled Go Game Guru set, remember its CC BY-NC-SA 4.0 terms (non-commercial,
> attribution, share-alike). See [Rights, credit and licences](#8-step-6--rights-credit-and-licences).

**One import call creates one set/collection in the app.** A set has an id like `my-easy`
and a title shown in the Library. Want Easy / Intermediate / Hard? Use three well-named
source folders and run the importer three times (details below).

---

## 2. The five-minute version

```powershell
# from the project folder
npm install

# 1) dry run — checks your files, writes nothing
node tools/import.mjs --source "D:\tsumego\my-easy" --set-id my-easy --set-title "My Tsumego · Easy" --limit 300 --dry-run

# 2) import it (use --add if you want to keep the existing collection!)
node tools/import.mjs --source "D:\tsumego\my-easy" --set-id my-easy --set-title "My Tsumego · Easy" --limit 300 --add

# 3) run the app and try it
npm start
```

Then open <http://127.0.0.1:8080/>, click **Library**, find your set and solve a few problems.
If the dry run shows fewer problems than expected, see [Troubleshooting](#10-troubleshooting).

**Shortcut — no terminal.** Use **Library → Import collection** in the app and choose
your SGF folder (recursive). The dialog previews how many files are accepted/skipped,
lets you edit the collection name/id and offers two profiles: **Strict** (existing
success-marked answer trees) and **Answer lines** (keep the first-child main line, add
a `Correct` marker; good for answer-only books). Sub-folder names become `theme` tags
(`primaryTag`), plus side/goal/difficulty tags from the prompt. Imported collections
live in this browser's IndexedDB and appear in the Library; no Node, server or upload is
needed. Imported collections can be removed again from the Library (✕ next to the row,
or **Remove collection** on the set page; confirmation clears their saved progress).
Answer-line imports keep unlabelled extra variations as
`unresolvedVariations` with `outcome: "unknown"` (tag `variation-outcome-unknown`);
problems with no prompt fall back to `GN[黑先/白先]` and `EV[...]` (e.g.
`黑先 · 做活`); only if those are unusable does the prompt become `Unknown` with tag
`goal-unknown`. Neutral terminal comments (e.g. `万年劫`) are preserved behind the
synthesized `Correct` marker, and an off-main leaf comment is kept on its placeholder.
These are placeholders for a future editor — unknown lines are not judged as answers yet.
The CLI below does the same conversion (see `--profile`).

**Shortcut — built-in editor.** For a new puzzle you can use **Library → ＋ New puzzle** instead
of writing SGF by hand. When the app runs locally (`npm start` or the Windows launcher),
**Save to Library** writes the validated SGF directly into `problems/`. A static `dist/` build
can download the SGF for the normal import command. See
[Use the built-in editor](#use-the-built-in-editor-fastest).

---

## 3. Step 1 — Choose your collection structure

A collection in this app is a **set**: for example `my-easy`, `my-intermediate`,
`my-hard`, or one set called `my-tsumego`. Each set has:

- a **set id** — letters, digits and dashes only (`my-easy`), used in generated problem ids
  (`my-easy-001`, `my-easy-002`, …);
- a **set title** — anything you like, shown in the Library and on the problem card.

Recommended folder layout on your machine:

```text
D:\tsumego\
  my-easy\            001.sgf  002.sgf  ...
  my-intermediate\    001.sgf  002.sgf  ...
  my-hard\            001.sgf  002.sgf  ...
```

- Each folder is one source for one importer call.
- The importer scans folders recursively, but **filename ordering matters**:
  files are sorted by basename, so use unique, zero-padded names (`001.sgf`, `002.sgf`, …).
- **Do not reorder or rename accepted files under the same set id after importing.** Problem
  ids are assigned in scan order; changing the order changes the ids and breaks saved progress.
- If you have an existing dataset (such as the bundled Go Game Guru set), always back up
  progress first: **Settings → Export backup**. Then use **`--add`** so the existing sets stay.

---

## 4. Step 2 — Get or make the SGF puzzles

The trainer judges a move from the SGF answer tree. A file is accepted as-is
(**strict** profile) when:

1. **Both colours have setup stones** in the root node (`AB[...]` and `AW[...]`).
2. The **main line contains a success comment** — a node on the first-child chain has a
   comment recognised as success (see [Marker words](#marker-words)).
3. **Every move in every branch is legal** when replayed: no move on an occupied point, no
   suicide, and the move colours alternate correctly.
4. It is valid SGF, one game tree per file. UTF-8 is preferred; GBK/GB18030 and Big5
   (`CA[big5]`) are detected and decoded automatically. The bundled example uses `SZ[19]`; the app also understands other
   board sizes, but 19×19 is the assumed default.

**Either colour to play** (Black or White) and **one-line or branching** trees are
accepted. For answer-only books use the **answer-line** profile (in the import dialog or
`--profile answer-line`): only the first-child main line is kept, other variations are
dropped, and its terminal node gets `C[Correct]` (replacing a conflicting terminal
comment). The result is a legal one-line puzzle; wrong moves get the generic wrong
feedback, and wrong-branch refutation playback is only available for sets that really
contain those branches.

### A minimal syntax example

This is a *structure* example, not a real tsumego — replace the stones and moves. (It passes
the importer; SGF coordinates are lowercase `a`–`s`, counted from the upper-left.)

```sgf
(;FF[4]GM[1]CA[UTF-8]SZ[19]
  AB[dd][de]AW[pp][pq]PL[B]
  C[Black to play.]
  (;B[jj]
    (;W[kk];B[ll]C[Correct])
    (;W[ll];B[kk]C[Also correct.]))
  (;B[kk]
    (;W[jj];B[mm]C[Black is dead.]))
)
```

What the parts mean:

| Part | Meaning |
|---|---|
| `AB[...]` / `AW[...]` | Black / white stones already on the board at the start |
| `PL[B]` | whose turn it is (optional for this app, but good FF[4] practice) |
| root `C[Black to play.]` | the prompt shown in the task row |
| first child `(;B[jj] …)` | the **main answer** — put the intended main line first |
| `B[kk]` after that | a **wrong branch** — a sibling of the correct move |
| `C[Correct]` / `C[恭喜答对]` | a success marker — the puzzle finishes at this node |
| `C[Also correct.]` | an alternative correct answer — accepted too |
| `C[Black is dead.]` | feedback shown after a wrong move; not a success marker |

### Marker words

The classifier reads **only `C[...]` comments** (FF[4] has no “correct answer” property).
A success node ends the puzzle; any move whose branch contains a success node is accepted.

- **Success:** `Correct`, `Also correct`, `This is also correct` (English, at the start of the
  comment), or Chinese `恭喜` / `答对` / `佩服`. The full table is in
  [sgf-comment-markers.md](sgf-comment-markers.md).
- **Failure:** `Almost correct…`, `Almost got it…`, `失败`, `重来`, `被吃啦`, … — a failure
  word vetoes a success match. Wrong-branch comments are optional, but a short explanation
  makes the app's feedback useful.
- **Do not** write a success word in a wrong branch, or a wrong move becomes “correct”.
- **For `tools/import.mjs`, the success comment must be on the last node of the main line.**
  A trailing explanation *after* `C[Correct]` makes the generic importer skip the file. Put
  extra explanation in the same comment (`C[Correct. White is dead.]`) or leave it out.
  (Go Game Guru-style files with trailing explanation are handled by `import-ggg.mjs` and by
  the portable `import-collection.mjs` path, not by `import.mjs`.)

### How the tree is played

- The **first child** of each node is the main line. After your correct move the opponent's
  first-child reply is played automatically.
- Put **wrong alternatives as sibling branches** of the correct move. Each wrong branch's
  first-child chain is replayed as the refutation, and its last comment is shown as feedback.
- **Alternative correct moves** are siblings whose subtree also ends in a success node; they
  are accepted automatically.
- The `correct` / `also correct` order matters for hints: the **first correct child** is the
  hint / Show-answer line.

### Tips for authoring

- Start from a real game position or a classic shape; set up the stones you want with `AB`/`AW`.
- Add at least one tempting wrong move as a sibling; this is what makes the trainer useful.
- Keep the main line short and clean. Put explanation into comments rather than extra nodes
  after the success marker.
- Use an SGF editor (Sabaki, CGoban, …) to draw variations and verify legality; then import.
- Escape `]` and `\` in comments (`\]`, `\\`) — an unescaped `]` ends the comment.
- Walk through the [FF[4] basics](https://www.red-bean.com/sgf/sgf4.html) once if you edit
  SGFs by hand.

### Use the built-in editor (fastest)

For the standard case — a new 19×19, black-to-play tsumego — you do not need to edit SGF text
at all. The editor is available from **Library → ＋ New puzzle**; it creates new puzzles only
(it does not edit existing bundled problems).

1. **Set up stones.** Choose the **Black**, **White** or **Erase** tool and click intersections.
   Clicking a stone of the same colour again removes it; right-click also erases. Setup stones
   are stored in the root `AB`/`AW`.
2. **Record moves.** Switch to **Record moves** and click an empty point to add the next move
   (colours alternate automatically, captures apply). To make a variation, navigate back to an
   earlier node and play a different move; it becomes a sibling branch. Navigation, Undo/Redo,
   **Make main line** and **Delete this branch** are in the Move tree panel.
3. **Write the task / comments.** At the starting position the comment box is the task prompt
   (it must not contain a success marker). At any move it is the node's comment.
4. **Mark correct answers.** Go to the end of each correct line and click **✓ Correct** (or
   **Also correct**). Leave wrong branches unmarked; the comment there is the feedback shown
   after a wrong move. Press **Clear marker** to undo a marker.
5. **Check.** The *Check before saving* panel validates against the editor’s rules (deliberately
   stricter than the importer): both colours in the setup, black to play, at least one branch
   on the main line, a success marker at the end of the main line, legal moves, and no moves
   below a Correct node. The
   *Download* / *Save* buttons enable when it says **Ready to save**.
6. **Save.** Pick an existing set or create a **New set** (set id like `my-tsumego`, and a
   title). With `npm start` / the launcher, **Save to Library** validates on the server and
   appends the problem to `problems/` (reloading the app so it appears). On a static build use
   **Download SGF** and then the normal import command.

The editor is deliberately focused: 19×19, black to play, one new puzzle at a time, with
correct/wrong comments, variations and navigation. It does not edit existing puzzles and does
not offer arbitrary SGF properties, board sizes, labels/markup or engine analysis — use
MultiGo Neo or a text editor for those, then import the SGF.

The **Save to Library** endpoint (`/__author/save`) exists only in the local Node server
(`tools/serve.mjs`), bound to `127.0.0.1`; a static-hosted `dist/` build has no such endpoint
and falls back to SGF download.

---

## 5. Step 3 — Import into Tsumego Trainer

Always dry-run first. It prints how many files were accepted and the skip buckets
(`parse`, `noSuccess`, `noSetup`, `illegal`, `convert`, `other`), and writes nothing.
Add `--profile answer-line` to test the main-line conversion for answer-only books.

```powershell
node tools/import.mjs --source "D:\tsumego\my-easy" --set-id my-easy --set-title "My Tsumego · Easy" --limit 300 --dry-run
```

Then import for real. **Use `--add` when you want to keep existing sets** (including the
bundled Go Game Guru set):

```powershell
node tools/import.mjs --source "D:\tsumego\my-easy" --set-id my-easy --set-title "My Tsumego · Easy" --limit 300 --add
```

Without `--add`, the active dataset is **replaced** by this one set — existing sets (and
their progress) disappear from the app. `--add` with an existing `--set-id` replaces just that
set.

Add a second and third set the same way (separate source folders, unique ids, each with
`--add`):

```powershell
node tools/import.mjs --source "D:\tsumego\my-intermediate" --set-id my-intermediate --set-title "My Tsumego · Intermediate" --limit 300 --add
node tools/import.mjs --source "D:\tsumego\my-hard" --set-id my-hard --set-title "My Tsumego · Hard" --limit 300 --add
```

Options:

| Option | Default | Meaning |
|---|---|---|
| `--source <dir>` | required | Folder searched recursively for `*.sgf` |
| `--limit <n>` | `100` | **Maximum** number accepted; if fewer match, all matches are imported. Only zero matches is an error. |
| `--set-id <id>` | `local` | Set id / id prefix; letters, digits, dashes only |
| `--set-title <title>` | `My problems` | Title shown in the Library and problem card |
| `--dry-run` | off | Scan and print counts; write nothing |
| `--add` | off | Keep existing sets and add this one (same set id = replace that set) |

What gets written:

```text
problems/
  manifest.json             # set, title, id, source file, stats, sha1 …
  problems-data.js          # generated bundle loaded by index.html
  my-easy/001.sgf …        # accepted files, renumbered in scan order
  my-intermediate/…
```

The generated browser bundle (`problems-data.js`) is what the app actually loads; you do not
need to edit it. `npm start` (or `npm run site` for a static build) uses it.

> **Gotcha — progress:** the app keys progress by problem id. Re-importing the same set id
> with the same files in the same order keeps progress; reordering or renaming changes ids.
> Export a backup from **Settings → Export backup** before any re-import you are unsure about.

---

## 6. Step 4 — Check the result

```powershell
npm start        # → http://127.0.0.1:8080/
```

1. Open **Library** — your set appears as its own group with its problems.
2. Solve one problem with the main line; try a wrong move and check the comment/refutation.
3. Use **Hint** and **Show answer** on at least one problem.
4. Add a second set and confirm both groups are present.

Automated checks:

```powershell
npm test         # generic data tests cover whatever dataset is installed
npm run e2e      # exact-browser flow; needs the exact 420-problem Go Game Guru set and Chrome/Edge
```

`npm run e2e` is keyed to the bundled Go Game Guru ids/counts. With a custom dataset it will
skip; `npm test` still validates data-dependent pieces that apply to any compatible dataset.
When there is no `problems/problems-data.js`, data-dependent tests skip automatically.

---

## 7. Step 5 — Optional: difficulty and type tags

Difficulty and type (e.g. 劫杀, 倒脱靴, 金鸡独立, 金柜角) are **not** inferred from the SGF
tree and not derived from comments. Treat them as editorial metadata.

- A **set** already has a title, so the simplest difficulty structure is one set per level
  (“My Tsumego · Easy”). The app's Library groups by set.
- The portable formats support per-problem metadata: a structured `difficulty`
  (`{ scale, raw, rank, basis }`), multi-label `tags`, an optional `primaryTag`, and a shared
  `taxonomy.json` (stable ids, Chinese/English labels, aliases). See
  [portable-bundles.md](portable-bundles.md) for the schema.
- When a portable collection is imported with `tools/import-collection.mjs`, these fields are
  preserved in the manifest and can be used by **Library → ＋ Virtual collection**, which
  filters tags across all problem folders. There is still no standalone tag-editor UI —
  edit the metadata files before importing if the source labels need changing.
- **The source's sub-folder names are editorial tags too.** If a collection organises
  problems into themed folders (for example a Go problem book with chapters such as
  `01 扑与倒扑的手筋`, `12 脱骨手筋`, `29 金柜角与类似形`), turn each folder into one
  stable theme tag (`seg950-ch01` … `seg950-ch29`), keep the source wording in the
  Chinese label and the exact folder name in a provenance field, and set each problem's
  **`primaryTag` to its folder tag**. Do not collapse the folder classification into the
  set title only — one collection can span dozens of categories. Other editorial
  labels (side to play, task/outcome, difficulty) can be additional multi-label tags.
- If you start tagging now: keep a shared taxonomy and never change tag ids; allow several
  tags per problem; store the source's original labels separately if you need provenance.

A minimal taxonomy sketch (place as `problems/taxonomy.json`):

```json
{
  "version": 1,
  "facets": { "outcome": {}, "technique": {}, "shape": {} },
  "tags": [
    { "id": "ko", "facet": "outcome", "labels": { "zh": "劫杀", "en": "Ko" } },
    { "id": "under-the-stones", "facet": "technique", "labels": { "zh": "倒脱靴", "en": "Under the stones" } },
    { "id": "carpenters-square", "facet": "shape", "labels": { "zh": "金柜角", "en": "Carpenter's square" } }
  ]
}
```

Per problem in a portable `collection.json`: `"tags": ["ko", "carpenters-square"]`,
optionally `"primaryTag": "ko"`. Use lowercase ASCII slugs as ids; labels are display text.

---

## 8. Step 6 — Rights, credit and licences

The importer does not collect licence metadata for you. Before you share or publish a
collection:

- **Know the rights.** Use your own problems, public-domain originals, or explicitly licensed
  sources. “Free to play” does not grant redistribution. A modern book's problems or a
  website's user-submitted puzzles may be copyrighted even if they are online.
- **Keep a credit file** with author/source/licence. For portable bundles, `collection.json`
  has `attribution`, `license`, and `credit` fields; the exporter copies referenced licence
  files into the bundle.
- **In-app credit:** the app displays only `DATA.meta.credit` (Settings → Problems & credits
  and the footer). `--add` keeps the existing dataset's credit but does **not** add your new
  set's attribution automatically, and the importer has no credit flags. Reliable route:
  create the dataset, `export-collection` it to a bundle, edit the bundle's `collection.json`
  (`license`, `credit`, `attribution`) and add the referenced files, delete its
  `checksums.sha256` (metadata changed, so the old checksum no longer matches), then
  `import-collection --replace` to regenerate the app data with the credit. The field names
  are listed in [portable-bundles.md](portable-bundles.md).
- **Mixing licences:** CC BY-NC-SA 4.0 (the Go Game Guru set) is non-commercial and
  share-alike. Adding other content creates a mixed build with combined obligations; if you
  are unsure they are compatible, keep the collections separate. Update
  `THIRD_PARTY_NOTICES.md` and licence files before sharing.
- **Never commit `problems/`** (SGFs, manifest, `problems-data.js`, licences copied there) to
  the public code repository. Build `dist/` locally for hosting; see [Publishing](#9-step-7--pack-move-or-publish).

---

## 9. Step 7 — Pack, move, or publish

### Move the collection to another app or machine — with or without history

```powershell
# export a portable collection folder (no history, ever)
node tools/export-collection.mjs --out exports/my-tsumego

# import it elsewhere (this replaces the target app's problems/ dataset)
node tools/import-collection.mjs --bundle exports/my-tsumego --replace --dry-run
node tools/import-collection.mjs --bundle exports/my-tsumego --replace
```

The folder contains `collection.json`, `taxonomy.json`, raw SGFs, licence files, attribution
and `checksums.sha256`. `import-collection` checks all of them and refuses puzzles this app
cannot judge (both setup colours, a success marker on the main line, legal moves; either
colour and line/tree accepted). It replaces the dataset — back up first.

**With attempt history:** export progress separately; never include it in a shared collection:

```powershell
# source app: Settings → Export backup → backup.json
node tools/export-progress.mjs --backup backup.json --collection exports/my-tsumego --out progress.json

# target app: Settings → Export backup → target-backup.json
node tools/import-progress.mjs --progress progress.json --backup target-backup.json `
  --collection exports/my-tsumego --out merged-backup.json
# target app: Settings → Import backup → merged-backup.json
```

Attempts whose problem hash doesn't match the supplied bundle are skipped and counted;
profiles are added as new local users (`Name (imported)` on collision); existing users are
kept. Full details: [portable-bundles.md](portable-bundles.md).

### Publish a static site

```powershell
npm run build        # only needed after source changes
npm run site         # → dist/  (index.html, app.js, styles.css, problems/, licences, DEPLOY.md)
```

Upload the contents of `dist/` to any static host. `build-site.mjs` copies only the sets
referenced by `manifest.json`, plus declared licence files. Check that you have the right to
publish every included set, and respect non-commercial/share-alike terms. The static site has
no analytics, accounts or server; progress is per-browser `localStorage`.

---

## 10. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `No compatible problems found` (or 0 accepted) | Run with `--dry-run` and read `skipped: {…}`. Usually the main line's last comment is not a success word, or setup/legality is missing. For answer-only books, choose the **answer-line** profile (`--profile answer-line`). |
| `noSuccess` count is high | Add a success marker to the **last node of the main line** (`C[Correct]` or `C[恭喜答对]`); remove any trailing child after the success node — or use `--profile answer-line`, which adds a marker to the terminal node of the first-child line. |
| `noSetup` | A colour has no setup stones; add `AB[...]`/`AW[...]` in the root. (White to play and single-line trees are accepted now; `noBranch` / `notBlack` are no longer produced.) |
| `illegal` skip | A branch places a stone on an occupied point or plays a suicide; check the setup and coordinates. The warning shows the first bad move. |
| A correct move is rejected | Its branch has no success marker in its subtree; the comment typo differs from the marker table; or the marker is in a sibling branch. Compare with [sgf-comment-markers.md](sgf-comment-markers.md). |
| A wrong move is accepted | Its branch contains a success word somewhere (or a success word appears in its comments). Use failure/neutral comments for wrong branches. |
| Progress disappears after re-import | You used a different set id, or changed file order/names so ids shifted. Restore a backup and re-import with the same order. Use `--add` to keep other sets. |
| `--add` says it couldn't read the dataset | `--add` needs the existing `problems/problems-data.js` + manifest; run on a dataset created by an importer, or use `import-collection` for a portable bundle. |
| App says “Problem data not found” | `problems/problems-data.js` is missing. Re-run your importer (or restore the dataset). |
| My custom set makes `npm run e2e` skip | e2e is keyed to the exact 420-problem Go Game Guru sample set. Use `npm test`; e2e covers the standard sample. |
| `--limit` imported fewer than I asked | `--limit` is a maximum: fewer matches means all matches are imported. That is normal. |
| Tag filters are missing | Use **Library → ＋ Virtual collection** to filter imported tags across folders. There is no standalone tag editor yet. |

More detail on importer options, `--add` merging and adapting other SGF conventions:
[adding-puzzle-collections.md](adding-puzzle-collections.md).

---

## 11. Quick checklist

- [ ] I have the right to use and share these puzzles (own / public domain / licensed).
- [ ] One folder per set; `AB`/`AW` setup; success-marked main line (either colour to play; branching optional).
- [ ] Main line ends with a success comment; wrong branches have no success markers.
- [ ] All branches replay legally; filenames are zero-padded and stable.
- [ ] Backed up existing progress (Settings → Export backup).
- [ ] Ran a `--dry-run`; used `--add` if keeping existing sets.
- [ ] Checked the Library, solved one, tried one wrong move and Show answer.
- [ ] Added licence/credit info if sharing.
- [ ] Exported a portable collection (and separately progress, if wanted).

---

## 12. Where to read more

- [adding-puzzle-collections.md](adding-puzzle-collections.md) — importer options, `--add`,
  troubleshooting, adapting new SGF conventions.
- [portable-bundles.md](portable-bundles.md) — `tsumego.collection` / `tsumego.progress`
  schemas, CLI workflow, merge rules.
- [sgf-comment-markers.md](sgf-comment-markers.md) — every success/failure marker and examples.
- [sgf-ff4-assessment.md](sgf-ff4-assessment.md) — what FF[4] compliance means for SGFs.
- [SGF FF[4] specification](https://www.red-bean.com/sgf/sgf4.html) — the format itself.
