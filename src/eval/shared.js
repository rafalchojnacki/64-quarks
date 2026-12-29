import { el } from '../ui.js';
import { swapWdl } from './format.js';

// User-facing failure sentences name the feature that is unavailable, never the
// underlying engine, model or endpoint. The technical detail goes to the console.
export const MSG_DOWNLOAD_FAILED = 'Evaluation model download failed. Check your connection and try again.';
export const MSG_ENGINE_FAILED = 'Engine analysis is unavailable right now. Try again in a moment.';
export const MSG_MOVE_PROBABILITY_FAILED = 'Move probability estimates are unavailable right now. Check your connection and try again.';
export const MSG_CHANCES_FAILED = 'Predicted win/draw/loss rates are unavailable right now. Check your connection and try again.';
export const MSG_PEER_STATS_FAILED = 'Peer game statistics are unavailable right now. Check your connection and try again.';
export const MSG_EXPLORER_FAILED = 'The opening explorer is unavailable right now. Check your connection and try again.';
export const MSG_GAME_LIST_FAILED = 'The game list is unavailable right now. Check your connection and try again.';

export function userFacingError(userMessage, error) {
  console.warn(userMessage, error);
  return userMessage;
}

// Indicator for the Score column  T when the score comes from the tablebase,
// E when it comes from the engine evaluation.
export function scoreSourceSlot() {
  // No score-source indicators remain; keep an empty fixed-width slot.
  return el('span', 'eval-source-slot');
}

// Placeholders use the same wrappers and widths as the final cells, so the
// skeleton sits exactly where the value will appear. The empty slot keeps the
// space that the D/E badge takes up.
export function placeholderWdl() {
  const wrap = el('div', 'eval-wdl-wrap');
  wrap.append(el('span', 'eval-skeleton eval-skeleton-wdl'), el('span', 'eval-source-slot'));
  return wrap;
}

export function placeholderCircles() {
  const wrap = el('div', 'eval-circles-wrap');
  wrap.append(el('span', 'eval-skeleton eval-skeleton-circles'), el('span', 'eval-source-slot'));
  return wrap;
}

// Peer chances from a database move's counts, in the mover's point of view
// (buildWdl converts it to White's). Null when the move has no games.
export function databaseWdl(counts, mover) {
  if (!counts) return null;
  const total = counts.white + counts.draws + counts.black;
  if (!total) return null;
  const white = { win: counts.white / total, draw: counts.draws / total, loss: counts.black / total };
  return mover === 'w' ? white : swapWdl(white);
}

// Total games behind one database move (0 when the move has no games).
export function gamesOf(counts) {
  return counts ? counts.white + counts.draws + counts.black : 0;
}

// One combined entry for several database moves: summed counts and games, no uci.
export function aggregateMoves(entries) {
  const counts = { white: 0, draws: 0, black: 0 };
  for (const entry of entries) {
    counts.white += entry.counts.white;
    counts.draws += entry.counts.draws;
    counts.black += entry.counts.black;
  }
  return { counts, games: entries.reduce((sum, entry) => sum + entry.games, 0) };
}
