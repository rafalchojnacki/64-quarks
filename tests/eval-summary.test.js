import { describe, expect, it } from 'vitest';
import { openingLabel, peerStatsFromDatabase, peerStatsLine } from '../src/eval/summary.js';

describe('openingLabel', () => {
  it('appends the ECO code when there is one', () => {
    expect(openingLabel({ name: 'Sicilian Defense', eco: 'B20' })).toBe('Sicilian Defense (B20)');
  });

  it('shows the name alone when there is no ECO code', () => {
    expect(openingLabel({ name: 'Sicilian Defense' })).toBe('Sicilian Defense');
  });

  it('is empty when the opening is unknown', () => {
    expect(openingLabel(null)).toBe('');
    expect(openingLabel({ eco: 'B20' })).toBe('');
  });
});

describe('peerStatsFromDatabase', () => {
  it('sums the games and weights the average rating by game count', () => {
    const peerDb = {
      total: 0,
      moves: new Map([
        ['e2e4', { white: 2, draws: 0, black: 0, averageRating: 1600 }],
        ['d2d4', { white: 1, draws: 1, black: 0, averageRating: 1800 }],
      ]),
    };
    expect(peerStatsFromDatabase(peerDb)).toEqual({ games: 4, averageRating: 1700 });
  });

  it('uses the reported total when there is one', () => {
    const peerDb = { total: 100, moves: new Map() };
    expect(peerStatsFromDatabase(peerDb)).toEqual({ games: 100, averageRating: null });
  });

  it('is null when the position has no games', () => {
    expect(peerStatsFromDatabase({ total: 0, moves: new Map() })).toBeNull();
  });
});

describe('peerStatsLine', () => {
  it('describes the games and the rounded average rating', () => {
    expect(peerStatsLine({ games: 1200, averageRating: 1622.4 })).toBe('1k peer games, average rating 1622');
  });

  it('uses the singular for one game and leaves out a missing rating', () => {
    expect(peerStatsLine({ games: 1, averageRating: null })).toBe('1 peer game');
  });

  it('is empty without peer stats', () => {
    expect(peerStatsLine(null)).toBe('');
    expect(peerStatsLine({ games: 0, averageRating: 1500 })).toBe('');
  });
});
