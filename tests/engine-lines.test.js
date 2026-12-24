import { describe, expect, it } from 'vitest';
import {
  chancesColumnFor,
  continuationLabel,
  continuationPick,
  engineRowCount,
  lineBand,
  linesToDraw,
} from '../src/eval/engine-lines.js';

describe('continuationLabel', () => {
  it('numbers White plies and leaves Black plies bare', () => {
    expect(continuationLabel({ color: 'w', moveNumber: 12, san: 'Nf3' })).toBe('12. Nf3');
    expect(continuationLabel({ color: 'b', moveNumber: 12, san: 'Nf6' })).toBe('Nf6');
  });
});

describe('continuationPick', () => {
  it('plays the best move plus the continuation up to the clicked ply', () => {
    const pv = ['e2e4', 'e7e5', 'g1f3', 'b8c6'];
    expect(continuationPick(pv, 0)).toBe('e2e4 e7e5');
    expect(continuationPick(pv, 1)).toBe('e2e4 e7e5 g1f3');
  });
});

describe('chancesColumnFor', () => {
  it('maps each chances view to its scored column and database name', () => {
    expect(chancesColumnFor('peers')).toEqual({ field: 'peer', dbName: 'Lichess' });
    expect(chancesColumnFor('masters')).toEqual({ field: 'mastersWdl', dbName: 'Masters' });
    expect(chancesColumnFor('engine')).toEqual({ field: 'engine', dbName: 'Engine' });
  });
});

describe('engineRowCount', () => {
  it('shrinks to the line count only once a search is done with fewer lines', () => {
    expect(engineRowCount('done', 2, 5)).toBe(2);
    expect(engineRowCount('searching', 2, 5)).toBe(5);
    expect(engineRowCount('done', 0, 3)).toBe(3);
    expect(engineRowCount('done', 5, 5)).toBe(5);
  });
});

describe('linesToDraw', () => {
  const fresh = {
    enabled: true,
    mode: 'engineLines',
    showEngineArrows: true,
    fen: 'FEN',
    view: { fen: 'FEN', state: 'done', staleLines: false, lines: [{ id: 1 }] },
  };

  it('returns the lines of a fresh, finished view', () => {
    expect(linesToDraw(fresh)).toEqual([{ id: 1 }]);
  });

  it('withholds lines that are stale, disabled, or for another position', () => {
    expect(linesToDraw({ ...fresh, view: { ...fresh.view, staleLines: true } })).toEqual([]);
    expect(linesToDraw({ ...fresh, showEngineArrows: false })).toEqual([]);
    expect(linesToDraw({ ...fresh, fen: 'OTHER' })).toEqual([]);
  });
});

describe('lineBand', () => {
  it('grades a line by the centipawns it loses against the best line', () => {
    expect(lineBand({ score: { cp: 30 } }, { score: { cp: -120 } })).toEqual({ max: 150, tint: 6, label: 'Inaccuracy' });
    expect(lineBand({ score: { cp: 30 } }, { score: { cp: 25 } }).label).toBe('Best');
  });
});
