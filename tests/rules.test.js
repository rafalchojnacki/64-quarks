import { describe, expect, it } from 'vitest';
import {
  boardGrid,
  castlingRightsOf,
  enPassantPrecedingMove,
  fenOf,
  isCheck,
  isGameOver,
  isGameOverFen,
  isValidFen,
  legalMoves,
  playSan,
  playUci,
  positionFromFen,
  sideToMoveOfFen,
  START_FEN,
} from '../src/rules.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('positionFromFen', () => {
  it('parses the start position', () => {
    expect(positionFromFen(START)).not.toBeNull();
  });

  it('returns null for invalid FEN', () => {
    expect(positionFromFen('not a fen')).toBeNull();
  });

  it('returns null for an illegal setup (no kings)', () => {
    expect(positionFromFen('8/8/8/8/8/8/8/8 w - - 0 1')).toBeNull();
  });
});

describe('fenOf', () => {
  it('round-trips the start FEN', () => {
    expect(fenOf(positionFromFen(START))).toBe(START);
  });
});

describe('legalMoves', () => {
  it('has 20 legal moves in the start position', () => {
    expect(legalMoves(positionFromFen(START))).toHaveLength(20);
  });

  it('reports SAN, squares and colour in the move-tree shape', () => {
    const e4 = legalMoves(positionFromFen(START)).find((m) => m.from === 'e2' && m.to === 'e4');
    expect(e4).toMatchObject({ san: 'e4', from: 'e2', to: 'e4', promotion: null, color: 'w', moveNumber: 1 });
  });

  it('expands a promotion into four moves', () => {
    const pos = positionFromFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    const promotions = legalMoves(pos).filter((m) => m.from === 'a7' && m.to === 'a8');
    expect(promotions.map((m) => m.promotion).sort()).toEqual(['b', 'n', 'q', 'r']);
  });
});

describe('playUci', () => {
  it('plays a normal move and returns its record', () => {
    const pos = positionFromFen(START);
    expect(playUci(pos, 'e2e4')).toMatchObject({ san: 'e4', from: 'e2', to: 'e4', color: 'w', moveNumber: 1 });
    // chessops only writes an en-passant square when a capture is possible, so '-' here.
    expect(fenOf(pos)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
  });

  it('plays a promotion with an explicit promotion letter', () => {
    const pos = positionFromFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    const move = playUci(pos, 'a7a8q');
    expect(move).toMatchObject({ from: 'a7', to: 'a8', promotion: 'q', san: 'a8=Q+' });
    expect(fenOf(pos)).toContain('Q');
  });

  it('maps castling to the king destination square', () => {
    const pos = positionFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const move = playUci(pos, 'e1g1');
    expect(move).toMatchObject({ from: 'e1', to: 'g1', san: 'O-O' });
    expect(boardGrid(fenOf(pos))[7][5]).toBe('wR');
    expect(boardGrid(fenOf(pos))[7][6]).toBe('wK');
  });

  it('maps queenside castling to c1', () => {
    const pos = positionFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(playUci(pos, 'e1c1')).toMatchObject({ from: 'e1', to: 'c1', san: 'O-O-O' });
  });

  it('returns null for an illegal move', () => {
    expect(playUci(positionFromFen(START), 'e2e5')).toBeNull();
  });

  it('returns null for malformed input', () => {
    expect(playUci(positionFromFen(START), 'e2')).toBeNull();
    expect(playUci(positionFromFen(START), undefined)).toBeNull();
  });
});

describe('playSan', () => {
  it('plays a SAN move, ignoring annotation suffixes', () => {
    const pos = positionFromFen(START);
    expect(playSan(pos, 'Nf3!?')).toMatchObject({ san: 'Nf3', from: 'g1', to: 'f3' });
  });

  it('returns null for an illegal SAN move', () => {
    expect(playSan(positionFromFen(START), 'Ke2')).toBeNull();
  });
});

describe('check and game end', () => {
  it('detects check', () => {
    expect(isCheck(positionFromFen('4k3/8/8/8/8/8/8/4K2R b K - 0 1'))).toBe(false);
    expect(isCheck(positionFromFen('4k2R/8/8/8/8/8/8/4K3 b - - 0 1'))).toBe(true);
  });

  it("detects checkmate (Fool's mate)", () => {
    const pos = positionFromFen(START);
    for (const uci of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) playUci(pos, uci);
    expect(isCheck(pos)).toBe(true);
    expect(isGameOver(pos)).toBe(true);
    expect(legalMoves(pos)).toHaveLength(0);
  });

  it('is not over in the start position', () => {
    expect(isGameOver(positionFromFen(START))).toBe(false);
  });

  it('detects insufficient material as game over', () => {
    expect(isGameOver(positionFromFen('8/8/8/4k3/8/8/8/4K3 w - - 0 1'))).toBe(true);
  });
});

describe('isGameOverFen', () => {
  it('matches isGameOver for a FEN string', () => {
    expect(isGameOverFen(START)).toBe(false);
    expect(isGameOverFen('8/8/8/4k3/8/8/8/4K3 w - - 0 1')).toBe(true);
  });

  it('treats an illegal FEN as not over', () => {
    expect(isGameOverFen('8/8/8/8/8/8/8/8 w - - 0 1')).toBe(false);
  });
});

describe('isValidFen', () => {
  it('accepts the start position and a FEN without move counters', () => {
    expect(isValidFen(START)).toBe(true);
    expect(isValidFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -')).toBe(true);
  });

  it('ignores surrounding whitespace', () => {
    expect(isValidFen(`  ${START}  `)).toBe(true);
  });

  it('rejects malformed input and illegal setups', () => {
    expect(isValidFen('not a fen')).toBe(false);
    expect(isValidFen('8/8/8/8/8/8/8/8 w - - 0 1')).toBe(false);
    expect(isValidFen(undefined)).toBe(false);
  });
});

describe('sideToMoveOfFen', () => {
  it('returns w or b from the FEN side field', () => {
    expect(sideToMoveOfFen(START)).toBe('w');
    expect(sideToMoveOfFen('4k3/8/8/8/8/8/8/4K3 b - - 0 1')).toBe('b');
  });
});

describe('START_FEN', () => {
  it('is the standard starting position', () => {
    expect(START_FEN).toBe(START);
    expect(fenOf(positionFromFen(START_FEN))).toBe(START_FEN);
  });
});

describe('boardGrid', () => {
  it('lists rank 8 first with piece codes and nulls for empty squares', () => {
    const grid = boardGrid(START);
    expect(grid).toHaveLength(8);
    expect(grid[0]).toEqual(['bR', 'bN', 'bB', 'bQ', 'bK', 'bB', 'bN', 'bR']);
    expect(grid[1]).toEqual(Array(8).fill('bP'));
    expect(grid[2]).toEqual(Array(8).fill(null));
    expect(grid[7]).toEqual(['wR', 'wN', 'wB', 'wQ', 'wK', 'wB', 'wN', 'wR']);
  });
});

describe('enPassantPrecedingMove', () => {
  it('returns the double push behind an en passant square (Black to move)', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/8/3Pp3/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 3';
    const result = enPassantPrecedingMove(fen);
    expect(result.move).toMatchObject({ from: 'd2', to: 'd4', san: 'd4', color: 'w', moveNumber: 3 });
    expect(result.fen).toBe('rnbqkbnr/pppp1ppp/8/8/4p3/8/PPPPPPPP/RNBQKBNR w KQkq - 0 3');
  });

  it('returns the double push behind an en passant square (White to move)', () => {
    const fen = 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2';
    const result = enPassantPrecedingMove(fen);
    expect(result.move).toMatchObject({ from: 'd7', to: 'd5', san: 'd5', color: 'b', moveNumber: 1 });
    expect(result.fen).toBe('rnbqkbnr/pppppppp/8/4P3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
  });

  it('returns null when no en passant capture is possible', () => {
    expect(enPassantPrecedingMove(START)).toBeNull();
    expect(enPassantPrecedingMove('rnbqkbnr/pppp1ppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')).toBeNull();
    expect(enPassantPrecedingMove('rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPP2PPP/RNBQKBNR w KQkq - 0 3')).toBeNull();
  });
});

describe('castlingRightsOf', () => {
  it('reads all four rights from the starting position', () => {
    expect(castlingRightsOf(START)).toEqual({ w: { K: true, Q: true }, b: { K: true, Q: true } });
  });

  it('reads each side and wing separately', () => {
    expect(castlingRightsOf('r3k2r/8/8/8/8/8/8/R3K2R w Kq - 0 1')).toEqual({
      w: { K: true, Q: false },
      b: { K: false, Q: true },
    });
  });

  it('drops a right the FEN lists when its rook is not on the home square', () => {
    expect(castlingRightsOf('r3k2r/8/8/8/8/8/8/R3K3 w KQkq - 0 1')).toEqual({
      w: { K: false, Q: true },
      b: { K: true, Q: true },
    });
  });

  it('returns all false for a FEN with no rights or an invalid FEN', () => {
    const none = { w: { K: false, Q: false }, b: { K: false, Q: false } };
    expect(castlingRightsOf('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1')).toEqual(none);
    expect(castlingRightsOf('not a fen')).toEqual(none);
  });
});
