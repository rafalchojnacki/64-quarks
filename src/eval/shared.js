import { el } from '../ui.js';

// User-facing failure sentences name the feature that is unavailable, never the
// underlying engine, model or endpoint. The technical detail goes to the console.
export const MSG_DOWNLOAD_FAILED = 'Evaluation model download failed. Check your connection and try again.';
export const MSG_ENGINE_FAILED = 'Engine analysis is unavailable right now. Try again in a moment.';
export const MSG_MOVE_PROBABILITY_FAILED = 'Move probability estimates are unavailable right now. Check your connection and try again.';
export const MSG_CHANCES_FAILED = 'Predicted win/draw/loss rates are unavailable right now. Check your connection and try again.';
export const MSG_PEER_STATS_FAILED = 'Peer game statistics are unavailable right now. Check your connection and try again.';
export const MSG_EXPLORER_FAILED = 'The opening explorer is unavailable right now. Check your connection and try again.';

export function userFacingError(userMessage, error) {
  console.warn(userMessage, error);
  return userMessage;
}

// Indicator for the Score column  T when the score comes from the tablebase,
// E when it comes from the engine evaluation.
export function scoreSourceSlot(source) {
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
