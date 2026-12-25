# Third-party notices

## Go Game Guru Weekly Go Problems

- **Source:** [gogameguru/go-problems](https://github.com/gogameguru/go-problems), revision `eee12b2e39d59dbe81a8b9eaa7d4f103978d9224`
- **Authors:** An Younggil (8 dan) and David Ormerod / Go Game Guru — <https://gogameguru.com/>
- **Licence:** Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International
  (CC BY-NC-SA 4.0) — <https://creativecommons.org/licenses/by-nc-sa/4.0/>
- **Full licence text:** [`licenses/CC-BY-NC-SA-4.0.txt`](licenses/CC-BY-NC-SA-4.0.txt)

### What this app uses and what changed

All 420 Weekly Go Problems SGFs are imported into three collections:

| Collection | Problems |
|---|---:|
| Go Game Guru · Easy | 140 |
| Go Game Guru · Intermediate | 140 |
| Go Game Guru · Hard | 140 |

Changes made for the app: the problems are packaged into the three collections,
renumbered as `ggg-<difficulty>-NNN`, and the prompt comments have URLs and the
repeated "Black to play." prefix removed. The SGF answer trees themselves are
unchanged. The generated files live under `problems/` when the importer is run
(`node tools/import-ggg.mjs --source <go-problems checkout>`), and under
`problems/` in the deployable `dist/` build.

### Licence terms to respect

- **Attribution:** credit An Younggil, David Ormerod and Go Game Guru, link to the
  source and to the CC BY-NC-SA 4.0 licence, and indicate that changes were made.
- **Non-commercial:** the problem data may not be used for commercial purposes.
- **Share alike:** adaptations of the problem data must be released under the same
  CC BY-NC-SA 4.0 licence.

The app's own source code is MIT-licensed (see [`LICENSE`](LICENSE)); the problem
data is not. The in-app **Settings → Problems & credits** panel repeats the
attribution and links to the source and licence.
