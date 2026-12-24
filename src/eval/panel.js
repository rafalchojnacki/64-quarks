import { StockfishEngine } from './stockfish.js';
import { loadMaia, MAIA_MODEL_URL, scoreMoves } from './maia.js';
import { DSC_MASTERS_QUERY, DSC_MODEL_URL, loadDsc, predictDsc } from './dsc.js';
import {
  LichessError,
  validateLichessToken,
  fetchLichessAccount,
  fetchLichessRatings,
  gameSpeed,
} from './lichess.js';
import { createDropdown, el, positionPopover, segmentedGroup } from '../ui.js';
import { setSplitEnabled } from '../sidebar-split.js';
import { createEvaluationSummary } from './summary.js';
import { createExplorer } from './explorer.js';
import {
  MSG_CHANCES_FAILED,
  MSG_DOWNLOAD_FAILED,
  MSG_ENGINE_FAILED,
  MSG_MOVE_PROBABILITY_FAILED,
  databaseWdl,
  gamesOf,
  placeholderWdl,
  scoreSourceSlot,
  userFacingError,
} from './shared.js';
import { attachTip, estimatedLabel, hideTip, PEER_CHANCES_ESTIMATE_TIP, PLAY_RATE_ESTIMATE_TIP } from './tooltip.js';
import {
  formatPercent,
  formatScore,
  lossBand,
  lossForLine,
  wdlFromWhite,
} from './format.js';
import {
  applyUci,
  boardGrid,
  sideToMoveOfFen,
  uciLineParts,
  uciToSan,
} from '../rules.js';
import {
  LINE_COUNTS,
  PLAY_RATE_VIEWS,
  QUALITY_LEVELS,
  CHANCES_VIEWS,
  RATINGS,
  loadSettings,
  normalizeSettings,
  saveSettings,
} from './settings.js';

const DOTS = 5;
// Plies shown in the continuation line, after the best move.
const CONTINUATION_PLIES = 6;

const MIB = 1024 * 1024;
// Finished evaluations kept in memory, so revisiting a position is instant.
const CACHE_SIZE = 10;
// Smallest Chances share (0-1) whose percent text is drawn inside its bar segment.
const WDL_LABEL_MIN_SHARE = 0.22;

// Outer size of the move preview in pixels, frame included.
const PREVIEW_SIZE = 200;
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

// Column labels for the evaluation rows. The Move column has no label. Widths
// mirror the .eval-* classes used in buildLine, so the labels line up with the values.
function columnHeader() {
  const header = el('div', 'eval-columns');
  header.setAttribute('aria-hidden', 'true');
  const label = (text) => el('span', 'eval-col-label', text);
  header.append(
    el('span', 'eval-col eval-col-move'),
    el('span', 'eval-col eval-col-score'),
    el('span', 'eval-col eval-col-wdl'),
    el('span', 'eval-col eval-col-circles'),
  );
  const [, score, wdl, circles] = header.children;
  score.append(label('Score'));
  wdl.append(label('Peer chances'));
  circles.append(label('Play rate'));
  return header;
}

// Determinate bar showing how much of the Stockfish node budget is searched.
function analysisProgressElement(fraction) {
  const wrap = el('div', 'eval-progress eval-progress-analysis');
  wrap.setAttribute('role', 'progressbar');
  wrap.setAttribute('aria-label', 'Analysis progress');
  wrap.setAttribute('aria-valuemin', '0');
  wrap.setAttribute('aria-valuemax', '100');
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  wrap.setAttribute('aria-valuenow', String(percent));
  const track = el('div', 'eval-progress-track');
  const fill = el('div', 'eval-progress-fill');
  fill.style.width = `${percent}%`;
  track.append(fill);
  wrap.append(track);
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

// Fixed-width slot to the right of a value, always present so values stay in
// place. "D" marks a value from the database, "E" one estimated by Maia3 (used
// when the database had too few games). Empty when no value exists.
// The tooltip is a custom one (see showTip).
function sourceSlot(source, databaseName, games = null, hasToken = true) {
  // No source indicators remain after removing Evaluation reference data and
  // database-backed evaluation; keep an empty fixed-width slot for alignment.
  return el('span', 'eval-source-slot');
}

function placeholderCircles() {
  const wrap = el('div', 'eval-circles-wrap');
  wrap.append(el('span', 'eval-skeleton eval-skeleton-circles'), el('span', 'eval-source-slot'));
  return wrap;
}

function placeholderCirclesPair() {
  const wrap = el('div', 'eval-circles-pair');
  wrap.append(placeholderCircles(), placeholderCircles());
  return wrap;
}

// The evaluation panel lives in the right side panel's analysis section.
// Views:
//   off        panel disabled
//   searching  Stockfish is streaming lines (placeholders for Maia parts)
//   scoring    Stockfish done, Maia is scoring the moves
//   done       everything available
//   error      something failed
export class EvalPanel {
  constructor(doc = document) {
    this.doc = doc;
    this.preview = null;
    // Finished evaluations by FEN, for the current analysis settings.
    this.cache = new Map();
    this.ancestors = null;
    this.hoverFen = null;
    // Called with a UCI line (from the current position) when a continuation move is clicked.
    this.onPickLine = null;
    // Called with the engine lines for the current position, or [] when none should be drawn on the board.
    this.onLinesChange = null;
    this.toggle = doc.getElementById('eval-toggle');
    this.modeGroup = segmentedGroup(
      doc.getElementById('analysis-mode'),
      [
        { value: 'off', label: 'Off' },
        { value: 'evaluationSummary', label: 'Summary' },
        { value: 'engineLines', label: 'Engine Lines' },
        { value: 'explorer', label: 'Game Databases' },
      ],
      (value) => this.setMode(value),
    );
    this.settingsBtn = doc.getElementById('eval-settings-btn');
    this.settingsMenu = doc.getElementById('eval-settings');
    this.ratingBtn = doc.getElementById('eval-rating-btn');
    this.ratingLabel = doc.getElementById('eval-rating-label');
    this.ratingList = doc.getElementById('eval-rating-list');
    this.previewInput = doc.getElementById('eval-preview');
    this.engineArrowsInput = doc.getElementById('eval-engine-arrows');
    this.continuationInput = doc.getElementById('eval-continuation-moves');
    this.explorerScoresInput = doc.getElementById('explorer-scores');
    this.tokenInput = doc.getElementById('eval-token');
    this.tokenCheck = doc.getElementById('eval-token-check');
    this.tokenClear = doc.getElementById('eval-token-clear');
    this.tokenStatus = doc.getElementById('eval-token-status');
    this.lichessName = doc.getElementById('lichess-account-name');
    this.lichessIcon = doc.getElementById('lichess-account-icon');
    this.lichessConnectedDisplay = doc.getElementById('lichess-connected-display');
    this.lichessModalName = doc.getElementById('lichess-modal-name');
    this.lichessUnlinkLink = doc.getElementById('lichess-unlink-link');
    this.lichessLinkForm = doc.getElementById('lichess-link-form');
    this.lichessLinkBtn = doc.getElementById('lichess-link-btn');
    this.section = doc.getElementById('eval-section');
    this.body = doc.getElementById('eval-body');

    this.settings = loadSettings();
    this.enabled = false;
    this.mode = 'off';
    this.fen = null;
    // PGN TimeControl of the loaded game (null when unknown). Sets the speed whose
    // rating Auto uses.
    this.timeControl = null;
    // Errors the user has dismissed for the current evaluation session. Ephemeral:
    // cleared when a new session starts (evaluation toggled on or a new game loaded).
    this.hiddenErrors = new Set();
    this.engine = null;
    this.runId = 0;
    this.view = null;
    this.explorer = createExplorer({
      elements: { body: this.body },
      getFen: () => this.fen,
      getSettings: () => this.settings,
      getMode: () => this.mode,
      getEngine: () => this.engine,
      ensureEngine: () => (this.engine ??= new StockfishEngine()),
      getRunId: () => this.runId,
      nextRunId: () => ++this.runId,
      isCurrent: (runId) => runId === this.runId,
      effectivePeerRating: () => this.effectivePeerRating(),
      refresh: () => this.render(),
      bindPreview: (...args) => this.bindPreview(...args),
      buildWdl: (...args) => this.buildWdl(...args),
      buildCircles: (...args) => this.buildCircles(...args),
      buildContinuationPlaceholder: () => this.buildContinuationPlaceholder(),
    });
    this.summary = createEvaluationSummary({
      elements: { body: this.body },
      getFen: () => this.fen,
      getAncestors: () => this.ancestors,
      getEnabled: () => this.enabled,
      getSettings: () => this.settings,
      getExplorerLichessSpeed: () => this.explorer.getLichessSpeed(),
      getEngine: () => this.engine,
      ensureEngine: () => (this.engine ??= new StockfishEngine()),
      getView: () => this.view,
      setView: (view) => {
        this.view = view;
      },
      nextRunId: () => ++this.runId,
      isCurrent: (runId) => runId === this.runId,
      getHiddenErrors: () => this.hiddenErrors,
      effectivePeerRating: () => this.effectivePeerRating(),
      maiaRating: () => this.maiaRating(),
      refresh: () => this.render(),
      progressSlot: (view) => this.progressSlot(view),
      errorLine: (message) => this.errorLine(message),
      buildWdl: (...args) => this.buildWdl(...args),
    });

    this.buildControls(doc);
    this.syncControls();
    this.bind();
    this.render();
  }

  // Starts the network work for the linked Lichess account (username and ratings
  // when missing). Call once after construction.
  init() {
    if (this.settings.token) {
      if (!this.settings.lichessUsername) {
        fetchLichessAccount(this.settings.token)
          .then((username) => this.updateSettings({ lichessUsername: username }))
          .catch((error) => this.reportAccountError(error));
      }
      if (!this.settings.lichessRatings) {
        fetchLichessRatings(this.settings.token)
          .then((ratings) => this.updateSettings({ lichessRatings: ratings }))
          .catch((error) => this.reportAccountError(error));
      }
    }
  }

  buildControls(doc) {
    this.linesGroup = segmentedGroup(
      doc.getElementById('eval-lines'),
      LINE_COUNTS.map((count) => ({ value: count, label: String(count) })),
      (value) => this.updateSettings({ lines: value }),
    );
    this.qualityGroup = segmentedGroup(
      doc.getElementById('eval-quality'),
      Object.entries(QUALITY_LEVELS).map(([key, level]) => ({ value: key, label: level.label })),
      (value) => this.updateSettings({ quality: value }),
    );

    this.playRateViewGroup = segmentedGroup(
      doc.getElementById('eval-prob-view'),
      PLAY_RATE_VIEWS.map((view) => ({ value: view.value, label: view.label })),
      (value) => this.updateSettings({ playRateView: value }),
    );
    this.chancesViewGroup = segmentedGroup(
      doc.getElementById('eval-chances-view'),
      CHANCES_VIEWS.map((view) => ({ value: view.value, label: view.label })),
      (value) => this.updateSettings({ chancesView: value }),
    );
    const ratingOptions = ['auto', ...RATINGS];
    this.ratingItems = ratingOptions.map((rating) => {
      const label = rating === 'auto' ? 'Auto' : String(rating);
      const item = el('li', 'eval-dd-item', label);
      item.setAttribute('role', 'option');
      item.dataset.value = String(rating);
      item.addEventListener('click', () => {
        this.closeRatingList();
        this.updateSettings({ rating });
      });
      this.ratingList.append(item);
      return item;
    });
  }

  // A click fires only when mousedown and mouseup hit the same element. Rows are
  // replaced on every engine update, so the release can land on a new node, and
  // the click then targets the container. The move is therefore remembered on
  // mousedown, and used when the click reaches the container.
  bindPick() {
    // Trigger on mousedown (not click): rows are rebuilt while the engine
    // streams, so a click can be lost when its target node is replaced
    // between mousedown and click.
    this.body.addEventListener('mousedown', (event) => {
      const ucis = event.target.closest?.('[data-pick]')?.dataset.pick;
      if (ucis) this.onPickLine?.(ucis.split(' '));
    });
  }

  bind() {
    this.bindPick();
    if (this.toggle) this.toggle.addEventListener('change', () => this.setEnabled(this.toggle.checked));
    this.previewInput.addEventListener('change', () => this.updateSettings({ preview: this.previewInput.checked }));
    this.engineArrowsInput?.addEventListener('change', () => this.updateSettings({ showEngineArrows: this.engineArrowsInput.checked }));
    this.continuationInput?.addEventListener('change', () => this.updateSettings({ showContinuation: this.continuationInput.checked }));
    this.explorerScoresInput?.addEventListener('change', () => this.updateSettings({ explorerScores: this.explorerScoresInput.checked }));
    // The token is applied only after Check validates it (see checkToken).
    this.tokenCheck?.addEventListener('click', (event) => { event.preventDefault(); this.checkToken(); });
    this.tokenClear?.addEventListener('click', (event) => { event.preventDefault(); this.clearToken(); });
    this.tokenInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.checkToken();
      }
    });
    this.tokenInput.addEventListener('input', () => {
      this.setTokenStatus(null);
      this.updateTokenButtons();
    });

    if (this.lichessUnlinkLink) {
      this.lichessUnlinkLink.addEventListener('click', (event) => { event.preventDefault(); this.clearToken(); });
    }

    if (this.lichessLinkBtn) {
      this.lichessLinkBtn.addEventListener('click', (event) => {
        event.preventDefault();
        if (this.lichessLinkForm && !this.lichessLinkForm.hidden) {
          this.toggleLichessForm(false);
        } else if (this.settings.lichessUsername) {
          this.clearToken();
        } else {
          this.toggleLichessForm(true);
        }
      });
    }
    if (this.settingsBtn) {
      this.settingsBtn.addEventListener('click', () => this.toggleSettingsMenu());
      window.addEventListener('resize', () => {
        if (this.settingsMenu && !this.settingsMenu.hidden) positionPopover(this.settingsMenu, this.settingsBtn);
      });
    }

    this.ratingDropdown = createDropdown({
      button: this.ratingBtn,
      menu: this.ratingList,
      container: this.ratingBtn.parentElement,
      onOpen: () => {
        this.ratingItems.find((item) => item.dataset.value === String(this.settings.rating))?.scrollIntoView({ block: 'nearest' });
      },
    });

    document.addEventListener('click', (event) => {
      if (
        this.settingsMenu &&
        !this.settingsMenu.hidden &&
        !this.settingsMenu.contains(event.target) &&
        (!this.settingsBtn || !this.settingsBtn.contains(event.target))
      ) {
        this.closeSettingsMenu();
      }
    });
  }

  openRatingList() {
    this.ratingDropdown.open();
  }

  closeRatingList() {
    this.ratingDropdown.close();
  }

  toggleSettingsMenu() {
    if (!this.settingsMenu) return;
    if (this.settingsMenu.hidden) {
      if (this.settingsBtn) positionPopover(this.settingsMenu, this.settingsBtn);
      this.settingsMenu.hidden = false;
      if (this.settingsBtn) this.settingsBtn.setAttribute('aria-expanded', 'true');
    } else {
      this.closeSettingsMenu();
    }
  }

  closeSettingsMenu() {
    if (!this.settingsMenu) return;
    this.settingsMenu.hidden = true;
    if (this.settingsBtn) this.settingsBtn.setAttribute('aria-expanded', 'false');
  }

  // Peer rating used for the Lichess peer database: the account's rating for the
  // current speed when "Auto" is selected and an account is linked, otherwise
  // the manual setting (or 1500 when Auto has no account rating to use).
  effectivePeerRating() {
    if (this.settings.rating !== 'auto') return this.settings.rating;
    return this.autoRating();
  }

  // Auto rating: the connected account's rating in the game's speed (from its
  // TimeControl; blitz when unknown). 1500 without an account or a rating in that speed.
  autoRating() {
    const speed = gameSpeed(this.timeControl);
    const ratings = this.settings.lichessRatings;
    const accountRating = ratings && typeof ratings[speed] === 'number' ? ratings[speed] : null;
    return accountRating ?? 1500;
  }

  // Rating passed to Maia: the manual setting, or the Auto rating.
  maiaRating() {
    return this.effectivePeerRating();
  }

  // Called from the main board refresh.
  setFen(fen, ancestors = null, timeControl = null) {
    const tc = timeControl || null;
    if (fen === this.fen && ancestors === this.ancestors && tc === this.timeControl) return;
    this.fen = fen;
    this.ancestors = ancestors;
    this.timeControl = tc;
    if (this.mode === 'engineLines' && this.enabled) this.run();
    if (this.mode === 'evaluationSummary' && this.enabled) this.runEvaluationSummary();
    if (this.mode === 'explorer') this.runExplorer();
  }

  setExplorerLichessSpeed(value, opts) {
    this.explorer.setLichessSpeed(value, opts);
  }

  setExplorerRange(range) {
    this.explorer.setRange(range);
  }

  // Begins a new evaluation session: clears any errors the user dismissed earlier.
  startEvaluationSession() {
    this.hiddenErrors = new Set();
  }

  // Hides one error message for the rest of the current evaluation session.
  hideError(message) {
    this.hiddenErrors.add(message);
    this.render();
  }

  // Renders a single dismissible evaluation error line.
  errorLine(message) {
    const line = el('p', 'eval-empty eval-error');
    const text = el('span', 'eval-error-text', message);
    const hide = el('button', 'eval-error-hide', 'Hide');
    hide.type = 'button';
    hide.title = 'Hide this error for this evaluation session';
    hide.addEventListener('click', () => this.hideError(message));
    line.append(text, hide);
    return line;
  }

  setMode(value) {
    this.mode = value;
    this.enabled = value !== 'off';
    this.modeGroup?.setValue(this.mode);
    if (this.toggle) this.toggle.checked = this.enabled;
    if (value === 'off') {
      this.runId += 1;
      this.engine?.cancel();
      this.view = null;
      this.explorer.clear();
      this.render();
      return;
    }
    if (value === 'engineLines') {
      this.startEvaluationSession();
      this.run();
      return;
    }
    if (value === 'evaluationSummary') {
      this.startEvaluationSession();
      this.runEvaluationSummary();
      return;
    }
    // explorer
    this.runExplorer();
  }

  setEnabled(value) {
    this.setMode(value ? 'engineLines' : 'off');
  }

  toggleEnabled() {
    this.setMode(this.mode === 'off' ? 'engineLines' : 'off');
  }

  // The peer data depends on the game's speed, so the speed is part of the key.
  cacheKey(fen) {
    return `${this.settings.chancesView}|${fen}`;
  }

  // Keeps the most recent finished evaluations (CACHE_SIZE of them), oldest first.
  remember(key, lines, scored) {
    this.cache.delete(key);
    this.cache.set(key, { lines, scored });
    while (this.cache.size > CACHE_SIZE) {
      this.cache.delete(this.cache.keys().next().value);
    }
  }

  // Validates the typed token with Lichess and applies it only if it is accepted.
  // An empty field removes the token, which needs no check.
  async checkToken() {
    const token = this.tokenInput.value.trim();
    if (!token) {
      this.setTokenStatus(null);
      this.updateSettings({ token: '', lichessUsername: '', lichessRatings: null });
      return;
    }
    this.tokenCheck.disabled = true;
    this.tokenCheck.classList.add('is-loading');
    try {
      await validateLichessToken(token);
    } catch (error) {
      this.setTokenStatus('error', error.message);
      return;
    } finally {
      this.tokenCheck.classList.remove('is-loading');
      this.updateTokenButtons();
    }
    // Fetch the account behind the token so the connected username can be shown.
    let username = '';
    try {
      username = await fetchLichessAccount(token);
    } catch (error) {
      this.setTokenStatus('error', error.message);
      // Keep the token but without a resolved username.
      this.updateSettings({ token, lichessUsername: '' });
      this.syncControls();
      return;
    }
    let ratings = null;
    try {
      ratings = await fetchLichessRatings(token);
    } catch {
      ratings = null;
    }
    this.setTokenStatus('ok', `Connected as ${username}`);
    this.toggleLichessForm(false);
    this.updateSettings({ token, lichessUsername: username, lichessRatings: ratings });
  }

  // Removes the stored token without validating.
  clearToken() {
    this.tokenInput.value = '';
    this.setTokenStatus(null);
    this.toggleLichessForm(false);
    this.updateSettings({ token: '', lichessUsername: '', lichessRatings: null });
  }

  toggleLichessForm(force) {
    if (!this.lichessLinkForm) return;
    const open = force === undefined ? this.lichessLinkForm.hidden : force;
    this.lichessLinkForm.hidden = !open;
    if (this.lichessLinkBtn) {
      this.lichessLinkBtn.textContent = this.lichessLinkForm.hidden ? (this.settings.lichessUsername ? '[disconnect]' : '[connect]') : '[hide]';
    }
  }

  // Shows a Lichess error in the token status. Other errors are logged only.
  reportAccountError(error) {
    if (error instanceof LichessError) {
      this.setTokenStatus('error', error.message);
    } else {
      console.warn('Loading the Lichess account failed', error);
    }
  }

  // kind: 'pending' | 'ok' | 'error' | null (no message).
  setTokenStatus(kind, message = '') {
    this.tokenStatus.textContent = message;
    this.tokenStatus.dataset.kind = kind ?? '';
  }

  // Apply is enabled only after the input differs from the stored token; Clear is
  // enabled only when a token is currently stored.
  updateTokenButtons() {
    const dirty = this.tokenInput.value.trim() !== this.settings.token;
    this.tokenCheck.disabled = !dirty;
    if (this.tokenClear) this.tokenClear.disabled = !this.settings.token;
  }

  updateSettings(patch) {
    this.settings = normalizeSettings({ ...this.settings, ...patch });
    saveSettings(this.settings);
    this.syncControls();
    // The preview and continuation settings only affect display. Any other setting
    // changes the analysis, so the remembered evaluations are no longer valid.
    const displayOnly = ['preview', 'showContinuation'];
    const affectsAnalysis = Object.keys(patch).some((key) => !displayOnly.includes(key));
    if (affectsAnalysis) {
      this.cache.clear();
      this.summary.clear();
      if (this.mode === 'engineLines') this.run();
      if (this.mode === 'evaluationSummary') this.runEvaluationSummary();
      if (this.mode === 'explorer') this.runExplorer();
    } else if ('showContinuation' in patch) {
      this.render();
    }
    if (!this.settings.preview) this.hidePreview();
  }

  syncControls() {
    this.modeGroup?.setValue(this.mode);
    this.explorer.syncControls();
    this.linesGroup.setValue(this.settings.lines);
    this.qualityGroup.setValue(this.settings.quality);
    this.playRateViewGroup.setValue(this.settings.playRateView);
    this.chancesViewGroup.setValue(this.settings.chancesView);
    this.previewInput.checked = this.settings.preview;
    if (this.continuationInput) {
      this.continuationInput.checked = this.settings.showContinuation;
      this.continuationInput.closest('.settings-item')?.setAttribute('aria-checked', String(this.settings.showContinuation));
    }
    if (this.engineArrowsInput) {
      this.engineArrowsInput.checked = this.settings.showEngineArrows;
      this.engineArrowsInput.closest('.settings-item')?.setAttribute('aria-checked', String(this.settings.showEngineArrows));
    }
    if (this.explorerScoresInput) this.explorerScoresInput.checked = this.settings.explorerScores;
    this.tokenInput.value = this.settings.token;
    this.tokenInput.placeholder = this.settings.token ? '' : 'Not set';
    this.updateTokenButtons();
    if (this.lichessName) {
      const name = this.settings.lichessUsername || (this.settings.token ? 'connected' : 'not connected');
      this.lichessName.textContent = name;
      this.lichessName.classList.toggle('is-connected', Boolean(this.settings.token));
    }
    if (this.lichessConnectedDisplay) {
      this.lichessConnectedDisplay.hidden = !this.settings.lichessUsername;
    }
    if (this.lichessModalName) {
      this.lichessModalName.textContent = this.settings.lichessUsername || '';
    }
    if (this.lichessLinkForm) {
      this.lichessLinkForm.hidden = Boolean(this.settings.lichessUsername);
    }
    if (this.tokenCheck) this.tokenCheck.hidden = Boolean(this.settings.lichessUsername);
    if (this.tokenClear) this.tokenClear.hidden = !this.settings.lichessUsername;
    if (this.tokenInput) this.tokenInput.disabled = Boolean(this.settings.lichessUsername);
    if (this.lichessIcon) {
      this.lichessIcon.querySelector('svg')?.classList.toggle('is-dim', !this.settings.lichessUsername);
    }
    if (this.lichessName) {
      this.lichessName.classList.toggle('is-dim', !this.settings.lichessUsername);
    }
    if (this.lichessLinkBtn && this.lichessLinkForm?.hidden) {
      this.lichessLinkBtn.textContent = this.settings.lichessUsername ? '[disconnect]' : '[connect]';
    }
    this.ratingLabel.textContent = this.settings.rating === 'auto' ? 'Auto' : String(this.settings.rating);
    this.ratingItems.forEach((item) => {
      const selected = item.dataset.value === String(this.settings.rating);
      item.setAttribute('aria-selected', String(selected));
      item.classList.toggle('selected', selected);
    });
  }

  runExplorer() {
    this.explorer.run();
  }

  renderExplorer() {
    this.explorer.render();
  }

  buildContinuationPlaceholder() {
    return el('div', 'eval-continuation');
  }

  async run() {
    const runId = ++this.runId;
    const fen = this.fen;
    if (!this.enabled || !fen) {
      this.render();
      return;
    }

    // A finished evaluation of this position under the current settings is reused.
    const key = this.cacheKey(fen);
    const cached = this.cache.get(key);
    if (cached) {
      // Stop any search still running for the previous position.
      this.engine?.cancel();
      this.cache.delete(key);
      this.cache.set(key, cached);
      this.view = { state: 'done', fen, lines: cached.lines, scored: cached.scored, errors: [] };
      this.render();
      return;
    }

    this.engine ??= new StockfishEngine();
    const { lines: count, quality, token } = this.settings;
    const rating = this.maiaRating();
    const peerRating = this.effectivePeerRating();

    // Both engines are initialized before the search starts: Stockfish is started,
    // and the Maia3 model is downloaded and loaded (its progress is shown). Only then
    // does the search begin, so the first evaluation does not wait for Maia3 later.
    // Keep the previous lines around while the new search starts, so the panel
    // does not blank out between positions; they are replaced as soon as the
    // engine streams the first update.
    const previousLines = this.view?.lines?.length ? this.view.lines : [];
    this.view = { state: 'loading', fen, lines: previousLines, staleLines: true, maia: null, errors: [] };
    this.render();

    if (runId !== this.runId) return;
    let result;
    try {
      await this.engine.ready;
    } catch (error) {
      if (runId !== this.runId) return;
      const message = userFacingError(MSG_ENGINE_FAILED, error);
      this.view = { state: 'error', fen, message, errors: [message] };
      this.render();
      return;
    }
    {
      const previousLines = this.view?.lines?.length ? this.view.lines : [];
      this.view = { state: 'searching', fen, lines: previousLines, staleLines: true, progress: 0 };
      this.render();
      result = await this.engine.analyze({
        fen,
        multiPV: count,
        nodes: QUALITY_LEVELS[quality].nodes * count,
        onUpdate: (lines) => {
          if (runId !== this.runId) return;
          this.view = { ...this.view, state: 'searching', fen, lines, staleLines: false };
          this.render();
        },
        onProgress: (progress) => {
          if (runId !== this.runId) return;
          this.view = { ...this.view, progress };
          this.render();
        },
      });
    }
    if (runId !== this.runId) return;
    if (result.error) {
      const message = userFacingError(MSG_ENGINE_FAILED, result.error);
      this.view = { state: 'error', fen, message, errors: [message] };
      this.render();
      return;
    }
    if (result.cancelled) return;

    if (!result.lines.length) {
      this.view = { state: 'done', fen, lines: [], scored: null, message: 'No legal moves.', errors: [] };
      this.render();
      return;
    }

    this.view = { state: 'scoring', fen, lines: result.lines, scored: null, maia: null, errors: [] };
    this.render();

    const fetched = { peer: null, masters: null, notes: [] };
    const { notes } = fetched;
    if (runId !== this.runId) return;

    for (const line of result.lines) {
      line.scoreSource = 'engine';
    }

    // Per line: a line takes its value from the database if the database has
    // its move, otherwise from Maia3. Maia3 runs only when some line needs it.
    const lineUcis = result.lines.map((line) => line.pv[0]);
    const peer = fetched.peer;
    const masters = fetched.masters;
    const chancesView = this.settings.chancesView;
    const playRateView = this.settings.playRateView;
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
        this.view = { state: 'scoring', fen, lines: result.lines, scored: null, maia: { phase: 'download', loaded: 0, total: combinedTotal }, errors: [] };
        this.render();
      } else {
        this.view = { state: 'scoring', fen, lines: result.lines, scored: null, maia: null, errors: [] };
        this.render();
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
              this.onMaiaStatus(runId, {
                phase: 'download',
                loaded: maiaLoaded + dscLoaded,
                total: combinedTotal || maiaLoaded + dscLoaded,
              });
            });
            if (showDownloadProgress) {
              maiaLoaded = maiaTotal;
              this.onMaiaStatus(runId, {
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
              this.onMaiaStatus(runId, {
                phase: 'download',
                loaded: maiaLoaded + dscLoaded,
                total: combinedTotal || maiaLoaded + dscLoaded,
              });
            });
            if (showDownloadProgress) {
              dscLoaded = dscTotal;
              this.onMaiaStatus(runId, {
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
      if (runId !== this.runId) return;

      // Hide the shared progress bar before scoring.
      this.view = { ...this.view, maia: null };
      this.render();

      if (needMaia && !maiaError) {
        try {
          maia = await this.scoreWithMaia({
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
        if (runId !== this.runId) return;
      }
      if (needDscProb && !dscError) {
        try {
          dsc = await predictDsc({ fen, ...DSC_MASTERS_QUERY });
        } catch (error) {
          dscError = error;
        }
        if (runId !== this.runId) return;
      }
    }

    const failures = [];
    if (dscError) failures.push(userFacingError(dscDownloadFailed ? MSG_DOWNLOAD_FAILED : MSG_MOVE_PROBABILITY_FAILED, dscError));
    if (maiaError) failures.push(userFacingError(maiaDownloadFailed ? MSG_DOWNLOAD_FAILED : MSG_CHANCES_FAILED, maiaError));
    const messages = [...new Set([...notes, ...failures])];
    const scored = columnValues({ fen, lines: result.lines, peer: fetched.peer, masters: fetched.masters, maia, dsc });
    this.view = { state: 'done', fen, lines: result.lines, scored, message: messages.join(' '), errors: [...messages] };
    // Chances with a failed source are not cached, so the next visit retries them.
    if (!messages.length) this.remember(key, result.lines, scored);
    this.render();
  }

  // Evaluation Summary: runs the analysis and renders the card (see summary.js).
  runEvaluationSummary() {
    return this.summary.run();
  }

  async scoreWithMaia({ runId, fen, lines, rating, wantPeerWdl, wantPeerProb, wantMasters }) {
    await loadMaia((status) => this.onMaiaStatus(runId, status));
    const moves = lines.map((line) => {
      const uci = line.pv[0];
      return { uci, childFen: uci ? applyUci(fen, uci) : null };
    });
    return scoreMoves({ fen, moves, rating, ratings: [], wdl: wantPeerWdl, peerProbability: wantPeerProb, probabilities: wantMasters });
  }

  // Called by loadMaia while the model downloads or prepares. Updates the
  // progress bar in place; re-renders only if the bar isn't on screen yet.
  onMaiaStatus(runId, status) {
    if (runId !== this.runId || !['loading', 'scoring'].includes(this.view?.state)) return;
    this.view = { ...this.view, maia: status };
    if (status.phase !== 'download') {
      // Preparing: hide the bar. The render below leaves the slot out.
      if (this.maiaProgress?.isConnected) this.maiaProgress.remove();
      this.maiaProgress = null;
      return;
    }
    if (this.maiaProgress?.isConnected) {
      updateMaiaProgress(this.maiaProgress, status);
    } else {
      this.render();
    }
  }

  columnHeader() {
    const header = el('div', 'eval-columns');
    header.setAttribute('aria-hidden', 'true');
    const label = (text) => el('span', 'eval-col-label', text);
    const chancesView = this.settings.chancesView;
    const playRateView = this.settings.playRateView;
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

  // Evaluation Summary card (see summary.js).
  renderEvaluationSummary() {
    this.summary.render();
  }
  // Reports the lines to draw as board arrows. Lines are withheld while they
  // belong to a previous position (see staleLines in run()).
  notifyLines() {
    if (!this.onLinesChange) return;
    const view = this.view;
    const fresh =
      this.enabled &&
      this.mode === 'engineLines' &&
      this.settings.showEngineArrows &&
      view &&
      view.fen === this.fen &&
      !view.staleLines &&
      (view.state === 'searching' || view.state === 'scoring' || view.state === 'done');
    this.onLinesChange(fresh ? view.lines : []);
  }

  render() {
    // Rows are replaced here, so a tooltip on a removed node would never get its mouseleave.
    hideTip();
    this.maiaProgress = null;
    this.notifyLines();
    if (this.toggle) this.toggle.checked = this.enabled;
    // Collapse the section to its header while analysis is off.
    this.section.classList.toggle('collapsed', this.mode === 'off');
    // Summary fits its content, so the section is not user-resizable in that mode.
    const sized = this.mode !== 'evaluationSummary';
    this.section.classList.toggle('auto-height', !sized);
    setSplitEnabled(this.enabled && sized);
    this.settingsBtn?.setAttribute('aria-pressed', String(this.settingsMenu ? !this.settingsMenu.hidden : false));
    this.body.replaceChildren();

    if (this.mode === 'off') {
      this.body.append(el('p', 'eval-empty', 'Analysis is off. Press E to show it.'));
      return;
    }

    if (this.mode === 'evaluationSummary') {
      this.renderEvaluationSummary();
      return;
    }

    if (this.mode === 'explorer') {
      this.renderExplorer();
      return;
    }

    if (!this.view || !this.view.fen) {
      this.renderPlaceholders();
      return;
    }

    const { view } = this;
    if (view.state === 'error') {
      const message = view.message;
      if (message && !this.hiddenErrors.has(message)) {
        this.body.append(this.errorLine(message));
      }
      return;
    }

    if (view.state === 'done' && view.lines.length === 0) {
      this.body.append(el('p', 'eval-empty', view.message));
      return;
    }

    if (view.state === 'done' && view.lines.length > 0) {
      for (const message of view.errors ?? []) {
        if (!message || this.hiddenErrors.has(message)) continue;
        this.body.append(this.errorLine(message));
      }
    }

    if ((view.state === 'loading' || view.state === 'scoring') && view.maia?.phase === 'download') {
      this.maiaProgress = maiaProgressElement(view.maia);
      this.body.append(this.maiaProgress);
    }

    this.body.append(this.progressSlot(view));

    const lines = view.lines;
    const scoredAll = view.state === 'done' ? view.scored : null;
    if (lines.length || view.state === 'loading' || view.state === 'scoring') {
      this.body.append(this.columnHeader());
    }
    // Keep the configured number of rows while searching/scoring, so the panel
    // height stays stable as lines arrive. Only when the search is finished and
    // the position actually has fewer legal moves than configured do we drop the
    // trailing placeholders.
    const rows =
      view.state === 'done' && lines.length > 0 && lines.length < this.settings.lines
        ? lines.length
        : this.settings.lines;
    for (let index = 0; index < rows; index += 1) {
      const line = lines[index];
      if (!line) {
        this.body.append(this.placeholderLine());
        continue;
      }
      this.body.append(
        this.buildLine(view.fen, lines, index, scoredAll, view.state === 'done'),
      );
    }

    this.restorePreview();
  }

  // Fixed-height slot for the analysis bar. It is kept in every state so the
  // rows below do not move when the bar appears or disappears.
  progressSlot(view) {
    const slot = el('div', 'eval-progress-slot');
    if (view?.state === 'searching') slot.append(analysisProgressElement(view.progress ?? 0));
    return slot;
  }

  renderPlaceholders() {
    this.body.append(this.progressSlot(null));
    this.body.append(this.columnHeader());
    for (let index = 0; index < this.settings.lines; index += 1) {
      this.body.append(this.placeholderLine());
    }
  }

  placeholderLine() {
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
    if (this.settings.chancesView !== 'off') items.push(placeholderWdl());
    if (this.settings.playRateView !== 'off') items.push(this.placeholderCirclesPair());
    primary.append(...items);
    row.append(primary);
    if (this.settings.showContinuation) row.append(el('div', 'eval-skeleton eval-skeleton-cont'));
    return row;
  }

  // scored holds the two column values (see columnValues), or null while searching.
  buildLine(fen, lines, index, scored, complete) {
    const line = lines[index];
    const row = el('div', 'eval-line');
    const best = lines[0];
    const band = lossBand(lossForLine(best.score, line.score));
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
      this.bindPreview(text, afterFirst);
      text.classList.add('eval-move-clickable');
      // Click handling is delegated to #eval-body (see bindPick): rows are rebuilt
      // while the engine streams, so a listener on this node could be lost.
      text.dataset.pick = uci;
    }
    primary.append(moveEl);
    const scoreWrap = el('span', 'eval-score-wrap');
    scoreWrap.append(el('span', 'eval-score', formatScore(line.score, sideToMoveOfFen(fen))));
    scoreWrap.append(scoreSourceSlot(line.scoreSource || 'engine'));
    primary.append(scoreWrap);

    const chancesView = this.settings.chancesView;
    const playRateView = this.settings.playRateView;
    if (chancesView !== 'off') {
      if (complete) {
        let column = scored.peer;
        let entry = scored.peer.moves[index];
        let dbName = 'Lichess';
        if (chancesView === 'peers') {
          column = scored.peer;
          entry = scored.peer.moves[index];
          dbName = 'Lichess';
        } else if (chancesView === 'masters') {
          column = scored.mastersWdl;
          entry = scored.mastersWdl.moves[index];
          dbName = 'Masters';
        } else if (chancesView === 'engine') {
          column = scored.engine;
          entry = scored.engine.moves[index];
          dbName = 'Engine';
        }
        primary.append(this.buildWdl(fen, column, entry, dbName));
      } else {
        primary.append(placeholderWdl());
      }
    }

    if (playRateView !== 'off') {
      primary.append(this.buildCirclesPair(
        scored?.peers, scored?.peers.moves[index],
        scored?.masters, scored?.masters.moves[index],
        complete,
      ));
    }
    row.append(primary);

    if (this.settings.showContinuation) {
      const parts = afterFirst ? uciLineParts(afterFirst, line.pv.slice(1), CONTINUATION_PLIES) : [];
      row.append(this.buildContinuation(line.pv, parts));
    }
    return row;
  }

  // Each ply is a button. Clicking one plays the line up to it in the move list;
  // hovering or focusing it shows a preview of the position after that ply.
  buildContinuation(pv, parts) {
    const wrap = el('div', 'eval-continuation eval-continuation-eval');
    parts.forEach((part, index) => {
      if (index > 0) wrap.append(' ');
      const label = part.color === 'w' ? `${part.moveNumber}. ${part.san}` : part.san;
      const button = el('button', 'eval-cont-move', label);
      button.type = 'button';
      // pv[0] is the best move; continuation ply i is pv[i + 1].
      button.dataset.pick = pv.slice(0, index + 2).join(' ');
      this.bindPreview(button, part.fen, { focus: true });
      wrap.append(button);
    });
    return wrap;
  }

  // Shows the preview for `fen` while `node` is hovered (or focused, if requested).
  bindPreview(node, fen, { focus = false } = {}) {
    node.dataset.fen = fen;
    const show = () => {
      this.hoverFen = fen;
      this.showPreview(node, fen);
    };
    const hide = () => {
      this.hoverFen = null;
      this.hidePreview();
    };
    node.addEventListener('mouseenter', show);
    node.addEventListener('mouseleave', hide);
    if (focus) {
      node.addEventListener('focus', show);
      node.addEventListener('blur', hide);
    }
  }

  // Small non-interactive board next to the hovered move, in the current board theme.
  showPreview(anchor, fen) {
    if (!this.settings.preview) {
      this.hidePreview();
      return;
    }
    if (!this.preview) {
      // Same frame as the main board (.board-frame), without coordinates.
      this.preview = el('div', 'eval-preview');
      this.preview.setAttribute('aria-hidden', 'true');
      this.previewBoard = el('div', 'eval-preview-board');
      this.preview.append(this.previewBoard);
      this.doc.body.append(this.preview);
    }
    const board = this.doc.querySelector('cg-board');
    if (board) {
      const style = getComputedStyle(board);
      this.previewBoard.style.backgroundImage = style.backgroundImage;
      this.previewBoard.style.backgroundColor = style.backgroundColor;
    }
    this.previewBoard.replaceChildren(
      ...boardGrid(fen).flat().map((piece) => {
        const square = el('div', 'eval-preview-sq');
        if (piece) square.style.backgroundImage = `var(--piece-${piece})`;
        return square;
      }),
    );
    const rect = anchor.getBoundingClientRect();
    const size = PREVIEW_SIZE;
    const top = Math.min(Math.max(rect.top + rect.height / 2 - size / 2, 8), window.innerHeight - size - 8);
    const left = Math.max(8, rect.left - size - 12);
    this.preview.style.top = `${top}px`;
    this.preview.style.left = `${left}px`;
    this.preview.hidden = false;
  }

  hidePreview() {
    if (this.preview) this.preview.hidden = true;
  }

  // Rows are rebuilt while the engine streams. If the hovered move is still in the
  // list, move the preview to its new button; otherwise hide it.
  restorePreview() {
    if (!this.hoverFen) return;
    const button = [...this.body.querySelectorAll('[data-fen]')].find(
      (node) => node.dataset.fen === this.hoverFen,
    );
    if (button) this.showPreview(button, this.hoverFen);
    else this.hidePreview();
  }

  // Two probability lines stacked into one column: peers (top) and masters (bottom).
  buildCirclesPair(peerColumn, peerEntry, masterColumn, masterEntry, complete) {
    const wrap = el('div', 'eval-circles-pair');
    const view = this.settings.playRateView;
    if (view === 'peers' || view === 'both') {
      wrap.append(this.buildCircles(peerColumn, peerEntry, complete, 'Lichess'));
    }
    if (view === 'masters' || view === 'both') {
      wrap.append(this.buildCircles(masterColumn, masterEntry, complete, 'Masters'));
    }
    return wrap;
  }

  placeholderCirclesPair() {
    const wrap = el('div', 'eval-circles-pair');
    const view = this.settings.playRateView;
    if (view === 'peers' || view === 'both') wrap.append(placeholderCircles());
    if (view === 'masters' || view === 'both') wrap.append(placeholderCircles());
    return wrap;
  }

  // Circles are scaled against the most probable move in the position, so that
  // move always shows all DOTS filled.
  // column is the column value ({ source, topProbability }); entry is this line's value.
  buildCircles(column, entry, complete, databaseName = 'Masters') {
    if (!complete) return placeholderCircles();
    const hasToken = Boolean(this.settings.token);
    const wrap = el('div', 'eval-circles-wrap');
    const circles = el('span', 'eval-circles');
    wrap.append(circles, sourceSlot(entry?.source, databaseName, entry?.games, hasToken));
    // A zero probability means the move has no games in the database (for DB
    // entries) or Maia estimated it as never played. Null/undefined means
    // no value exists at all, which is shown as a dash instead of circles.
    if (!entry || entry.probability == null || column?.topProbability == null) {
      circles.append(el('span', 'eval-empty-inline', '—'));
      return wrap;
    }
    const count = entry.probability < 0.01 || !column.topProbability
      ? 0
      : Math.min(DOTS, Math.max(1, Math.round((entry.probability / column.topProbability) * DOTS)));
    const gamesLabel = databaseName === 'Masters' ? 'master games' : 'peer games';
    circles.setAttribute('role', 'img');
    circles.setAttribute('aria-label', `Probability ${count} of ${DOTS}`);
    attachTip(circles, [entry.probability < 0.01 ? `< 1% of ${gamesLabel}` : `${formatPercent(entry.probability)} of ${gamesLabel}`]);
    const onClass = databaseName === 'Masters' ? 'eval-dot eval-dot-on eval-dot-master' : 'eval-dot eval-dot-on';
    for (let i = 0; i < DOTS; i += 1) {
      circles.append(el('span', i < count ? onClass : 'eval-dot'));
    }
    return wrap;
  }

  // column is the chances column value ({ source, moves }); entry is this line's value.
  buildWdl(fen, column, entry, databaseName = 'Lichess') {
    const wrap = el('div', 'eval-wdl-wrap');
    const hasToken = Boolean(this.settings.token);
    if (!entry || !entry.wdl) {
      wrap.append(el('div', 'eval-empty-inline', '—'), sourceSlot(entry?.source, databaseName, entry?.games, hasToken));
      return wrap;
    }
    const mover = sideToMoveOfFen(fen);
    const white = wdlFromWhite(entry.wdl, mover);
    const bar = el('div', 'eval-wdl');
    bar.setAttribute('role', 'img');
    const summary = `White ${formatPercent(white.win)} · Draw ${formatPercent(white.draw)} · Black ${formatPercent(white.loss)}`;
    bar.setAttribute('aria-label', `White win ${formatPercent(white.win)}, draw ${formatPercent(white.draw)}, black win ${formatPercent(white.loss)}`);
    attachTip(bar, summary.split(' · '));
    for (const [key, cls] of [
      ['win', 'eval-wdl-w'],
      ['draw', 'eval-wdl-d'],
      ['loss', 'eval-wdl-b'],
    ]) {
      const segment = el('span', cls);
      segment.style.width = formatPercent(white[key]);
      // Percent text only fits in segments wide enough to hold it.
      if (white[key] >= WDL_LABEL_MIN_SHARE) {
        segment.append(el('span', 'eval-wdl-label', formatPercent(white[key])));
      }
      bar.append(segment);
    }
    wrap.append(bar, sourceSlot(entry?.source, databaseName, entry?.games, hasToken));
    return wrap;
  }
}

export const evalPanel = new EvalPanel();
evalPanel.init();
