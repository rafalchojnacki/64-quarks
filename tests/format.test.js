import { describe, expect, it } from 'vitest';
import { formatBoundedScore, formatGameCount, formatPercent, formatScore, parseInfoLine } from '../src/eval/format.js';
import { applyUci, materialSummary, uciToSan } from '../src/rules.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('parseInfoLine', () => {
  it('parses a centipawn line with pv', () => {
    const info = parseInfoLine('info depth 20 seldepth 25 multipv 2 score cp 34 nodes 12345 pv e2e4 e7e5');
    expect(info).toMatchObject({
      depth: 20,
      multipv: 2,
      nodes: 12345,
      score: { cp: 34 },
      pv: ['e2e4', 'e7e5'],
      wdl: null,
      bound: null,
    });
  });

  it('parses a mate score', () => {
    expect(parseInfoLine('info depth 12 score mate -3 pv d8h4')).toMatchObject({ score: { mate: -3 } });
  });

  it('defaults multipv to 1', () => {
    expect(parseInfoLine('info depth 5 score cp 0 pv e2e4').multipv).toBe(1);
  });

  it('parses WDL and normalises it to fractions', () => {
    const info = parseInfoLine('info depth 10 score cp 10 wdl 500 300 200 pv e2e4');
    expect(info.wdl.win).toBeCloseTo(0.5);
    expect(info.wdl.draw).toBeCloseTo(0.3);
    expect(info.wdl.loss).toBeCloseTo(0.2);
  });

  it('flags bounds instead of dropping the line', () => {
    expect(parseInfoLine('info depth 10 score cp 40 lowerbound pv e2e4').bound).toBe('lower');
    expect(parseInfoLine('info depth 10 score cp 40 upperbound pv e2e4').bound).toBe('upper');
  });

  it('returns null for non-info lines and lines without an exact score', () => {
    expect(parseInfoLine('bestmove e2e4')).toBeNull();
    expect(parseInfoLine('info string NNUE evaluation')).toBeNull();
    expect(parseInfoLine('info depth 10 pv e2e4')).toBeNull();
  });
});

describe('formatScore', () => {
  it('shows White-relative pawns with one decimal', () => {
    expect(formatScore({ cp: 34 }, 'w')).toBe('+0.3');
    expect(formatScore({ cp: 150 }, 'w')).toBe('+1.5');
  });

  it('flips the sign when Black is to move', () => {
    expect(formatScore({ cp: 150 }, 'b')).toBe('-1.5');
  });

  it('shows zero without a sign', () => {
    expect(formatScore({ cp: 0 }, 'w')).toBe('0.0');
    expect(formatScore({ cp: -2 }, 'w')).toBe('0.0');
  });

  it('shows mate distances from White', () => {
    expect(formatScore({ mate: 3 }, 'w')).toBe('#3');
    expect(formatScore({ mate: 3 }, 'b')).toBe('-#3');
    expect(formatScore({ mate: -2 }, 'w')).toBe('-#2');
  });
});

describe('applyUci / uciToSan', () => {
  it('applies a legal move and returns the new FEN', () => {
    expect(applyUci(START, 'e2e4')).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
  });

  it('returns null for an illegal move', () => {
    expect(applyUci(START, 'e2e5')).toBeNull();
  });

  it('converts a UCI move to SAN', () => {
    expect(uciToSan(START, 'g1f3')).toBe('Nf3');
    expect(uciToSan(START, 'e1e2')).toBeNull();
  });
});

describe('formatPercent', () => {
  it('rounds a fraction to a whole percentage', () => {
    expect(formatPercent(0.5)).toBe('50%');
    expect(formatPercent(0.126)).toBe('13%');
    expect(formatPercent(0)).toBe('0%');
  });
});

describe('materialSummary', () => {
  it('reports equal material in the start position', () => {
    expect(materialSummary(START)).toBe(
      'Material: equal (K1 Q1 R2 B2 N2 P8 vs K1 Q1 R2 B2 N2 P8)',
    );
  });

  it('reports the side with more material and the difference', () => {
    // White has an extra rook.
    expect(materialSummary('4k3/8/8/8/8/8/8/R3K3 w - - 0 1')).toBe(
      'Material: White +5.00 (K1 Q0 R1 B0 N0 P0 vs K1 Q0 R0 B0 N0 P0)',
    );
  });
});

describe('formatGameCount', () => {
  it('uses the games word by default, singular for one', () => {
    expect(formatGameCount(0)).toBe('0 games');
    expect(formatGameCount(1)).toBe('1 game');
    expect(formatGameCount(999)).toBe('999 games');
    expect(formatGameCount(1500)).toBe('2k games');
    expect(formatGameCount(2500000)).toBe('3M games');
  });

  it('gives the bare number with an empty suffix', () => {
    expect(formatGameCount(1, { suffix: '' })).toBe('1');
    expect(formatGameCount(999, { suffix: '' })).toBe('999');
    expect(formatGameCount(1234, { suffix: '' })).toBe('1k');
    expect(formatGameCount(1000000, { suffix: '' })).toBe('1M');
  });
});

describe('formatBoundedScore', () => {
  it('matches formatScore for exact scores', () => {
    expect(formatBoundedScore({ cp: -10 }, 'w', null)).toBe(formatScore({ cp: -10 }, 'w'));
    expect(formatBoundedScore({ cp: 50 }, 'b', null)).toBe(formatScore({ cp: 50 }, 'b'));
  });

  it('writes an upper bound on White to move as an upper limit', () => {
    expect(formatBoundedScore({ cp: -10 }, 'w', 'upper')).toBe('≤ -0.1');
  });

  it('writes a lower bound on White to move as a lower limit', () => {
    expect(formatBoundedScore({ cp: 30 }, 'w', 'lower')).toBe('≥ +0.3');
  });

  it('flips the inequality from White’s view when Black is to move', () => {
    // Black's score is at most +0.1 (cp 10), so White's is at least -0.1.
    expect(formatBoundedScore({ cp: 10 }, 'b', 'upper')).toBe('≥ -0.1');
    // Black's score is at least +0.5 (cp 50), so White's is at most -0.5.
    expect(formatBoundedScore({ cp: 50 }, 'b', 'lower')).toBe('≤ -0.5');
  });
});
