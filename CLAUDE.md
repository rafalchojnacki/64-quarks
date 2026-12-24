# 64 Quarks: notes for Claude

Browser chess analysis board. Vite, plain JavaScript modules, no framework.

## Commands

- `npm run dev`: development server
- `npm run build`: production build into `dist/`
- `npm test`: unit tests (vitest, `tests/*.test.js`)
- `npm run lint`: ESLint. Must pass.
- `npm run format:check`: Prettier check. Informational only, not gated in CI.

CI (`.github/workflows/ci.yml`) runs lint, test and build. Run all three before committing.

## Layout

See `docs/ARCHITECTURE.md` for the module map, data flow, persistence keys and
the stylesheet order. Short version:

- `src/`: app shell, rules, move tree, PGN, board and panels. `main.js` is the entry point.
- `src/eval/`: evaluation panel (`panel.js`) and its data sources (Stockfish, Lichess, Maia, DSC).
- `src/styles/index.css`: app stylesheet. Its `@import` order is part of the cascade.
- `tests/`: one test file per module.

## Conventions

- Feature modules export a factory `createX({ ...dependencies })` that returns an API
  object. Pass DOM elements, callbacks and getters in explicitly. Do not read
  another module's globals.
- Export pure helpers (parsers, formatters, normalisers) as named functions so they
  can be tested without a DOM. Keep `rules.js`, `tree.js`, `pgn.js` and `format.js` free of DOM access.
- Read and write browser storage only through `src/storage.js`. Keys are built from
  `KEY_PREFIX`. `index.html` has an inline script that reads the theme key, so keep it in sync.
- Make Lichess API requests only through `src/eval/lichess.js`. Requests that carry
  the token must pass `assertTokenOrigin`.
- Look up required elements with `byId` from `src/dom.js`. Use `getElementById`
  with a null check only for optional elements.
- Failure messages shown to users name the feature, not the engine, model or endpoint.
  Put technical detail in the console.

## Git

Do not create new git branches for development work unless the user explicitly asks for one.
