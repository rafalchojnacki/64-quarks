import { describe, expect, it, vi } from 'vitest';
import { matchPawnStructure, pawnsOf } from '../src/eval/pawn-structure.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// Pawn-only FENs keep the fixtures small: the matcher only looks at pawns.
const structures = [
  { name: 'Isolated queen pawn', patterns: ['c2 d4 e2 f2 g2 h2 / c7 d5 e7 f7 g7 h7'] },
  { name: 'Hanging pawns', patterns: ['c4 d4 / c5 d5'] },
  { name: 'Any c-file pawn', patterns: ['c2 / c7'] },
];

describe('pawnsOf', () => {
  it('collects white and black pawn squares from the placement field', () => {
    const { white, black } = pawnsOf(START);
    expect([...white].sort()).toEqual(['a2', 'b2', 'c2', 'd2', 'e2', 'f2', 'g2', 'h2']);
    expect([...black].sort()).toEqual(['a7', 'b7', 'c7', 'd7', 'e7', 'f7', 'g7', 'h7']);
  });

  it('returns empty sets for missing input', () => {
    expect(pawnsOf(undefined)).toEqual({ white: new Set(), black: new Set() });
  });
});

describe('matchPawnStructure', () => {
  it('returns null with no structures', () => {
    expect(matchPawnStructure(START, [])).toBeNull();
    expect(matchPawnStructure(START, undefined)).toBeNull();
  });

  it('matches a structure as written', () => {
    // White pawns on c4 and d4, black on c5 and d5.
    const fen = '4k3/8/8/2pp4/2PP4/8/8/4K3 w - - 0 1';
    expect(matchPawnStructure(fen, structures)).toBe('Hanging pawns');
  });

  it('matches when the colours are inverted', () => {
    // Pattern 'c2 d4 / c7': the position has white c2 and black c7 d5, which is the
    // pattern with colours swapped and ranks mirrored. Only the inverted check matches.
    const fen = '4k3/2p5/8/3p4/8/8/2P5/4K3 w - - 0 1';
    expect(matchPawnStructure(fen, [{ name: 'Inverted', patterns: ['c2 d4 / c7'] }])).toBe('Inverted');
  });

  it('returns null when no pattern matches', () => {
    expect(matchPawnStructure(START, [{ name: 'Doubled', patterns: ['c2,c3 / c7'] }])).toBeNull();
  });

  it('prefers the more specific pattern', () => {
    // Both patterns match this position (d-pawn on d4, full black camp). The generic
    // one is listed first, but the fuller pattern has more constraints and must win.
    const fen = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1';
    const result = matchPawnStructure(fen, [
      { name: 'Generic', patterns: ['c2 / c7'] },
      { name: 'Specific', patterns: ['a2 b2 c2 d4 e2 f2 g2 h2 / a7 b7 c7 d7 e7 f7 g7 h7'] },
    ]);
    expect(result).toBe('Specific');
  });

  it('keeps dataset order when specificity ties', () => {
    const result = matchPawnStructure(START, [
      { name: 'First', patterns: ['a2 / a7'] },
      { name: 'Second', patterns: ['a2 / a7'] },
    ]);
    expect(result).toBe('First');
  });

  it('skips malformed patterns and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const bad = [{ name: 'Bad', patterns: ['z9 / a7', 'no slash here'] }, { name: 'Good', patterns: ['a2 / a7'] }];
      expect(matchPawnStructure(START, bad)).toBe('Good');
      matchPawnStructure(START, bad);
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });
});
