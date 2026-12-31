# SGF FF[4] compliance assessment

- **Assessed:** 2026-12-25
- **Active question files:** `problems/ggg-easy/*.sgf`, `problems/ggg-intermediate/*.sgf`,
  `problems/ggg-hard/*.sgf` — **420 files**
- **Also checked:** the legacy `problems/tom-chuji/*.sgf` snapshot (100 files, not referenced by
  `problems/manifest.json`) — 520 files in total
- **Parser:** [sgfmill](https://pypi.org/project/sgfmill/) 1.1.1
  (`Sgf_game.from_bytes` + `sgf_grammar.parse_sgf_collection`) on Python 3.15
- **Spec:** [SGF FF[4]](https://www.red-bean.com/sgf/sgf4.html),
  [FF[4] properties](https://www.red-bean.com/sgf/properties.html),
  [Go (GM[1])](https://www.red-bean.com/sgf/go.html)

## Verdict

**PASS — no FF[4] violations were found in any of the 420 active files** (and none in the 520
files checked overall).

- `sgfmill` parses **420/420** active SGFs without error; each file is a single game tree.
- All 420 carry **`FF[4]`**, `GM[1]`, `SZ[19]`, `CA[UTF-8]`, `AP[CGoban:3]`, `ST[2]`,
  `RU[Japanese]`.
- The active set contains **37,438 nodes** (including all branches/variations).
- `sgfmill` parses **520/520** if the 100 legacy tom-chuji files are included (39,317 nodes).

## Header values in the 420 active files

| Property | Value | Files |
|---|---|---:|
| `FF` | `4` | 420 / 420 |
| `GM` | `1` (Go) | 420 / 420 |
| `SZ` | `19` | 420 / 420 |
| `CA` | `UTF-8` | 420 / 420 |
| `AP` | `CGoban:3` | 420 / 420 |
| `ST` | `2` | 420 / 420 |
| `RU` | `Japanese` | 420 / 420 |
| `KM` | `0.00` (409 files), `6.50` (1 file), absent (10 files) | 410 / 420 |

`KM` is optional in FF[4] (default 0.0 when absent); **10 of the 420 files omit it**, so
the default applies. The single `6.50` value is a legal real number. No compliance issue
comes from this.

## What was checked

| FF[4] rule | Result |
|---|---|
| Syntax parses as a game tree / collection; exactly one game tree per file | ✅ 420/420 |
| UTF-8 decoding (per `CA[UTF-8]`) | ✅ 420/420 |
| `FF[4]`, `GM[1]`, root-only properties appear only in a root node | ✅ |
| Known property identifiers; uppercase identifiers; no duplicate property per node | ✅ |
| Single-value properties (e.g. `C`, `SZ`, `AP`, `KM`) carry exactly one value | ✅ |
| Root properties are not repeated below the root | ✅ |
| Game-info properties appear at most once on any root-to-leaf path | ✅ |
| `B`/`W` moves are two lowercase letters within `a`–`s` (or `[]`/`[tt]` pass) | ✅ |
| A node never contains both `B` and `W` | ✅ |
| Move properties are not mixed with setup properties (`AB`/`AW`/`AE`/`PL`) in one node | ✅ |
| `AB`/`AW`/`AE` points are in range, unique per property, non-overlapping across those properties, and no illegal 1×1 rectangles | ✅ |
| `LB` is `point:simpletext`; points valid and unique per node | ✅ |
| Markup properties present in the data (`TR`) point in range and unique per node | ✅ |
| `PL` is `B` or `W`; `KM` is a real number; `ST` is in 0–3; `AP` is `name:version` | ✅ |
| No unknown properties (inventory: `FF GM CA AP ST SZ RU KM SO GN C B W AB AW LB TR`) | ✅ |

The parser used for the main pass, `sgfmill`, is a library, not a conformance checker: it
intentionally merges duplicate property identifiers and does not enforce every property
type/range rule. For that reason a supplementary raw-token audit (duplicates, identifiers,
value counts, point formats, markup uniqueness, range checks) was run in addition to
`sgfmill`.

## Out of scope / not problems

- **The classifier markers (`Correct`, `Also correct`, `Almost correct…`) are free text.**
  `C[...]` may contain any text; FF[4] has no opinion about what a comment means. The app’s
  classifier is a separate layer (see [sgf-comment-markers.md](sgf-comment-markers.md)).
  Nothing in the SGFs is a custom property, so the files remain ordinary FF[4] SGFs.
- **Move legality is not an FF[4] requirement.** FF[4] says to execute syntactically valid
  moves even if they are illegal under the game rules. Separately, the app’s importers and
  data tests already replay every branch with `@sabaki/go-board`; that passed for the
  active set. The SGFs carry a position setup (`AB`/`AW`) and `C[Black to play.]` rather
  than the optional `PL` property — allowed by FF[4].
- FF[4] permits private/unknown properties; none are present in this set.
- This is a rule-based compliance assessment, not a formal certification by a standards
  body. Different FF[4] readers can still make different choices for optional features.

## Reproduce

The assessment used `sgfmill` 1.1.1 plus a supplementary Python rule audit. After
`pip install sgfmill`, run from the repository root:

```powershell
python tools/assess-ff4.py problems/ggg-easy        # one collection (140 files)
python tools/assess-ff4.py problems/ggg-intermediate
python tools/assess-ff4.py problems/ggg-hard
python tools/assess-ff4.py problems                 # all sets, incl. legacy tom-chuji
```

Each run prints the parser/rule checks and a final `RESULT: PASS` or `ISSUES` line. The
script combines sgfmill parsing with the raw-token FF[4] rule audit described above.
