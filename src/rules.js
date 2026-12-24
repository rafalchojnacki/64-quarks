// Chess rules helpers built on chessops. The rest of the app works with plain
// values: FEN strings, square names ('e2'), promotion letters ('q', 'r', 'b',
// 'n'), and SAN. chessops's internal move format (numeric squares, role names,
// castling as king-to-rook) stays inside this module.
import { Chess, castlingSide } from 'chessops/chess';
import { parseFen, makeFen } from 'chessops/fen';
import { makeSan, parseSan } from 'chessops/san';
import { makeSquare, parseSquare } from 'chessops/util';

const PROMOTION_ROLES = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };
const PROMOTION_LETTERS = { queen: 'q', rook: 'r', bishop: 'b', knight: 'n' };
const ROLE_LETTERS = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// Returns a chessops Chess position for a FEN, or null if the FEN is not a legal setup.
export function positionFromFen(fen) {
  const setup = parseFen(fen);
  if (!setup.isOk) return null;
  const position = Chess.fromSetup(setup.value);
  return position.isOk ? position.value : null;
}

// Whether a string is a legal FEN. Surrounding whitespace is ignored. Trailing
// move counters may be omitted: chessops accepts 4-field FENs as they are.
export function isValidFen(fen) {
  return typeof fen === 'string' && positionFromFen(fen.trim()) !== null;
}

export function fenOf(pos) {
  return makeFen(pos.toSetup());
}

// 'w' or 'b' for the side to move.
export function sideToMove(pos) {
  return pos.turn === 'white' ? 'w' : 'b';
}

// 'w' or 'b' for the side to move in a FEN string. Reads the field only, so it
// also works on FENs that are not legal positions; anything but 'b' counts as White.
export function sideToMoveOfFen(fen) {
  return fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
}

// Legal moves of a position, in the same shape the app stores in the move tree:
// { from, to, promotion, san, color, moveNumber }. Castling is reported with the
// king's destination square (e1g1), not the rook's. Each move also carries an
// internal chessops move (`internal`) that playLegal() uses; callers should not
// rely on it.
export function legalMoves(pos) {
  const color = sideToMove(pos);
  const moveNumber = pos.fullmoves;
  const promotionRank = pos.turn === 'white' ? 7 : 0;
  const moves = [];
  for (const [from, targets] of pos.allDests()) {
    const piece = pos.board.get(from);
    for (const to of targets) {
      const isPromotion = piece?.role === 'pawn' && Math.floor(to / 8) === promotionRank;
      const roles = isPromotion ? Object.values(PROMOTION_ROLES) : [undefined];
      for (const role of roles) {
        const internal = { from, to, promotion: role };
        moves.push({
          from: makeSquare(from),
          to: makeSquare(targetOf(pos, from, to)),
          promotion: role ? PROMOTION_LETTERS[role] : null,
          san: makeSan(pos, internal),
          color,
          moveNumber,
          internal,
        });
      }
    }
  }
  return moves;
}

// Plays a legal move given as square names and an optional promotion letter.
// Returns the move record ({ from, to, promotion, san, color, moveNumber }), or
// null if the move is not legal. Mutates `pos`.
export function playLegal(pos, { from, to, promotion = null }) {
  const candidate = legalMoves(pos).find(
    (move) => move.from === from && move.to === to && move.promotion === (promotion || null),
  );
  if (!candidate) return null;
  pos.play(candidate.internal);
  const { internal: _internal, ...record } = candidate;
  return record;
}

// Plays a UCI move ('e2e4', 'e7e8q'). Returns the move record, or null if illegal.
export function playUci(pos, uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  return playLegal(pos, {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : null,
  });
}

// Plays a SAN move. Returns the move record, or null if illegal. Mutates `pos`.
export function playSan(pos, san) {
  // Annotation suffixes such as "!?" are not part of the move.
  const internal = parseSan(pos, san.replace(/[!?]+$/, ''));
  if (!internal) return null;
  return playLegal(pos, {
    from: makeSquare(internal.from),
    to: makeSquare(targetOf(pos, internal.from, internal.to)),
    promotion: internal.promotion ? PROMOTION_LETTERS[internal.promotion] : null,
  });
}

// Destination square of a move, with castling expressed as the king's landing
// square (g1/c1) rather than the rook's square, which is how chessops stores it.
function targetOf(pos, from, to) {
  if (pos.board.get(from)?.role !== 'king') return to;
  const side = castlingSide(pos, { from, to });
  if (!side) return to;
  return Math.floor(from / 8) * 8 + (side === 'h' ? 6 : 2);
}

// Whether the game is over: checkmate, stalemate, or a draw by insufficient material.
export function isGameOver(pos) {
  return pos.isEnd();
}

// isGameOver for a FEN string. A FEN that is not a legal position is not over.
export function isGameOverFen(fen) {
  const pos = positionFromFen(fen);
  return pos ? isGameOver(pos) : false;
}

export function isCheck(pos) {
  return pos.isCheck();
}

// Pieces on the board as { color: 'w' | 'b', type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' }.
export function piecesOf(pos) {
  const pieces = [];
  for (let square = 0; square < 64; square += 1) {
    const piece = pos.board.get(square);
    if (!piece) continue;
    pieces.push({ color: piece.color === 'white' ? 'w' : 'b', type: ROLE_LETTERS[piece.role] });
  }
  return pieces;
}

// 8x8 grid of piece codes such as 'wK' or 'bP' (null for empty), rank 8 first.
// Returns [] for a FEN that is not a legal position.
export function boardGrid(fen) {
  const pos = positionFromFen(fen);
  if (!pos) return [];
  const rows = [];
  for (let rank = 7; rank >= 0; rank -= 1) {
    const row = [];
    for (let file = 0; file < 8; file += 1) {
      const piece = pos.board.get(rank * 8 + file);
      row.push(piece ? `${piece.color === 'white' ? 'w' : 'b'}${ROLE_LETTERS[piece.role].toUpperCase()}` : null);
    }
    rows.push(row);
  }
  return rows;
}

// Applies a UCI move to a FEN. Returns the new FEN, or null if the move is illegal.
export function applyUci(fen, uci) {
  const pos = positionFromFen(fen);
  return pos && playUci(pos, uci) ? fenOf(pos) : null;
}

// SAN of one UCI move in a position, or null if the move is illegal.
export function uciToSan(fen, uci) {
  const pos = positionFromFen(fen);
  const move = pos && playUci(pos, uci);
  return move ? move.san : null;
}

// One entry per ply of a UCI line: SAN, move number, side that moved, and the
// FEN after the move. Stops at the first illegal move.
export function uciLineParts(fen, uciMoves, maxPlies = 10) {
  const pos = positionFromFen(fen);
  const parts = [];
  if (!pos) return parts;
  for (const uci of uciMoves.slice(0, maxPlies)) {
    const move = playUci(pos, uci);
    if (!move) break;
    parts.push({ san: move.san, color: move.color, moveNumber: move.moveNumber, fen: fenOf(pos) });
  }
  return parts;
}

// Standard material values, used for the material line of the summary.
const MATERIAL_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

// One-line material summary of a FEN, e.g. "Material: White +5.00 (...)".
export function materialSummary(fen) {
  const pos = positionFromFen(fen);
  const counts = {
    w: { K: 0, Q: 0, R: 0, B: 0, N: 0, P: 0 },
    b: { K: 0, Q: 0, R: 0, B: 0, N: 0, P: 0 },
  };
  let white = 0;
  let black = 0;
  for (const piece of pos ? piecesOf(pos) : []) {
    const value = MATERIAL_VALUES[piece.type] ?? 0;
    counts[piece.color][piece.type.toUpperCase()] += 1;
    if (piece.color === 'w') white += value;
    else black += value;
  }
  const balance = white - black;
  const countText = (color) =>
    `K${counts[color].K} Q${counts[color].Q} R${counts[color].R} B${counts[color].B} N${counts[color].N} P${counts[color].P}`;
  if (balance === 0) return `Material: equal (${countText('w')} vs ${countText('b')})`;
  const side = balance > 0 ? 'White' : 'Black';
  return `Material: ${side} +${Math.abs(balance).toFixed(2)} (${countText('w')} vs ${countText('b')})`;
}
