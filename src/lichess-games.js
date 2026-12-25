import { createDropdown, el } from './ui.js';
import { lichessGameDate, lichessGameResult, lichessGameToPgn, lichessTimeControl } from './pgn.js';
import { fenOf, playSan, positionFromFen, START_FEN } from './rules.js';
import { SPEEDS } from './eval/lichess.js';

// Lichess import dialog: lists the user's latest games and imports one into the
// analysis. Game data comes from the Lichess API; all of it is set as text.

const LICHESS_OLDER_SECTION_TITLE = 'Earlier';

// Filters of the games list. Each has its dropdown title and its choices, the first
// one being "any" (no filter). Values are stored in the dialog state.
export const LICHESS_GAMES_ANY = 'all';
export const LICHESS_GAMES_FILTERS = {
  tempo: {
    title: 'Tempo',
    options: [{ value: LICHESS_GAMES_ANY, label: 'Any tempo' }, ...SPEEDS],
  },
  result: {
    title: 'Result',
    options: [
      { value: LICHESS_GAMES_ANY, label: 'Any' },
      { value: 'win', label: 'Win' },
      { value: 'draw', label: 'Draw' },
      { value: 'loss', label: 'Loss' },
    ],
  },
  ratedType: {
    title: 'Rated / casual',
    options: [
      { value: LICHESS_GAMES_ANY, label: 'Any' },
      { value: 'rated', label: 'Rated' },
      { value: 'casual', label: 'Casual' },
    ],
  },
  side: {
    title: 'Side',
    options: [
      { value: LICHESS_GAMES_ANY, label: 'Any' },
      { value: 'white', label: 'White' },
      { value: 'black', label: 'Black' },
    ],
  },
};

export function lichessGamesFilterOptions(key) {
  return LICHESS_GAMES_FILTERS[key].options;
}

// The stored value when it is a known choice of the filter, otherwise 'all'.
export function normalizeLichessGamesFilter(key, value) {
  const allowed = new Set(lichessGamesFilterOptions(key).map((option) => option.value));
  return allowed.has(value) ? value : LICHESS_GAMES_ANY;
}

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

// The user's result in the game: 'win', 'loss' or 'draw'. A game without a winner counts as a draw.
export function lichessGameOutcome(game, ownerColor) {
  if (!game.winner) return 'draw';
  return game.winner === ownerColor ? 'win' : 'loss';
}

// Games whose outcome for `username` is `result` ('all' keeps every game).
export function filterLichessGamesByResult(games, result, username) {
  if (result === LICHESS_GAMES_ANY) return games;
  return games.filter((game) => lichessGameOutcome(game, lichessOwnerColor(game, username)) === result);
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

const RESULT_CLASSES = {
  win: 'import-result--win',
  loss: 'import-result--loss',
  draw: 'import-result--draw',
};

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
  const resultClass = RESULT_CLASSES[lichessGameOutcome(game, ownerColor)];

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

// One filter field: its title above a dropdown in the Settings style. Returns the
// dropdown's state so the controller can select a value and read it back.
function createFilterDropdown(key, title, options, onPick) {
  const field = el('div', 'import-lichess-filter');
  const titleEl = el('span', 'import-lichess-filter-title', title);
  titleEl.id = `games-filter-${key}-title`;
  const valueEl = el('span', '', options[0].label);
  valueEl.id = `games-filter-${key}-value`;

  const wrap = el('div', 'eval-dropdown settings-dropdown');
  wrap.dataset.filter = key;
  const button = el('button', 'eval-dd-btn');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-labelledby', `${titleEl.id} ${valueEl.id}`);
  const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  arrow.setAttribute('viewBox', '0 0 24 24');
  arrow.setAttribute('aria-hidden', 'true');
  const arrowPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  arrowPath.setAttribute('fill', 'none');
  arrowPath.setAttribute('stroke', 'currentColor');
  arrowPath.setAttribute('stroke-width', '2');
  arrowPath.setAttribute('stroke-linecap', 'round');
  arrowPath.setAttribute('stroke-linejoin', 'round');
  arrowPath.setAttribute('d', 'M6 9l6 6 6-6');
  arrow.append(arrowPath);
  button.append(valueEl, arrow);

  const menu = el('ul', 'eval-dd-list');
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-labelledby', titleEl.id);
  menu.hidden = true;
  const items = options.map(({ value, label }) => {
    const item = el('li', 'eval-dd-item', label);
    item.setAttribute('role', 'option');
    item.dataset.value = value;
    item.addEventListener('click', () => onPick(value));
    menu.append(item);
    return item;
  });
  wrap.append(button, menu);
  field.append(titleEl, wrap);
  const dropdown = createDropdown({ button, menu, container: wrap });

  return {
    field,
    dropdown,
    // Shows `value` as the selected choice.
    select(value) {
      valueEl.textContent = options.find((option) => option.value === value)?.label ?? options[0].label;
      items.forEach((item) => {
        const selected = item.dataset.value === value;
        item.setAttribute('aria-selected', String(selected));
        item.classList.toggle('selected', selected);
      });
    },
  };
}

// Lichess games import dialog controller. elements: { button, dialog, close, warning,
// status, more, list, filters }. `filters` is the element that receives the filter
// fields. onImportGame(pgn, ownerColor) returns true when the game was imported (the
// dialog then closes); false shows an error in the status line.
export function createLichessGames({
  elements,
  createDialog,
  Chessground,
  getSettings,
  updateSettings,
  getAnalysisState,
  fetchLichessGames,
  fetchLichessAccount,
  fetchPlayerSuggestions,
  LichessError,
  formatTimeControl,
  onImportGame,
}) {
  const { button, dialog, close: closeBtn, warning, status, more, list, filters } = elements;
  let gameCount = 10;
  // Current filter choices. Tempo, rated/casual and side are sent to Lichess; the
  // result is applied to the loaded games.
  const values = { tempo: LICHESS_GAMES_ANY, result: LICHESS_GAMES_ANY, ratedType: LICHESS_GAMES_ANY, side: LICHESS_GAMES_ANY };
  // Opponent filter: the exact username sent to Lichess ('' for none).
  let opponent = '';
  // Typing waits this long after the last keystroke before suggestions are requested.
  const OPPONENT_DEBOUNCE_MS = 400;
  // Suggestions need this many characters (the Lichess autocomplete minimum).
  const OPPONENT_MIN_TERM = 4;
  const OPPONENT_MAX_SUGGESTIONS = 8;
  let opponentTimer = null;
  // Each suggestion request gets an id; only the newest one is shown.
  let suggestId = 0;
  let suggestions = [];
  let activeSuggestion = -1;
  // Each load gets an id. A response for an older load (for example after a filter
  // changed) is dropped, so it cannot overwrite the current list.
  let loadId = 0;
  // Games of the last successful load and the username they were loaded for.
  let loaded = null;

  const dropdowns = {};
  for (const key of ['tempo', 'result', 'ratedType', 'side']) {
    const { title, options } = LICHESS_GAMES_FILTERS[key];
    const dropdown = createFilterDropdown(key, title, options, (value) => pickFilter(key, value));
    dropdowns[key] = dropdown;
    filters.append(dropdown.field);
    dropdown.select(values[key]);
  }

  // The opponent field takes the rest of the row, so its right edge lines up with the game rows.
  const opponentField = el('div', 'import-lichess-filter import-lichess-filter--opponent');
  const opponentTitle = el('span', 'import-lichess-filter-title', 'Opponent');
  opponentTitle.id = 'games-filter-opponent-title';
  const opponentInput = el('input', 'import-lichess-input');
  opponentInput.type = 'text';
  opponentInput.placeholder = 'Any opponent';
  opponentInput.maxLength = 20;
  opponentInput.spellcheck = false;
  opponentInput.autocomplete = 'off';
  opponentInput.dataset.filter = 'opponent';
  opponentInput.setAttribute('role', 'combobox');
  opponentInput.setAttribute('aria-autocomplete', 'list');
  opponentInput.setAttribute('aria-expanded', 'false');
  opponentInput.setAttribute('aria-controls', 'games-opponent-list');
  opponentInput.setAttribute('aria-labelledby', opponentTitle.id);
  const suggestList = el('ul', 'eval-dd-list import-lichess-suggestions');
  suggestList.id = 'games-opponent-list';
  suggestList.setAttribute('role', 'listbox');
  suggestList.setAttribute('aria-labelledby', opponentTitle.id);
  suggestList.hidden = true;
  // Mouse picks must not blur the input first, or the typed text would be searched.
  suggestList.addEventListener('mousedown', (event) => event.preventDefault());
  opponentInput.addEventListener('input', () => {
    clearTimeout(opponentTimer);
    opponentTimer = setTimeout(updateSuggestions, OPPONENT_DEBOUNCE_MS);
  });
  // Enter or leaving the field applies the typed name at once.
  opponentInput.addEventListener('change', () => {
    clearTimeout(opponentTimer);
    setOpponent(opponentInput.value.trim());
  });
  opponentInput.addEventListener('blur', hideSuggestions);
  opponentInput.addEventListener('keydown', onOpponentKeydown);
  opponentField.append(opponentTitle, opponentInput, suggestList);
  filters.append(opponentField);

  // Typing does not search games. It asks Lichess for usernames that start with the
  // text, and an empty field clears the opponent filter.
  async function updateSuggestions() {
    const term = opponentInput.value.trim();
    const id = ++suggestId;
    if (!term) {
      hideSuggestions();
      setOpponent('');
      return;
    }
    if (term.length < OPPONENT_MIN_TERM) {
      hideSuggestions();
      return;
    }
    const token = (getSettings() || {}).token || '';
    try {
      const names = await fetchPlayerSuggestions(term, token);
      if (id !== suggestId) return;
      showSuggestions(names.slice(0, OPPONENT_MAX_SUGGESTIONS));
    } catch (error) {
      if (id !== suggestId) return;
      hideSuggestions();
      console.warn('Lichess player suggestions failed:', error);
    }
  }

  function showSuggestions(names) {
    suggestList.replaceChildren();
    suggestions = names;
    activeSuggestion = -1;
    if (!names.length) {
      hideSuggestions();
      return;
    }
    names.forEach((name, index) => {
      const item = el('li', 'eval-dd-item', name);
      item.id = `games-opponent-option-${index}`;
      item.setAttribute('role', 'option');
      item.addEventListener('click', () => pickOpponent(name));
      suggestList.append(item);
    });
    suggestList.hidden = false;
    opponentInput.setAttribute('aria-expanded', 'true');
  }

  function hideSuggestions() {
    suggestList.hidden = true;
    suggestions = [];
    activeSuggestion = -1;
    opponentInput.setAttribute('aria-expanded', 'false');
    opponentInput.removeAttribute('aria-activedescendant');
  }

  function setActiveSuggestion(index) {
    activeSuggestion = index;
    [...suggestList.children].forEach((item, i) => {
      const active = i === index;
      item.classList.toggle('selected', active);
      item.setAttribute('aria-selected', String(active));
    });
    if (index >= 0) opponentInput.setAttribute('aria-activedescendant', `games-opponent-option-${index}`);
    else opponentInput.removeAttribute('aria-activedescendant');
  }

  function pickOpponent(name) {
    clearTimeout(opponentTimer);
    hideSuggestions();
    opponentInput.value = name;
    setOpponent(name);
  }

  function onOpponentKeydown(event) {
    const listOpen = !suggestList.hidden && suggestions.length > 0;
    if (event.key === 'Escape' && listOpen) {
      // Keep Escape from also closing the dialog.
      event.preventDefault();
      event.stopPropagation();
      hideSuggestions();
    } else if (event.key === 'ArrowDown' && listOpen) {
      event.preventDefault();
      setActiveSuggestion((activeSuggestion + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp' && listOpen) {
      event.preventDefault();
      setActiveSuggestion(activeSuggestion <= 0 ? suggestions.length - 1 : activeSuggestion - 1);
    } else if (event.key === 'Enter' && listOpen && activeSuggestion >= 0) {
      event.preventDefault();
      pickOpponent(suggestions[activeSuggestion]);
    }
  }


  // Picks a choice from a dropdown. Server-side filters reload the first page; the
  // result only re-filters the games already loaded.
  function pickFilter(key, value) {
    dropdowns[key].dropdown.close();
    const next = normalizeLichessGamesFilter(key, value);
    if (next === values[key]) return;
    values[key] = next;
    dropdowns[key].select(next);
    if (key === 'result') renderLoaded();
    else load(10);
  }

  function setOpponent(name) {
    clearTimeout(opponentTimer);
    if (name === opponent) return;
    opponent = name;
    load(10);
  }

  // Filters sent to Lichess for the current choices (null means no filter).
  function currentQuery() {
    return {
      perfType: values.tempo === LICHESS_GAMES_ANY ? null : values.tempo,
      rated: values.ratedType === LICHESS_GAMES_ANY ? null : values.ratedType === 'rated',
      color: values.side === LICHESS_GAMES_ANY ? null : values.side,
      vs: opponent || null,
    };
  }

  const modal = createDialog({
    root: dialog,
    initialFocus: () => closeBtn,
    onOpen: () => button.setAttribute('aria-expanded', 'true'),
    onClose: () => button.setAttribute('aria-expanded', 'false'),
  });

  function close() {
    clearTimeout(opponentTimer);
    hideSuggestions();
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

  // Draws the loaded games that pass the result filter.
  function renderLoaded() {
    list.replaceChildren();
    if (!loaded) return;
    const { games, username } = loaded;
    if (!games.length) {
      status.hidden = false;
      status.textContent = 'No games found.';
      more.hidden = true;
      return;
    }
    const shown = filterLichessGamesByResult(games, values.result, username);
    if (shown.length) {
      status.hidden = true;
    } else {
      status.hidden = false;
      status.textContent = 'No loaded games match this result. Load more to search further back.';
    }
    appendGames(shown, username);
    more.hidden = false;
  }

  async function load(count = gameCount, append = false) {
    const id = ++loadId;
    const query = currentQuery();
    if (!append) {
      gameCount = count;
      list.replaceChildren();
      loaded = null;
      more.hidden = true;
      status.textContent = 'Loading games…';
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
        if (id !== loadId) return;
        updateSettings({ lichessUsername: username });
      }
      const games = await fetchLichessGames(username, token, count, query);
      if (id !== loadId) return;
      if (append) gameCount = games.length;
      loaded = { games, username };
      renderLoaded();
    } catch (error) {
      if (id !== loadId) return;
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
