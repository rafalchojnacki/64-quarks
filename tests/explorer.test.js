import { describe, expect, it } from 'vitest';
import {
  explorerRangeLabel,
  explorerSpeedLabel,
  explorerTempoOptions,
  explorerYears,
  normalizeLichessSpeed,
  rankExplorerMoves,
  splitExplorerMoves,
} from '../src/eval/explorer.js';
import { aggregateMoves, databaseWdl, gamesOf } from '../src/eval/shared.js';

describe('explorerTempoOptions', () => {
  it('starts with Any tempo, then every Lichess speed', () => {
    const options = explorerTempoOptions();
    expect(options[0]).toEqual({ value: 'all', label: 'Any tempo' });
    expect(options.slice(1).map((option) => option.value)).toEqual(['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence']);
  });

  it('labels a known speed and falls back to Any tempo', () => {
    expect(explorerSpeedLabel('blitz')).toBe('Blitz');
    expect(explorerSpeedLabel('nonsense')).toBe('Any tempo');
  });

  it('keeps only known speeds and maps the rest to all', () => {
    expect(normalizeLichessSpeed('rapid')).toBe('rapid');
    expect(normalizeLichessSpeed('all')).toBe('all');
    expect(normalizeLichessSpeed('hourly')).toBe('all');
  });
});

describe('explorerYears and explorerRangeLabel', () => {
  it('reaches back from the current year for a preset', () => {
    expect(explorerYears({ value: 'last10' }, 2026)).toEqual({ from: 2016, to: null });
    expect(explorerRangeLabel({ value: 'last10' })).toBe('Last 10 years');
  });

  it('uses the custom bounds as given and returns null for all time', () => {
    expect(explorerYears({ value: 'custom', from: 1990, to: 2000 }, 2026)).toEqual({ from: 1990, to: 2000 });
    expect(explorerRangeLabel({ value: 'custom', from: 1990, to: 2000 })).toBe('1990-2000');
    expect(explorerYears({ value: 'all' }, 2026)).toBeNull();
    expect(explorerRangeLabel({ value: 'all' })).toBe('All time');
  });
});

describe('rankExplorerMoves and splitExplorerMoves', () => {
  const moves = new Map([
    ['e2e4', { white: 1, draws: 0, black: 0 }],
    ['d2d4', { white: 3, draws: 1, black: 0 }],
    ['g1f3', { white: 0, draws: 0, black: 0 }],
  ]);

  it('orders the moves with games by game count and drops the rest', () => {
    const ranked = rankExplorerMoves(moves);
    expect(ranked.map((entry) => [entry.uci, entry.games])).toEqual([['d2d4', 4], ['e2e4', 1]]);
  });

  it('shows up to six moves and combines the rest into one entry', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ uci: `m${i}`, counts: { white: 8 - i, draws: 0, black: 0 }, games: 8 - i }));
    const { shown, others } = splitExplorerMoves(many);
    expect(shown.map((entry) => entry.uci)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5']);
    expect(others).toEqual({ counts: { white: 3, draws: 0, black: 0 }, games: 3 });
    expect(splitExplorerMoves(many.slice(0, 2)).others).toBeNull();
  });
});

describe('database helpers used by the explorer', () => {
  it('sums games and converts counts to chances for the mover', () => {
    const counts = { white: 2, draws: 1, black: 1 };
    expect(gamesOf(counts)).toBe(4);
    expect(gamesOf(undefined)).toBe(0);
    expect(databaseWdl(counts, 'w')).toEqual({ win: 0.5, draw: 0.25, loss: 0.25 });
    expect(databaseWdl(counts, 'b')).toEqual({ win: 0.25, draw: 0.25, loss: 0.5 });
    expect(databaseWdl({ white: 0, draws: 0, black: 0 }, 'w')).toBeNull();
    expect(aggregateMoves([{ counts, games: 4 }]).games).toBe(4);
  });
});
