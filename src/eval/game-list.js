// Example games after one move in the Game Databases view, shown in a popover next to
// the move's games count. Each row is a link that opens the game in a new 64 Quarks
// tab, so the current analysis is never replaced.
//
// The pure helpers at the top (link format, row text) take no DOM and are tested
// directly. createGameList builds the popover.

import { isValidFen } from '../rules.js';
import { SPEEDS } from './lichess.js';
import { el } from '../ui.js';
import { MSG_GAME_LIST_FAILED, userFacingError } from './shared.js';

// Query parameter of a game link: `game=<source>:<id>`, with the position in `fen`.
export const GAME_LINK_PARAM = 'game';
const GAME_SOURCES = new Set(['lichess', 'masters']);
const GAME_ID = /^[A-Za-z0-9]{8}$/;

// Relative link that opens a game at a position in a new tab (see readGameLink).
export function gameLinkHref({ source, id, fen }) {
  return `?${new URLSearchParams({ [GAME_LINK_PARAM]: `${source}:${id}`, fen })}`;
}

// The { source, id, fen } a game link carries, or null when any part is missing or malformed.
export function readGameLink(search) {
  const params = new URLSearchParams(search);
  const [source, id] = (params.get(GAME_LINK_PARAM) ?? '').split(':');
  const fen = params.get('fen') ?? '';
  if (!GAME_SOURCES.has(source) || !GAME_ID.test(id ?? '') || !isValidFen(fen)) return null;
  return { source, id, fen };
}

// Text parts of a game row: players with ratings, result, date and the detail line
// (Lichess: rated or casual and the speed; Masters: the event).
export function gameRowSummary(game, source) {
  const side = (player) => {
    const name = player?.name || player?.user?.name || '?';
    return player?.rating ? `${name} (${player.rating})` : name;
  };
  const result = game.winner === 'white' ? '1-0' : game.winner === 'black' ? '0-1' : '½-½';
  const when = /^\d{4}-\d{2}$/.test(game.month ?? '') ? game.month : String(game.year ?? '');
  const speed = SPEEDS.find((option) => option.value === game.speed)?.label ?? game.speed ?? '';
  const detail = source === 'masters'
    ? game.event || ''
    : [game.mode === 'rated' ? 'Rated' : 'Casual', speed].filter(Boolean).join(' ');
  return {
    players: `${side(game.white)} – ${side(game.black)}`,
    result,
    when,
    detail,
  };
}

// Arrow-out icon marking a link that opens a new tab.
function externalIcon(doc) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('eval-game-row-icon');
  const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('d', 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5');
  svg.append(path);
  return svg;
}

// Cross icon of the popover's close button.
function closeIcon() {
  const svg = globalThis.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('eval-game-list-close-icon');
  const path = globalThis.document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('d', 'M6 6l12 12M18 6L6 18');
  svg.append(path);
  return svg;
}

// The popover controller. loadGames({ fen, query }) resolves with the example games
// (the caller decides which database list they come from).
//   show(anchor, { key, heading, source, fen, query }): opens the list under `anchor`,
//     or closes it when it is already open for the same `key`.
//   close(): closes it. Escape and clicks outside the list also close it.
export function createGameList({ loadGames, doc = globalThis.document, win = globalThis } = {}) {
  let popover = null;
  let openKey = null;
  // Each load gets an id; a response for a closed or replaced list is dropped.
  let requestId = 0;

  // rect: the count's box when the list was opened. The count can be replaced by a
  // re-render while the list is open, so its live position is not used.
  function place(rect) {
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    const left = Math.min(Math.max(rect.left, 8), win.innerWidth - width - 8);
    let top = rect.bottom + 6;
    // Opens upward when there is no room below the move row.
    if (top + height > win.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  function onDocumentClick(event) {
    // A target removed by a re-render is not an outside click.
    if (!event.target.isConnected) return;
    if (popover?.contains(event.target)) return;
    // Clicks on a games count are handled by that count (toggle or switch).
    if (event.target.closest?.('.eval-games-link')) return;
    close();
  }

  function onDocumentKeydown(event) {
    if (event.key === 'Escape') close();
  }

  function close() {
    if (!popover) return;
    popover.remove();
    popover = null;
    openKey = null;
    requestId += 1;
    doc.removeEventListener('click', onDocumentClick);
    doc.removeEventListener('keydown', onDocumentKeydown);
  }

  function buildShell(heading) {
    const root = el('div', 'eval-game-list');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', heading);
    const head = el('div', 'eval-game-list-head');
    const closeBtn = el('button', 'eval-game-list-close');
    closeBtn.type = 'button';
    closeBtn.title = 'Close';
    closeBtn.setAttribute('aria-label', 'Close game list');
    closeBtn.append(closeIcon());
    closeBtn.addEventListener('click', close);
    head.append(el('span', null, heading), closeBtn);
    const body = el('div', 'eval-game-list-body');
    body.append(el('p', 'eval-game-list-status', 'Loading games…'));
    root.append(head, body);
    return { root, body };
  }

  function renderGames(body, games, { source, fen }) {
    body.replaceChildren();
    if (!games.length) {
      body.append(el('p', 'eval-game-list-status', 'No games after this move with these filters.'));
      return;
    }
    for (const game of games) {
      const summary = gameRowSummary(game, source);
      const label = `${summary.players}, ${summary.result}, ${summary.when}. Opens in a new tab.`;
      const link = el('a', 'eval-game-row');
      link.href = gameLinkHref({ source, id: game.id, fen });
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = 'Opens in a new tab';
      link.setAttribute('aria-label', label);
      const top = el('div', 'eval-game-row-top');
      top.append(el('span', 'eval-game-row-players', summary.players), el('span', 'eval-game-row-result', summary.result));
      const bottom = el('div', 'eval-game-row-bottom');
      bottom.append(el('span', null, [summary.when, summary.detail].filter(Boolean).join(' · ')), externalIcon(globalThis.document));
      link.append(top, bottom);
      body.append(link);
    }
  }

  function show(anchor, request) {
    if (popover && openKey === request.key) {
      close();
      return;
    }
    close();
    const id = requestId;
    const shell = buildShell(request.heading);
    popover = shell.root;
    openKey = request.key;
    doc.body.append(popover);
    const rect = anchor.getBoundingClientRect();
    place(rect);
    doc.addEventListener('click', onDocumentClick);
    doc.addEventListener('keydown', onDocumentKeydown);

    loadGames({ fen: request.fen, query: request.query }).then(
      (games) => {
        if (!popover || id !== requestId) return;
        renderGames(shell.body, games, request);
        place(rect);
      },
      (error) => {
        if (!popover || id !== requestId) return;
        const message = userFacingError(MSG_GAME_LIST_FAILED, error);
        shell.body.replaceChildren(el('p', 'eval-game-list-status eval-error', message));
      },
    );
  }

  return {
    show,
    close,
    isOpen: () => Boolean(popover),
  };
}
