# 64 Quarks

A browser-based chess analysis board. Paste or build a position, explore the
move tree, and see engine lines with human-likelihood data.

## Features

- Board with move tree, PGN import and export (parsed with chessops), and a timer.
- Evaluation panel: Stockfish 18 (lite, WASM) lines with win/draw/loss.
- Peer data from the Lichess opening explorer needs a token. It uses games of the
  loaded game's speed (from its time control; blitz when unknown). The Masters
  database holds classical games only.
  Maia3 estimates are conditioned on a Lichess player rating and do not use the
  game's time control.
- Maia3 human-move estimates where the database has too few games (marked `E`).
- DSC-23M-FEN (ChessDS) master-focused human-move estimates for the Masters
  probability column where the Masters database has too few games (marked `E`).
- Five page themes and three piece sets.

## Lichess token

The opening explorer and the account features need a Lichess API token. The
token is stored in this browser's localStorage under its own key, separate from
the other settings. Any script running on the page can read it. Use a personal
token with the study:read, study:write, challenge:write, bot:play and board:play
scopes (the Settings link creates one with them), and revoke it on lichess.org when
you no longer need it. The last three scopes are for playing against the computer.

## Evaluation models

Stockfish is bundled with the app. The human-move models run locally in the
browser and are loaded when evaluation needs them.

- **Maia3-23M** estimates Peer chances and move probabilities. It is conditioned
  on a Lichess player rating and does not use the game's time control.
- **DSC-23M-FEN** estimates move probabilities for the Masters column when the
  Lichess Masters database has too few games for a move. It is master-focused:
  the app queries it with classical, FIDE, over-the-board inputs at 2578 Elo,
  independently of the Peer rating.

The model weights are downloaded from a default URL in `src/eval/maia.js` and
`src/eval/dsc.js`; they are not in this repository. Set `VITE_MAIA_MODEL_URL`
or `VITE_DSC_MODEL_URL` (see `.env.example`) to use other weights, including a
file in `public/` referenced under the base path. Optional `VITE_*_MODEL_SHA256`
variables pin the bytes. The default host is an `r2.dev` URL, which Cloudflare
rate-limits and does not recommend for production; use a custom domain there.

## Architecture

The module map, data flow, storage keys, model loading and stylesheet order are
described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run

Requires Node.js 22.12 or newer (Vitest 5 needs it; Vite 8 alone needs 20.19 or newer).

```sh
npm install
npm run dev      # development server
npm run build    # production build in dist/
```

## Development

```sh
npm test           # unit tests (Vitest)
npm run lint       # ESLint
npm run format:check   # Prettier check (informational)
```

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, lint, test and build
on every push and pull request.

## License

64 Quarks is free software: you can redistribute it and/or modify it under the
terms of the GNU Affero General Public License v3.0 or later (see `LICENSE`).

Third-party components, their licenses and the open items are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The piece sets Staunty and
Maestro are CC BY-NC-SA 4.0 and are for non-commercial use only.
