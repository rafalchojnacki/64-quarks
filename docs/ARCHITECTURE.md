# Architecture

This document describes how 64 Quarks is put together: which module owns what,
how data flows, where state is stored, and how the build, tests and styles fit
in. It describes the code as it is; `README.md` covers features and setup.

## Stack

- Vite (dev server and build), plain JavaScript modules, no framework.
- chessops for rules, FEN, SAN and PGN; `@lichess-org/chessground` for the board.
- Stockfish 18 lite (WASM) in a Web Worker, bundled under `public/engine/`.
- Maia3-23M and DSC-23M-FEN as ONNX models, run in the browser with
  `maia3-js` and `onnxruntime-web`. Weights are downloaded at runtime.

## Module map

### `src/` (app shell, rules, tree, UI helpers)

| File               | Owns                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.js`          | Entry point. Holds the live app state (move tree, current node, orientation, board), wires every panel together, and calls the `create*` factories. |
| `tree.js`          | Move tree model (`createRoot`, `MoveTree`, glyph tables, engine eval validation). Pure data.                                                        |
| `rules.js`         | chessops wrapper. Works with plain FEN strings, square names and SAN. chessops types stay inside this file. Depends on `material.js`.               |
| `material.js`      | Piece values and material counts. Imports nothing, so `rules.js` can use it without a cycle.                                                        |
| `pgn.js`           | PGN read and write, clock and eval formatting. Pure functions over FEN, tree and parsed PGN.                                                        |
| `persistence.js`   | sessionStorage save and load of the game state (see Persistence).                                                                                   |
| `storage.js`       | The only place that touches `localStorage` and `sessionStorage`. Swallows storage errors.                                                           |
| `dom.js`           | `byId`, which throws for a missing required element. Optional elements use `getElementById` and a null check.                                       |
| `ui.js`            | Shared DOM helpers: `el`, popover placement, dialogs, dropdowns, segmented groups.                                                                  |
| `board.js`         | Chessground helpers: coordinates, player strips, arrow tails. `createBoardView`.                                                                    |
| `board-editor.js`  | Board setup dialog (`createBoardEditor`). Validates FENs before analysis.                                                                           |
| `lichess-games.js` | Lichess game import dialog (`createLichessGames`). Uses `eval/lichess.js` for the API.                                                              |
| `play-dialog.js`   | Play against the computer dialog: platform, side and difficulty. Opens Maia in a new tab, or starts a Lichess game through the API (`createPlayDialog`). |
| `play-position.js` | Play options: platform and difficulty lists, the stored-choice normaliser, and the Maia play URL. Pure.                                                |
| `move-list.js`     | Move list panel: columns, mixed and inline layouts, comments, variation chooser.                                                                    |
| `move-layout.js`   | The move-list layout choice and its stored key.                                                                                                     |
| `context-menu.js`  | Move context menu and its glyph/comment draft (`createMoveContextMenu`).                                                                            |
| `meta-panel.js`    | Game information fields from PGN headers (`createMetaPanel`).                                                                                       |
| `shortcuts.js`     | One document `keydown` listener and two-key chords (`createShortcuts`).                                                                             |
| `timer.js`         | Stopwatch panel (`createTimer`). Keeps its own counter, never PGN clocks.                                                                           |
| `themes.js`        | Board/page theme and piece set (`createThemes`). Repeats names that `index.html` also needs.                                                        |
| `sidebar-split.js` | Draggable split between the Evaluation and Moves sections.                                                                                          |
| `theme.css`        | Board colours per theme. Loaded directly by `index.html`.                                                                                           |

### `src/eval/` (evaluation panel and data sources)

| File                | Owns                                                                                                                                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `panel.js`          | `EvalPanel` class. Orchestrates the evaluation section: creates the sub-modules, owns the Stockfish instance and the Peer rating logic, and reads settings. `main.js` constructs one instance. |
| `summary.js`        | The "Evaluation summary" block: win/draw/loss, peer and Masters lines, opening name (`createEvaluationSummary`).                                                                               |
| `engine-lines.js`   | Stockfish lines with the Maia and DSC columns (`createEngineLines`).                                                                                                                           |
| `explorer.js`       | The Database view: Lichess explorer by speed and time range (`createExplorer`).                                                                                                                |
| `game-list.js`      | Example games after a move, opened from a games count. Popover with links that open each game in a new tab, and the link format they use (`createGameList`, `gameLinkHref`, `readGameLink`). |
| `stockfish.js`      | `StockfishEngine`: Web Worker wrapper. One search at a time, newest request wins, timeouts.                                                                                                    |
| `maia.js`           | Maia3 model loading (`loadMaia`), status hub, move and WDL scoring.                                                                                                                            |
| `dsc.js`            | DSC-23M-FEN loading and Masters move probabilities.                                                                                                                                            |
| `model-source.js`   | `resolveModelUrl` and `verifySha256`, shared by `maia.js` and `dsc.js`.                                                                                                                        |
| `lichess.js`        | The only module that calls the Lichess API (`createLichessClient`, `assertTokenOrigin`). Queue, cooldown, caches.                                                                              |
| `settings.js`       | Evaluation preferences and the Lichess token (`loadSettings`, `saveSettings`, `normalizeSettings`).                                                                                            |
| `settings-menu.js`  | The settings dropdown and the token/account block (`createSettingsMenu`).                                                                                                                      |
| `format.js`         | UCI info-line parsing, score and WDL formatting. Pure.                                                                                                                                         |
| `shared.js`         | User-facing failure messages (`MSG_*`) and placeholder/aggregate helpers.                                                                                                                      |
| `tooltip.js`        | Custom hover tooltip (`attachTip`, `showTip`).                                                                                                                                                 |
| `pawn-structure.js` | Named pawn structure matching over `public/data/pawn-structures.json`. Pure.                                                                                                                   |

### Dependencies

```
main.js ──► eval/panel.js ──► stockfish.js, summary.js, explorer.js, engine-lines.js,
   │                          settings-menu.js, settings.js, lichess.js, format.js, shared.js
   │                              │
   │                              ├──► maia.js ──► model-source.js
   │                              └──► dsc.js  ──► model-source.js
   ├──► persistence.js ──► tree.js, rules.js, storage.js
   ├──► pgn.js, board.js, move-list.js, context-menu.js, lichess-games.js, board-editor.js, ...
   └──► storage.js, dom.js, ui.js, themes.js, shortcuts.js, timer.js

rules.js ──► material.js        pgn.js ──► tree.js, rules.js
settings.js ──► storage.js      lichess.js ──► rules.js (START_FEN)
```

Rules of thumb: `rules.js`, `tree.js`, `pgn.js`, `format.js` and `pawn-structure.js`
stay free of DOM access. Feature modules do not import `main.js`. Settings and
storage are accessed through `settings.js` and `storage.js`, not directly.

## Pattern

Most modules export a factory, `createX({ ...dependencies })`, that returns a
small API object. Dependencies are explicit: the DOM elements, callbacks such as
`onChange`, getters such as `getSettings()`, and optional test seams such as
`fetch`, `now`, `timers` or `createWorker`. Modules do not read
state from other modules' globals; the composition root (`main.js`, and
`EvalPanel` for the evaluation section) builds the graph. Tests pass fakes
through the same parameters.

Pure helpers (parsers, formatters, normalisers, matchers) are exported as named
functions so tests can import them without building a DOM.

## Data flow

### Game state (`main.js`)

- The game is a `MoveTree` rooted at the start position (`tree.js`). Each node
  has an id, FEN, SAN, colour, children and optional glyphs, comments and eval.
- `main.js` keeps the current node id and board orientation. It calls the tree
  and PGN helpers, then refreshes the board, move list, metadata and evaluation.
- Import (PGN or FEN) goes through `pgn.js` and `rules.js`, then replaces the tree.
- Every change calls `createStatePersistence().save(...)`, which debounces
  (200 ms) and writes to sessionStorage.

### Evaluation pipeline

```
EvalPanel (panel.js)
  │  position changes, settings changes, Peer rating (Auto = account rating in game speed)
  ├─► Stockfish (stockfish.js) ──────────────► engine-lines.js (top lines, eval bars)
  ├─► engine-lines.js ──► Maia (maia.js)  ──► move probabilities, Peer WDL
  │                   └─► DSC (dsc.js)    ──► Masters move probabilities (when the database is thin)
  ├─► explorer.js ───────► Lichess (lichess.js) ─► Database view (token required)
  └─► summary.js ────────► Lichess peer + masters ─► WDL and opening name
                      └──► Maia (position WDL)
```

- Stockfish is a single search at a time. A new position stops the running
  search; the caller gets `cancelled: true` for superseded requests.
- Lichess results are cached per client (up to 100 entries per cache). A 429
  response starts a 60 s cooldown during which no Lichess request is sent.
- Each async panel run carries a `runId`; a result for an older run is dropped
  (`isCurrent(runId)`).
- User-facing failures use the `MSG_*` strings in `shared.js`. Technical detail
  goes to `console`.

## Persistence

| Storage        | Key                                                   | Contents                                    |
| -------------- | ----------------------------------------------------- | ------------------------------------------- |
| sessionStorage | `64-quarks.state`                                     | Game state, format v1 (see below)           |
| localStorage   | `64-quarks.theme`, `64-quarks.pieces`                 | Board theme and piece set                   |
| localStorage   | `64-quarks.showDests`, `.showLastMove`, `.showStrips` | Board display toggles (`"false"` means off) |
| localStorage   | `64-quarks.moveLayout`                                | Move list layout                            |
| localStorage   | `64-quarks.analysisShare`                             | Evaluation/Moves split fraction             |
| localStorage   | `64-quarks.eval`                                      | Evaluation preferences, without the token   |
| localStorage   | `64-quarks.lichessToken`                              | Lichess API token (string)                  |
| localStorage   | `64-quarks.playPosition`                              | Play dialog: last platform and difficulty   |

All keys are built from `KEY_PREFIX = '64-quarks.'` in `src/storage.js`.
`index.html` reads `64-quarks.theme` in an inline script before modules load, so
that key and the `THEMES`/`LEGACY_THEME_NAMES` lists must stay in sync with
`themes.js`.

### Game state format (`persistence.js`)

- Version 1: `{ v: 1, moveTree, currentNodeId, flipped }`.
- Version 0 (no `v` field): the same `moveTree` shape, written by earlier builds.
- Oldest format: `{ timeline: [...], cursor }`, a list of positions with a cursor
  index. It is rebuilt as a linear move tree.
- Any other version is rejected, so the app starts from a fresh game.
- Parsing validates every node (unique string id, valid FEN, children array,
  and `san`/`color` on non-root nodes). An invalid tree is discarded.

### Lichess token and origin rule

- The token lives under `64-quarks.lichessToken`. The preferences blob never
  contains it. A token found in an older blob is moved once by `loadSettings`.
- The token is validated against Lichess before it is saved (`validateLichessToken`
  in the settings menu). An empty field removes it without a check.
- `lichess.js` sends the `Authorization` header only after `assertTokenOrigin(url)`
  passes. Allowed origins are exactly `https://lichess.org` and
  `https://explorer.lichess.org`. Lookalike hosts are refused.
- `lichess.js` is the only module that calls the Lichess API. The Lichess
  tablebase (`tablebase.lichess.org`) is called without a token.

## Model loading

- Maia: `VITE_MAIA_MODEL_URL` overrides `MAIA_MODEL_URL` in `src/eval/maia.js`.
- DSC: `VITE_DSC_MODEL_URL` overrides `DSC_MODEL_URL` in `src/eval/dsc.js`.
- `VITE_MAIA_MODEL_SHA256` and `VITE_DSC_MODEL_SHA256` pin the bytes. They are
  lowercase hex SHA-256. When set, `verifySha256` must match or loading fails.
  An empty value disables the check.
- `resolveModelUrl` trims the value and falls back to the default when it is
  empty. `.env.example` lists the variables; copy it to `.env.local`
  (git-ignored).
- Vite replaces `import.meta.env.VITE_*` at build time, so changing a model URL
  needs a rebuild.

## Stylesheets

`index.html` loads two stylesheets in this order:

1. `src/theme.css`: board colours per theme.
2. `src/styles/index.css`: the app styles.

`src/styles/index.css` imports its parts in a fixed order, and the cascade depends
on that order: `base`, `layout`, `meta-panel`, `side-panel`, `move-list`,
`dialogs`, `share-dialog`, `board-frame`, `settings`, `timer`, `board`,
`eval-panel`, `eval-rows`, `sidebar-split`. New files go into the list where
they belong, not at the end by default. Theme selection uses
`:root[data-theme="..."]` and `--piece-*` custom properties set by `themes.js`.
The Chessground base CSS and the Geist fonts are imported from `main.js`.

## Build, tests and lint

| Command                | What it does                                                      |
| ---------------------- | ----------------------------------------------------------------- |
| `npm run dev`          | Vite dev server                                                   |
| `npm run build`        | Production build into `dist/`                                     |
| `npm test`             | `vitest run` over `tests/*.test.js` (jsdom where a DOM is needed) |
| `npm run lint`         | ESLint (flat config in `eslint.config.js`)                        |
| `npm run format:check` | Prettier check. Informational, not part of CI                     |

- `vite.config.js` aliases `onnxruntime-web` to its WASM-only entry to keep the
  build under the Cloudflare Pages file limit.
- ESLint rules: `no-unused-vars`, `no-undef`, `eqeqeq` and `no-shadow` (warn).
- Tests use fakes for storage, timers, `fetch` and workers. Most modules with
  logic have a matching `tests/<name>.test.js`.
- CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run lint`, `npm test` and
  `npm run build` on every push and pull request.

## Public assets

- `public/engine/`: Stockfish WASM and JS, served at `/engine/`.
- `public/piece/`, `public/board/`: piece and board art.
- `public/data/pawn-structures.json`: data for `pawn-structure.js`.
- `public/licenses/`: license texts, served at `/licenses/`.
- Third-party components and their licenses: `THIRD_PARTY_NOTICES.md`.
