import { el } from './ui.js';
import { lichessGameDate, lichessGameResult, lichessGameToPgn, lichessTimeControl } from './pgn.js';
import { fenOf, playSan, positionFromFen, START_FEN } from './rules.js';

// Lichess import dialog: lists the user's latest games and imports one into the
// analysis. Game data comes from the Lichess API; all of it is set as text.

const LICHESS_OLDER_SECTION_TITLE = 'Earlier';

// Section a game belongs to in the list: Today, Yesterday or Earlier.
export function lichessGameSectionTitle(game, now = new Date()) {
  const created = new Date(game.createdAt || now.getTime());
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  if (sameDay(created, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(created, yesterday)) return 'Yesterday';
  return LICHESS_OLDER_SECTION_TITLE;
}

// Groups games by section title, keeping sections in order of first appearance.
export function groupLichessGamesBySection(games, now = new Date()) {
  const sections = new Map();
  for (const game of games) {
    const title = lichessGameSectionTitle(game, now);
    if (!sections.has(title)) sections.set(title, []);
    sections.get(title).push(game);
  }
  return [...sections].map(([title, list]) => ({ title, games: list }));
}

export function lichessFinalFen(game) {
  const pos = positionFromFen(START_FEN);
  for (const san of String(game.moves || '').split(/\s+/)) {
    if (san && !playSan(pos, san)) return START_FEN;
  }
  return fenOf(pos);
}

// Colour the user played in the game; white when the username does not match either side.
export function lichessOwnerColor(game, username) {
  const whiteId = game.players?.white?.user?.id || game.players?.white?.user?.name;
  const blackId = game.players?.black?.user?.id || game.players?.black?.user?.name;
  if (username && whiteId && String(username).toLowerCase() === String(whiteId).toLowerCase()) return 'white';
  if (username && blackId && String(username).toLowerCase() === String(blackId).toLowerCase()) return 'black';
  return 'white';
}

// Event line of a game row: the arena tour name, or "Rated blitz game" style text.
export function lichessGameEventTitle(game) {
  return game.arenaTour?.name || `${game.rated ? 'Rated' : 'Casual'} ${game.speed || ''} game`.trim();
}

// Rating change text and class for a player, or null when there is no rating change.
export function formatRatingDiff(diff) {
  if (typeof diff !== 'number') return null;
  const up = diff >= 0;
  return {
    text: `${up ? '+' : ''}${diff}`,
    className: `import-rating-diff ${up ? 'import-rating-diff--up' : 'import-rating-diff--down'}`,
  };
}

function playerLine(side, player) {
  const line = el('div', 'meta-line meta-line-player');
  const marker = el('span', `meta-side meta-side-${side}`);
  marker.setAttribute('aria-hidden', 'true');
  line.append(marker, el('span', null, player.name));
  if (player.rating) line.append(el('span', 'meta-elo', String(player.rating)));
  const diff = formatRatingDiff(player.ratingDiff);
  if (diff) line.append(el('span', diff.className, diff.text));
  return line;
}

// One game row: miniboard, players with ratings, result, time control, date and event.
// The miniboard element is returned so the caller can mount a board in it.
export function buildLichessGameRow(game, { username, formatTimeControl }) {
  const box = el('div', 'import-lichess-game');
  box.role = 'button';
  box.tabIndex = 0;
  const miniboard = el('div', 'import-lichess-miniboard');
  miniboard.id = `lichess-miniboard-${game.id}`;

  const white = game.players?.white?.user?.name || 'White';
  const black = game.players?.black?.user?.name || 'Black';
  const ownerColor = lichessOwnerColor(game, username);
  const resultClass = game.winner === ownerColor
    ? 'import-result--win'
    : (game.winner && game.winner !== ownerColor ? 'import-result--loss' : 'import-result--draw');

  const players = el('div', 'meta-players');
  players.append(
    playerLine('white', { name: white, rating: game.players?.white?.rating, ratingDiff: game.players?.white?.ratingDiff }),
    playerLine('black', { name: black, rating: game.players?.black?.rating, ratingDiff: game.players?.black?.ratingDiff }),
  );
  const leftCol = el('div', 'import-lichess-game-col');
  leftCol.append(players, el('div', `meta-line meta-result ${resultClass}`, lichessGameResult(game)));

  const rightCol = el('div', 'import-lichess-game-col');
  const tc = lichessTimeControl(game);
  if (tc) rightCol.append(el('div', 'meta-line meta-time', `Time control: ${formatTimeControl(tc) || tc}`));
  rightCol.append(
    el('div', 'meta-line meta-date', lichessGameDate(game)),
    el('div', 'meta-line meta-event', lichessGameEventTitle(game)),
  );

  const info = el('div', 'import-lichess-game-info import-lichess-game-info--two-col');
  info.append(leftCol, rightCol);
  box.append(miniboard, info);
  return { box, miniboard, ownerColor };
}

// Lichess games import dialog controller. elements: { button, dialog, close, warning,
// status, more, list }. onImportGame(pgn, ownerColor) returns true when the game was
// imported (the dialog then closes); false shows an error in the status line.
export function createLichessGames({
  elements,
  createDialog,
  Chessground,
  getSettings,
  updateSettings,
  getAnalysisState,
  fetchLichessGames,
  fetchLichessAccount,
  LichessError,
  formatTimeControl,
  onImportGame,
}) {
  const { button, dialog, close: closeBtn, warning, status, more, list } = elements;
  let gameCount = 10;

  const modal = createDialog({
    root: dialog,
    initialFocus: () => closeBtn,
    onOpen: () => button.setAttribute('aria-expanded', 'true'),
    onClose: () => button.setAttribute('aria-expanded', 'false'),
  });

  function close() {
    modal.close();
  }

  function open() {
    const { willOverride } = getAnalysisState();
    warning.hidden = !willOverride;
    modal.open();
    load();
  }

  function mountMiniboard(miniboard, ownerColor, finalFen) {
    try {
      const cg = Chessground(miniboard, {
        fen: finalFen,
        orientation: ownerColor,
        viewOnly: true,
        coordinates: false,
        movable: { free: false },
      });
      cg.set({ fen: finalFen });
    } catch {
      // ignore board init errors
    }
  }

  function appendGames(games, username) {
    for (const { title, games: sectionGames } of groupLichessGamesBySection(games)) {
      let section = [...list.querySelectorAll('.import-lichess-section')].find((node) => node.dataset.title === title);
      if (!section) {
        section = el('div', 'import-lichess-section');
        section.dataset.title = title;
        section.append(el('div', 'import-lichess-section-title', title), el('div', 'import-lichess-section-games'));
        list.appendChild(section);
      }
      const container = section.querySelector('.import-lichess-section-games');
      for (const game of sectionGames) {
        const { box, miniboard, ownerColor } = buildLichessGameRow(game, { username, formatTimeControl });
        box.addEventListener('click', () => {
          const ok = onImportGame(lichessGameToPgn(game), ownerColor);
          if (ok) {
            close();
          } else {
            status.hidden = false;
            status.textContent = 'Could not import this game.';
          }
        });
        container.appendChild(box);
        mountMiniboard(miniboard, ownerColor, lichessFinalFen(game));
      }
    }
  }

  async function load(count = gameCount, append = false) {
    if (!append) {
      gameCount = count;
      list.replaceChildren();
      more.hidden = true;
      status.textContent = 'Loading latest games…';
      status.hidden = false;
    } else {
      status.hidden = true;
    }
    const settings = getSettings() || {};
    const token = settings.token || '';
    let username = settings.lichessUsername || '';
    try {
      if (!token) {
        status.textContent = 'Connect a Lichess token in Settings to load your latest games.';
        return;
      }
      if (!username) {
        username = await fetchLichessAccount(token);
        updateSettings({ lichessUsername: username });
      }
      const games = await fetchLichessGames(username, token, count);
      if (!append) status.hidden = true;
      if (!games.length) {
        if (!append) {
          status.hidden = false;
          status.textContent = 'No games found.';
        }
        return;
      }
      const already = append ? list.querySelectorAll('.import-lichess-game').length : 0;
      if (append) gameCount = games.length;
      appendGames(games.slice(already), username);
      more.hidden = false;
    } catch (error) {
      status.hidden = false;
      status.textContent = error instanceof LichessError ? error.message : 'Could not load games.';
    }
  }

  button.addEventListener('click', open);
  closeBtn.addEventListener('click', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  more.addEventListener('click', async () => {
    const originalText = more.textContent;
    more.textContent = 'Loading...';
    more.disabled = true;
    try {
      await load(gameCount + 10, true);
    } finally {
      more.textContent = originalText || 'Load more';
      more.disabled = false;
    }
  });

  return { open, close, load, isOpen: modal.isOpen };
}
