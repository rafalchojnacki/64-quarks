import { pawnStructureName } from './pawn-structure.js';
import { loadMaia, predictPositionWdl } from './maia.js';
import { fetchMastersDatabase, fetchPeerDatabase, ALL_SPEEDS } from './lichess.js';
import { el } from '../ui.js';
import { estimatedLabel, hideTip, PEER_CHANCES_ESTIMATE_TIP } from './tooltip.js';
import { formatBoundedScore, formatGameCount } from './format.js';
import { materialSummary, START_FEN, sideToMoveOfFen } from '../rules.js';
import { QUALITY_LEVELS } from './settings.js';
import {
  MSG_CHANCES_FAILED,
  MSG_DOWNLOAD_FAILED,
  MSG_ENGINE_FAILED,
  MSG_PEER_STATS_FAILED,
  placeholderWdl,
  scoreSourceSlot,
  userFacingError,
} from './shared.js';

// Placement, side to move, castling and en passant fields of the starting position.
const INITIAL_POSITION = START_FEN.split(' ').slice(0, 4).join(' ');
// Finished summaries kept in memory. Same limit as the panel's position cache.
const SUMMARY_CACHE_SIZE = 10;

// Opening name with its ECO code, e.g. "Sicilian Defense (B20)". Empty when unknown.
export function openingLabel(opening) {
  if (!opening?.name) return '';
  return `${opening.name}${opening.eco ? ` (${opening.eco})` : ''}`;
}

// Game count and average rating of a Lichess peer database response, or null
// when the position has no peer games.
export function peerStatsFromDatabase(peerDb) {
  const total = peerDb.total || [...peerDb.moves.values()].reduce((sum, counts) => sum + counts.white + counts.draws + counts.black, 0);
  if (!(total > 0)) return null;
  let games = 0;
  let ratingSum = 0;
  for (const counts of peerDb.moves.values()) {
    const gameCount = counts.white + counts.draws + counts.black;
    games += gameCount;
    if (typeof counts.averageRating === 'number') ratingSum += counts.averageRating * gameCount;
  }
  return {
    games: total,
    averageRating: games > 0 ? ratingSum / games : null,
  };
}

// Summary line about the peer games, e.g. "1 peer game, average rating 1620". Empty when there are none.
export function peerStatsLine(peerStats) {
  if (!peerStats?.games) return '';
  const games = peerStats.games;
  const gamesText = formatGameCount(games, { suffix: '' });
  const ratingText = peerStats.averageRating
    ? `, average rating ${Math.round(peerStats.averageRating)}`
    : '';
  return `${gamesText} peer ${games === 1 ? 'game' : 'games'}${ratingText}`;
}

// The Evaluation Summary mode: one card with the position's score, peer or Maia
// chances, opening name, pawn structure and peer statistics.
//
// elements: { body } the element the summary renders into.
// Dependencies are read at call time, so they always reflect the panel's current state:
//   getFen() / getAncestors()        current FEN and the FENs of earlier positions (or null)
//   getEnabled()                     whether analysis is on
//   getSettings()                    current settings (chancesView, quality, token)
//   getExplorerLichessSpeed()        Database view speed ('all' or a Lichess speed)
//   getEngine() / ensureEngine()     the shared Stockfish instance (ensureEngine creates it)
//   getView() / setView(view)        the panel's current view object
//   nextRunId() / isCurrent(runId)   run-id cancellation shared with the other modes
//   getHiddenErrors()                error messages the user dismissed
//   effectivePeerRating() / maiaRating()  rating used for peer and Maia lookups
//   refresh()                        full panel re-render (renders the summary via render())
//   progressSlot(view) / errorLine(message) / buildWdl(fen, column, entry, dbName)  panel DOM helpers
export function createEvaluationSummary({
  elements: { body } = {},
  getFen,
  getAncestors,
  getEnabled,
  getSettings,
  getExplorerLichessSpeed,
  getEngine,
  ensureEngine,
  getView,
  setView,
  nextRunId,
  isCurrent,
  getHiddenErrors,
  effectivePeerRating,
  maiaRating,
  refresh,
  progressSlot,
  errorLine,
  buildWdl,
} = {}) {
  const summaryCache = new Map();
  const openingCache = new Map();

  async function run() {
    const runId = nextRunId();
    const fen = getFen();
    if (!getEnabled() || !fen) {
      setView({
        state: 'done',
        fen,
        score: null,
        peerChances: null,
        opening: null,
        pawnStructure: null,
        material: materialSummary(fen || ''),
        errors: [],
      });
      refresh();
      return;
    }

    const key = `summary|${getSettings().chancesView}|${fen}`;
    const cached = summaryCache.get(key);
    if (cached) {
      getEngine()?.cancel();
      summaryCache.delete(key);
      summaryCache.set(key, cached);
      setView({ ...cached, fen });
      refresh();
      return;
    }

    setView({
      state: 'loading',
      fen,
      score: null,
      peerChances: null,
      opening: null,
      pawnStructure: null,
      material: materialSummary(fen),
      progress: 0,
      errors: [],
    });
    refresh();

    const engine = ensureEngine();
    const errors = [];
    let score = null;
    let scoreBound = null;
    let engineWdl = null;

    try {
      await engine.ready;
    } catch (error) {
      if (!isCurrent(runId)) return;
      const message = userFacingError(MSG_ENGINE_FAILED, error);
      setView({ state: 'error', fen, message, errors: [message] });
      refresh();
      return;
    }

    setView({
      ...getView(),
      state: 'searching',
      progress: 0,
    });
    refresh();

    try {
      const result = await engine.analyze({
        fen,
        multiPV: 1,
        nodes: QUALITY_LEVELS[getSettings().quality].nodes,
        onProgress: (progress) => {
          if (!isCurrent(runId)) return;
          setView({ ...getView(), progress });
          refresh();
        },
      });
      if (!isCurrent(runId)) return;
      if (result.error) throw new Error(result.error.message);
      if (!result.cancelled && result.lines?.length) {
        score = result.lines[0].score;
        scoreBound = result.lines[0].bound ?? null;
        engineWdl = result.lines[0].wdl ?? null;
      }
    } catch (error) {
      if (!isCurrent(runId)) return;
      errors.push(userFacingError(MSG_ENGINE_FAILED, error));
    }

    let peerChances = null;
    let peerStats = null;
    const settings = getSettings();
    if (settings.chancesView === 'engine') {
      if (engineWdl) peerChances = { source: 'engine', wdl: engineWdl };
    } else if (settings.chancesView === 'peers') {
      const token = settings.token;
      if (token) {
        try {
          const peerDb = await fetchPeerDatabase({
            fen,
            rating: effectivePeerRating(),
            speed: getExplorerLichessSpeed() === 'all' ? ALL_SPEEDS : getExplorerLichessSpeed(),
            token,
          });
          if (!isCurrent(runId)) return;
          peerStats = peerStatsFromDatabase(peerDb);
        } catch (error) {
          if (!isCurrent(runId)) return;
          errors.push(userFacingError(MSG_PEER_STATS_FAILED, error));
        }
      }
      try {
        await loadMaia();
      } catch (error) {
        if (!isCurrent(runId)) return;
        errors.push(userFacingError(MSG_DOWNLOAD_FAILED, error));
      }
      if (!errors.includes(MSG_DOWNLOAD_FAILED)) {
        try {
          const wdl = await predictPositionWdl({ fen, rating: maiaRating() });
          if (wdl) peerChances = { source: 'maia', wdl };
        } catch (error) {
          if (!isCurrent(runId)) return;
          errors.push(userFacingError(MSG_CHANCES_FAILED, error));
        }
      }
    }

    let opening = openingCache.get(fen);
    if (opening === undefined) {
      opening = await resolveOpeningName(fen, getAncestors(), runId);
      if (!isCurrent(runId)) return;
      openingCache.set(fen, opening);
    }

    const pawnStructure = await pawnStructureName(fen);
    if (!isCurrent(runId)) return;
    const view = {
      state: 'done',
      fen,
      score,
      scoreBound,
      peerChances,
      peerStats,
      opening,
      pawnStructure,
      progress: 1,
      material: materialSummary(fen),
      errors: [...errors],
    };
    setView(view);
    if (!errors.length) {
      summaryCache.delete(key);
      summaryCache.set(key, view);
      while (summaryCache.size > SUMMARY_CACHE_SIZE) {
        summaryCache.delete(summaryCache.keys().next().value);
      }
    }
    refresh();
  }

  async function resolveOpeningName(fen, ancestors, runId) {
    const candidates = ancestors ? [...ancestors].reverse() : [fen];
    const limit = Math.min(candidates.length, 40);
    for (let i = 0; i < limit; i += 1) {
      if (!isCurrent(runId)) return null;
      const candidate = candidates[i];
      try {
        const db = await fetchMastersDatabase({ fen: candidate, token: getSettings().token || '' });
        if (!isCurrent(runId)) return null;
        if (db?.opening?.name) return db.opening;
      } catch {
        // Keep trying older positions; a failed lookup should not stop the search.
      }
    }
    return null;
  }

  function render() {
    body.replaceChildren();
    hideTip();
    const view = getView();
    if (!view || !view.fen) {
      body.append(el('p', 'eval-empty', 'No position.'));
      return;
    }
    const hiddenErrors = getHiddenErrors();
    if (view.state === 'error') {
      const message = view.message ?? view.errors?.[0];
      if (message && !hiddenErrors.has(message)) body.append(errorLine(message));
      return;
    }
    const loading = view.state === 'loading' || view.state === 'searching' || view.state === 'scoring';
    const chancesView = getSettings().chancesView;
    const card = el('div', 'eval-summary');
    card.append(progressSlot(view));

    const header = el('div', 'eval-columns');
    header.setAttribute('aria-hidden', 'true');
    const scoreCol = el('span', 'eval-col eval-col-score');
    const scoreWrap = el('span', 'eval-score-wrap');
    scoreWrap.append(el('span', 'eval-col-label', 'Engine score'));
    scoreWrap.append(el('span', 'eval-source-slot'));
    scoreCol.append(scoreWrap);
    header.append(el('span', 'eval-col eval-col-move'), scoreCol);
    if (chancesView !== 'off') {
      const wdlCol = el('span', 'eval-col eval-col-wdl');
      wdlCol.append(estimatedLabel('Peer chances', PEER_CHANCES_ESTIMATE_TIP));
      header.append(wdlCol);
    }
    card.append(header);

    const row = el('div', 'eval-line');
    const primary = el('div', 'eval-primary');
    primary.append(el('span', 'eval-move', 'Position'));
    const scoreWrapCell = el('span', 'eval-score-wrap');
    if (loading) {
      scoreWrapCell.append(el('span', 'eval-skeleton eval-skeleton-score'), el('span', 'eval-source-slot'));
    } else if (view.score) {
      scoreWrapCell.append(el('span', 'eval-score', formatBoundedScore(view.score, sideToMoveOfFen(view.fen), view.scoreBound)));
      scoreWrapCell.append(scoreSourceSlot());
    } else {
      scoreWrapCell.append(el('span', 'eval-empty-inline', '—'));
    }
    primary.append(scoreWrapCell);

    if (chancesView !== 'off') {
      if (loading) {
        primary.append(placeholderWdl());
      } else if (view.peerChances?.wdl) {
        const entry = { wdl: view.peerChances.wdl, source: view.peerChances.source, games: view.peerChances.games ?? null };
        const column = { moves: [entry] };
        const dbName = view.peerChances.source === 'masters' ? 'Masters' : 'Lichess';
        primary.append(buildWdl(view.fen, column, entry, dbName));
      } else {
        const emptyWrap = el('div', 'eval-wdl-wrap');
        emptyWrap.append(el('div', 'eval-empty-inline', '—'));
        primary.append(emptyWrap);
      }
    }
    row.append(primary);
    card.append(row);

    // Keep placeholders only in the table (the score/peer-chances row above);
    // the opening name and peer stats appear once the data is available.
    // The starting position shows no summary lines.
    // The three line slots are always rendered, so the card keeps its height
    // while data arrives and the move list below does not move.
    const isInitial = view.fen.split(' ').slice(0, 4).join(' ') === INITIAL_POSITION;
    const showLines = !loading && !isInitial;
    const openingText = showLines ? openingLabel(view.opening) : '';
    const pawnText = showLines && view.pawnStructure ? view.pawnStructure : '';
    const peerText = showLines ? peerStatsLine(view.peerStats) : '';

    // Empty lines are skipped so no gap appears between filled ones; the
    // block's min-height keeps the reserved height at the bottom instead.
    const lines = el('div', 'eval-summary-lines');
    for (const text of [openingText, pawnText, peerText]) {
      if (!text) continue;
      const line = el('p', 'eval-summary-line', text);
      // Long lines are cut to one row, so the full text is shown on hover.
      line.title = text;
      lines.append(line);
    }
    card.append(lines);

    for (const message of view.errors ?? []) {
      if (message && !hiddenErrors.has(message)) card.append(errorLine(message));
    }
    body.append(card);
  }

  return {
    run,
    render,
    // Forgets the finished summaries (not the opening names), e.g. when the settings change.
    clear() {
      summaryCache.clear();
    },
  };
}
