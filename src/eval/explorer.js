import { fetchMastersDatabase, fetchMastersGames, fetchPeerDatabase, fetchPeerGames, SPEEDS, ALL_SPEEDS } from './lichess.js';
import { createGameList } from './game-list.js';
import { createDropdown, el, segmentedGroup } from '../ui.js';
import { formatGameCount, formatScore, lossBand, lossForLine, scoreToCp } from './format.js';
import { applyUci, sideToMoveOfFen, uciToSan } from '../rules.js';
import { QUALITY_LEVELS } from './settings.js';
import { MSG_EXPLORER_FAILED, aggregateMoves, databaseWdl, gamesOf, placeholderWdl, userFacingError } from './shared.js';

// Explorer rows shown before the remaining database moves are grouped into "Other moves".
export const EXPLORER_MOVES = 6;
// Time-range choices of the Database view. `years` is how far back a preset reaches.
export const EXPLORER_RANGE_PRESETS = [
  { value: 'all', label: 'All time' },
  { value: 'last50', label: 'Last 50 years', years: 50 },
  { value: 'last25', label: 'Last 25 years', years: 25 },
  { value: 'last10', label: 'Last 10 years', years: 10 },
  { value: 'last5', label: 'Last 5 years', years: 5 },
  { value: 'custom', label: 'Custom' },
];
// Earliest year the Lichess and Masters explorers hold games for.
export const EXPLORER_FIRST_YEAR = 1952;
// A single-move exact search gets this many times the quality's node budget.
const EXACT_REFINE_FACTOR = 4;
// Finished score maps kept in memory, by position. Same limit as the panel's position cache.
const SCORE_CACHE_SIZE = 10;

// Tempo choices of the Database view's Lichess source, starting with "Any tempo".
export function explorerTempoOptions() {
  return [{ value: 'all', label: 'Any tempo' }, ...SPEEDS];
}

// Label of a tempo choice, "Any tempo" when unknown.
export function explorerSpeedLabel(value) {
  return explorerTempoOptions().find((option) => option.value === value)?.label ?? 'Any tempo';
}

// The stored tempo when it is a known choice, otherwise 'all'.
export function normalizeLichessSpeed(value) {
  const allowed = new Set(['all', ...SPEEDS.map((speed) => speed.value)]);
  return allowed.has(value) ? value : 'all';
}

// Year bounds { from, to } of a time range { value, from, to }, or null for all games.
// `now` is the current year (injectable for tests).
export function explorerYears(range, now = new Date().getFullYear()) {
  if (range.value === 'custom') return { from: range.from, to: range.to };
  const preset = EXPLORER_RANGE_PRESETS.find((option) => option.value === range.value);
  if (!preset?.years) return null;
  return { from: now - preset.years, to: null };
}

// Label of a time range, e.g. "Last 5 years" or "1990-2000".
export function explorerRangeLabel(range) {
  if (range.value === 'custom') return `${range.from}-${range.to}`;
  return EXPLORER_RANGE_PRESETS.find((option) => option.value === range.value)?.label ?? 'All time';
}

// The database's moves that have games, most played first, as { uci, counts, games }.
export function rankExplorerMoves(moves) {
  return [...(moves?.entries?.() ?? [])]
    .map(([uci, counts]) => ({ uci, counts, games: gamesOf(counts) }))
    .filter((entry) => entry.games > 0)
    .sort((a, b) => b.games - a.games);
}

// Splits ranked moves into the rows shown and one combined "Other moves" entry (null when none remain).
export function splitExplorerMoves(moves) {
  const rest = moves.slice(EXPLORER_MOVES);
  return {
    shown: moves.slice(0, EXPLORER_MOVES),
    others: rest.length ? aggregateMoves(rest) : null,
  };
}

// The Game Databases view (Masters and Lichess opening explorer). Owns its own
// state: source, tempo, time range, the current view, and Stockfish score refinement.
//
// elements: { body } the element the explorer renders into.
// Dependencies are read at call time:
//   getFen()                       current FEN (or null)
//   getSettings()                  current settings (token, quality, explorerScores)
//   getMode()                      current analysis mode
//   getEngine() / ensureEngine()   the shared Stockfish instance (ensureEngine creates it)
//   getRunId() / nextRunId() / isCurrent(runId)   run-id cancellation shared with the other modes
//   effectivePeerRating()          rating used for Lichess peer lookups
//   refresh()                      full panel re-render (calls render() in explorer mode)
//   bindPreview(node, fen, opts) / buildWdl(...) / buildCircles(...) / buildContinuationPlaceholder()
//                                  panel DOM helpers shared with the engine lines view
export function createExplorer({
  elements: { body } = {},
  getFen,
  getSettings,
  getMode,
  getEngine,
  ensureEngine,
  getRunId,
  nextRunId,
  isCurrent,
  effectivePeerRating,
  refresh,
  bindPreview,
  buildWdl,
  buildCircles,
  buildContinuationPlaceholder,
} = {}) {
  const state = {
    source: 'masters',
    lichessSpeed: 'all',
    // Time range: { value: a preset value, from, to } (from/to only for custom).
    range: { value: 'all', from: null, to: null },
    view: null,
    // Stockfish scores of explorer moves, by quality, line count and FEN.
    scores: new Map(),
    // Moves already searched alone, by engineScores map, so each is tried once per position.
    refineTried: new WeakMap(),
    refining: null,
    sourceGroup: null,
    dropdowns: new Map(),
  };

  // Example games after a move, from the database the view uses. `query` is the
  // view's own query, so the list matches the numbers it was opened from.
  function loadGameList({ fen, query }) {
    const token = getSettings().token;
    if (query.source === 'masters') {
      return fetchMastersGames({ fen, years: query.years, token }).then((games) => games.top);
    }
    const speed = query.speed === 'all' ? ALL_SPEEDS : query.speed;
    return fetchPeerGames({ fen, rating: query.rating, speed, years: query.years, token }).then((games) => games.recent);
  }

  const gameList = createGameList({ loadGames: loadGameList });

  // What the view asks the database for: source, tempo, rating group and time range.
  function currentQuery() {
    return {
      source: state.source,
      speed: state.lichessSpeed,
      rating: effectivePeerRating(),
      range: { ...state.range },
      years: explorerYears(state.range),
    };
  }

  // Games count under a move's play rate. For a move it opens the example games after
  // that move; the "other moves" row has no single move, so its count stays text.
  function gamesCount(entry, view, text) {
    const afterFen = entry.uci ? applyUci(view.fen, entry.uci) : null;
    if (!afterFen) return el('span', 'eval-games-count', text);
    const count = el('button', 'eval-games-count eval-games-link', text);
    count.type = 'button';
    count.title = 'Show games after this move';
    count.setAttribute('aria-haspopup', 'dialog');
    count.addEventListener('click', () => {
      gameList.show(count, {
        key: `${afterFen}|${JSON.stringify(view.query)}`,
        heading: view.query.source === 'masters' ? 'Top games' : 'Recent games',
        fen: afterFen,
        query: view.query,
        source: view.query.source,
      });
    });
    return count;
  }

  async function run() {
    const runId = nextRunId();
    gameList.close();
    if (!getFen()) {
      state.view = { state: 'done', fen: null, moves: [], total: 0, source: state.source, errors: [] };
      refresh();
      return;
    }
    const token = getSettings().token;
    if (!token) {
      state.view = { state: 'error', fen: getFen(), message: 'A Lichess token is required for the opening explorer.', errors: ['A Lichess token is required for the opening explorer.'] };
      refresh();
      return;
    }
    state.view = { state: 'loading', fen: getFen(), moves: [], total: 0, source: state.source, errors: [] };
    refresh();
    try {
      const query = currentQuery();
      const db = query.source === 'masters'
        ? await fetchMastersDatabase({ fen: getFen(), years: query.years, token })
        : await fetchPeerDatabase({ fen: getFen(), rating: query.rating, speed: query.speed === 'all' ? ALL_SPEEDS : query.speed, years: query.years, token });
      if (!isCurrent(runId)) return;
      const moves = rankExplorerMoves(db.moves);
      if (!isCurrent(runId)) return;
      const { shown, others } = splitExplorerMoves(moves);
      const ucis = shown.map((entry) => entry.uci);
      const scoreKey = `${getSettings().quality}|${ucis.join(' ')}|${getFen()}`;
      const cachedScores = state.scores.get(scoreKey) ?? null;
      state.view = { state: 'done', fen: getFen(), moves: shown, others, total: db.total, source: state.source, query, engineScores: cachedScores, errors: [] };
      if (!getSettings().explorerScores) getEngine()?.cancel();
      else if (!cachedScores) scoreExplorer(runId, scoreKey, ucis);
    } catch (error) {
      if (!isCurrent(runId)) return;
      const message = userFacingError(MSG_EXPLORER_FAILED, error);
      state.view = { state: 'error', fen: getFen(), moves: [], total: 0, source: state.source, message, errors: [message] };
    }
    refresh();
    autoRefine();
  }

  function triedFor(scores) {
    if (!state.refineTried.has(scores)) state.refineTried.set(scores, new Set());
    return state.refineTried.get(scores);
  }

  // Searches alone, one at a time, the first shown move that has no exact score.
  // Each move is tried once per position, so a search that finds no exact score
  // is not repeated.
  function autoRefine() {
    const view = state.view;
    if (!getSettings().explorerScores || !view || view.state !== 'done' || !view.engineScores || state.refining) return;
    const tried = triedFor(view.engineScores);
    const next = view.moves.find((entry) => !tried.has(entry.uci) && !view.engineScores.has(entry.uci));
    if (next) refineMove(next.uci);
  }

  // Scores the explorer's moves with Stockfish in the background. The engine
  // budget comes from the quality setting. Finished scores are cached per position.
  async function scoreExplorer(runId, scoreKey, ucis) {
    const fen = getFen();
    try {
      const engine = ensureEngine();
      await engine.ready;
      const result = await engine.analyze({
        fen,
        multiPV: ucis.length,
        nodes: QUALITY_LEVELS[getSettings().quality].nodes * ucis.length,
        searchMoves: ucis,
      });
      if (!isCurrent(runId) || getMode() !== 'explorer' || !state.view) return;
      if (result.error || result.cancelled) throw new Error(result.error?.message ?? 'cancelled');
      const scores = new Map();
      for (const line of result.lines) {
        // Only exact scores are kept; a bound is not shown and not searched further.
        if (line.pv[0] && !line.bound) scores.set(line.pv[0], { score: line.score });
      }
      state.scores.delete(scoreKey);
      state.scores.set(scoreKey, scores);
      while (state.scores.size > SCORE_CACHE_SIZE) {
        state.scores.delete(state.scores.keys().next().value);
      }
      state.view = { ...state.view, engineScores: scores };
      refresh();
      autoRefine();
    } catch {
      if (!isCurrent(runId) || !state.view) return;
      state.view = { ...state.view, engineScores: new Map() };
      refresh();
    }
  }

  // Searches one move alone to get an exact score. The result is written into the
  // cached score map of the current position, so it stays after re-rendering.
  async function refineMove(uci) {
    const view = state.view;
    if (!view || view.state !== 'done' || !view.engineScores || state.refining) return;
    const runId = getRunId();
    const fen = getFen();
    const scores = view.engineScores;
    state.refining = uci;
    triedFor(scores).add(uci);
    refresh();
    let exact = null;
    try {
      const engine = ensureEngine();
      await engine.ready;
      const result = await engine.analyze({
        fen,
        multiPV: 1,
        nodes: QUALITY_LEVELS[getSettings().quality].nodes * EXACT_REFINE_FACTOR,
        searchMoves: [uci],
        onUpdate: (lines) => {
          for (const line of lines) {
            if (line.pv[0] === uci && !line.bound) exact = line.score;
          }
        },
      });
      const last = result.lines[0];
      if (last && last.pv[0] === uci && !last.bound) exact = last.score;
    } catch {
      exact = null;
    }
    state.refining = null;
    if (!isCurrent(runId) || fen !== getFen()) return;
    if (exact) scores.set(uci, { score: exact });
    refresh();
    autoRefine();
  }

  // Button and listbox dropdown shared by the Database view's tempo and time-range
  // controls. onPick(value) returns false to keep the current choice. onButtonClick()
  // returns true when it handled the click itself instead of opening the list.
  function buildDropdown({ key, className, ariaLabel, options, selected, label, onPick, onButtonClick = null, onOutsideClick = null }) {
    const wrap = el('div', `${className} eval-dropdown`);
    const button = el('button', 'eval-dd-btn');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    const buttonLabel = el('span', '', label);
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
    button.append(buttonLabel, arrow);

    const list = el('ul', 'eval-dd-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', ariaLabel);
    list.hidden = true;
    // Clicks inside wrap (including the range picker popover) are not outside clicks.
    const dropdown = createDropdown({ button, menu: list, container: wrap, onOutsideClick, onButtonClick });
    const items = options.map((option) => {
      const item = el('li', 'eval-dd-item', option.label);
      item.setAttribute('role', 'option');
      item.dataset.value = option.value;
      if (option.value === selected) item.classList.add('selected');
      item.addEventListener('click', (event) => {
        event.stopPropagation();
        dropdown.close();
        if (onPick(option.value) === false) return;
        buttonLabel.textContent = option.label;
        items.forEach((entry) => entry.classList.toggle('selected', entry.dataset.value === option.value));
      });
      return item;
    });
    list.append(...items);

    // One dropdown per key; the previous render's document listener is removed.
    state.dropdowns ??= new Map();
    state.dropdowns.get(key)?.destroy();
    state.dropdowns.set(key, dropdown);

    wrap.append(button, list);
    return { wrap, button, buttonLabel };
  }

  function render() {
    body.replaceChildren();
    // source switch
    const srcContainer = el('div', 'eval-seg');
    state.sourceGroup = segmentedGroup(
      srcContainer,
      [
        { value: 'masters', label: 'Masters' },
        { value: 'lichess', label: 'Lichess' },
      ],
      (value) => setSource(value),
    );
    state.sourceGroup.setValue(state.source);
    const srcWrap = el('div', 'eval-explorer-source');
    const mastersView = state.source === 'masters';
    const tempoOptions = explorerTempoOptions();
    const speedLabel = explorerSpeedLabel;
    const tempo = buildDropdown({
      key: 'tempo',
      className: 'eval-explorer-tempo',
      ariaLabel: 'Lichess game tempo',
      options: tempoOptions,
      selected: state.lichessSpeed,
      label: speedLabel(state.lichessSpeed),
      onPick: (value) => setLichessSpeed(value),
    });
    tempo.wrap.classList.toggle('is-disabled', mastersView);
    tempo.button.disabled = mastersView;
    tempo.buttonLabel.textContent = mastersView ? '(Classical only)' : speedLabel(state.lichessSpeed);

    // Time range: the Custom picker is a popover of two year selects inside the dropdown.
    const nowYear = new Date().getFullYear();
    const yearSelect = (label) => {
      const select = el('select', 'eval-range-select');
      select.setAttribute('aria-label', label);
      for (let year = EXPLORER_FIRST_YEAR; year <= nowYear; year++) {
        const option = el('option', '', String(year));
        option.value = String(year);
        select.append(option);
      }
      return select;
    };
    const fromSelect = yearSelect('From year');
    const toSelect = yearSelect('To year');
    const rangePop = el('div', 'eval-range-pop');
    rangePop.hidden = true;
    rangePop.setAttribute('role', 'dialog');
    rangePop.setAttribute('aria-label', 'Custom year range');
    const closeRangePicker = () => { rangePop.hidden = true; };
    const openRangePicker = () => {
      const current = state.range.value === 'custom'
        ? state.range
        : { from: nowYear - 10, to: nowYear };
      fromSelect.value = String(current.from);
      toSelect.value = String(current.to);
      rangePop.hidden = false;
    };
    fromSelect.addEventListener('change', () => {
      if (Number(fromSelect.value) > Number(toSelect.value)) toSelect.value = fromSelect.value;
    });
    toSelect.addEventListener('change', () => {
      if (Number(toSelect.value) < Number(fromSelect.value)) fromSelect.value = toSelect.value;
    });
    const applyBtn = el('button', 'eval-range-apply', 'Apply');
    applyBtn.type = 'button';
    applyBtn.addEventListener('click', () => {
      setRange({ value: 'custom', from: Number(fromSelect.value), to: Number(toSelect.value) });
    });
    const cancelBtn = el('button', 'eval-range-cancel', 'Cancel');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeRangePicker);
    const rangeRow = el('div', 'eval-range-row');
    rangeRow.append(fromSelect, el('span', 'eval-range-sep', '–'), toSelect);
    const rangeActions = el('div', 'eval-range-actions');
    rangeActions.append(cancelBtn, applyBtn);
    rangePop.append(rangeRow, rangeActions);
    const range = buildDropdown({
      key: 'range',
      className: 'eval-explorer-range',
      ariaLabel: 'Games from years',
      options: EXPLORER_RANGE_PRESETS,
      selected: state.range.value,
      label: explorerRangeLabel(state.range),
      onPick: (value) => {
        if (value === 'custom') {
          openRangePicker();
          return false;
        }
        setRange({ value });
      },
      // With Custom active, the label itself opens the year picker.
      onButtonClick: () => {
        if (state.range.value !== 'custom') return false;
        openRangePicker();
        return true;
      },
      onOutsideClick: closeRangePicker,
    });
    range.wrap.append(rangePop);

    srcWrap.append(srcContainer, tempo.wrap, range.wrap);
    body.append(srcWrap);

    const view = state.view;
    if (!view || view.state === 'loading') {
      const showScores = getSettings().explorerScores;
      // Reserve the header and the full set of move slots up front, so the
      // layout does not shift when the database response arrives.
      const header = el('div', 'eval-columns');
      header.setAttribute('aria-hidden', 'true');
      const label = (text) => el('span', 'eval-col-label', text);
      const spans = [el('span', 'eval-col eval-col-move')];
      if (showScores) spans.push(el('span', 'eval-col eval-col-score'));
      spans.push(el('span', 'eval-col eval-col-wdl'), el('span', 'eval-col eval-col-circles'));
      header.append(...spans);
      if (showScores) header.querySelector('.eval-col-score').append(label('Engine score'));
      header.querySelector('.eval-col-wdl').append(label('Results'));
      header.querySelector('.eval-col-circles').append(label('Play rate'));
      body.append(header);

      for (let i = 0; i < EXPLORER_MOVES; i += 1) {
        const row = el('div', 'eval-line eval-line-pending');
        row.setAttribute('aria-hidden', 'true');
        const primary = el('div', 'eval-primary');
        primary.append(el('span', 'eval-skeleton eval-skeleton-move'));
        if (showScores) {
          const scoreWrap = el('span', 'eval-score-wrap');
          scoreWrap.append(el('span', 'eval-skeleton eval-skeleton-score'), el('span', 'eval-source-slot'));
          primary.append(scoreWrap);
        }
        primary.append(placeholderWdl());
        const circlesPair = el('div', 'eval-circles-pair');
        const circlesWrap = el('div', 'eval-circles-wrap');
        circlesWrap.append(el('span', 'eval-skeleton eval-skeleton-circles'), el('span', 'eval-source-slot'));
        circlesPair.append(circlesWrap, el('span', 'eval-games-count', '\u00A0'));
        primary.append(circlesPair);
        row.append(primary, buildContinuationPlaceholder());
        body.append(row);
      }
      return;
    }
    if (view.state === 'error') {
      body.append(el('p', 'eval-empty eval-error', view.message));
      return;
    }
    if (!view.moves.length) {
      body.append(el('p', 'eval-empty', 'Position not found'));
      return;
    }
    // header
    const header = el('div', 'eval-columns');
    header.setAttribute('aria-hidden', 'true');
    const label = (text) => el('span', 'eval-col-label', text);
    const showScores = getSettings().explorerScores;
    const spans = [el('span', 'eval-col eval-col-move')];
    if (showScores) spans.push(el('span', 'eval-col eval-col-score'));
    spans.push(el('span', 'eval-col eval-col-wdl'), el('span', 'eval-col eval-col-circles'));
    header.append(...spans);
    if (showScores) header.querySelector('.eval-col-score').append(label('Engine score'));
    header.querySelector('.eval-col-wdl').append(label('Results'));
    header.querySelector('.eval-col-circles').append(label('Play rate'));
    body.append(header);

    const total = view.total || view.moves.reduce((s, m) => s + m.games, 0);
    const topShare = Math.max(0, ...view.moves.map((m) => m.games / (total || 1)));
    const scores = view.engineScores ?? new Map();
    const bestScore = [...scores.values()].reduce((best, entry) => {
      return (!best || (scoreToCp(entry.score) ?? -Infinity) > (scoreToCp(best) ?? -Infinity)) ? entry.score : best;
    }, null);
    const rows = view.others ? [...view.moves, view.others] : view.moves;
    rows.forEach((entry) => {
      const row = el('div', 'eval-line');
      const sc = entry.uci ? scores.get(entry.uci) : null;
      if (sc && bestScore) {
        const band = lossBand(lossForLine(bestScore, sc.score));
        row.style.setProperty('--eval-tint', `var(--glyph-tint-${band.tint})`);
      }
      const uci = entry.uci;
      const san = uciToSan(getFen(), uci);
      const moveEl = el('span', 'eval-move');
      const text = el('span', 'eval-move-text', uci ? (san ?? '—') : 'other');
      moveEl.append(text);
      const afterFirst = uci ? applyUci(getFen(), uci) : null;
      if (afterFirst) {
        bindPreview(text, afterFirst);
        text.classList.add('eval-move-clickable');
        text.dataset.pick = uci;
      }
      // Chances and play rate use the same cells as the Engine Lines view.
      const dbName = view.source === 'masters' ? 'Masters' : 'Lichess';
      const chancesEntry = { wdl: databaseWdl(entry.counts, sideToMoveOfFen(getFen())), source: view.source, games: entry.games };
      const wdlWrap = buildWdl(getFen(), { moves: [chancesEntry] }, chancesEntry, dbName);
      const prob = entry.games / (total || 1);
      const circlesWrap = buildCircles({ topProbability: topShare }, { probability: prob, games: entry.games }, true, dbName);
      const circlesPair = el('div', 'eval-circles-pair');
      const games = entry.games;
      const gamesText = formatGameCount(games);
      circlesPair.append(circlesWrap, gamesCount(entry, view, gamesText));

      const scoreWrap = el('span', 'eval-score-wrap');
      const scoreEntry = view.engineScores?.get(uci);
      const scoreVal = scoreEntry?.score;
      if (!uci) {
        // The "Other moves" row has no score.
      } else if (scoreVal) {
        scoreWrap.append(el('span', 'eval-score', formatScore(scoreVal, sideToMoveOfFen(getFen()))));
      } else if (view.engineScores === null || (state.refining === uci) || !state.refineTried.get(view.engineScores)?.has(uci)) {
        // Waiting for the score: the batch search or the automatic single-move search.
        scoreWrap.append(el('span', 'eval-skeleton eval-skeleton-score'), el('span', 'eval-source-slot'));
      } else {
        // The single-move search found no exact score.
        scoreWrap.append(el('span', 'eval-empty-inline', '—'));
      }
      const primary = el('div', 'eval-primary');
      primary.append(moveEl);
      if (showScores) primary.append(scoreWrap);
      primary.append(wdlWrap, circlesPair);
      row.append(primary);
      row.append(buildContinuationPlaceholder());
      body.append(row);
    });
  }


  function setSource(value) {
    state.source = value;
    run();
  }

  function setLichessSpeed(value, { run: shouldRun = true } = {}) {
    const next = normalizeLichessSpeed(value);
    if (next === state.lichessSpeed) return;
    state.lichessSpeed = next;
    if (shouldRun && getMode() === 'explorer' && state.source === 'lichess') run();
  }

  function setRange({ value, from = null, to = null }) {
    const current = state.range;
    if (value === current.value && from === current.from && to === current.to) return;
    state.range = { value, from, to };
    if (getMode() === 'explorer') run();
  }

  return {
    run,
    render,
    setSource,
    setLichessSpeed,
    setRange,
    getLichessSpeed: () => state.lichessSpeed,
    // Re-selects the source segment to match the state (used by the settings sync).
    syncControls() {
      state.sourceGroup?.setValue(state.source);
    },
    // Drops the current view (e.g. when analysis is turned off).
    clear() {
      gameList.close();
      state.view = null;
    },
  };
}
