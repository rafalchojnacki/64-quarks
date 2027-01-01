// Material values and per-side piece counts. Shared by the player strips in
// main.js and the material summary in rules.js. This module takes pieces as
// returned by rules.js piecesOf(), and imports nothing, so rules.js can use it
// without an import cycle.

// Pawn-unit values of the non-king pieces (the king is not counted).
export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

const TYPES = ['k', 'q', 'r', 'b', 'n', 'p'];

// Material of a list of pieces ({ color: 'w' | 'b', type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' }).
// Returns:
//   counts:  { w: { k, q, r, b, n, p }, b: { ... } }, every type present (0 when absent)
//   values:  { w, b }, summed PIECE_VALUES per side
//   balance: values.w - values.b (positive when White has more material)
export function materialOf(pieces) {
  const counts = { w: zeroCounts(), b: zeroCounts() };
  for (const { color, type } of pieces) counts[color][type] += 1;
  const values = { w: valueOfCounts(counts.w), b: valueOfCounts(counts.b) };
  return { counts, values, balance: values.w - values.b };
}

// Value of one side's counts, e.g. { q: 1, p: 2 } -> 11. Types missing from
// `counts` count as zero, so a per-side captures object can be passed directly.
export function valueOfCounts(counts) {
  return Object.entries(PIECE_VALUES).reduce((sum, [type, value]) => sum + value * (counts[type] || 0), 0);
}

function zeroCounts() {
  return Object.fromEntries(TYPES.map((type) => [type, 0]));
}
