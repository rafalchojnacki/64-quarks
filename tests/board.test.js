import { describe, expect, it } from 'vitest';
import { ARROW_BRUSH_NAMES, engineArrowShapes, surplusOf } from '../src/board.js';

describe('engineArrowShapes', () => {
  it('draws the best line black and the others grey, from the first move of each pv', () => {
    const shapes = engineArrowShapes([{ pv: ['e2e4', 'e7e5'] }, { pv: ['d2d4'] }]);
    expect(shapes).toEqual([
      { orig: 'e2', dest: 'e4', brush: 'black' },
      { orig: 'd2', dest: 'd4', brush: 'grey' },
    ]);
  });

  it('skips lines with no move but keeps the index of later lines', () => {
    const shapes = engineArrowShapes([{ pv: [] }, { pv: ['g1f3'] }]);
    expect(shapes).toEqual([{ orig: 'g1', dest: 'f3', brush: 'grey' }]);
  });

  it('uses at most six lines', () => {
    const lines = Array.from({ length: 8 }, () => ({ pv: ['a1a2'] }));
    expect(engineArrowShapes(lines)).toHaveLength(6);
  });

  it('returns an empty list for no lines', () => {
    expect(engineArrowShapes([])).toEqual([]);
  });
});

describe('ARROW_BRUSH_NAMES', () => {
  it('names every engine and drawn brush color', () => {
    expect(Object.values(ARROW_BRUSH_NAMES).sort()).toEqual(
      ['black', 'blue', 'green', 'grey', 'red', 'yellow'],
    );
  });
});

describe('surplusOf', () => {
  it('is empty for the starting position', () => {
    expect(surplusOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toEqual({ w: {}, b: {} });
  });

  it('lists the pieces each side has more of than its opponent', () => {
    // White has an extra queen and eight pawns; Black has an extra knight.
    const fen = '4k3/8/8/8/8/3n4/PPPPPPPP/3QK3 w - - 0 1';
    expect(surplusOf(fen)).toEqual({ w: { q: 1, p: 8 }, b: { n: 1 } });
  });
});
