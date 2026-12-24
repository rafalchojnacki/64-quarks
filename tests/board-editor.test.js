import { describe, expect, it } from 'vitest';
import { boardEditorProblem, epAvailable, placementSquares } from '../src/board-editor.js';
import { START_FEN } from '../src/rules.js';

const START_PLACEMENT = START_FEN.split(' ')[0];
// After 1.e4 d5 2.e5 f5: white to move, black pawns on d5 and f5 can be taken en passant.
const EP_FEN = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
const EP_PLACEMENT = EP_FEN.split(' ')[0];

describe('placementSquares', () => {
  it('maps every occupied square of the start placement to its FEN letter', () => {
    const squares = placementSquares(START_PLACEMENT);
    expect(squares.size).toBe(32);
    expect(squares.get('e1')).toBe('K');
    expect(squares.get('e8')).toBe('k');
    expect(squares.get('a8')).toBe('r');
    expect(squares.get('h2')).toBe('P');
    expect(squares.has('e4')).toBe(false);
  });

  it('skips empty runs of several squares', () => {
    const squares = placementSquares('8/8/8/3pPp2/8/8/8/4K3');
    expect([...squares.entries()]).toEqual([
      ['d5', 'p'],
      ['e5', 'P'],
      ['f5', 'p'],
      ['e1', 'K'],
    ]);
  });
});

describe('epAvailable', () => {
  it('allows en passant on files with an opponent pawn beside a pawn of the side to move', () => {
    const squares = placementSquares(EP_PLACEMENT);
    expect(epAvailable('d', squares, 'w')).toBe(true);
    expect(epAvailable('f', squares, 'w')).toBe(true);
  });

  it('rejects a file with no neighbouring capturing pawn', () => {
    const squares = placementSquares(EP_PLACEMENT);
    expect(epAvailable('a', squares, 'w')).toBe(false);
  });

  it('rejects the same files when the other side is to move', () => {
    const squares = placementSquares(EP_PLACEMENT);
    expect(epAvailable('f', squares, 'b')).toBe(false);
  });
});

describe('boardEditorProblem', () => {
  it('reports a missing king', () => {
    const fen = '4K3/8/8/8/8/8/8/8 w - - 0 1';
    expect(boardEditorProblem({ squares: placementSquares(fen.split(' ')[0]), fen })).toBe(
      'Each side needs exactly one king.',
    );
  });

  it('returns null for a valid position', () => {
    expect(boardEditorProblem({ squares: placementSquares(START_PLACEMENT), fen: START_FEN })).toBeNull();
  });
});
