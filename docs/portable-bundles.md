# Portable collection & progress bundles

Two separate interchange formats let a puzzle collection move between apps — and
let a player carry their attempt history across — without relying on this app's
`localStorage`, its generated `problems-data.js`, or its internal SRS state.

| | Collection bundle | Progress file |
|---|---|---|
| Format | `tsumego.collection` (a **folder**) | `tsumego.progress` (one **JSON** file) |
| Contains | SGFs, metadata, taxonomy, licence files | optional profiles + attempts + schedule |
| Contains history? | **Never** | Yes (this is the optional part) |
| User data / privacy | none | names + solving history — treat as private |

Keep them separate: export a collection without history by default, and export
progress only when wanted. A ZIP is just packaging; if you zip both, the
`progress.json` member is optional and independently importable.

## Collection bundle (`tsumego.collection`)

```text
my-collection/
  collection.json          # index + metadata (this is the manifest)
  taxonomy.json            # one shared controlled vocabulary (tag IDs)
  problems/
    <problem-id>.sgf       # raw FF[4] SGFs, unchanged
  license/…                # licence file(s) referenced by collection.json
  ATTRIBUTION.md           # optional attribution file (see meta.credit)
  THIRD_PARTY_NOTICES.md   # copied from the repo root when present
  checksums.sha256         # sha256 of every file except itself
```

### `collection.json`

```json
{
  "format": "tsumego.collection",
  "formatVersion": 1,
  "id": "ggg-weekly-420",
  "name": "Go Game Guru Weekly Go Problems",
  "bundleVersion": "sha256:…",
  "exportedAt": "2026-12-31T…Z",
  "generator": { "app": "Tsumego Trainer", "version": "0.3.13", "tool": "tools/export-collection.mjs" },
  "collections": [
    { "id": "ggg-easy", "title": "Go Game Guru · Easy", "count": 140, "difficulty": "easy" },
    { "id": "ggg-intermediate", "title": "Go Game Guru · Intermediate", "count": 140, "difficulty": "intermediate" },
    { "id": "ggg-hard", "title": "Go Game Guru · Hard", "count": 140, "difficulty": "hard" }
  ],
  "difficultyScales": {
    "go-game-guru-weekly-go-problems": { "name": "Go Game Guru Weekly Go Problems", "levels": ["easy", "intermediate", "hard"] }
  },
  "taxonomy": "taxonomy.json",
  "source": { "name": "Go Game Guru Weekly Go Problems", "authors": "…", "revision": "…" },
  "license": { "id": "CC-BY-NC-SA-4.0", "url": "…", "file": "license/CC-BY-NC-SA-4.0.txt" },
  "credit": { "attribution": "…", "license": "CC BY-NC-SA 4.0", "licenseUrl": "…", "sourceUrl": "…", "licenseFile": "…", "attributionFile": "…" },
  "attribution": "…",
  "modifications": "…",
  "note": "…",
  "problems": [
    {
      "id": "ggg-easy-001",
      "sgf": "problems/ggg-easy-001.sgf",
      "sha256": "…",
      "collections": ["ggg-easy"],
      "difficulty": { "scale": "go-game-guru-weekly-go-problems", "raw": "easy", "rank": 1, "basis": "collection" },
      "tags": ["ko", "carpenters-square"],
      "primaryTag": "carpenters-square",
      "label": "#1",
      "prompt": "",
      "source": { "file": "easy/ggg-easy-01.sgf", "number": "01", "title": "Go Game Guru Weekly Go Problems" }
    }
  ]
}
```

Rules and conventions:

- **`id`** — immutable problem identity, `[A-Za-z0-9][A-Za-z0-9._-]{0,199}`.
  Never a row number; never regenerated for the same puzzle.
- **`sgf`** — relative path inside the bundle, filename-safe; raw SGF bytes.
  `sha256` is the hash of those bytes. Verify before importing.
- **`collections`** on a problem — membership; the first entry is the app's
  `set` (the app's UI groups by `set`). **`collections`** at top level — the
  group titles/counts/difficulty labels (this is the app's old `meta.collections`).
- **`difficulty`** — optional structured object: a source-local `scale`, raw
  label, 1-based rank within that scale, and `basis` (`collection`/`problem`).
  Extra optional `difficultyDetail` from the app is kept only in
  `manifest.json`; the bundle always exposes the portable object.
- **`tags` / `primaryTag`** — optional tag IDs from `taxonomy.json`; multi-label.
  Every new problem may have zero or more; `primaryTag` (if present) must be one
  of them.
- **`sgf` content is assumed to be compatible with the target app.** For
  `import-collection.mjs` (Tsumego Trainer target) that means: both colours in the
  setup, a success marker on the main line (`Correct`, `Also correct`, `恭喜答对`, …)
  and legal moves. Either colour to play is accepted, and branching is optional
  (single-line answers are judged as `line` trees). Other apps can of course accept
  other SGFs; such files still round-trip through the format unchanged.
- **`bundleVersion`** — `sha256:` + hash of the sorted `id ⇥ sha256` list.
  It changes only when the set of problems or their SGF bytes change; editing
  metadata/tags does not invalidate attempt history. Progress files reference
  this value.
- **`checksums.sha256`** — one `sha256sum`-style line per file other than
  itself. Export writes it; import verifies it (if present) and always verifies
  each problem's `sha256`.
- Licence/attribution files referenced from `license.file` / `credit.*File` are
  copied into the bundle at the same relative paths. The export refuses to omit
  a referenced file that does not exist.

SGF files remain FF[4] (see [sgf-ff4-assessment.md](sgf-ff4-assessment.md));
the app's classifier markers stay free-text comments (see
[sgf-comment-markers.md](sgf-comment-markers.md)). No private SGF properties
are needed for this format.

## Progress file (`tsumego.progress`)

```json
{
  "format": "tsumego.progress",
  "formatVersion": 1,
  "exportedAt": "2026-12-31T…Z",
  "creator": { "app": "Tsumego Trainer", "version": "0.3.13" },
  "collection": { "id": "ggg-weekly-420", "bundleVersion": "sha256:…" },
  "profiles": [
    {
      "profileId": "u-…",
      "name": "Alice",
      "attempts": [
        {
          "eventId": "evt-…",
          "problemId": "ggg-easy-001",
          "problemSha256": "…",
          "finishedAt": "2026-12-31T02:58:10.000Z",
          "result": "solved",
          "rating": "good",
          "clean": true,
          "revealed": false,
          "mistakes": 0,
          "hints": 0,
          "elapsedMs": 12000,
          "wasNew": true
        }
      ],
      "summary": {
        "attempts": 1, "clean": 1, "revealed": 0, "mistakes": 0, "hints": 0,
        "totalMs": 12000, "timed": 1,
        "ratings": { "again": 0, "hard": 0, "good": 1, "easy": 0 },
        "firstAt": "2026-12-31T02:58:10.000Z", "lastAt": "2026-12-31T02:58:10.000Z"
      },
      "daily": { "2026-12-31": { "solved": 1, "clean": 1, "newCards": 1, "reviews": 0, "again": 0, "mistakes": 0, "hints": 0 } },
      "scheduling": {
        "tsumego-srs-v2": {
          "cards": { "ggg-easy-001": { "phase": "review", "due": 1767085090000, "interval": 1, "ease": 2.5, "…": "…" } },
          "prefs": { "newPerDay": 10, "pickMode": "sequence" }
        }
      }
    }
  ]
}
```

- **`attempts`** is the portable record: rated attempts that the app still keeps
  in its history (the app caps `history` at the last **500** per profile). An
  app moving this progress elsewhere can import these events and rebuild its own
  solver statistics. Each `eventId` is deterministic
  (`evt-` + first 24 hex of sha256 of the attempt facts), so re-exporting and
  merging does not duplicate events.
- **`summary`** is the all-time aggregate from the app's stats. It can include
  attempts older than the retained `attempts` list. Keep it as the aggregate
  baseline; don't also add the `attempts` counts to it.
- **`daily`** — per-day activity counters (for streaks / activity charts);
  app-neutral.
- **`scheduling["tsumego-srs-v2"]`** — app-specific derived state: the SRS card
  map plus the user's card preferences. Other apps should ignore it and
  recompute their own schedule from `attempts`. It is namespaced so other
  algorithms can coexist later.
- **`profileId` is local** — importing creates new local profiles; it does not
  overwrite or map onto existing users. On a name collision the new profile
  becomes `Name (imported)`, `Name (imported 2)`, … . Existing profiles are
  untouched.
- Time strings are ISO-8601 UTC; ids are opaque; results are `solved` /
  `revealed` in this exporter (`rating` remains the user's Again/Hard/Good/Easy
  rating).

## CLI workflow

All four scripts are also `npm run` scripts.

### 1. Export a collection (no history)

```powershell
node tools/export-collection.mjs --out exports/ggg-weekly-420
# optional: --problems problems --id ggg-weekly-420 --name "Go Game Guru Weekly Go Problems" --force
```

The target folder receives `collection.json`, `taxonomy.json`, raw SGFs, licence
files, attribution and checksums. It never contains progress or user data. The
`--force` flag is required to replace a non-empty output folder. (To transport it,
zip the folder yourself; a ZIP is not required by the format.)

### 2. Import a collection into Tsumego Trainer

```powershell
node tools/import-collection.mjs --bundle exports/ggg-weekly-420 --replace --dry-run
node tools/import-collection.mjs --bundle exports/ggg-weekly-420 --replace
```

- Validates format/version, file checksums, per-problem sha256, taxonomy tags,
  and that every SGF is playable by this app (see the compatibility list above).
  Any incompatible file aborts the import before anything is written.
- **Replaces the entire local dataset** in `problems/` (the same way
  `import-ggg.mjs` does). Without `--replace`, a non-empty target is refused.
  `--problems <dir>` selects another target folder; `--dry-run` validates only.
- Preserves provenance/licence/credit metadata in `problems/manifest.json` and
  `problems/problems-data.js`, writes the grouped SGF folders, copies
  `taxonomy.json` and referenced licence/attribution files.
- This app's importer accepts **both colours to play, line or branching trees**, as
  long as both setup colours, a main-line success marker and legal moves are present.
  For ordinary SGF folders use `tools/import.mjs --add` (with `--profile answer-line`
  for answer-only books), or use the in-app **Library → Import collection** dialog.

### 3. Export progress (with history)

```powershell
# In the source app: Settings → Export backup → save backup.json
node tools/export-progress.mjs --backup backup.json --collection exports/ggg-weekly-420 --out progress.json
# optional: --profile "Alice"  (repeat or comma-separate for several profiles)
```

`--collection` attaches the bundle id/version and each attempt's problem sha256;
if omitted the file still exports but `collection` is `null` and
`problemSha256` is `null` (import then trusts problem ids only).

### 4. Import progress into the target app

```powershell
# In the target app: Settings → Export backup → save target-backup.json (empty backup is fine)
node tools/import-progress.mjs --progress progress.json --backup target-backup.json `
  --collection exports/ggg-weekly-420 --out merged-backup.json
# Then: target app → Settings → Import backup → choose merged-backup.json
```

- Adds each progress profile as a **new local profile**; existing users are kept.
- If `--collection` is supplied, attempts are imported only when the problem id
  exists in the bundle and (when present) `problemSha256` matches that bundle's
  SGF. Mismatches, unknown problems and >500-cap drops are counted in the
  report; the summary aggregate from the source is preserved.
- `scheduling["tsumego-srs-v2"].cards` restore this app's due/review state;
  `summary`, `daily` and attempts are restored to the new profile.
- `--dry-run` prints the report only. The output is a normal app backup
  (`{app:'tsumego-trainer', version:2, exportedAt, store}`), importable via
  Settings → Import backup (that import replaces the local store, including the
  users you kept alongside the imported ones).

### With or without attempt history

- **Without history:** run only `export-collection` → `import-collection`.
- **With history:** also run `export-progress` → `import-progress`, then import
  the merged backup in the target app.

## Merge / conflict rules

| Situation | Behaviour |
|---|---|
| Same `id`, same `sha256` | same puzzle; metadata can change without invalidating progress |
| Same `id`, different `sha256` | bundle import replaces the dataset; progress attempts for that problem are skipped as hash mismatch instead of being silently attached |
| Problem missing from target | progress attempt is skipped and counted as unresolved |
| Two exports merged | dedupe attempts by deterministic `eventId`; histories are ordered by timestamp; only the last 500 per app profile are retained |
| Name already exists | imported profile gets `(imported)` / `(imported N)` suffix; existing user untouched |
| Existing target dataset | `import-collection` refuses unless `--replace`; all validation completes before the target is removed and rewritten |

## Security / privacy notes

- Collection bundles must not contain progress/user data — the exporter never
  writes any.
- Progress files contain profile names, timestamps and solve/mistake history.
  Treat them as personal data; only export the profiles you intend to move.
- Both formats are plain JSON/SGF (no executable code, no scripts loaded).

## Files

- `tools/interchange.mjs` — shared Node implementation (formats, validation,
  export/import, progress merge).
- `tools/export-collection.mjs`, `tools/import-collection.mjs`,
  `tools/export-progress.mjs`, `tools/import-progress.mjs` — CLIs.
- `tools/cli-args.mjs` — small argument parser.
- `tests/interchange.test.mjs` — synthetic round-trip, checksum/format
  validation, profile collision, hash mismatch and unresolved-attempt tests.
