# Tsumego Trainer

A local-first **tsumego (life-and-death) puzzle trainer** for the browser with
answer-tree judging, interactive refutation lines, optional KataGo continuation, hints, spaced repetition, **multiple local
user profiles** and per-user performance tracking. Static site, no server, no online
accounts, no external requests.

**Public repo:** <https://github.com/lots/tsumego-trainer>

- **Three Go Game Guru collections** (420 problems): **Easy / Intermediate / Hard**,
  140 each. The public code repo ships without puzzle files; `tools/import-ggg.mjs`
  rebuilds the three collections locally from the CC BY-NC-SA 4.0
  [Go Game Guru Weekly Go Problems](https://github.com/gogameguru/go-problems) source
  (see [Problem data](#problem-data)).
- Answer judging reads the **real SGF answer tree**: correct moves are accepted and
  alternative correct lines are accepted too. A wrong branch enters its recorded
  refutation line: you play your side's moves, the opponent replies are automatic,
  and the X (wrong) is shown only when the line reaches its end.
- **SRS from the first problem**: Again / Hard / Good / Easy, daily new-card
  allowance, due queue first, progress saved in `localStorage` with JSON
  export/import.
- **Local users**: every player on the device has an independent deck state, review
  schedule, daily allowance and performance record — add / switch / rename / delete
  from the user chip in the header.
- **Performance tracking**: attempts, clean-solve rate, average solve time, mistakes,
  hints, answers shown, active days, streak, self-rating mix and the last attempts are
  recorded per user (and per problem).
- **Leaderboard**: a top-bar **Leaderboard** button (also in the Users and Performance
  modals) compares every local player across the whole bank by distinct problems
  solved, clean rate, current streak and attempts. The active user is highlighted.
- **4 corners, 8 variations**: each presentation shows the problem in a random
  orientation from the 8 symmetries of the board — form 1 (original) 23%, each other
  form 11% (77% total) — so the same shape is practised from different corners.
- **Next-problem policy** (per user): **Bank order** (题号顺序) or **Random** — 75%
  unseen new problems, 25% from the review pool weighted toward problems with more
  mistakes; new problems still respect the daily allowance.
- **Who & version**: the footer always shows the active user (avatar + name) and
  “Tsumego Trainer v0.3.14”; the header keeps the user chip; Settings shows the
  version too.
- **Bilingual UI with a top-bar toggle**: in the top-right action group, next to
  **Library** and **Settings**, there is a **中文 | EN** segmented language switch —
  the highlighted option is the current language, click the other to switch the
  whole UI instantly. The choice is remembered; Settings → Language still offers
  Auto / 中文 / English.
- **Themes**: **Settings → Theme** offers **Light** (default), **Medium** and
  **Dark** — device-wide, stored as `settings.theme`; the wooden board and stones
  keep their colours in every theme.
- **In-app collection import**: **Library → Import collection** turns a folder of
  SGFs (UTF-8, GBK/GB18030 or Big5) into a playable collection with preview,
  strict/answer-line profiles, folder-derived theme tags, `Unknown` placeholders for
  unlabelled variations, IndexedDB persistence and a remove button — no Node/server.
- **Local-first, publish-ready**: everything is static files; see
  [Publishing](#publishing).

中文概览：[README.zh-CN.md](README.zh-CN.md) · 文档中文导读：[docs/README.zh-CN.md](docs/README.zh-CN.md)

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

### Run from a USB stick (no Node, no server, no internet)

Copy the whole **`dist/`** folder (built by `npm run site`, ~1.8 MB, 430 files) to the
USB stick and double-click **`index.html`** inside that folder. `dist/index.html`
loads `./app.js`, `./styles.css` and `./problems/problems-data.js` with relative
paths, so Chrome/Edge opens it directly from `file://` — no Node.js, no local
server, no network needed. Verified in headless Chrome from a `file:///.../dist/index.html`
URL: the app booted, all 420 problems loaded, `localStorage` worked and the chosen
language survived a reload.

- Keep the folder structure intact (copy the whole `dist/` folder, not just
  `index.html`). Re-run `npm run site` first to make sure `dist/` matches the latest
  `app.js` / styles.
- **Progress does not travel with the stick by itself**: users, SRS cards, stats and
  settings live in the **browser's localStorage on the computer where you open it**.
  On another computer you start as a fresh user. To carry progress, on the old
  computer use **Settings → Export backup** and save the JSON to the USB stick, then
  on the new computer use **Import backup** (import replaces the local data after
  confirmation). The backup includes all local users.
- For truly portable progress without export/import, start a browser profile stored
  on the stick, e.g.:
  `msedge.exe --user-data-dir="E:\Tsumego\edge-profile" "file:///E:/Tsumego/index.html"`
  (or put that in a small `.bat` on the stick). The stick must be writable for the
  browser profile. Some locked-down browsers block scripts or storage on `file://`;
  Chrome or Edge on Windows is the tested path, and `Start Tsumego.bat` (Node) remains
  the fallback if you can install/run Node.
- The Node launcher's auto-close feature is not needed here: there is no server or
  console window, just a browser tab. Close the tab when done.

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

## Themes (Light / Medium / Dark)

**Settings → Theme** switches the look of the whole device:

| Theme | Look |
|---|---|
| **Light** (default) | Warm paper background, near-white cards, dark green ink and teal accents — the original theme. |
| **Medium** | A mid-tone warm-paper background with softened beige cards; dark ink stays, same teal accent. |
| **Dark** | Deep green-charcoal background, dark green cards, warm ivory text and brighter teal accents for low-light use. |

- Applies immediately to the whole UI: header, cards, buttons, forms, modals, feedback panels, deck cells, settings and editor. The **kaya board, stones, wood coordinates and board graphics keep their colours in every theme** (only the app chrome changes).
- Stored as `settings.theme` (`light` / `medium` / `dark`) at store level — device-wide, not per player — validated on load with a fallback to **Light**.
- Implementation: CSS token overrides under `html[data-theme="medium"]` / `html[data-theme="dark"]` in `styles.css`; `render()` sets `document.documentElement.dataset.theme`; Settings adds the `theme` select.

| Medium theme | Dark theme |
|---|---|
| ![Medium theme](docs/screenshots/29-theme-medium.png) | ![Dark theme](docs/screenshots/30-theme-dark.png) |

![Settings — Theme in Dark](docs/screenshots/31-theme-settings-dark.png)

## Language toggle (bilingual UI)

The app opens **directly on the main page** — there is no separate language page.
Language is switched with a small two-option segmented toggle in the **top bar**,
in the top-right action group next to the Library and Settings buttons:

```
[ Library ] [ 中文 | EN ] [ Settings ]          (top-right)

board footer:  [ 局部 | 全盘 ]        H · U · S
```

- The **highlighted (dark) option is the current UI language**; the other option is
  one click away. Clicking `中文` or `EN` re-renders every UI string immediately
  (header, buttons, feedback, settings, users, performance, answer-order, footer).
- The toggle sits in `renderTopbar()` (`top-actions`, `.lang-switch`) and uses the
  same `.view-switch` / `.view-option` styling as the board-view switch under the
  board. Buttons carry `data-action="set-main-language"` and `data-lang="zh" | "en"`;
  the handler sets `settings.language` and saves the store.
- **Remembered**: the choice is stored in `settings.language` (localStorage) and
  applies on the next open. If the setting is `auto`, the toggle highlights the
  language resolved from the browser; clicking an option pins it explicitly.
- **Settings → Language** still offers Auto / 中文 / English for choosing "follow the
  browser" or changing from the dialog.
- Problem comments/text embedded in SGF stay in their original language.

| Chinese (中文 highlighted) | English (EN highlighted) |
|---|---|
| ![中文 active](docs/screenshots/00-language-toggle-zh.png) | ![English active](docs/screenshots/01-initial.png) |

## 下一题 / Next problem button

- **While solving** the action column shows a
  **下一题 / Next problem** button where *Skip* used to be. It leaves the current card
  for later in this round and records **no rating** — skipped cards are excluded by the
  next-problem picker and can be brought back with **Restart this round** on the done
  screen.
- **After the puzzle is solved**, the rating panel gets a full-width **下一题 →**
  button under Again / Hard / Good / Easy. If you have not picked one of the four
  ratings, it records the attempt as **Good** — the button sub-label says
  “未评价按「会了」记录 / unrated → counts as Good”. Picking a rating button still
  records that rating and advances, exactly as before. A revealed answer also counts
  as Good if you press Next without rating.
- Keyboard ratings (`1`–`4`) are unchanged.
- Implementation: `.next-btn` in `renderSide()` → `data-action="next-problem"` →
  `doNextProblem()` in `src/main.js`: if `session.isSolved` it calls `rate('good')`,
  otherwise it adds the card to `skipped` and calls `startNext()` (same behaviour as
  the old Skip).

| Solved — 下一题 in the rating panel (中文) | While solving — Next problem |
|---|---|
| ![下一题 button](docs/screenshots/15-next-button-zh.png) | ![Next problem while solving](docs/screenshots/01-initial.png) |

## What is in the app

| Area | Details |
|---|---|
| **Solve** | Click an intersection to play. Occupied points, suicide and immediate ko are rejected. After a correct move the opponent's expected reply is played automatically; the board follows the SGF main line. |
| **Feedback** | ✓ success card with the source comment; ✗ off-tree move message; ✗ a recorded wrong branch starts an **interactive refutation line** — you play your own moves along it, the opponent's replies are auto-played, and only at the terminal position does the ✗ card + **Try again** appear. During that line Hint/Show answer are hidden and Undo is disabled. |
| **Alternative answers** | Some problems have more than one correct child at a node; every child whose subtree ends in a success marker is accepted. |
| **Hint** | Highlights the next expected move with a pulsing ring (counts as a hint). Press **H** (or the Hint button) again to hide/show the ring; toggling the same hint does not count it twice. |
| **Show answer** | Replays the recorded **main line from the initial position** and marks every surviving stone on the final board with its move number (1…N), so the order is visible at a glance. A move whose stone was captured later is not numbered on the board (no floating number on an empty point) but still appears in the answer-order card. That card lists each move in order — number, colour, coordinate — and capture moves get a chip (“提 N 子” / “captures N”) plus a red **+N** badge on the capturing stone; a total line reports all captured stones (“提子合计：N 子”). Moves that capture nothing are not flagged. The answer is canonical (always move 1 → end), even if you had already played some correct moves before revealing. |
| **Undo** | Steps back to the previous user decision (pops the auto reply too). |
| **下一题 / Next problem** | While solving the action column has a **下一题 / Next problem** button: it leaves the card for later in this round without recording a rating. After solving, the rating panel gains a full-width **下一题 →** button under the four ratings; if no rating was chosen it records the attempt as **Good** (sub-label “未评价按「会了」记录 / unrated → counts as Good”). Skipped cards come back via **Restart this round** on the done screen. |
| **Collections** | 420 **Go Game Guru Weekly Go Problems** in three collections — **Easy**, **Intermediate**, **Hard** (140 each). Bank order walks Easy → Intermediate → Hard; the library shows the three groups separately. |
| **Training collection** | **Library** opens a vertical **collection-selection list**. Choose a collection to see a page with only that collection's puzzle grid; its back link returns to the list. **Train this set** there restricts the Next-problem queue (bank order or random), due/new counts and progress to that collection. **All collections** restores the whole bank; the same choice is in **Settings → Training collection**. The daily new-problem allowance stays shared across the bank. Picking any card in the Library **also makes its collection the training collection**, even when the current scope is All collections (saved per user) — so after rating, the next problem stays in that collection. Use the scope row’s **All collections** link or Settings to return to the whole bank. |
| **Virtual collections** | **Library → ＋ Virtual collection**: build a named collection by filtering **tags across all problem folders**. Pick tags from imported taxonomies plus the shared side-to-play and difficulty tags, choose **Any** or **All**, see a live matching count, then save. Virtual collections appear in the Library and Settings training-collection picker, can be trained like a real set, edited (name/tags/match) or deleted. Definitions are stored in `settings.virtualCollections`; membership is computed live, so new/removed problems and tags update the result. |
| **Puzzle editor** | **Library → ＋ New puzzle**: set up stones, record moves and variations, comment, mark **Correct / Also correct**, live-validate against the importer rules, then **Save to Library** (local `npm start`/launcher: appends the SGF to `problems/`) or **Download SGF**. Black to play, 19×19, new puzzles only; static hosting has download only. Not a full SGF editor (use MultiGo Neo for markup/arbitrary properties). |
| **Import collection** | **Library → Import collection**: pick a folder of `.sgf` files (recursive; UTF-8, GBK/GB18030 or Big5 is detected). In-browser preview with accepted/skipped counts and reasons, editable collection name/id, and two profiles: **Strict** (existing success-marked answer trees) or **Answer lines** (keep the main line, add a `Correct` marker; White-to-play accepted). Sub-folder names become `theme` tags and each problem's `primaryTag`; side/goal/difficulty tags are added for future filtering. Imported sets are stored in this browser's **IndexedDB**, appear in the Library and are playable — no Node/server/upload. |
| **Library** | Library modal: first a **collection-selection list**; opening a collection shows a page with only that collection's numbered cells, coloured by state — not seen / learning / due / scheduled — click to practise. |
| **Info panel** | Set & number, side to play, original task comment (`黑先白死` …), mistakes & hints this attempt, next review date, deck progress, today's solved / clean solvers / streak. |
| **Board view** | Cropped “Local” view around the stones (better on phones) or the full 19×19 board. Both options are always shown as a segmented switch **[ Local | Full board ]**; the dark highlighted option is the current state, the other stays visible as the next option you can click. Coordinates use Go letters (no I) and row numbers from 19. |
| **Board report** | Small card in the sidebar below the controls (in the normal page flow, so it scrolls with the app) while a puzzle is on screen: **Cropped board size** (the current orientation's crop cols × rows; still reported when Full-board view is on), **inferred attacker/defender** with the inference basis, live black/white stone counts, **tags** (imported taxonomy labels with the primary tag highlighted; untagged built-ins fall back to difficulty and side to play), and a read-only **SGF** textbox generated from the **initial setup only** — it does not change as moves are played. `SZ` is the crop size, and `AB`/`AW` use crop-local coordinates in the displayed orientation. The SGF also has `KM` for the attacker-to-defender komi: **crop area − number of initial visible setup stones (`AB`+`AW`, before any hidden reinforcement stones)**; it is positive when White defends, negative when Black defends (SGF's KM is normally White's komi), and positive by default when the role is unclear. The SGF declares `RU[Chinese]`, so KataGo applies Chinese (area-scoring) rules. Role inference prefers the task text, then outcome wording in success comments, then the setup-stone majority; it says **Unclear** when tied or ambiguous. Below the SGF box, a second read-only **GTP console** textbox shows the latest engine transcript (`clear_board`, `loadsgf`, `play …`, `genmove …`, `final_score`, `kata-raw-nn …`) and engine error lines for the current engine action. The SGF textbox shows the SGF actually sent to KataGo, including any engine-only hidden reinforcement stones (not drawn on the board). The card can be turned on/off at **Settings → Board report card**. It stays in the page flow, hidden on the done screen, and covered by modals. |
| **KataGo engine (optional)** | **Settings → KataGo engine**: enable/disable, executable, model, GTP config and visits per move. When on, a compact **🤖** indicator appears in the top bar; a legal move **outside the SGF tree** hands the other side to KataGo over GTP. Recorded correct lines and recorded wrong/refutation lines still use the SGF flow. In an engine game, **Pass** twice ends play and **final_score** determines whether you or KataGo wins (or a draw); **Resign** ends immediately. Enabling checks files and the local server; **Test engine** tests a real startup (GTP name/version). If the engine is unavailable or fails, the normal trainer behaviour remains. Local `npm start`/launcher only. |
| **8 forms** | Each presentation draws one of the 8 dihedral orientations of the problem (“4 corners, 8 variations”): original form **23%**, each of the other 7 forms **11%**. The active orientation is shown in the info panel as “Form X / 8” / “形态 X / 8”. |
| **Bilingual UI** | English + 简体中文, switchable at any time with the **中文 | EN** toggle in the top bar action group next to **Library** and **Settings** (the highlighted option is the current language). Stored in `settings.language`; Settings → Language also offers Auto / 中文 / English. Problem comments stay in their original language. |
| **Themes** | **Settings → Theme**: **Light** (default warm paper), **Medium** (mid-tone warm paper with softened cards) or **Dark** (deep green-charcoal, warm ivory text, brighter teal accents). Device-wide, saved as `settings.theme`; applies immediately to the whole UI. The wooden board and stones keep their colours in every theme. |
| **Users** | Header user chip → Users modal: list of local players with mini performance, **add & switch**, inline **rename** (non-empty, ≤24 chars, unique names), **delete** with confirmation. Deleting the active user switches to a neighbour; deleting the last one creates a fresh default user. At startup, if more than one player is registered, a required **Choose a player** dialog appears before the puzzle; choosing a player switches to that profile and starts their queue. |
| **Performance** | “Performance →” opens the current user’s report: problems seen, attempts, clean solves/rate, average time, hints, mistakes, answers shown, active days, self-rating distribution, last 10 attempts. |
| **Leaderboard** | Top-bar **Leaderboard** button (also in the Users and Performance modals) opens a table of all local profiles: rank, player (current user highlighted), distinct problems solved out of the current bank, clean rate, current streak and attempts. Ranked by solved; ties go to higher clean rate → longer current streak → more attempts → profile order. Scoped to the whole bank, not the current training collection. |
| **Next-problem policy** | Per-user setting in Settings: **Bank order** (eligible cards in problem-number order) or **Random** (75% unseen new problems; 25% review pool = due cards + mistake-heavy cards, weighted by `1 + mistakes`). New problems still respect the daily allowance; skipped cards are never picked; a pool that is empty falls back to the other. |
| **Settings** | Every user’s daily new problems (5/10/15/20/30/50/All; per user), next-problem policy, theme, language, board view, **board report card on/off**, **KataGo engine configuration** (off by default; local only), manage users, **backup export** (JSON, all users), **backup import**, reset the current user’s progress. |
| **Who & version** | Footer: active user (avatar + name) + “Tsumego Trainer v0.3.14”; header user chip; Settings footer shows the version. `src/version.js` is the single source (`APP_NAME`, `APP_VERSION`), kept in sync with `package.json` by test. |
| **Keyboard** | `H` hint · `U` undo · `S` show answer · `1`–`4` rate after solving · `Esc` close dialog |
| **Responsive** | Three columns on desktop, single column on phones; no horizontal overflow at 390 px. |

![Leaderboard](docs/screenshots/32-leaderboard.png)

## Answer-tree judging (how the “correct move” is decided)

A compatible problem is a *branching answer tree*:

```
(;AB[...]AW[...]C[黑先]
  (;B[ea] … B[dc]C[恭喜答对！])       ← main line, ends in a success marker
  (;B[ca] … W[db]C[被吃啦])           ← wrong candidate, ends in a failure comment
  (;B[db] … )                          ← another wrong candidate (variation data, not auto-played)
)
```

`src/puzzle-model.js` classifies comments conservatively:

- **success**: contains 恭喜 / 答对 / 佩服 and does **not** contain a failure word
  — or, for Go Game Guru, an English comment starting with `Correct` / `Also correct` /
  `This is also correct` (case-insensitive)
- **failure**: 失败 / 没成功 / 不成功 / 未成功 / 重来 / 再做 / 再想 / 换种 / 换一种 / 不对 / 不行 / 错了 / 被吃 / 自杀
  — or the English near-miss phrases `Almost correct…`, `Almost got it…`, `have another go`,
  `not correct`, `wrong`, `incorrect`, `try again`

This avoids classic false positives such as `成劫杀，正解是无条件杀。请再做一遍！`
(contains “正解” but is a failure), `双活，这次你没成功`, or Go Game Guru's
`Almost correct, but …`. A child counts as correct when its subtree contains a
success node. The success marker may sit at an **internal** node: the trainer
finishes there, and trailing explanations below it (Go Game Guru sometimes adds one)
are never played. Both importers check the main line for an explicit success marker.
The full marker tables, matching rules and examples are in
[`docs/sgf-comment-markers.md`](docs/sgf-comment-markers.md). In `src/session.js`:

1. a legal user move not matching any child → `wrong / off-tree`, 1 mistake, transient ✗ on the board;
2. a child that is not correct → `wrong-line`: an **interactive refutation line**
   starts. The user's move is applied; opponent replies are auto-played along the
   line; the user must play their own moves. At the terminal position the mistake is
   counted, the session enters `refuting`, and the ✗ card appears; **Try again**
   restores the position before the wrong move (the mistake remains counted);
3. a correct child → accepted; if that node is a success node → **solved**;
   otherwise the opponent's first-child reply is auto-played and play continues.

Future problem sets with a different convention (e.g. line-only SGFs without success
comments) need a small extension: `isCorrectChild` already falls back to “first child
only”, but such sets are **not** imported yet. The trainer never claims a move is
objectively wrong just because it differs from a single recorded line: off-tree moves
say “not in the solution”. The optional KataGo engine (Settings → KataGo engine) can
instead play the other side after an off-line move, but recording a solve and SRS
scheduling still rely on the recorded SGF success markers.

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
  and device-level UI settings (language, board view, theme). A fresh browser starts with
  one default user (`Player 1` / `棋友 1`); add more from the user chip.
- **Switching** a user swaps the deck state, SRS schedule, daily stats and daily
  new-problem allowance. A puzzle is recorded only when you rate it after solving —
  a half-finished attempt is lost when you switch or close the page.
- **Leaderboard** ranks all local profiles in one table: **Solved** counts distinct
  problems in the current bank that have at least one rating/rep (cards for removed
  problems are ignored); ties compare **clean rate** → **current streak** → **attempts**
  → profile order. It always uses the whole bank, regardless of each player’s current
  training collection, so rankings stay comparable. The modal explains the rule in
  place (`buildLeaderboard()` in `src/users.js`).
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
  For moving a collection or attempt history **to another app**, use the separate
  [portable bundles](docs/portable-bundles.md) instead of this app-specific backup.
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

## Optional KataGo engine

The local app can let **KataGo take the other side** when your response leaves the
stored SGF lines. It is **off by default** and configured in **Settings → KataGo
engine**: enable/disable, KataGo executable, model file, GTP config file and visits per
move. The defaults point at this device's `C:/katago/...` installation; change the
paths on another machine. When enabling, the app checks the files and the local
engine bridge: missing files or an unreachable server keep the setting off with an
inline error. **Test engine** starts KataGo and asks its GTP name/version.

- **Local only.** The bridge is served by `tools/serve.mjs` (`npm start` or
  `Start Tsumego.bat`). A static `dist/` deployment has no engine endpoints and falls
  back to the normal trainer behaviour.
- **When it plays.** Recorded correct **and recorded wrong/refutation** branches stay
  on the SGF flow; a wrong branch is played interactively as described above. Only a
  legal move **outside the SGF tree** hands the reply to KataGo. From then on the game
  continues as user (the puzzle's to-play colour) against KataGo on the cropped board;
  every further user move goes through KataGo. Your move appears immediately on the
  board while KataGo thinks; the board-top chip shows “KataGo (White) is thinking…”
  and then “Your turn (Black)”, so only the opponent's reply is automatic.
- **Hidden reinforcement for the attacker.** When the player is the attacker and KataGo is the defender, the engine-only feed SGF gets extra attacker stones along the **open/outside sides of the crop** — a side is open when its border line has no stone in the initial setup. They alternate every other point, anchored at the outside corner shared by adjacent open sides (bottom-right when right and bottom are open), and never replace an existing stone. They exist only in the SGF sent to KataGo over GTP — not on the main board — and the board-report SGF textbox shows that engine-feed SGF. (If the player is the defender, or roles are unclear, nothing is added.)
- **On-screen indicator.** While the engine setting is on, the top bar shows a compact
  emoji pill reflecting actual availability: **🤖** when ready, **⏳** while checking,
  or **⚠️** when unavailable; hover/aria text explains the state and clicking opens
  Settings → KataGo engine. It disappears when the engine is switched off. A failed
  engine request flips it to unavailable.
- **Protocol.** The browser sends the generated cropped initial-position SGF (`SZ`,
  `KM`, `RU[Chinese]`, `PL`, `AB`/`AW`) and the moves played. KataGo's `loadsgf` applies the Chinese rules declared there. The server starts one persistent
  KataGo **GTP** process, writes the SGF to a temp file, sends `loadsgf`, replays the
  moves with `play`, and asks `genmove` for the side opposite the user. After two
  passes it replays the same position and asks `final_score` for the winner. The GTP
  command layer follows the same pattern as my-Sabaki's engine integration (one live
  process, load position, generate a move). Engine games are limited to the crop;
  moves outside it are refused.
- **Crop-boundary capture rules.** Engine games are played on the cropped board KataGo sees: moves and captures use the crop boundary, not the full 19×19 board. A stone on an artificial crop edge can therefore be captured when the crop position has no liberties, even if the full 19×19 board would have an empty point beyond the crop. Undo/rebuild replays use the same boundary.
- **Leaving engine play.** Hint and Show answer are hidden while the engine game is
  active. Undo removes a user move + KataGo reply as a pair and returns to the SGF
  line when no engine history remains; Next problem leaves the game. An engine game
  does not reach an SGF success node, so it does not record a solved card or SRS
  rating.
- **Finishing & result.** The action column adds **Pass** and **Resign** once you are
  in an engine game. Two consecutive passes end the game: the app asks GTP
  `final_score` (using the rules declared in the SGF — `RU[Chinese]` — and
  the generated SGF's signed `KM`) and maps the returned B/W
  winner to you or KataGo. A `resign` result from KataGo counts as your win; your
  own Resign counts as a KataGo win. When KataGo wins, the result card only says
  **Black wins** or **White wins**; otherwise it shows **You win!** or **Draw** with
  the reason and final score. After the score — or after a resignation — the app
  reads KataGo's signed `whiteOwnership` output (+1 White, −1 Black) and removes
  stones that are dead by ownership from the locked board. The board is then locked
  and the other controls reduce to **Next problem**. Engine-game results are not added
  to the SRS rating history.
- **Fallback.** If the engine is off, its files are missing, the local server is
  unreachable, or a request fails before the engine game starts, the ordinary trainer
  flow is used (recorded branches follow SGF refutation lines; off-tree moves get the
  normal wrong-move message) and a toast explains that KataGo was unavailable. If an already-active engine game loses its
  engine, an error card is shown and the position is left unchanged so the move can
  be retried.
- **Preflight & persistent failures.** Before sending an off-tree move, the app uses
  the known availability; if unavailable it skips the request and immediately uses
  the fallback + toast. An unknown state gets a short status check first. The last
  engine failure is stored in localStorage, shown in Settings and on the badge across
  reloads; it is cleared by a successful Test engine/request, a path edit, or turning
  the engine off. Status/preflight checks have short timeouts, and the explicit Test
  engine startup check is capped at 45 seconds.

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

**User guide:** [`docs/making-a-tsumego-collection.md`](docs/making-a-tsumego-collection.md)
walks through making your own collection end to end — preparing SGFs, importing, checking,
optional difficulty/tag metadata, licences, and sharing or moving it.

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

Two ways: the **in-app importer** (Library → Import collection, no Node needed) and the
command-line `tools/import.mjs`. Both share the conversion core in
[`src/collection-core.js`](src/collection-core.js). The importer scans a folder
recursively, auto-detects UTF-8 / GB18030 / Big5 (`CA[big5]`), and keeps a problem when:

- both colours have setup stones;
- the main line contains an explicit **success marker** (`恭喜`, `答对`, `佩服`,
  or `Correct` / `Also correct`);
- every move in every branch replays legally with `@sabaki/go-board`.

Black **or White** to play and one-line **or** branching trees are accepted. The
default `--profile strict` uses the answer tree as-is. `--profile answer-line` is for
answer-only books: it keeps each file's first-child main line, drops other variations
and adds `Correct` at the terminal node.

```powershell
node tools/import.mjs --source "D:\my-sgf\collection" --set-id my-set --set-title "My set" --limit 100 --dry-run
node tools/import.mjs --source "D:\my-sgf\collection" --set-id my-set --set-title "My set" --limit 100 --profile answer-line --dry-run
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
| `--profile <name>` | `strict` | `strict` = use the SGF answer tree as-is; `answer-line` = keep only the main line and add `Correct` (drops other variations; allows White-to-play) |
| `--set-id <id>` | `local` | Sub-folder / id prefix, e.g. `my-set` → `my-set-001` |
| `--set-title <title>` | `My problems` | Title shown in the UI |
| `--dry-run` | off | Scan and print counts only; writes nothing |
| `--add` | off | Merge into the existing local dataset (same set id = replace that set) |

Then `npm start` (or `npm run site` for a deployable `dist/`) and the trainer uses
your set.

**In the app:** Library → **Import collection** → choose a folder. The preview shows
how many SGFs were found/accepted/skipped (with reasons), lets you edit the collection
name/id, and choose the same `strict` / `answer-line` profiles. Sub-folder names become
`theme` tags + each problem's `primaryTag` (plus `side-*`, `goal-*`, `level-*` tags
derived from the prompt when available); the taxonomy is saved with the collection.
Imported data stays in this browser's IndexedDB (not in `problems/`), survives reloads,
and merges with the built-in set in the Library. **Library → ＋ Virtual collection** can
filter by these tags across all sets; there is no standalone tag-editor UI yet.

**Unknown placeholders (Answer-lines imports):** extra non-main variation lines are not
discarded silently — each is stored on the problem as
`unresolvedVariations: [{ outcome: "unknown", moves: [...] }]` (full move sequence from
the root; a neutral leaf comment such as `变化` is kept as `comment`) and the problem
gets the tag `variation-outcome-unknown`. The preview reports how many lines/files this
affects. A terminal comment that is already a success marker is kept; a **neutral**
terminal comment such as `万年劫` is kept as `Correct\n万年劫`; a conflicting failure
comment is replaced by `Correct`. The prompt is built from the root comment, falling
back to `GN[黑先/白先]` and `EV[...]` (e.g. `黑先 · 做活` for the 围棋死活1000题 set).
Only when all of those are unusable is the prompt placeholder **`Unknown`** used (tag
`goal-unknown`, e.g. 950-set card `950-688`). These placeholders are data for a future
variation editor; they are **not judged yet** (an unknown line is not accepted as an
answer). For the 950 set that is **131 unlabelled variation lines in 121 files** plus
**1 prompt placeholder**.

| Import preview (answer-line profile) | Imported collection in the Library |
|---|---|
| ![Import collection dialog](docs/screenshots/16-import-dialog.png) | ![Imported collection](docs/screenshots/17-imported-library.png) |

### Moving a collection between apps

Use the portable interchange formats — a **collection bundle** (SGFs + metadata,
never history) and an optional separate **progress file**. `problems-data.js`
and the Settings backup are app-specific and are not meant for cross-app transfer.

```powershell
# collection only (no history)
node tools/export-collection.mjs --out exports/my-collection
node tools/import-collection.mjs --bundle exports/my-collection --replace --dry-run
node tools/import-collection.mjs --bundle exports/my-collection --replace

# optional attempt history
node tools/export-progress.mjs --backup backup.json --collection exports/my-collection --out progress.json
node tools/import-progress.mjs --progress progress.json --backup target-backup.json --collection exports/my-collection --out merged-backup.json
# then in the target app: Settings → Import backup → merged-backup.json
```

Formats, field tables, merge/conflict rules and the import/export details are in
[`docs/portable-bundles.md`](docs/portable-bundles.md). `npm run export:collection`,
`import:collection`, `export:progress` and `import:progress` are aliases for the four
scripts. `import-collection` replaces the dataset (it refuses a non-empty target
without `--replace`) and only accepts puzzles this app can judge.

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
  editor-model.js              puzzle editor: setup stones, move/variation tree, SGF serialise + validate
  role-inference.js            heuristic attacker/defender inference for the board report
  komi.js                      attacker-to-defender komi for the cropped SGF (signed for SGF KM)
  session.js                   solving state machine (moves, interactive refutation lines, engine continuation, hint, undo, reveal)
srs.js                       spaced-repetition scheduler + daily queue
selection.js                 next-problem policy: bank order / random 75% new · 25% mistake-weighted review pool
collection-core.js           shared importer/converter core (UTF-8/GB18030/Big5 decode, strict + answer-line profiles, tags/taxonomy)
user-collections.js          IndexedDB store for collections imported in the browser
users.js                     multi-user store (v1→v2 migration), backups, attempt recording, performance aggregates
symmetry.js                  "4 corners, 8 variations": D4 transforms, weighted pickForm, view/signMap transforms
version.js                   APP_NAME / APP_VERSION shown in footer & settings (kept in sync with package.json)
  board-svg.js                 SVG board renderer + pointer→grid mapping
  i18n.js                      English / 简体中文 strings
problems/                      gitignored local puzzle data (ggg-easy/-intermediate/-hard; NOT in this repo)
tools/
  import.mjs                   CLI importer: SGF folder → normalized problems/ (--profile strict|answer-line; local only)
  import-ggg.mjs               Go Game Guru 420-problem importer → 3 collections + licence/credit metadata
  authoring.mjs                editor's local save helper: validate → append a new SGF to problems/ (used by serve.mjs)
  gtp.mjs                      persistent GTP client for KataGo (one command at a time, multi-line responses)
  engine-service.mjs           local SGF → KataGo GTP bridge (loadsgf, play, genmove, temp SGF, file checks)
  export-collection.mjs        portable collection bundle exporter (SGFs + metadata, no history)
  import-collection.mjs        validate + install a portable collection bundle into problems/
  export-progress.mjs          app backup JSON → portable progress JSON
  import-progress.mjs          merge portable progress into an app backup JSON (as new profiles)
  interchange.mjs              shared implementation of the portable formats + validation
  cli-args.mjs                 tiny argument parser for those CLIs
  build.mjs                    esbuild CLI bundle → app.js
  build-site.mjs               copy deployable static site → dist/
  launch.mjs                   one-click launcher used by Start Tsumego.bat (reuse/free port, open browser, auto-close when last tab closes)
  serve.mjs                    zero-dependency static dev server + /__live SSE + local /__author/* save API + /__engine/* KataGo bridge
  e2e.mjs, shot.mjs, cdp.mjs   headless Chrome UI tests / screenshots (real clicks)
  verify-live.mjs              real-lifecycle check: Start Tsumego.bat + Chrome load → reload → close → batch exits
tests/                         node --test suites — 122 tests (model, session, SRS, data, users, i18n, symmetry,
                               selection, app-meta, serve, collection-core, interchange, editor-model, authoring,
                               engine, komi, role-inference, crop-fortify)
docs/adding-puzzle-collections.md  maintainer guide: importing / adding puzzle sets
docs/making-a-tsumego-collection.md  user guide: making, checking and sharing your own collection
docs/sgf-comment-markers.md    classifier reference: success / failure / neutral markers
docs/portable-bundles.md       portable collection + progress formats and CLI workflow
docs/sgf-ff4-assessment.md     FF[4] compliance assessment + tools/assess-ff4.py
README.zh-CN.md                Chinese overview (same feature set)
docs/README.zh-CN.md           Chinese guide index; links to the English deep dives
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
npm run e2e           # 308 real-browser checks in headless Chrome/Edge (needs the sample data)
npm run verify:live   # real Windows launcher lifecycle check (needs the sample data)
node tools/shot.mjs preview/x.png 1440 1100   # quick screenshot
```

`npm test` covers comment classification, SGF/coordinate helpers, session flows,
SRS transitions/queue/streak, the user store (CRUD, v1→v2 migration, backup round
trip, attempt aggregates, prefs), i18n parity, the static server + SSE presence
channel, the 8 symmetries (bijections/inverses, 23%/11% pickForm buckets + 100k
sample distribution, transformed crops), next-problem selection (bank order; random
75/25 branch boundaries, mistake-weighted review pool, roundDone/due/skip rules,
fallbacks, 20k-draw distribution), app-version checks, the engine helpers
(GTP coordinates, `final_score` / `whiteOwnership` parsing, engine config and status
checks, komi formula, attacker/defender role inference, open-side hidden-fortification
patterns for every outside-corner orientation and occupied borders), and the shared importer core
(`tests/collection-core.test.mjs`: UTF-8/GB18030/Big5 decode, strict vs answer-line
profiles, White-to-play and line-only puzzles, folder→theme/side/goal/difficulty tags and
taxonomy, prompt fallback `GN`/`EV`→`黑先 · 做活`, preserved neutral terminal comments,
converted-line solving). E2E additionally checks the top-bar language toggle
(both options shown in the top-right action cluster next to Library/Settings, active
highlight, English ⇄ 中文 re-render, `settings.language` saved, and that it is no
longer in the board footer), the **下一题 / Next problem** button (skipping while
unsolved records no rating; pressing it on a solved card without a rating records Good
and advances), and the **in-app Import collection** dialog: synthetic SGF files through
the real file input, strict vs answer-line preview counts and skip reasons, editable
name/id, folder-derived tags and taxonomy, IndexedDB persistence after reload,
solving an imported converted puzzle, **selecting a problem adopting its collection as
the persisted training scope** (after rating, the next problem stays in the imported
collection), and removing an imported collection (only imported rows have a Remove
button; its problems and saved progress are cleared, the scope falls back to All, and
the removal survives a reload). It also exercises the **Theme** setting: Light default, Medium and Dark applied immediately and saved, colour checks, and switching back to Light; that the goban border lines are thicker than inner grid lines; and the **Leaderboard** (top-bar button, ranked rows, solved count, current-user highlight, ranking note, Escape to close). It also covers the **board report** (cropped size, stone counts, role inference, read-only initial SGF and signed komi, GTP console), **interactive refutation lines** (user plays their own moves, X/Retry only at the end), and the **KataGo setting** (off by default, config fields, on/off badge; no real model is started). It checks that the board-report SGF shows the engine feed with hidden attacker stones only when the player is the attacker and KataGo defends, and shows no extra stones when the player defends. It also covers the **virtual-collection builder** (tag matching, live count, training, deletion), the **startup player chooser** for multiple local profiles, and the **board-report card toggle**.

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
  `tools/import-ggg.mjs` to regenerate it. Other SGF sets can be imported in the
  browser (Library → Import collection) or with `tools/import.mjs`; success markers
  are required for strict trees and are synthesised by the answer-line profile.
- Users are **local profiles**, not authenticated accounts: no passwords, roles, or
  server-side isolation; anyone using this browser can switch profiles.
- No cloud sync / cross-device merge; no PWA service worker yet.
- KataGo is an optional **off-line opponent**, not an answer verifier: it runs only
  through the local Node server, plays on the cropped board, and an engine game does
  not reach a solved/rated card. Static hosting has no engine endpoints.
- Alternative-correct handling relies on the success/failure comment conventions.
- **Imported collections** live only in this browser's IndexedDB: there is no cloud
  sync and no multi-device merge. They can be removed from the Library (✕ next to the
  row, or **Remove collection** on the set page; confirmation clears their saved
  progress). Re-importing the same set id in the dialog replaces it. Settings → Export backup only contains
  player progress (not the imported SGF collections) — export/move collections with
  the Node portable-bundle tools for now. Per-imported-collection credits are not shown
  in the footer/About (the built-in Go Game Guru credit stays). There is no browser
  ZIP/portable-bundle import yet; the picker needs folder input support
  (Chrome/Edge/Firefox). Virtual collections provide tag-based filtering; a full tag editor is still future work. `Unknown`
  placeholders (extra variation lines, missing prompt) are stored but there is no
  variation editor yet, and unknown variation lines are not accepted as answers while
  unresolved.
- The in-app puzzle editor creates new **19×19, black-to-play** puzzles only. It does not
  edit existing/bundled problems and does not offer arbitrary SGF properties, labels/markup,
  board sizes or engine analysis. Direct **Save to Library** needs the local Node server
  (`npm start`/launcher); static hosting falls back to downloading the SGF.

---

SGF parsing & rules by [@sabaki/sgf](https://github.com/SabakiHQ/sgf) and
[@sabaki/go-board](https://github.com/SabakiHQ/go-board) (MIT). Board rendering and
trainer code are project-specific.

Problem data: **Go Game Guru Weekly Go Problems** by An Younggil (8 dan) and David
Ormerod / Go Game Guru, licensed **CC BY-NC-SA 4.0** — see
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
