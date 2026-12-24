import { StockfishEngine } from './stockfish.js';
import { createDropdown, el, positionPopover, segmentedGroup } from '../ui.js';
import { setSplitEnabled } from '../sidebar-split.js';
import { createEvaluationSummary } from './summary.js';
import { createExplorer } from './explorer.js';
import { createEngineLines } from './engine-lines.js';
import { placeholderCircles } from './shared.js';
import { attachTip, hideTip } from './tooltip.js';
import { formatPercent, wdlFromWhite } from './format.js';
import { boardGrid, sideToMoveOfFen } from '../rules.js';
import {
  LichessError,
  validateLichessToken,
  fetchLichessAccount,
  fetchLichessRatings,
  gameSpeed,
} from './lichess.js';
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

// Smallest Chances share (0-1) whose percent text is drawn inside its bar segment.
const WDL_LABEL_MIN_SHARE = 0.22;

// Outer size of the move preview in pixels, frame included.
const PREVIEW_SIZE = 200;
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

// Fixed-width slot to the right of a value, always present so values stay in
// place. "D" marks a value from the database, "E" one estimated by Maia3 (used
// when the database had too few games). Empty when no value exists.
// The tooltip is a custom one (see showTip).
function sourceSlot(source, databaseName, games = null, hasToken = true) {
  // No source indicators remain after removing Evaluation reference data and
  // database-backed evaluation; keep an empty fixed-width slot for alignment.
  return el('span', 'eval-source-slot');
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
    this.engineLines = createEngineLines({
      elements: { body: this.body },
      getFen: () => this.fen,
      getEnabled: () => this.enabled,
      getMode: () => this.mode,
      getSettings: () => this.settings,
      getView: () => this.view,
      setView: (view) => {
        this.view = view;
      },
      getEngine: () => this.engine,
      ensureEngine: () => (this.engine ??= new StockfishEngine()),
      nextRunId: () => ++this.runId,
      isCurrent: (runId) => runId === this.runId,
      getHiddenErrors: () => this.hiddenErrors,
      maiaRating: () => this.maiaRating(),
      refresh: () => this.render(),
      // Read at call time, so main.js can assign onLinesChange after construction.
      onLinesChange: (lines) => this.onLinesChange?.(lines),
      bindPreview: (...args) => this.bindPreview(...args),
      buildWdl: (...args) => this.buildWdl(...args),
      buildCircles: (...args) => this.buildCircles(...args),
      restorePreview: () => this.restorePreview(),
      errorLine: (message) => this.errorLine(message),
      progressSlot: (view) => this.progressSlot(view),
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
      this.engineLines.clear();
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

  run() {
    return this.engineLines.run();
  }

  // Evaluation Summary: runs the analysis and renders the card (see summary.js).
  runEvaluationSummary() {
    return this.summary.run();
  }

  // Evaluation Summary card (see summary.js).
  renderEvaluationSummary() {
    this.summary.render();
  }

  render() {
    // Rows are replaced here, so a tooltip on a removed node would never get its mouseleave.
    hideTip();
    this.engineLines.notifyLines();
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

    this.engineLines.render();
  }

  // Fixed-height slot for the analysis bar. It is kept in every state so the
  // rows below do not move when the bar appears or disappears.
  progressSlot(view) {
    const slot = el('div', 'eval-progress-slot');
    if (view?.state === 'searching') slot.append(analysisProgressElement(view.progress ?? 0));
    return slot;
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
