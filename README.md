# Tsumego Trainer

A local-first **tsumego (life-and-death) puzzle trainer** for the browser with
answer-tree judging, refutation playback, hints, spaced repetition, **multiple local
user profiles** and per-user performance tracking. Static site, no server, no online
accounts, no external requests.

**Public repo:** <https://github.com/lots/tsumego-trainer>

- **Three Go Game Guru collections** (420 problems): **Easy / Intermediate / Hard**,
  140 each. The public code repo ships without puzzle files; `tools/import-ggg.mjs`
  rebuilds the three collections locally from the CC BY-NC-SA 4.0
  [Go Game Guru Weekly Go Problems](https://github.com/gogameguru/go-problems) source
  (see [Problem data](#problem-data)).
- Answer judging reads the **real SGF answer tree**: correct moves are accepted,
  wrong branches are shown with the opponent's refutation and a comment such as
  “被吃啦”, and alternative correct lines are accepted too.
- **SRS from the first problem**: Again / Hard / Good / Easy, daily new-card
  allowance, due queue first, progress saved in `localStorage` with JSON
  export/import.
- **Local users**: every player on the device has an independent deck state, review
  schedule, daily allowance and performance record — add / switch / rename / delete
  from the user chip in the header.
- **Performance tracking**: attempts, clean-solve rate, average solve time, mistakes,
  hints, answers shown, active days, streak, self-rating mix and the last attempts are
  recorded per user (and per problem).
- **4 corners, 8 variations**: each presentation shows the problem in a random
  orientation from the 8 symmetries of the board — form 1 (original) 23%, each other
  form 11% (77% total) — so the same shape is practised from different corners.
- **Next-problem policy** (per user): **Bank order** (题号顺序) or **Random** — 75%
  unseen new problems, 25% from the review pool weighted toward problems with more
  mistakes; new problems still respect the daily allowance.
- **Who & version**: the footer always shows the active user (avatar + name) and
  “Tsumego Trainer v0.2.0”; the header keeps the user chip; Settings shows the
  version too.
- **Local-first, publish-ready**: everything is static files; see
  [Publishing](#publishing).

## Quick start

The three collections are generated into the gitignored `problems/` folder. Clone the
[Go Game Guru problems repo](https://github.com/gogameguru/go-problems) somewhere
read-only, then:

```powershell
npm install
node tools/import-ggg.mjs --source "<path to go-problems checkout>"   # → problems/ (420 SGFs, 3 sets)
npm run build                                                          # src/ → app.js
npm start                                                              # → http://127.0.0.1:8080/
```

Other compatible SGF folders can still be imported with `tools/import.mjs` (see
[Importing other SGFs](#importing-other-sgfs)).

### One-click on Windows

Double-click **`Start Tsumego.bat`** in the workspace root. It starts the tiny local
server, opens your default browser at `http://127.0.0.1:8080/`, and shows a console
window with the URL. **Close the last Tsumego tab/window and the console window
closes itself** (the page holds a presence connection; the launcher stops the server
about 1.5 s after the last tab disappears — a normal reload reconnects in time and
does not stop it). Opening the app in several tabs keeps the server alive until the
last one is closed. `Ctrl+C` or closing the console still stops it immediately.
Double-clicking the batch again just reopens the already-running instance. If port
8080 is taken by something else, it automatically tries 8081, 8082, … If Node.js is
missing, the batch falls back to opening `index.html` directly.
Tip: right-click the `.bat` → *Send to → Desktop (create shortcut)* to pin it.

> Auto-close is a launcher feature: the plain `npm start` / `node tools/serve.mjs`
> server keeps running until you stop it. The launcher injects a tiny live-presence
> marker into the served `index.html`; static hosting (`dist/`) and `npm start`
> never carry it, so nothing tries to connect to a backend there.

```powershell
# Option A (recommended): tiny local static server
npm start                 # → http://127.0.0.1:8080/   (or: node tools/serve.mjs 8080)
npm run launch            # same as the .bat: picks a free port + opens the browser

# Option B: just double-click index.html (works from file:// in Chrome/Edge)
#           — still needs problems/problems-data.js to have been generated
```

Rebuild / test / re-import:

```powershell
npm install               # only needed on a fresh checkout (deps: @sabaki/sgf, @sabaki/go-board, esbuild)
npm run build             # src/main.js (+ imports) → app.js
npm test                  # unit tests (node --test); data-dependent suites skip without local data
npm run e2e               # real-browser checks; needs the optional local sample data + Chrome/Edge
npm run verify:live       # launcher lifecycle; needs the optional local sample data
node tools/import-ggg.mjs --source "<go-problems checkout>"   # rebuild the 3 Go Game Guru sets
node tools/import.mjs --source "<dir>" --limit 100           # re-derive problems/ from another SGF folder
npm run site              # assemble deployable static site in dist/ (requires problems/)
```

> Verifying with headless Chrome needs normal process access on this machine —
> if Chrome exits with an `Access is denied` crashpad error, run `npm run e2e`
> outside the sandbox.

## What is in the app

| Area | Details |
|---|---|
| **Solve** | Click an intersection to play. Occupied points, suicide and immediate ko are rejected. After a correct move the opponent's expected reply is played automatically; the board follows the SGF main line. |
| **Feedback** | ✓ success card with the source comment; ✗ off-tree move message; ✗ wrong-branch feedback **plus the refutation line played out** and the terminal comment (“被吃啦”, “失败，重来吧”…), then **Try again**. |
| **Alternative answers** | Some problems have more than one correct child at a node; every child whose subtree ends in a success marker is accepted. |
| **Hint** | Highlights the next expected move with a pulsing ring (counts as a hint). |
| **Show answer** | Replays the recorded **main line from the initial position** and marks every surviving stone on the final board with its move number (1…N), so the order is visible at a glance. A move whose stone was captured later is not numbered on the board (no floating number on an empty point) but still appears in the answer-order card. That card lists each move in order — number, colour, coordinate — and capture moves get a chip (“提 N 子” / “captures N”) plus a red **+N** badge on the capturing stone; a total line reports all captured stones (“提子合计：N 子”). Moves that capture nothing are not flagged. The answer is canonical (always move 1 → end), even if you had already played some correct moves before revealing. |
| **Undo** | Steps back to the previous user decision (pops the auto reply too). |
| **Skip / restart round** | Skip leaves the card for later; done screen offers to restart the round with skipped cards. |
| **Collections** | 420 **Go Game Guru Weekly Go Problems** in three collections — **Easy**, **Intermediate**, **Hard** (140 each). Bank order walks Easy → Intermediate → Hard; the library shows the three groups separately. |
| **Library** | Library modal: every problem as a numbered cell, grouped by collection and coloured by state — not seen / learning / due / scheduled — click to practise any problem. |
| **Info panel** | Set & number, side to play, original task comment (`黑先白死` …), mistakes & hints this attempt, next review date, deck progress, today's solved / clean solvers / streak. |
| **Board view** | Cropped “Local” view around the stones (better on phones) or the full 19×19 board. Both options are always shown as a segmented switch **[ Local | Full board ]**; the dark highlighted option is the current state, the other stays visible as the next option you can click. Coordinates use Go letters (no I) and row numbers from 19. |
| **8 forms** | Each presentation draws one of the 8 dihedral orientations of the problem (“4 corners, 8 variations”): original form **23%**, each of the other 7 forms **11%**. The active orientation is shown in the info panel as “Form X / 8” / “形态 X / 8”. |
| **Bilingual UI** | English + 简体中文, auto-detected from the browser, switchable in Settings. Problem comments stay in their original language. |
| **Users** | Header user chip → Users modal: list of local players with mini performance, **add & switch**, inline **rename** (non-empty, ≤24 chars, unique names), **delete** with confirmation. Deleting the active user switches to a neighbour; deleting the last one creates a fresh default user. |
| **Performance** | “Performance →” opens the current user’s report: problems seen, attempts, clean solves/rate, average time, hints, mistakes, answers shown, active days, self-rating distribution, last 10 attempts. |
| **Next problem** | Per-user setting in Settings: **Bank order** (eligible cards in problem-number order) or **Random** (75% unseen new problems; 25% review pool = due cards + mistake-heavy cards, weighted by `1 + mistakes`). New problems still respect the daily allowance; skipped cards are never picked; a pool that is empty falls back to the other. |
| **Settings** | Every user’s daily new problems (5/10/15/20/30/50/All; per user), next-problem policy, language, board view, manage users, **backup export** (JSON, all users), **backup import**, reset the current user’s progress. |
| **Who & version** | Footer: active user (avatar + name) + “Tsumego Trainer v0.2.0”; header user chip; Settings footer shows the version. `src/version.js` is the single source (`APP_NAME`, `APP_VERSION`), kept in sync with `package.json` by test. |
| **Keyboard** | `H` hint · `U` undo · `S` show answer · `1`–`4` rate after solving · `Esc` close dialog |
| **Responsive** | Three columns on desktop, single column on phones; no horizontal overflow at 390 px. |

## Answer-tree judging (how the “correct move” is decided)

A compatible problem is a *branching answer tree*:

```
(;AB[...]AW[...]C[黑先]
  (;B[ea] … B[dc]C[恭喜答对！])       ← main line, ends in a success marker
  (;B[ca] … W[db]C[被吃啦])           ← wrong candidate, ends in a failure comment
  (;B[db] … )                          ← another wrong candidate + refutation
)
```

`src/puzzle-model.js` classifies comments conservatively:

- **success**: contains 恭喜 / 答对 / 佩服 and does **not** contain a failure word
  — or, for Go Game Guru, an English comment starting with `Correct` / `Also correct` /
  `This is also correct` (case-insensitive)
- **failure**: 失败 / 没成功 / 不成功 / 未成功 / 重来 / 再做 / 再想 / 换种 / 再一种 / 不对 / 不行 / 错了 / 被吃 / 自杀
  — or the English near-miss phrases `Almost correct…`, `Almost got it…`, `have another go`,
  `not correct`, `wrong`, `incorrect`, `try again`

This avoids classic false positives such as `成劫杀，正解是无条件杀。请再做一遍！`
(contains “正解” but is a failure), `双活，这次你没成功`, or Go Game Guru's
`Almost correct, but …`. A child counts as correct when its subtree contains a
success node. The success marker may sit at an **internal** node: the trainer
finishes there, and trailing explanations below it (Go Game Guru sometimes adds one)
are never played. Both importers check the main line for an explicit success marker.
In `src/session.js`:

1. a legal user move not matching any child → `wrong / off-tree`, 1 mistake, transient ✗ on the board;
2. a child that is not correct → `wrong / refuted`, 1 mistake, the child's main line
   (refutation) is replayed and the terminal comment shown; **Try again** restores the
   position before the wrong move (mistakes remain counted);
3. a correct child → accepted; if that node is a success leaf → **solved**;
   otherwise the opponent's first-child reply is auto-played and play continues.

Future problem sets with a different convention (e.g. line-only SGFs without success
comments) need a small extension: `isCorrectChild` already falls back to “first child
only”, but such sets are **not** imported yet. The trainer never claims a move is
objectively wrong just because it differs from a single recorded line: off-tree moves
say “not in the solution”, and engine verification (KataGo) is deliberately not part
of v0.1.

## Spaced repetition

Implemented in [`src/srs.js`](src/srs.js) (pure, deterministic, unit-tested):

| Current phase | Again | Hard | Good | Easy |
|---|---|---|---|---|
| new / learning | learning, **1 min** | learning, **6 min** | review, **1 d** | review, **3 d**, ease +0.15 |
| review | learning, **1 min**, lapses +1, ease −0.2 | interval × **1.2**, ease −0.15 | interval × **ease** | interval × **ease × 1.3**, ease +0.15 |

- ease defaults to 2.5 and is clamped to [1.3, 3.0]; intervals are rounded days.
- **New card allowance**: `newPerDay` counts cards whose `introducedOn` equals today;
  once used up only due reviews/learning cards remain. Done screen explains why.
- **Queue order** (bank-order policy, see next section): eligible due cards and unseen
  new cards up to the allowance, presented by problem number. Skipped cards are
  excluded for the current round.
- **Done state** auto-refreshes every 15 s: if a learning card becomes due again, the
  session resumes by itself.
- Each user has their own cards, daily log and `newPerDay` preference, stored under
  `tsumego.v2` in `localStorage`. Export/import (a whole-device backup) moves all
  users between browsers. Nothing is sent anywhere.

## Next-problem selection

After a problem is rated, the next one is chosen according to the current user’s
setting **Settings → Next problem / 下一题** ([src/selection.js](src/selection.js)).
The policy only changes *which problem comes next*; rating, SRS scheduling, daily
stats and performance recording stay exactly the same.

### 1. Bank order — 题库顺序 (default)

Eligible cards are the ones the SRS session would offer right now: cards that are
due (review or short-term learning step with `due <= now`) plus unseen new cards up
to today’s remaining `newPerDay` allowance. Skipped cards are excluded. The lowest
problem number among the eligible cards is presented.

- New problems therefore come in the order #1 → #2 → #3 … (skipping ones that are
  due later or already seen).
- Due cards and new cards share one pool, so a low-numbered new card comes before a
  higher-numbered due card — that is what “bank order” means here.
- If nothing is eligible → the done screen appears; the 15 s ticker resumes
  automatically when a learning card becomes due.

### 2. Random — 随机：新题 75% · 错题 25%

Each pick draws from two pools, **75% / 25%**:

- **New pool (75%)** — cards that have never been answered (no card state yet),
  skip-excluded. A pick from this pool is uniform over the unseen problems, and is
  only available while today’s new allowance is not used up.
- **Review pool (25%)** — cards that are due now **or** have `mistakesTotal > 0`
  (累计下错的手数 across all attempts). Weight = `1 + mistakesTotal`, so a card you got
  wrong 5 times is 6× as likely as a clean due card. Non-due cards with mistakes can
  be picked too (that is the point of “错题 25%”); cards that are due stay eligible
  even if they were already rated this round, so SRS short-term steps (Again/Hard)
  can come back on time.
- A card rated in this round is not repeated through the review pool unless it is
  due again (`roundDone`); skipped cards are never picked; cards already rated in
  this round are no longer “new”.
- If one pool is empty the pick falls back to the other pool entirely (e.g. early in
  a fresh deck with no due/mistake cards: all picks are new). If both are empty →
  done screen.
- **Daily new allowance still applies**: once `newPerDay` is used up, the new pool
  is empty and picks come from the review pool.
- **Restart round**: in random mode the done screen offers *Restart this round*
  (clears skipped + `roundDone`) so you can keep practising mistake/due cards
  without waiting for tomorrow. Changing the policy also starts a fresh round.
- Note: random mode does **not** strictly prioritise due cards — they share the 25%
  review pool. Use bank order when you want strict SRS-first behaviour; ratings in
  random mode still update the SRS schedule normally.

## Users & performance

- **Local profiles**: users live in `localStorage` under `tsumego.v2` as a list
  (`users: [{id, name, color, createdAt}]`), an `activeUserId`, per-user `progress`
  and device-level UI settings (language, board view). A fresh browser starts with
  one default user (`Player 1` / `棋友 1`); add more from the user chip.
- **Switching** a user swaps the deck state, SRS schedule, daily stats and daily
  new-problem allowance. A puzzle is recorded only when you rate it after solving —
  a half-finished attempt is lost when you switch or close the page.
- **Renaming** keeps all data; **deleting** removes that user's progress after a
  confirmation. Deleting the active user switches to a neighbour; deleting the last
  user creates a fresh default profile.
- **Migrating old data**: the previous single-user store (`tsumego.v1`) is migrated
  automatically on first load into one user (`Player 1`) and written to
  `tsumego.v2`; the old key is left untouched as a fallback.
- **What is recorded** on every rated completion:
  `{problemId, ts, rating, clean, revealed, mistakes, hints, elapsedMs, wasNew}`
  in the user's history (last 500) plus aggregates in `progress[uid].stats`,
  `progress[uid].daily` and on each card (`attempts`, `cleanCount`, `mistakesTotal`,
  `hintsTotal`, `timeMsTotal`, `timedCount`). Per-card history is what lets future
  features (weak-spot lists, per-theme analytics) build on the same data.
- **Definitions**: `attempts` = rated completions (including answers shown and
  “Again”); **clean** = solved with 0 wrong moves, 0 hints and no answer shown;
  **clean rate** = clean / attempts; **average time** = mean of
  `solvedAt − shownAt` over non-revealed attempts, each clamped to 30 minutes;
  **active days** = days with ≥1 rated attempt; **streak** = consecutive active days
  ending today or yesterday; **self-ratings** = counts of Again/Hard/Good/Easy.
  Rating a card after seeing the answer counts as an attempt but never as clean.
- **Export / Import**: a backup is one JSON file with **all users and progress**
  (`{app:'tsumego-trainer', version:2, exportedAt, store}`). Import replaces
  everything after confirmation; legacy v1 backup files are accepted and migrated.
- **Privacy / scope**: profiles are local only — no passwords, no server, no security
  separation. Anyone with access to this browser can switch profiles and see all
  local data. Online accounts + cross-device sync would be a later backend addition;
  the data layer already keeps everything separate per user.

## 4 corners, 8 variations

Every time a problem is presented — a new card, a due review, a click in the library,
after switching user, or after a reload — one of the **8 orientations** is drawn
independently:

| Form | Mapping (n = size−1) | Probability |
|---|---|---:|
| **1** | identity — original SGF orientation | **23%** |
| 2 | rotate 90° clockwise `(n−y, x)` | 11% |
| 3 | rotate 180° `(n−x, n−y)` | 11% |
| 4 | rotate 270° clockwise `(y, n−x)` | 11% |
| 5 | mirror left–right `(n−x, y)` | 11% |
| 6 | mirror top–bottom `(x, n−y)` | 11% |
| 7 | transpose (main diagonal) `(y, x)` | 11% |
| 8 | anti-transpose (anti-diagonal) `(n−y, n−x)` | 11% |

The seven non-identity forms share 77% equally (11% each). The draw is done in
`pickForm()` ([src/symmetry.js](src/symmetry.js)) and happens once per presentation
(`startCard` in [src/main.js](src/main.js)); it is **fixed for that attempt** — hint,
undo, retry and show-answer do not change it. The next presentation of the same
problem (even a due review) draws again.

How it works:

- **Same problem, one SRS card.** The orientation is purely a presentation change:
  judging, progress, SRS scheduling and performance are recorded against the problem
  id, so there is still one card per problem, not eight. You are more likely to see form 1
  (23%), while the other corners/orientations ensure you recognise the shape from
  any side.
- **Display orientation only.** `PuzzleSession` keeps working in original SGF
  coordinates. `transformSignMap` rotates/reflects the board for rendering;
  `inversePoint` maps your click back to SGF coordinates before judging; and hint
  rings, last-move dots, wrong-move marks, revealed move numbers, capture badges
  and the answer-order coordinates are all transformed with the same form.
- **Crop view follows the form.** The “Local” window is transformed with the
  orientation (`transformRect`; rotating/diagonal flips swap width & height), so a
  shape moves to the corresponding corner. Coordinate labels are the real board
  coordinates of the displayed orientation. The full-board toggle shows the whole
  rotated/reflected board.
- The active form is displayed in the problem card: **Form 3 / 8** / **形态 3 / 8**.

## Problem data

`problems/` is gitignored — the public code repository ships **no SGF files, no
manifest and no `problems-data.js`**. The app build in this workspace uses
**Go Game Guru Weekly Go Problems**: 420 problems in three collections. App code is
MIT (see `LICENSE`); the problem data is **CC BY-NC-SA 4.0** (non-commercial,
share-alike) — see [Licensing & privacy](#licensing--privacy) and
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

**Maintainer guide:** [`docs/adding-puzzle-collections.md`](docs/adding-puzzle-collections.md)
explains how to load the Go Game Guru set, add other compatible SGF collections
(`--add`, `--dry-run`), fix rejected files, and handle credits/licences.

### Go Game Guru collections (`tools/import-ggg.mjs`)

```powershell
git clone --depth 1 https://github.com/gogameguru/go-problems.git C:\src\go-problems
node tools/import-ggg.mjs --source C:\src\go-problems
```

- **Source:** [gogameguru/go-problems](https://github.com/gogameguru/go-problems),
  commit `eee12b2e39d59dbe81a8b9eaa7d4f103978d9224`; authors **An Younggil (8 dan)**
  and **David Ormerod**.
- The importer expects the canonical 420 files (`weekly-go-problems/easy`,
  `intermediate`, `hard` — 140 each) plus the repo `LICENSE`. It rejects anything
  else, and replays every branch with `@sabaki/go-board` before accepting it.
- Output: `problems/ggg-easy/001.sgf … 140.sgf`, `problems/ggg-intermediate/…`,
  `problems/ggg-hard/…`; `problems/manifest.json` (with `meta.collections`,
  `meta.source`, `meta.license`, `meta.credit`); `problems/problems-data.js`;
  `problems/license/CC-BY-NC-SA-4.0.txt`; `problems/ATTRIBUTION.md`.
- Collections and ids: **Go Game Guru · Easy** (`ggg-easy-001…140`),
  **Go Game Guru · Intermediate** (`ggg-intermediate-001…140`),
  **Go Game Guru · Hard** (`ggg-hard-001…140`).
- Changes made for the app: split into three collections, renumbered
  `ggg-<difficulty>-NNN`, and prompt comments stripped of URLs and the repeated
  "Black to play." prefix. The SGF answer trees themselves are unchanged.
- The old local `tom-chuji` SGFs are left on disk but are **not** referenced by
  `problems/manifest.json` and are not copied into `dist/`.

### What the app needs

`index.html` loads `./problems/problems-data.js`, a generated file that sets
`window.TSUMEGO_DATA = { meta, problems, sgf }`. It carries the manifest plus the SGF
text of every problem (`sgf[problem.id]`). Without this file the app shows a
“Problem data not found” notice instead of the board.

### Importing other SGFs

The full workflow — adding more collections with `--add`, dry runs, troubleshooting,
credits and re-imports — lives in
[`docs/adding-puzzle-collections.md`](docs/adding-puzzle-collections.md).
In short, `tools/import.mjs` scans a folder recursively and keeps a problem when:

- it is **black to play**;
- its answer tree has at least one branch (wrong-answer refutations);
- the main line contains an explicit **success marker** (`恭喜`, `答对`, `佩服`,
  or Go Game Guru's `Correct` / `Also correct`);
- every move in every branch replays legally with `@sabaki/go-board` and both
  colours have setup stones.

```powershell
node tools/import.mjs --source "D:\my-sgf\collection" --set-id my-set --set-title "My set" --limit 100 --dry-run
node tools/import.mjs --source "D:\my-sgf\collection" --set-id my-set --set-title "My set" --limit 100
```

It writes `problems/<set-id>/NNN.sgf`, `problems/manifest.json` and
`problems/problems-data.js`. Without `--add` it replaces the active dataset with that
one set; with **`--add`** it keeps the existing sets (for example the three Go Game
Guru collections) and adds this one — using `--add` with an existing `--set-id`
replaces just that set. `import-ggg.mjs` always replaces the dataset, so run it
before adding other sets. Options:

| Option | Default | Meaning |
|---|---|---|
| `--source <dir>` | *(required)* | Folder searched recursively for `*.sgf` |
| `--limit <n>` | `100` | Maximum accepted problems; if fewer match, all matches are imported |
| `--set-id <id>` | `local` | Sub-folder / id prefix, e.g. `my-set` → `my-set-001` |
| `--set-title <title>` | `My problems` | Title shown in the UI |
| `--dry-run` | off | Scan and print counts only; writes nothing |
| `--add` | off | Merge into the existing local dataset (same set id = replace that set) |

Then `npm start` (or `npm run site` for a deployable `dist/`) and the trainer uses
your set. The importer is opinionated about the success/failure comment convention
described in [Answer-tree judging](#answer-tree-judging-how-the-correct-move-is-decided);
line-only collections (no branches, no success comments) are not accepted yet. There
is **no in-app SGF import UI** — importing is a command-line step.

`--add` preserves the existing `meta` (including the Go Game Guru `credit`) and
appends the new set to `meta.collections` when present. Your added set's own
licence/attribution is **not** displayed automatically — update `meta.credit`,
`THIRD_PARTY_NOTICES.md` and licence files before sharing a mixed build (the guide
has details).

### Licensing & privacy

- **Go Game Guru problem data:** © An Younggil and David Ormerod / Go Game Guru,
  licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
  Non-commercial use only; credit the authors, link the licence and note changes;
  adaptations of the problem data must stay under the same licence. The full text is
  in [`licenses/CC-BY-NC-SA-4.0.txt`](licenses/CC-BY-NC-SA-4.0.txt) and the importer
  copies it to `problems/license/` (shipped to `dist/problems/license/`).
- The app shows the attribution in **Settings → Problems & credits** and the footer's
  data-credit link. `tools/build-site.mjs` copies only the sets referenced by
  `manifest.json` plus their licence/attribution files into `dist/`.
- Your `problems/` folder is local-only and ignored by Git; the ignore entries also
  cover corpus-derived screenshots and study notes. Any other puzzle set you add
  keeps its own licence — do not commit third-party collections unless you may.
- No analytics, cookies, external fonts, or external scripts are loaded. Progress is
  stored in each browser's `localStorage`.

## Project layout

```
index.html / styles.css        static shell (classic scripts, works from file://)
Start Tsumego.bat              Windows one-click launcher (double-click)
app.js                         generated bundle (src/main.js + deps) — do not edit by hand
src/
  main.js                      app shell: state, rendering, events, localStorage
  puzzle-model.js              SGF → puzzle model, answer-tree classification
  session.js                   solving state machine (moves, refutations, hint, undo, reveal)
srs.js                       spaced-repetition scheduler + daily queue
selection.js                 next-problem policy: bank order / random 75% new · 25% mistake-weighted review pool
users.js                     multi-user store (v1→v2 migration), backups, attempt recording, performance aggregates
symmetry.js                  "4 corners, 8 variations": D4 transforms, weighted pickForm, view/signMap transforms
version.js                   APP_NAME / APP_VERSION shown in footer & settings (kept in sync with package.json)
  board-svg.js                 SVG board renderer + pointer→grid mapping
  i18n.js                      English / 简体中文 strings
problems/                      gitignored local puzzle data (ggg-easy/-intermediate/-hard; NOT in this repo)
tools/
  import.mjs                   importer: compatible SGF folder → normalized problems/ (local only)
  import-ggg.mjs               Go Game Guru 420-problem importer → 3 collections + licence/credit metadata
  build.mjs                    esbuild CLI bundle → app.js
  build-site.mjs               copy deployable static site → dist/
  launch.mjs                   one-click launcher used by Start Tsumego.bat (reuse/free port, open browser, auto-close when last tab closes)
  serve.mjs                    zero-dependency static dev server + /__live presence channel (SSE)
  e2e.mjs, shot.mjs, cdp.mjs   headless Chrome UI tests / screenshots (real clicks)
  verify-live.mjs              real-lifecycle check: Start Tsumego.bat + Chrome load → reload → close → batch exits
tests/                         node --test suites (model, session, SRS, data, users, i18n, symmetry, selection, app-meta, serve)
docs/adding-puzzle-collections.md  maintainer guide: importing / adding puzzle sets
preview/                       e2e screenshots (gitignored, regenerated)
dist/                          deployable static site (gitignored, regenerated)
THIRD_PARTY_NOTICES.md         Go Game Guru attribution, licence and change note
licenses/                      CC BY-NC-SA 4.0 full text for the Go Game Guru problem data
```

Why `@sabaki/sgf` + `@sabaki/go-board`: the same SGF tree model and rules engine already
used by MultiGo Neo / Sabaki; the board rendering itself is project-specific SVG (crop
view, coordinates, markers, ghost stone). `tools/stubs/*` only stub `fs`/`jschardet`/
`iconv-lite` for the browser bundle (the app only parses UTF-8 text, never files).

## Testing

```powershell
npm test              # unit tests (node --test)
npm run e2e           # 173 real-browser checks in headless Chrome/Edge (needs the sample data)
npm run verify:live   # real Windows launcher lifecycle check (needs the sample data)
node tools/shot.mjs preview/x.png 1440 1100   # quick screenshot
```

`npm test` covers comment classification, SGF/coordinate helpers, session flows,
SRS transitions/queue/streak, the user store (CRUD, v1→v2 migration, backup round
trip, attempt aggregates, prefs), i18n parity, the static server + SSE presence
channel, the 8 symmetries (bijections/inverses, 23%/11% pickForm buckets + 100k
sample distribution, transformed crops), next-problem selection (bank order; random
75/25 branch boundaries, mistake-weighted review pool, roundDone/due/skip rules,
fallbacks, 20k-draw distribution), and app-version checks.

**Data-dependent tests.** The public repo has no puzzle set, so suites that need
`problems/problems-data.js` are **skipped automatically**: `tests/data.test.mjs`,
the data-driven cases in `puzzle-model`, `session` and `symmetry`, and the
problem-data request in `serve`. The sample-data suites (those using `ggg-easy-001`
ids) also skip. `npm run e2e` and `npm run verify:live` expect that same optional
sample set and exit with a skip message when it is absent. The exact
420-problem Go Game Guru checks (one in `data.test.mjs`, plus E2E counts/order)
skip when the dataset is a different size, for example after `--add`ing another
set. With the local Go Game Guru dataset installed, they run again.

Screenshots from the last run land in `preview/` (gitignored).

## Publishing

```powershell
node tools/import-ggg.mjs --source "<go-problems checkout>"   # produces the 3 GGG collections
npm run build
npm run site          # → dist/  (index.html, app.js, styles.css, problems/, THIRD_PARTY_NOTICES.md, LICENSE, DEPLOY.md)
```

`npm run site` refuses to build without `problems/problems-data.js`; the generated
`dist/` is self-contained and its `DEPLOY.md` repeats these notes.

Upload the **contents of `dist/`** to GitHub Pages, Netlify, Cloudflare Pages or any
static host. No build step or server is required there. Things to keep in mind:

- **Profiles are local per browser/origin** (`localStorage`). Publishing a static
  site gives every visitor their own local user list — there is no shared leaderboard
  or cross-device sync yet. For real online accounts (login, server-stored progress,
  shared rankings) add a backend + auth in a later version; the per-user data model
  is already separated in `progress[userId]`. Today the export/import JSON backup is
  the portability story.
- **Puzzle data is not part of this repo and is not MIT-licensed.** The build above
  contains **Go Game Guru Weekly Go Problems** under **CC BY-NC-SA 4.0**:
  non-commercial only, credit the authors, keep adaptations under the same licence.
  `dist/` includes the full licence (`problems/license/CC-BY-NC-SA-4.0.txt`), the
  attribution note (`problems/ATTRIBUTION.md`, `THIRD_PARTY_NOTICES.md`) and
  `DEPLOY.md` repeats the terms. The build script copies only manifest-referenced
  sets, so unreferenced local sets stay private.
- Cache busting: assets are referenced with relative URLs; after uploading a new build,
  hard-refresh or add a version query if a CDN caches aggressively.
- No analytics, cookies or external fonts/scripts are loaded.

## Known limits / next steps

- **The public code repo ships without puzzle files.** The workspace build uses the
  imported Go Game Guru set (420 problems, three collections); rerun
  `tools/import-ggg.mjs` to regenerate it. Other compatible SGF sets (black to play,
  branching answer tree, explicit success markers) can be imported with
  `tools/import.mjs`; line-only or differently commented collections are not
  supported yet.
- Users are **local profiles**, not authenticated accounts: no passwords, roles, or
  server-side isolation; anyone using this browser can switch profiles.
- No cloud sync / cross-device merge; no PWA service worker yet.
- No engine check (a local KataGo could be added later) — useful for hints on
  line-only sets, but must stay advisory.
- Alternative-correct handling relies on the success/failure comment conventions.
- No in-app SGF import UI yet.

---

SGF parsing & rules by [@sabaki/sgf](https://github.com/SabakiHQ/sgf) and
[@sabaki/go-board](https://github.com/SabakiHQ/go-board) (MIT). Board rendering and
trainer code are project-specific.

Problem data: **Go Game Guru Weekly Go Problems** by An Younggil (8 dan) and David
Ormerod / Go Game Guru, licensed **CC BY-NC-SA 4.0** — see
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
