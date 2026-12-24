import { StockfishEngine } from './stockfish.js';
import { loadMaia, MAIA_MODEL_URL, scoreMoves } from './maia.js';
import { DSC_MASTERS_QUERY, DSC_MODEL_URL, loadDsc, predictDsc } from './dsc.js';
import { el } from '../ui.js';
import { estimatedLabel, PEER_CHANCES_ESTIMATE_TIP, PLAY_RATE_ESTIMATE_TIP } from './tooltip.js';
import { formatScore, lossBand, lossForLine } from './format.js';
import { applyUci, sideToMoveOfFen, uciLineParts, uciToSan } from '../rules.js';
import { QUALITY_LEVELS } from './settings.js';
import {
  MSG_CHANCES_FAILED,
  MSG_DOWNLOAD_FAILED,
  MSG_ENGINE_FAILED,
  MSG_MOVE_PROBABILITY_FAILED,
  databaseWdl,
  gamesOf,
  placeholderCircles,
  placeholderWdl,
  scoreSourceSlot,
  userFacingError,
} from './shared.js';

const MIB = 1024 * 1024;
// Plies shown in the continuation line, after the best move.
const CONTINUATION_PLIES = 6;
// Finished evaluations kept in memory, so revisiting a position is instant.
const CACHE_SIZE = 10;

// Pure helpers. They take plain values and return plain values, so they can be
// tested without a DOM or an engine.

// Text of one continuation ply: "12. Nf3" for White, "Nf6" for Black.
export function continuationLabel(part) {
  return part.color === 'w' ? `${part.moveNumber}. ${part.san}` : part.san;
}

// UCI moves to play when continuation ply `index` is clicked. pv[0] is the best
// move, so continuation ply i is pv[i + 1].
export function continuationPick(pv, index) {
  return pv.slice(0, index + 2).join(' ');
}

// Which column of the scored values feeds the Chances column, and the database
// name shown in its tooltip.
export function chancesColumnFor(chancesView) {
  if (chancesView === 'masters') return { field: 'mastersWdl', dbName: 'Masters' };
  if (chancesView === 'engine') return { field: 'engine', dbName: 'Engine' };
  return { field: 'peer', dbName: 'Lichess' };
}

// Number of rows to draw. Once a finished search has fewer lines than configured,
// only those rows are drawn; otherwise the configured count keeps the height stable.
export function engineRowCount(state, lineCount, configured) {
  return state === 'done' && lineCount > 0 && lineCount < configured ? lineCount : configured;
}

// Lines to draw as board arrows. Lines are withheld while they belong to a
// previous position (see staleLines in run()).
export function linesToDraw({ enabled, mode, showEngineArrows, view, fen }) {
  const fresh =
    enabled &&
    mode === 'engineLines' &&
    showEngineArrows &&
    view &&
    view.fen === fen &&
    !view.staleLines &&
    (view.state === 'searching' || view.state === 'scoring' || view.state === 'done');
  return fresh ? view.lines : [];
}

// Move-quality band of a line against the best line (see lossBand in format.js).
export function lineBand(best, line) {
  return lossBand(lossForLine(best.score, line.score));
}

// Values for the two columns, one entry per line. The source is chosen per line:
// a line uses the database when the database has its move, otherwise Maia3's
// value for that line. Each entry carries its own source ('lichess', 'masters'
// or 'maia'), which decides the D/E badge. Null when no value exists at all.
function columnValues({ fen, lines, peer, masters, maia, dsc }) {
  const mover = sideToMoveOfFen(fen);
  const hasPeer = (uci) => gamesOf(peer?.moves.get(uci)) > 0;
  const hasMasters = (uci) => gamesOf(masters?.moves.get(uci)) > 0;

  const peerMoves = lines.map((line, index) => {
    const uci = line.pv[0];
    if (peer && hasPeer(uci)) {
      const counts = peer.moves.get(uci);
      return { source: 'lichess', wdl: databaseWdl(counts, mover), games: gamesOf(counts) };
    }
    const estimate = maia?.moves[index];
    return estimate?.wdl ? { source: 'maia', wdl: estimate.wdl } : null;
  });

  const mastersWdlMoves = lines.map((line, index) => {
    const uci = line.pv[0];
    if (masters && hasMasters(uci)) {
      const counts = masters.moves.get(uci);
      return { source: 'masters', wdl: databaseWdl(counts, mover), games: gamesOf(counts) };
    }
    const estimate = maia?.moves[index];
    return estimate?.wdl ? { source: 'maia', wdl: estimate.wdl } : null;
  });

  const engineMoves = lines.map((line) => {
    return line.wdl ? { source: 'engine', wdl: line.wdl } : null;
  });

  const peerShare = (uci) => gamesOf(peer.moves.get(uci)) / peer.total;
  const peerProbMoves = lines.map((line, index) => {
    const uci = line.pv[0];
    if (peer && hasPeer(uci)) {
      return { source: 'lichess', probability: peerShare(uci), games: gamesOf(peer.moves.get(uci)) };
    }
    const estimate = maia?.moves[index];
    return estimate?.peerProbability !== null && estimate?.peerProbability !== undefined
      ? { source: 'maia', probability: estimate.peerProbability }
      : null;
  });

  const mastersShare = (uci) => gamesOf(masters.moves.get(uci)) / masters.total;
  const mastersMoves = lines.map((line, index) => {
    const uci = line.pv[0];
    if (masters && hasMasters(uci)) {
      return { source: 'masters', probability: mastersShare(uci), games: gamesOf(masters.moves.get(uci)) };
    }
    const dscProbability = dsc?.moves instanceof Map ? dsc.moves.get(uci) : dsc?.moves?.[uci];
    if (dscProbability !== null && dscProbability !== undefined) {
      return { source: 'dsc', probability: dscProbability };
    }
    return null;
  });

  // Circles are scaled against the most probable move. Database shares and Maia
  // probabilities are both shares of the position, so the top is the larger of
  // the two lists (only lists that exist are considered).
  const peerProbTops = [
    peer ? Math.max(0, ...[...peer.moves.keys()].map(peerShare)) : null,
    maia?.peerTopProbability ?? null,
  ].filter((value) => value !== null);
  const peerProbTop = peerProbTops.length ? Math.max(...peerProbTops) : null;

  const mastersTops = [
    masters ? Math.max(0, ...[...masters.moves.keys()].map(mastersShare)) : null,
    maia?.topProbability ?? null,
    dsc?.topProbability ?? null,
  ].filter((value) => value !== null);
  const mastersTop = mastersTops.length ? Math.max(...mastersTops) : null;

  return {
    peer: { moves: peerMoves },
    mastersWdl: { moves: mastersWdlMoves },
    engine: { moves: engineMoves },
    peers: { moves: peerProbMoves, topProbability: peerProbTop },
    masters: { moves: mastersMoves, topProbability: mastersTop },
  };
}

function maiaProgressElement(status) {
  const wrap = el('div', 'eval-progress');
  wrap.setAttribute('role', 'progressbar');
  wrap.setAttribute('aria-label', 'Loading Maia3 model');
  const label = el('p', 'eval-empty eval-progress-label');
  const track = el('div', 'eval-progress-track');
  track.append(el('div', 'eval-progress-fill'));
  wrap.append(label, track);
  updateMaiaProgress(wrap, status);
  return wrap;
}

function updateMaiaProgress(wrap, status) {
  const label = wrap.querySelector('.eval-progress-label');
  const fill = wrap.querySelector('.eval-progress-fill');
  const determinate = status.phase === 'download' && status.total > 0;
  wrap.classList.toggle('indeterminate', !determinate);
  if (determinate) {
    const fraction = Math.min(1, status.loaded / status.total);
    fill.style.width = `${(fraction * 100).toFixed(1)}%`;
    wrap.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
    label.textContent = `Downloading evaluation modes… ${(status.loaded / MIB).toFixed(1)} of ${(status.total / MIB).toFixed(1)} MB`;
  } else {
    fill.style.width = '';
    wrap.removeAttribute('aria-valuenow');
    label.textContent = 'Downloading evaluation modes…';
  }
}

// The Engine Lines view: Stockfish multi-PV search, then Maia3 / database scoring,
// rendered as one row per line. Owns its result cache and the Maia progress bar.
// Factory deps (the panel supplies them, see panel.js):
//   elements.body                  #eval-body, where rows are drawn
//   getFen() / getEnabled() / getMode() / getSettings() / getView() / setView(view)
//   getEngine() / ensureEngine()   the shared Stockfish instance (ensureEngine creates it)
//   nextRunId() / isCurrent(runId) run-id cancellation shared with the other modes
//   getHiddenErrors()              Set of error messages the user dismissed
//   maiaRating()                   rating passed to Maia3
//   refresh()                      full panel re-render (calls render() here)
//   onLinesChange(lines)           board arrows, [] when none should be drawn
//   bindPreview / buildWdl / buildCircles / restorePreview / errorLine / progressSlot
//                                  panel DOM helpers shared with the other modes
export function createEngineLines({
  elements: { body },
  getFen,
  getEnabled,
  getMode,
  getSettings,
  getView,
  setView,
  getEngine,
  ensureEngine,
  nextRunId,
  isCurrent,
  getHiddenErrors,
  maiaRating,
  refresh,
  onLinesChange,
  bindPreview,
  buildWdl,
  buildCircles,
  restorePreview,
  errorLine,
  progressSlot,
}) {
  // Finished evaluations by FEN, for the current analysis settings.
  const cache = new Map();
  let maiaProgress = null;

  // The peer data depends on the game's speed, so the speed is part of the key.
  function cacheKey(fen) {
    return `${getSettings().chancesView}|${fen}`;
  }

  // Keeps the most recent finished evaluations (CACHE_SIZE of them), oldest first.
  function remember(key, lines, scored) {
    cache.delete(key);
    cache.set(key, { lines, scored });
    while (cache.size > CACHE_SIZE) {
      cache.delete(cache.keys().next().value);
    }
  }

  function clear() {
    cache.clear();
  }

  function previousLines() {
    const view = getView();
    return view?.lines?.length ? view.lines : [];
  }

  function notifyLines() {
    onLinesChange?.(linesToDraw({
      enabled: getEnabled(),
      mode: getMode(),
      showEngineArrows: getSettings().showEngineArrows,
      view: getView(),
      fen: getFen(),
    }));
  }

  // Called by loadMaia while the model downloads or prepares. Updates the
  // progress bar in place; re-renders only if the bar isn't on screen yet.
  function onMaiaStatus(runId, status) {
    if (!isCurrent(runId) || !['loading', 'scoring'].includes(getView()?.state)) return;
    setView({ ...getView(), maia: status });
    if (status.phase !== 'download') {
      // Preparing: hide the bar. The render below leaves the slot out.
      if (maiaProgress?.isConnected) maiaProgress.remove();
      maiaProgress = null;
      return;
    }
    if (maiaProgress?.isConnected) {
      updateMaiaProgress(maiaProgress, status);
    } else {
      refresh();
    }
  }

  async function scoreWithMaia({ runId, fen, lines, rating, wantPeerWdl, wantPeerProb, wantMasters }) {
    await loadMaia((status) => onMaiaStatus(runId, status));
    const moves = lines.map((line) => {
      const uci = line.pv[0];
      return { uci, childFen: uci ? applyUci(fen, uci) : null };
    });
    return scoreMoves({ fen, moves, rating, ratings: [], wdl: wantPeerWdl, peerProbability: wantPeerProb, probabilities: wantMasters });
  }

  async function run() {
    const runId = nextRunId();
    const fen = getFen();
    if (!getEnabled() || !fen) {
      refresh();
      return;
    }

    // A finished evaluation of this position under the current settings is reused.
    const key = cacheKey(fen);
    const cached = cache.get(key);
    if (cached) {
      // Stop any search still running for the previous position.
      getEngine()?.cancel();
      cache.delete(key);
      cache.set(key, cached);
      setView({ state: 'done', fen, lines: cached.lines, scored: cached.scored, errors: [] });
      refresh();
      return;
    }

    const engine = ensureEngine();
    const { lines: count, quality } = getSettings();
    const rating = maiaRating();

    // Both engines are initialized before the search starts: Stockfish is started,
    // and the Maia3 model is downloaded and loaded (its progress is shown). Only then
    // does the search begin, so the first evaluation does not wait for Maia3 later.
    // Keep the previous lines around while the new search starts, so the panel
    // does not blank out between positions; they are replaced as soon as the
    // engine streams the first update.
    setView({ state: 'loading', fen, lines: previousLines(), staleLines: true, maia: null, errors: [] });
    refresh();

    if (!isCurrent(runId)) return;
    let result;
    try {
      await engine.ready;
    } catch (error) {
      if (!isCurrent(runId)) return;
      const message = userFacingError(MSG_ENGINE_FAILED, error);
      setView({ state: 'error', fen, message, errors: [message] });
      refresh();
      return;
    }
    {
      setView({ state: 'searching', fen, lines: previousLines(), staleLines: true, progress: 0 });
      refresh();
      result = await engine.analyze({
        fen,
        multiPV: count,
        nodes: QUALITY_LEVELS[quality].nodes * count,
        onUpdate: (lines) => {
          if (!isCurrent(runId)) return;
          setView({ ...getView(), state: 'searching', fen, lines, staleLines: false });
          refresh();
        },
        onProgress: (progress) => {
          if (!isCurrent(runId)) return;
          setView({ ...getView(), progress });
          refresh();
        },
      });
    }
    if (!isCurrent(runId)) return;
    if (result.error) {
      const message = userFacingError(MSG_ENGINE_FAILED, result.error);
      setView({ state: 'error', fen, message, errors: [message] });
      refresh();
      return;
    }
    if (result.cancelled) return;

    if (!result.lines.length) {
      setView({ state: 'done', fen, lines: [], scored: null, message: 'No legal moves.', errors: [] });
      refresh();
      return;
    }

    setView({ state: 'scoring', fen, lines: result.lines, scored: null, maia: null, errors: [] });
    refresh();

    const fetched = { peer: null, masters: null, notes: [] };
    const { notes } = fetched;
    if (!isCurrent(runId)) return;

    for (const line of result.lines) {
      line.scoreSource = 'engine';
    }

    // Per line: a line takes its value from the database if the database has
    // its move, otherwise from Maia3. Maia3 runs only when some line needs it.
    const lineUcis = result.lines.map((line) => line.pv[0]);
    const peer = fetched.peer;
    const masters = fetched.masters;
    const { chancesView, playRateView } = getSettings();
    const needMasters = !masters || lineUcis.some((uci) => !uci || gamesOf(masters.moves.get(uci)) === 0);
    const needPeerDbMissing = !peer || lineUcis.some((uci) => !uci || gamesOf(peer.moves.get(uci)) === 0);
    let needPeerWdl = needPeerDbMissing;
    // Masters chances fall back to Maia WDL when the masters DB is missing a move.
    if (chancesView === 'masters' && needMasters) needPeerWdl = true;
    const needPeerProb = (playRateView === 'peers' || playRateView === 'both') && needPeerDbMissing;
    const needMastersProb = false;
    const needDscProb = (playRateView === 'masters' || playRateView === 'both') && needMasters;

    let maia = null;
    let maiaError = null;
    let maiaDownloadFailed = false;
    let dsc = null;
    let dscError = null;
    let dscDownloadFailed = false;
    const needMaia = needPeerWdl || needPeerProb;
    if (needMaia || needDscProb) {
      const contentLength = async (url) => {
        try {
          const response = await fetch(url, { method: 'HEAD' });
          return Number(response.headers.get('content-length') || 0);
        } catch {
          return 0;
        }
      };
      const maiaTotal = needMaia ? await contentLength(MAIA_MODEL_URL) : 0;
      const dscTotal = needDscProb ? await contentLength(DSC_MODEL_URL) : 0;
      const combinedTotal = maiaTotal + dscTotal;
      let maiaLoaded = 0;
      let dscLoaded = 0;

      const isCached = async (url, cacheName) => {
        if (typeof caches === 'undefined') return false;
        try {
          const cache = await caches.open(cacheName);
          return Boolean(await cache.match(url));
        } catch {
          return false;
        }
      };
      const maiaCached = needMaia ? await isCached(MAIA_MODEL_URL, 'maia3-js') : true;
      const dscCached = needDscProb ? await isCached(DSC_MODEL_URL, '64-quarks-models') : true;
      const showDownloadProgress = !(maiaCached && dscCached);

      if (showDownloadProgress) {
        setView({ state: 'scoring', fen, lines: result.lines, scored: null, maia: { phase: 'download', loaded: 0, total: combinedTotal }, errors: [] });
        refresh();
      } else {
        setView({ state: 'scoring', fen, lines: result.lines, scored: null, maia: null, errors: [] });
        refresh();
      }

      // Download both models concurrently, reporting their combined progress through
      // the single shared progress bar.
      const downloadTasks = [];
      if (needMaia) {
        downloadTasks.push((async () => {
          try {
            await loadMaia((status) => {
              if (!showDownloadProgress) return;
              if (status.phase === 'download') maiaLoaded = status.loaded;
              onMaiaStatus(runId, {
                phase: 'download',
                loaded: maiaLoaded + dscLoaded,
                total: combinedTotal || maiaLoaded + dscLoaded,
              });
            });
            if (showDownloadProgress) {
              maiaLoaded = maiaTotal;
              onMaiaStatus(runId, {
                phase: 'download',
                loaded: maiaLoaded + dscLoaded,
                total: combinedTotal || maiaLoaded + dscLoaded,
              });
            }
          } catch (error) {
            maiaError = error;
            maiaDownloadFailed = true;
          }
        })());
      }
      if (needDscProb) {
        downloadTasks.push((async () => {
          try {
            await loadDsc((status) => {
              if (!showDownloadProgress) return;
              if (status.phase === 'download') dscLoaded = status.loaded;
              onMaiaStatus(runId, {
                phase: 'download',
                loaded: maiaLoaded + dscLoaded,
                total: combinedTotal || maiaLoaded + dscLoaded,
              });
            });
            if (showDownloadProgress) {
              dscLoaded = dscTotal;
              onMaiaStatus(runId, {
                phase: 'download',
                loaded: maiaLoaded + dscLoaded,
                total: combinedTotal || maiaLoaded + dscLoaded,
              });
            }
          } catch (error) {
            dscError = error;
            dscDownloadFailed = true;
          }
        })());
      }
      await Promise.all(downloadTasks);
      if (!isCurrent(runId)) return;

      // Hide the shared progress bar before scoring.
      setView({ ...getView(), maia: null });
      refresh();

      if (needMaia && !maiaError) {
        try {
          maia = await scoreWithMaia({
            runId,
            fen,
            lines: result.lines,
            rating,
            wantPeerWdl: needPeerWdl,
            wantPeerProb: needPeerProb,
            wantMasters: false,
          });
        } catch (error) {
          maiaError = error;
        }
        if (!isCurrent(runId)) return;
      }
      if (needDscProb && !dscError) {
        try {
          dsc = await predictDsc({ fen, ...DSC_MASTERS_QUERY });
        } catch (error) {
          dscError = error;
        }
        if (!isCurrent(runId)) return;
      }
    }

    const failures = [];
    if (dscError) failures.push(userFacingError(dscDownloadFailed ? MSG_DOWNLOAD_FAILED : MSG_MOVE_PROBABILITY_FAILED, dscError));
    if (maiaError) failures.push(userFacingError(maiaDownloadFailed ? MSG_DOWNLOAD_FAILED : MSG_CHANCES_FAILED, maiaError));
    const messages = [...new Set([...notes, ...failures])];
    const scored = columnValues({ fen, lines: result.lines, peer: fetched.peer, masters: fetched.masters, maia, dsc });
    setView({ state: 'done', fen, lines: result.lines, scored, message: messages.join(' '), errors: [...messages] });
    // Chances with a failed source are not cached, so the next visit retries them.
    if (!messages.length) remember(key, result.lines, scored);
    refresh();
  }

  // Column labels for the evaluation rows. The Move column has no label. Widths
  // mirror the .eval-* classes used in buildLine, so the labels line up with the values.
  function columnHeader() {
    const header = el('div', 'eval-columns');
    header.setAttribute('aria-hidden', 'true');
    const label = (text) => el('span', 'eval-col-label', text);
    const { chancesView, playRateView } = getSettings();
    const spans = [
      el('span', 'eval-col eval-col-move'),
      el('span', 'eval-col eval-col-score'),
    ];
    if (chancesView !== 'off') spans.push(el('span', 'eval-col eval-col-wdl'));
    if (playRateView !== 'off') spans.push(el('span', 'eval-col eval-col-circles'));
    header.append(...spans);
    const score = header.children[1];
    const scoreHeaderWrap = el('span', 'eval-score-wrap');
    scoreHeaderWrap.append(label('Score'));
    scoreHeaderWrap.append(el('span', 'eval-source-slot'));
    score.append(scoreHeaderWrap);
    if (chancesView !== 'off') {
      const wdl = header.querySelector('.eval-col-wdl');
      if (chancesView === 'peers') {
        wdl.append(estimatedLabel('Peer chances', PEER_CHANCES_ESTIMATE_TIP));
      } else {
        wdl.append(label(chancesView === 'masters' ? 'Masters chances' : 'Engine chances'));
      }
    }
    if (playRateView !== 'off') {
      const circles = header.querySelector('.eval-col-circles');
      circles.append(estimatedLabel('Play rate', PLAY_RATE_ESTIMATE_TIP));
    }
    return header;
  }

  function placeholderCirclesPair() {
    const wrap = el('div', 'eval-circles-pair');
    const view = getSettings().playRateView;
    if (view === 'peers' || view === 'both') wrap.append(placeholderCircles());
    if (view === 'masters' || view === 'both') wrap.append(placeholderCircles());
    return wrap;
  }

  function placeholderLine() {
    const { chancesView, playRateView, showContinuation } = getSettings();
    const row = el('div', 'eval-line eval-line-pending');
    row.setAttribute('aria-hidden', 'true');
    const primary = el('div', 'eval-primary');
    const items = [
      el('span', 'eval-skeleton eval-skeleton-move'),
      (() => {
        const wrap = el('span', 'eval-score-wrap');
        wrap.append(el('span', 'eval-skeleton eval-skeleton-score'), el('span', 'eval-source-slot'));
        return wrap;
      })(),
    ];
    if (chancesView !== 'off') items.push(placeholderWdl());
    if (playRateView !== 'off') items.push(placeholderCirclesPair());
    primary.append(...items);
    row.append(primary);
    if (showContinuation) row.append(el('div', 'eval-skeleton eval-skeleton-cont'));
    return row;
  }

  function renderPlaceholders() {
    body.append(progressSlot(null));
    body.append(columnHeader());
    for (let index = 0; index < getSettings().lines; index += 1) {
      body.append(placeholderLine());
    }
  }

  // Each ply is a button. Clicking one plays the line up to it in the move list;
  // hovering or focusing it shows a preview of the position after that ply.
  function buildContinuation(pv, parts) {
    const wrap = el('div', 'eval-continuation eval-continuation-eval');
    parts.forEach((part, index) => {
      if (index > 0) wrap.append(' ');
      const button = el('button', 'eval-cont-move', continuationLabel(part));
      button.type = 'button';
      button.dataset.pick = continuationPick(pv, index);
      bindPreview(button, part.fen, { focus: true });
      wrap.append(button);
    });
    return wrap;
  }

  // Two probability lines stacked into one column: peers (top) and masters (bottom).
  function buildCirclesPair(peerColumn, peerEntry, masterColumn, masterEntry, complete) {
    const wrap = el('div', 'eval-circles-pair');
    const view = getSettings().playRateView;
    if (view === 'peers' || view === 'both') {
      wrap.append(buildCircles(peerColumn, peerEntry, complete, 'Lichess'));
    }
    if (view === 'masters' || view === 'both') {
      wrap.append(buildCircles(masterColumn, masterEntry, complete, 'Masters'));
    }
    return wrap;
  }

  // scored holds the two column values (see columnValues), or null while searching.
  function buildLine(fen, lines, index, scored, complete) {
    const settings = getSettings();
    const line = lines[index];
    const row = el('div', 'eval-line');
    const best = lines[0];
    const band = lineBand(best, line);
    row.style.setProperty('--eval-tint', `var(--glyph-tint-${band.tint})`);

    const uci = line.pv[0];
    const san = uci ? uciToSan(fen, uci) : null;
    const primary = el('div', 'eval-primary');
    // The outer span keeps the column width; the inner span is the clickable text.
    const moveEl = el('span', 'eval-move');
    const text = el('span', 'eval-move-text', san ?? '—');
    moveEl.append(text);
    // The first move of the line is the best move. Hovering previews the position
    // after it, and clicking adds it to the move list.
    const afterFirst = uci ? applyUci(fen, uci) : null;
    if (afterFirst) {
      bindPreview(text, afterFirst);
      text.classList.add('eval-move-clickable');
      // Click handling is delegated to #eval-body (see bindPick in panel.js): rows are
      // rebuilt while the engine streams, so a listener on this node could be lost.
      text.dataset.pick = uci;
    }
    primary.append(moveEl);
    const scoreWrap = el('span', 'eval-score-wrap');
    scoreWrap.append(el('span', 'eval-score', formatScore(line.score, sideToMoveOfFen(fen))));
    scoreWrap.append(scoreSourceSlot(line.scoreSource || 'engine'));
    primary.append(scoreWrap);

    if (settings.chancesView !== 'off') {
      if (complete) {
        const { field, dbName } = chancesColumnFor(settings.chancesView);
        const column = scored[field];
        primary.append(buildWdl(fen, column, column.moves[index], dbName));
      } else {
        primary.append(placeholderWdl());
      }
    }

    if (settings.playRateView !== 'off') {
      primary.append(buildCirclesPair(
        scored?.peers, scored?.peers.moves[index],
        scored?.masters, scored?.masters.moves[index],
        complete,
      ));
    }
    row.append(primary);

    if (settings.showContinuation) {
      const parts = afterFirst ? uciLineParts(afterFirst, line.pv.slice(1), CONTINUATION_PLIES) : [];
      row.append(buildContinuation(line.pv, parts));
    }
    return row;
  }

  // Draws the Engine Lines view into the body. Called by the panel's render() when
  // the mode is engineLines.
  function render() {
    maiaProgress = null;
    const view = getView();
    if (!view || !view.fen) {
      renderPlaceholders();
      return;
    }
    if (view.state === 'error') {
      const message = view.message;
      if (message && !getHiddenErrors().has(message)) {
        body.append(errorLine(message));
      }
      return;
    }

    if (view.state === 'done' && view.lines.length === 0) {
      body.append(el('p', 'eval-empty', view.message));
      return;
    }

    if (view.state === 'done' && view.lines.length > 0) {
      for (const message of view.errors ?? []) {
        if (!message || getHiddenErrors().has(message)) continue;
        body.append(errorLine(message));
      }
    }

    if ((view.state === 'loading' || view.state === 'scoring') && view.maia?.phase === 'download') {
      maiaProgress = maiaProgressElement(view.maia);
      body.append(maiaProgress);
    }

    body.append(progressSlot(view));

    const lines = view.lines;
    const scoredAll = view.state === 'done' ? view.scored : null;
    if (lines.length || view.state === 'loading' || view.state === 'scoring') {
      body.append(columnHeader());
    }
    // Keep the configured number of rows while searching/scoring, so the panel
    // height stays stable as lines arrive (see engineRowCount).
    const rows = engineRowCount(view.state, lines.length, getSettings().lines);
    for (let index = 0; index < rows; index += 1) {
      const line = lines[index];
      if (!line) {
        body.append(placeholderLine());
        continue;
      }
      body.append(buildLine(view.fen, lines, index, scoredAll, view.state === 'done'));
    }

    restorePreview();
  }

  return { run, render, clear, notifyLines };
}
