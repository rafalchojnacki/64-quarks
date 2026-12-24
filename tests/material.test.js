import { describe, expect, it } from 'vitest';
import { PIECE_VALUES, materialOf, valueOfCounts } from '../src/material.js';
import { piecesOf, positionFromFen } from '../src/rules.js';

const piecesFor = (fen) => piecesOf(positionFromFen(fen));

describe('PIECE_VALUES', () => {
  it('uses the standard pawn-unit values', () => {
    expect(PIECE_VALUES).toEqual({ p: 1, n: 3, b: 3, r: 5, q: 9 });
  });
});

describe('materialOf', () => {
  it('counts every type per side in the start position', () => {
    const { counts, values, balance } = materialOf(piecesFor('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'));
    expect(counts.w).toEqual({ k: 1, q: 1, r: 2, b: 2, n: 2, p: 8 });
    expect(counts.b).toEqual({ k: 1, q: 1, r: 2, b: 2, n: 2, p: 8 });
    expect(values).toEqual({ w: 39, b: 39 });
    expect(balance).toBe(0);
  });

  it('gives the balance as White minus Black', () => {
    // White has an extra rook and a pawn; Black has an extra knight.
    const { balance } = materialOf(piecesFor('4k2n/8/8/8/8/8/P7/R3K3 w - - 0 1'));
    expect(balance).toBe(5 + 1 - 3);
  });

  it('returns zero counts for an empty list', () => {
    const { counts, balance } = materialOf([]);
    expect(counts.w.p).toBe(0);
    expect(balance).toBe(0);
  });
});

describe('valueOfCounts', () => {
  it('sums values and treats missing types as zero', () => {
    expect(valueOfCounts({ q: 1, p: 2 })).toBe(11);
    expect(valueOfCounts({})).toBe(0);
  });
});
