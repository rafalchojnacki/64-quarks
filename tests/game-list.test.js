import { describe, expect, it } from 'vitest';
import { gameLinkHref, gameRowSummary, readGameLink } from '../src/eval/game-list.js';
import { START_FEN } from '../src/rules.js';

describe('gameLinkHref and readGameLink', () => {
  it('round-trips a game and its position', () => {
    const href = gameLinkHref({ source: 'lichess', id: 'AbCd1234', fen: START_FEN });
    expect(readGameLink(href)).toEqual({ source: 'lichess', id: 'AbCd1234', fen: START_FEN });
  });

  it('refuses an unknown source, a malformed id or an invalid position', () => {
    expect(readGameLink(gameLinkHref({ source: 'other', id: 'AbCd1234', fen: START_FEN }))).toBeNull();
    expect(readGameLink(gameLinkHref({ source: 'masters', id: '../x', fen: START_FEN }))).toBeNull();
    expect(readGameLink(gameLinkHref({ source: 'masters', id: 'AbCd1234', fen: 'not a fen' }))).toBeNull();
    expect(readGameLink('')).toBeNull();
  });
});

describe('gameRowSummary', () => {
  const game = {
    id: 'AbCd1234',
    winner: 'black',
    speed: 'blitz',
    mode: 'rated',
    year: 2026,
    month: '2026-11',
    white: { name: 'Alice', rating: 2105 },
    black: { name: 'Bob' },
  };

  it('shows players with ratings, the result and the speed for a Lichess game', () => {
    expect(gameRowSummary(game, 'lichess')).toEqual({
      players: 'Alice (2105) – Bob',
      result: '0-1',
      when: '2026-11',
      detail: 'Rated Blitz',
    });
  });

  it('uses the event and the year for a Masters game without a month', () => {
    const otb = { ...game, mode: undefined, speed: undefined, month: null, event: 'Wch Blitz', winner: null };
    expect(gameRowSummary(otb, 'masters')).toMatchObject({ result: '½-½', when: '2026', detail: 'Wch Blitz' });
  });
});
