import { el } from '../ui.js';

// Hover tooltip for a node, in the custom style (see showTip). Native title
// tooltips are not used because the browser draws them and ignores the theme.
export function attachTip(node, lines) {
  node.addEventListener('mouseenter', () => showTip(node, lines));
  node.addEventListener('mouseleave', hideTip);
}

// Tooltip text for the dim "estimated" icon on the Peer chances and Play rate headers.
export const PEER_CHANCES_ESTIMATE_TIP = [
  'Estimated by AI model (Maia3) using the Peer rating setting. If it is Auto, your connected Lichess rating for the game\'s speed is used (blitz if the time control is unknown). Without a connected account, or with no rating for that speed, 1500 is used. These are AI estimates, not game statistics, so their accuracy may vary.',
];
export const PLAY_RATE_ESTIMATE_TIP = [
  'Estimated by AI model: Maia3 for peers, using the Peer rating setting, and DSC-23M-FEN for masters. If the setting is Auto, your connected Lichess rating for the game\'s speed is used for peers (blitz if the time control is unknown). Without a connected account, or with no rating for that speed, 1500 is used. These are AI estimates, not game statistics, so their accuracy may vary.',
];

// Column header label with a dim icon marking the column as partly estimated.
// Hovering the icon shows `lines` in the shared tooltip (see showTip).
export function estimatedLabel(text, lines) {
  const wrap = el('span', 'eval-col-label eval-col-label-estimated', text);
  const badge = el('span', 'eval-estimate-badge', 'E');
  badge.setAttribute('aria-hidden', 'true');
  wrap.append(badge);
  attachTip(badge, lines);
  return wrap;
}

// One tooltip element shared by all indicators. It sits on <body> with fixed
// positioning, so the scrolling evaluation body cannot clip it, and it shows
// without the browser's delay.
let tipEl = null;

function showTip(anchor, lines) {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'eval-tip';
    tipEl.setAttribute('role', 'tooltip');
    document.body.append(tipEl);
  }
  tipEl.replaceChildren(...lines.map((text) => el('span', 'eval-tip-line', text)));
  tipEl.hidden = false;
  const rect = anchor.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = tipEl;
  const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
  const top = Math.max(8, rect.top - height - 6);
  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${top}px`;
}

export function hideTip() {
  if (tipEl) tipEl.hidden = true;
}
