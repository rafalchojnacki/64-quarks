import {
  KEY_PREFIX,
  getBool,
  setBool,
} from './storage.js';
import { createStatePersistence } from './persistence.js';
import { byId } from './dom.js';
import { createBoardEditor } from './board-editor.js';
import { createLichessGames } from './lichess-games.js';
import { createPlayDialog } from './play-dialog.js';
import { Chessground } from '@lichess-org/chessground';
import {
  enPassantPrecedingMove,
  fenOf,
  isCheck as positionInCheck,
  isGameOver as isGameOverPosition,
  isValidFen,
  legalMoves,
  playLegal,
  playUci,
  positionFromFen,
  sideToMoveOfFen,
  START_FEN,
} from './rules.js';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import '@fontsource/geist-mono/600.css';
import '@fontsource/geist-mono/700.css';
import '@fontsource/geist-sans/400.css';
import '@fontsource/geist-sans/500.css';
import '@fontsource/geist-sans/600.css';
import '@fontsource/geist-sans/700.css';
import { EvalPanel } from './eval/panel.js';
import { createAiChallenge, fetchGamePgn, fetchLichessAccount, fetchLichessGames, fetchPlayerSuggestions, LichessError } from './eval/lichess.js';
import { readGameLink } from './eval/game-list.js';
import { createDialog, createDropdown } from './ui.js';
import {
  buildPgn,
  parsePgnGame,
} from './pgn.js';
import { initSidebarSplit } from './sidebar-split.js';
import { initMovesSettings, loadMoveLayout } from './move-layout.js';
import { createMoveList } from './move-list.js';
import { createMoveContextMenu } from './context-menu.js';
import { createTimer } from './timer.js';
import { createMetaPanel, formatTimeControl } from './meta-panel.js';
import { createThemes } from './themes.js';
import { createShortcuts } from './shortcuts.js';
import { createBoardView, engineArrowShapes, SHAPE_BRUSHES } from './board.js';

import {
  MoveTree,
  MOVE_GLYPHS,
  POSITION_GLYPHS,
  findNodeByFen,
} from './tree.js';

const evalPanel = new EvalPanel();
evalPanel.init();

const MOVE_GLYPH_IDS = MOVE_GLYPHS.map((glyph) => glyph.id);
const POSITION_GLYPH_IDS = POSITION_GLYPHS.map((glyph) => glyph.id);

const importBtn = byId('import-btn');
const flipBtn = byId('flip-btn');
const moreBtn = byId('more-btn');
const moreMenu = byId('more-menu');
const clearMovesBtn = document.getElementById('more-clear-moves');
const annotateBtn = document.getElementById('annotate-btn');
const clearAnnotationsBtn = document.getElementById('clear-annotations-btn');
const importDialog = byId('import-dialog');
const importInput = byId('import-input');
const importError = byId('import-error');
const importWarning = byId('import-warning');
const importClose = byId('import-close');
const importConfirm = byId('import-confirm');
const boardEditorBtn = byId('more-board-editor');
const boardEl = byId('board');
const moveIndicator = byId('move-indicator');
const coordsFilesTop = byId('coords-files-top');
const coordsRanksLeft = byId('coords-ranks-left');
const coordsRanksRight = byId('coords-ranks-right');
const coordsFilesBottom = byId('coords-files-bottom');
const navFirst = byId('nav-first');
const navPrev = byId('nav-prev');
const navNext = byId('nav-next');
const navLast = byId('nav-last');
const moveList = document.getElementById('move-list');
const moveSelector = byId('move-selector');
const moveContextMenu = byId('move-context-menu');
const deleteDialog = byId('delete-dialog');
const deleteDialogTitle = byId('delete-dialog-title');
const deleteDialogMessage = byId('delete-dialog-message');
const deleteCancel = byId('delete-cancel');
const deleteConfirm = byId('delete-confirm');

const promotionOverlay = byId('promotion');
const promotionMenu = byId('promotion-menu');

const PROMOTION_PIECES = ['q', 'r', 'b', 'n'];
const PROMOTION_NAMES = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };

let currentFen = START_FEN;
let flipped = false;
let game = null;
const tree = new MoveTree(START_FEN);
let currentNodeId = tree.root.id;
let selectionParentId = null;
let selectionMainChildId = null;
let selectedChildId = null;
let pendingPromotion = null;
let pendingConfirm = null;
// How the move list shows moves: 'inline', 'columns' or 'mixed'.
let moveLayout = loadMoveLayout();
const moveListView = createMoveList({
  elements: { moveList, moveSelector },
  tree,
  getCurrentNodeId: () => currentNodeId,
  getSelectedChildId: () => selectedChildId,
  setSelectedChildId: (id) => {
    selectedChildId = id;
  },
  getMoveLayout: () => moveLayout,
  onGoto: (id) => goto(id),
  onContextMenu: (event, entry) => moveMenu.open(event, entry),
});
let showDests = getBool(`${KEY_PREFIX}showDests`, true);
let showLastMove = getBool(`${KEY_PREFIX}showLastMove`, true);
let showStrips = getBool(`${KEY_PREFIX}showStrips`, true);
const themes = createThemes({
  root: document.documentElement,
  elements: {
    themeButtons: document.querySelectorAll('[data-theme-value]'),
    pieceButtons: document.querySelectorAll('[data-piece-value]'),
  },
  baseUrl: import.meta.env.BASE_URL,
});
const statePersistence = createStatePersistence();

const turnColor = (fen) => (sideToMoveOfFen(fen) === 'w' ? 'white' : 'black');
const orientation = () => (flipped ? 'black' : 'white');

function currentNode() {
  return tree.getNode(currentNodeId) || tree.root;
}

function resetMoveSelection() {
  selectionParentId = null;
  selectionMainChildId = null;
  selectedChildId = null;
}

function syncMoveSelection() {
  const node = currentNode();
  const main = tree.mainChildOf(node);
  const defaultChildId = main ? main.id : node.children[0]?.id || null;

  if (selectionParentId !== node.id || selectionMainChildId !== node.mainChildId) {
    selectionParentId = node.id;
    selectionMainChildId = node.mainChildId;
    selectedChildId = defaultChildId;
  }
  if (!node.children.some((child) => child.id === selectedChildId)) {
    selectedChildId = defaultChildId;
  }
}

const ground = Chessground(boardEl, {
  fen: START_FEN,
  coordinates: false,
  viewOnly: false,
  drawable: { enabled: true, onChange: onShapesChange, brushes: SHAPE_BRUSHES, defaultSnapToValidMove: false },
  movable: {
    free: false,
    showDests: true,
    events: { after: onMove },
  },
  premovable: { enabled: false },
  draggable: { enabled: true, showGhost: true },
  selectable: { enabled: true },
  animation: { enabled: true, duration: 200 },
});

function setTurn(turn) {
  moveIndicator.classList.toggle('turn-white', turn === 'w');
  moveIndicator.classList.toggle('turn-black', turn === 'b');
}

function legalDests() {
  const dests = new Map();
  if (!game || isGameOverPosition(game)) return dests;
  for (const move of legalMoves(game)) {
    const targets = dests.get(move.from);
    if (targets) targets.push(move.to);
    else dests.set(move.from, [move.to]);
  }
  return dests;
}

function saveState() {
  statePersistence.save({ tree, currentNodeId, flipped });
}

// Called by the board whenever the user draws or clears shapes. They are stored on the current node.
function onShapesChange(shapes) {
  const node = currentNode();
  if (!node) return;
  if (shapes.length) node.shapes = shapes.map((shape) => ({ ...shape }));
  else delete node.shapes;
  saveState();
}

const boardView = createBoardView({
  elements: {
    board: boardEl,
    coordsFilesTop, coordsRanksLeft, coordsRanksRight, coordsFilesBottom,
    arrowTailDefs: document.getElementById('arrow-tail-defs'),
    stripTop: document.getElementById('strip-top'),
    stripBottom: document.getElementById('strip-bottom'),
    main: document.querySelector('main'),
  },
});

// Remaining time of `side`: the clock recorded after its most recent move on the path.
function clockOnPath(node, side) {
  for (let current = node; current; current = tree.parentOf(current)) {
    if (current.color === side && typeof current.clock === 'number') return current.clock;
  }
  return null;
}

function refresh() {
  const entry = currentNode();
  currentFen = entry.fen;
  syncMoveSelection();
  const ori = orientation();
  const turn = turnColor(currentFen);
  ground.setShapes(entry.shapes ? entry.shapes.map((shape) => ({ ...shape })) : []);
  ground.set({
    fen: currentFen,
    orientation: ori,
    turnColor: turn,
    check: game ? positionInCheck(game) : false,
    lastMove: showLastMove && entry && entry.from ? [entry.from, entry.to] : undefined,
    movable: {
      free: false,
      color: turn,
      dests: legalDests(),
      showDests,
    },
  });
  boardView.renderCoords(ori);
  boardView.renderPlayerStrips({
    turn: turn === 'white' ? 'w' : 'b',
    orientation: ori,
    fen: entry.fen,
    showStrips,
    clockOf: (side) => clockOnPath(entry, side),
  });
  setTurn(turn === 'white' ? 'w' : 'b');
  navFirst.disabled = entry.id === tree.root.id;
  navPrev.disabled = entry.id === tree.root.id;
  navNext.disabled = !entry.children.length;
  navLast.disabled = !tree.mainChildOf(entry);
  if (clearMovesBtn) clearMovesBtn.disabled = tree.root.children.length === 0 && currentFen === START_FEN;
  if (annotateBtn) annotateBtn.disabled = currentNode() === tree.root;
  if (clearAnnotationsBtn) clearAnnotationsBtn.disabled = !tree.hasAnnotations();
  moveListView.render();
  moveListView.renderSelector();
  moveListView.ensureActiveVisible();
  const ancestorFens = [];
  let ancestor = currentNode();
  while (ancestor) {
    ancestorFens.unshift(ancestor.fen);
    ancestor = tree.parentOf(ancestor);
  }
  evalPanel.setFen(currentFen, ancestorFens, tree.root?.metadata?.TimeControl ?? null);
  metaPanel.render();
  if (shareDialog && !shareDialog.hidden) updateShareDialog();
  saveState();
}

function goto(id) {
  const entry = tree.getNode(id);
  if (!entry) return;
  currentNodeId = id;
  currentFen = entry.fen;
  game = positionFromFen(currentFen);
  refresh();
}

function gotoSelectedChild() {
  const candidates = tree.orderedChildren(currentNode());
  if (!candidates.length) return;
  const target = candidates.find((child) => child.id === selectedChildId) || candidates[0];
  goto(target.id);
}

navFirst.addEventListener('click', () => goto(tree.root.id));
navPrev.addEventListener('click', () => {
  const parent = tree.parentOf(currentNode());
  if (parent) goto(parent.id);
});
navNext.addEventListener('click', () => {
  gotoSelectedChild();
});
navLast.addEventListener('click', () => {
  let last = currentNode();
  while (tree.mainChildOf(last)) last = tree.mainChildOf(last);
  goto(last.id);
});

function commitMove(move, moveNumber, color) {
  const parent = currentNode();
  const existing = parent.children.find(
    (child) => child.from === move.from && child.to === move.to && child.promotion === (move.promotion || null),
  );
  if (existing) {
    goto(existing.id);
    return;
  }
  const entry = tree.addChild(parent, {
    fen: fenOf(game),
    san: move.san,
    from: move.from,
    to: move.to,
    promotion: move.promotion || null,
    moveNumber,
    color,
    moveGlyph: null,
    positionGlyph: null,
    engineEval: null,
    comment: '',
  });
  tree.reindex();
  currentNodeId = entry.id;
  currentFen = fenOf(game);
  refresh();
}

// Plays a UCI line from the current position. Moves already in the move list are
// reused; the last move of the line becomes the current one.
function playUciLine(ucis) {
  for (const uci of ucis) {
    game = positionFromFen(currentFen);
    const move = game ? playUci(game, uci) : null;
    if (!move) break;
    commitMove(move, move.moveNumber, move.color);
  }
}

evalPanel.onPickLine = playUciLine;
evalPanel.onLinesChange = (lines) => ground.setAutoShapes(engineArrowShapes(lines));

function toggleMoveGlyph(entry, glyphId) {
  if (tree.toggleMoveGlyph(entry, glyphId)) refresh();
}

function togglePositionGlyph(entry, glyphId) {
  if (tree.togglePositionGlyph(entry, glyphId)) refresh();
}

const moveMenu = createMoveContextMenu({
  root: moveContextMenu,
  tree,
  getPanel: () => moveList?.closest('.movies-section') ?? null,
  onChange: refresh,
  onDelete: (entry) => deleteMove(entry),
});

const confirmModal = createDialog({
  root: deleteDialog,
  initialFocus: () => deleteConfirm,
  onClose: () => {
    pendingConfirm = null;
  },
});

function closeDeleteDialog() {
  confirmModal.close();
}

// Shows the shared confirm dialog; onConfirm runs only if the user confirms.
function openConfirmDialog({ title, message, label, onConfirm }) {
  pendingConfirm = onConfirm;
  deleteDialogTitle.textContent = title;
  deleteDialogMessage.textContent = message;
  deleteConfirm.textContent = label;
  confirmModal.open();
}

function performDelete(entry) {
  const parent = tree.parentOf(entry);
  if (!parent) return;
  const activeWasDeleted = tree.isInSubtree(entry, currentNode());
  tree.deleteSubtree(entry);
  if (activeWasDeleted) {
    currentNodeId = parent.id;
    currentFen = parent.fen;
    game = positionFromFen(currentFen);
  }
  refresh();
}

function deleteMove(entry) {
  const count = tree.countSubtree(entry);
  if (count === 1) {
    performDelete(entry);
    return;
  }
  openConfirmDialog({
    title: 'Delete moves?',
    message: `Delete ${entry.san} and ${count - 1} move${count === 2 ? '' : 's'} that follow it?`,
    label: 'Delete',
    onConfirm: () => performDelete(entry),
  });
}

function clearAnnotations() {
  tree.clearAnnotations();
  refresh();
}

// Clears the board and all moves, returning to the starting position.
function resetGame() {
  currentFen = START_FEN;
  game = positionFromFen(START_FEN);
  tree.reset(START_FEN);
  currentNodeId = tree.root.id;
  moveListView.resetScroll();
  resetMoveSelection();
  evalPanel.startEvaluationSession();
  evalPanel.setExplorerLichessSpeed('all', { run: false });
  refresh();
}

function onMove(orig, dest) {
  if (!game) {
    refresh();
    return;
  }

  const candidates = legalMoves(game).filter(
    (move) => move.from === orig && move.to === dest,
  );

  if (!candidates.length) {
    refresh();
    return;
  }

  if (candidates.some((move) => move.promotion)) {
    // Leave the board as chessground already moved the pawn to `dest` while the
    // picker is open. refresh() (on cancel) or commitMove() (on choice) resets it.
    openPromotion(orig, dest, candidates[0].color);
    return;
  }

  const move = playLegal(game, { from: orig, to: dest });
  if (!move) {
    refresh();
    return;
  }
  commitMove(move, move.moveNumber, move.color);
}

function openPromotion(orig, dest, color) {
  pendingPromotion = { orig, dest, color };
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'promotion-close';
  cancelBtn.title = 'Cancel';
  cancelBtn.setAttribute('aria-label', 'Cancel promotion');
  cancelBtn.textContent = '\u00d7';
  cancelBtn.addEventListener('click', cancelPromotion);
  promotionMenu.replaceChildren(
    ...PROMOTION_PIECES.map((piece) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = PROMOTION_NAMES[piece];
      btn.setAttribute('aria-label', PROMOTION_NAMES[piece]);
      const img = document.createElement('img');
      img.src = `${import.meta.env.BASE_URL}piece/${themes.getPieceSet()}/${color}${piece.toUpperCase()}.svg`;
      img.alt = PROMOTION_NAMES[piece];
      btn.appendChild(img);
      btn.addEventListener('click', () => completePromotion(piece));
      return btn;
    }),
    cancelBtn,
  );
  promotionOverlay.hidden = false;
  positionPromotionMenu(dest);
}

// Places the picker beside the promotion square: a vertical column in the square's
// file, opening toward the centre of the board, clamped to the viewport.
function positionPromotionMenu(dest) {
  const boardRect = boardEl.getBoundingClientRect();
  const size = boardRect.width / 8;
  const file = dest.charCodeAt(0) - 'a'.charCodeAt(0);
  const rank = Number(dest[1]) - 1;
  const flippedView = orientation() === 'black';
  const col = flippedView ? 7 - file : file;
  const row = flippedView ? rank : 7 - rank;
  const squareLeft = boardRect.left + col * size;
  const squareTop = boardRect.top + row * size;

  const menuRect = promotionMenu.getBoundingClientRect();
  const margin = 8;
  const openDown = row < 4;
  const idealTop = openDown ? squareTop : squareTop + size - menuRect.height;
  const idealLeft = squareLeft + size / 2 - menuRect.width / 2;
  const left = Math.min(Math.max(idealLeft, margin), window.innerWidth - menuRect.width - margin);
  const top = Math.min(Math.max(idealTop, margin), window.innerHeight - menuRect.height - margin);
  promotionMenu.style.left = `${left}px`;
  promotionMenu.style.top = `${top}px`;
}

// Dismisses the picker and restores the board to the current position, so the pawn
// returns to its origin square.
function cancelPromotion() {
  closePromotion();
  refresh();
}

function closePromotion() {
  pendingPromotion = null;
  promotionOverlay.hidden = true;
  promotionMenu.replaceChildren();
}

function completePromotion(piece) {
  if (!pendingPromotion) return;
  const { orig, dest } = pendingPromotion;
  closePromotion();
  const move = game ? playLegal(game, { from: orig, to: dest, promotion: piece }) : null;
  if (!move) {
    refresh();
    return;
  }
  commitMove(move, move.moveNumber, move.color);
}

function importFen(fen) {
  const trimmed = fen.trim();
  if (!isValidFen(trimmed)) return false;
  const parsed = positionFromFen(trimmed);
  if (!parsed) return false;
  const color = trimmed.split(/\s+/)[1];
  currentFen = trimmed;
  game = parsed;
  flipped = color === 'b';
  // With en passant possible, the double pawn push that allowed it is shown as the last
  // move: the tree starts before the push and the imported position follows it.
  const preceding = enPassantPrecedingMove(trimmed);
  if (preceding) {
    tree.reset(preceding.fen);
    const entry = tree.addChild(tree.root, {
      fen: trimmed,
      san: preceding.move.san,
      from: preceding.move.from,
      to: preceding.move.to,
      promotion: null,
      moveNumber: preceding.move.moveNumber,
      color: preceding.move.color,
      moveGlyph: null,
      positionGlyph: null,
      engineEval: null,
      comment: '',
    });
    tree.reindex();
    currentNodeId = entry.id;
  } else {
    tree.reset(trimmed);
    currentNodeId = tree.root.id;
  }
  moveListView.resetScroll();
  resetMoveSelection();
  evalPanel.startEvaluationSession();
  refresh();
  return true;
}

// A game link from a Game Databases game list (see game-list.js) loads its game in
// this tab, at the listed position. This tab was opened for that game, so replacing
// the saved state is expected. The parameters are removed at once, so a reload does not
// load the game again over the work done since.
function openGameLink() {
  const link = readGameLink(window.location.search);
  if (!link) return;
  history.replaceState(null, '', window.location.pathname);
  fetchGamePgn({ source: link.source, id: link.id, token: evalPanel.settings.token })
    .then((pgn) => {
      if (!importPgn(pgn)) throw new Error('game PGN could not be read');
      const node = findNodeByFen(tree.root, link.fen);
      if (node) goto(node.id);
    })
    .catch((error) => {
      console.warn('Game link failed:', error);
      openImportDialog();
      importError.textContent = 'Could not load the game.';
      importError.hidden = false;
    });
}

function importPgn(pgn, playerColor = null) {
  const parsed = parsePgnGame(pgn);
  if (!parsed) return false;
  try {
    tree.setRoot(parsed.tree.root);
    currentNodeId = parsed.end.id;
    moveListView.resetScroll();
    currentFen = parsed.end.fen;
    game = positionFromFen(parsed.end.fen);
    if (playerColor) {
      flipped = playerColor === 'black';
    } else {
      flipped = tree.root.fen.split(/\s+/)[1] === 'b';
    }
    resetMoveSelection();
    evalPanel.startEvaluationSession();
    refresh();
    return true;
  } catch {
    return false;
  }
}

const importModal = createDialog({
  root: importDialog,
  initialFocus: () => importInput,
  onOpen: () => importBtn.setAttribute('aria-expanded', 'true'),
  onClose: () => {
    importError.hidden = true;
    importBtn.setAttribute('aria-expanded', 'false');
  },
});

function closeImportDialog() {
  importModal.close();
}

function openImportDialog() {
  importInput.value = '';
  importError.hidden = true;
  const willOverride = tree.root.children.length > 0 || currentFen !== START_FEN;
  importWarning.hidden = !willOverride;
  importModal.open();
}

createLichessGames({
  elements: {
    button: document.getElementById('games-btn'),
    dialog: document.getElementById('games-dialog'),
    close: document.getElementById('games-close'),
    warning: document.getElementById('games-warning'),
    status: document.getElementById('games-status'),
    more: document.getElementById('games-more'),
    list: document.getElementById('games-list'),
    filters: document.getElementById('games-filters'),
  },
  createDialog,
  Chessground,
  getSettings: () => evalPanel.settings,
  updateSettings: (patch) => evalPanel.updateSettings?.(patch),
  getAnalysisState: () => ({
    willOverride: tree.root.children.length > 0 || currentFen !== START_FEN,
  }),
  fetchLichessGames,
  fetchLichessAccount,
  fetchPlayerSuggestions,
  LichessError,
  formatTimeControl,
  onImportGame: (pgn, ownerColor) => importPgn(pgn, ownerColor),
});

createPlayDialog({
  elements: {
    button: byId('play-position-btn'),
    dialog: byId('play-dialog'),
    close: byId('play-close'),
    platform: byId('play-platform'),
    side: byId('play-side'),
    lichessNote: byId('play-lichess-note'),
    maiaWrap: byId('play-maia'),
    maiaButton: byId('play-maia-btn'),
    maiaLabel: byId('play-maia-label'),
    maiaList: byId('play-maia-list'),
    error: byId('play-error'),
    start: byId('play-start'),
  },
  createDialog,
  getFen: () => currentFen,
  getToken: () => evalPanel.settings?.token || '',
  createAiChallenge,
  getPieceSet: () => themes.getPieceSet(),
  baseUrl: import.meta.env.BASE_URL,
});

const boardEditor = createBoardEditor({
  elements: {
    dialog: document.getElementById('board-editor-dialog'),
    close: document.getElementById('board-editor-close'),
    boardEl: document.getElementById('board-editor-board'),
    palette: document.getElementById('board-editor-palette'),
    eraseBtn: document.getElementById('board-editor-erase'),
    sideInputs: [...document.querySelectorAll('input[name="board-editor-side"]')],
    castleBoxes: [...document.querySelectorAll('#board-editor-dialog [data-castle]')],
    fenInput: document.getElementById('board-editor-fen'),
    epBtn: document.getElementById('board-editor-ep-btn'),
    epLabel: document.getElementById('board-editor-ep-label'),
    epList: document.getElementById('board-editor-ep-list'),
    warning: document.getElementById('board-editor-warning'),
    error: document.getElementById('board-editor-error'),
    startBtn: document.getElementById('board-editor-start'),
    clearBtn: document.getElementById('board-editor-clear'),
    analyzeBtn: document.getElementById('board-editor-analyze'),
  },
  Chessground,
  createDialog,
  createDropdown,
  getPieceSet: () => themes.getPieceSet(),
  getAnalysisState: () => ({
    fen: currentFen,
    willOverride: tree.root.children.length > 0 || currentFen !== START_FEN,
  }),
  onAnalyze: (fen) => importFen(fen),
});

function importText() {
  const text = importInput.value.trim();
  if (importFen(text) || importPgn(text)) {
    closeImportDialog();
  } else {
    importError.hidden = false;
  }
}

promotionOverlay.addEventListener('click', (event) => {
  if (event.target === promotionOverlay) cancelPromotion();
});

importClose.addEventListener('click', closeImportDialog);
importConfirm.addEventListener('click', importText);
importDialog.addEventListener('click', (event) => {
  if (event.target === importDialog) closeImportDialog();
});
importInput.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    importText();
  }
});

deleteCancel.addEventListener('click', closeDeleteDialog);
deleteConfirm.addEventListener('click', () => {
  const action = pendingConfirm;
  closeDeleteDialog();
  if (action) action();
});

importBtn.addEventListener('click', openImportDialog);

boardEditorBtn.addEventListener('click', () => {
  closeMoreMenu();
  boardEditor.open();
});

const moreDropdown = createDropdown({ button: moreBtn, menu: moreMenu });

function closeMoreMenu() {
  moreDropdown.close();
}

function flipBoard() {
  flipped = !flipped;
  refresh();
}

flipBtn.addEventListener('click', flipBoard);


// Clearing discards every move, so it always asks first. The menu item is disabled
// when there are no moves, so the confirm dialog is only reachable with moves present.
if (clearMovesBtn) {
  clearMovesBtn.addEventListener('click', () => {
    closeMoreMenu();
    if (tree.root.children.length === 0 && currentFen === START_FEN) return;
    openConfirmDialog({
      title: 'Reset board?',
      message: 'Deletes all moves and resets the board to the starting position. This cannot be undone.',
      label: 'Reset',
      onConfirm: resetGame,
    });
  });
}

if (clearAnnotationsBtn) {
  clearAnnotationsBtn.addEventListener('click', () => {
    openConfirmDialog({
      title: 'Clear all annotations?',
      message: 'This removes all move glyphs, position glyphs, engine eval markers, and comments. This cannot be undone.',
      label: 'Clear',
      onConfirm: clearAnnotations,
    });
  });
}

deleteDialog.addEventListener('click', (event) => {
  if (event.target === deleteDialog) closeDeleteDialog();
});

function applyMoveGlyphShortcut(index) {
  const entry = currentNode();
  const glyphId = MOVE_GLYPH_IDS[index];
  if (!entry.san || glyphId === undefined) return;
  toggleMoveGlyph(entry, glyphId);
  moveMenu.close();
}

function applyPositionGlyphShortcut(index) {
  const entry = currentNode();
  const glyphId = POSITION_GLYPH_IDS[index];
  if (!entry.san || glyphId === undefined) return;
  togglePositionGlyph(entry, glyphId);
  moveMenu.close();
}

createShortcuts({
  actions: {
    isMoveMenuOpen: () => moveMenu.isOpen(),
    closeMoveMenu: () => moveMenu.close(),
    isPromotionPending: () => Boolean(pendingPromotion),
    cancelPromotion,
    openImport: openImportDialog,
    toggleEval: () => evalPanel.toggleEnabled(),
    flipBoard,
    applyMoveGlyph: applyMoveGlyphShortcut,
    applyPositionGlyph: applyPositionGlyphShortcut,
    timerStart: () => {
      if (!timer.isRunning()) timer.start();
    },
    timerPause: () => timer.pause(),
    timerRestart: () => timer.restart(),
    timerReset: () => timer.reset(),
    timerTogglePanel: () => timer.togglePanel(),
    goParent: () => {
      const parent = tree.parentOf(currentNode());
      if (parent) goto(parent.id);
    },
    goChild: () => gotoSelectedChild(),
    cycleMove: (delta) => moveListView.cycleSelection(delta),
  },
});

// Same menu as right-clicking a move, for the current move. The root position has no move to annotate.
if (annotateBtn) {
  annotateBtn.addEventListener('click', (event) => {
    const entry = currentNode();
    if (entry === tree.root) return;
    moveMenu.open(event, entry);
  });
}

const shareBtn = document.getElementById('share-btn');
const shareDialog = document.getElementById('share-dialog');
const shareFenInput = document.getElementById('share-fen-input');
const sharePgnInput = document.getElementById('share-pgn-input');
const shareFenCopy = document.getElementById('share-fen-copy');
const shareFenDownload = document.getElementById('share-fen-download');
const sharePgnCopy = document.getElementById('share-pgn-copy');
const sharePgnDownload = document.getElementById('share-pgn-download');
const sharePgnVariations = document.getElementById('share-pgn-variations');
const sharePgnAnnotations = document.getElementById('share-pgn-annotations');
const shareClose = document.getElementById('share-close');
[shareFenInput, sharePgnInput].forEach((input) => {
  if (!input) return;
  input.addEventListener('click', () => input.select());
  input.addEventListener('focus', () => input.select());
});

function copyTextFallback(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  return ok;
}

function sharePgnOptions() {
  return {
    includeVariations: sharePgnVariations ? sharePgnVariations.checked : true,
    includeAnnotations: sharePgnAnnotations ? sharePgnAnnotations.checked : true,
  };
}

function updateShareDialog() {
  if (!shareDialog) return;
  if (shareFenInput) shareFenInput.value = currentFen;
  if (sharePgnInput) sharePgnInput.value = buildPgn(tree, sharePgnOptions());
}

const shareModal = shareDialog
  ? createDialog({
    root: shareDialog,
    onOpen: () => shareBtn?.setAttribute('aria-expanded', 'true'),
    onClose: () => shareBtn?.setAttribute('aria-expanded', 'false'),
  })
  : null;

function openShareDialog() {
  if (!shareModal) return;
  if (sharePgnVariations) sharePgnVariations.checked = true;
  if (sharePgnAnnotations) sharePgnAnnotations.checked = true;
  updateShareDialog();
  shareModal.open();
}

function closeShareDialog() {
  shareModal?.close();
}

function downloadText(filename, content, type) {
  const blob = new Blob([`${content}\n`], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function copyText(text, failureMessage) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    if (!copyTextFallback(text)) {
      window.alert(failureMessage);
    }
  }
}

if (shareBtn) {
  shareBtn.addEventListener('click', openShareDialog);
}

if (shareClose) {
  shareClose.addEventListener('click', closeShareDialog);
}

if (shareDialog) {
  shareDialog.addEventListener('click', (event) => {
    if (event.target === shareDialog) closeShareDialog();
  });
}

if (sharePgnVariations) {
  sharePgnVariations.addEventListener('change', updateShareDialog);
}

if (sharePgnAnnotations) {
  sharePgnAnnotations.addEventListener('change', updateShareDialog);
}

if (shareFenCopy) {
  shareFenCopy.addEventListener('click', () => {
    copyText(shareFenInput ? shareFenInput.value : currentFen, 'Could not copy the position to the clipboard.');
  });
}

if (sharePgnCopy) {
  sharePgnCopy.addEventListener('click', () => {
    const pgn = buildPgn(tree, sharePgnOptions());
    if (sharePgnInput) sharePgnInput.value = pgn;
    copyText(pgn, 'Could not copy the PGN to the clipboard.');
  });
}

if (shareFenDownload) {
  shareFenDownload.addEventListener('click', () => {
    downloadText('position.fen', shareFenInput ? shareFenInput.value : currentFen, 'text/plain');
  });
}

if (sharePgnDownload) {
  sharePgnDownload.addEventListener('click', () => {
    const pgn = buildPgn(tree, sharePgnOptions());
    if (sharePgnInput) sharePgnInput.value = pgn;
    downloadText('game.pgn', pgn, 'application/x-chess-pgn');
  });
}

const timer = createTimer({
  elements: {
    display: document.getElementById('timer-display'),
    toggle: document.getElementById('timer-toggle'),
    panel: document.getElementById('timer-panel'),
    startPause: document.getElementById('timer-startpause'),
    reset: document.getElementById('timer-reset'),
    restart: document.getElementById('timer-restart'),
  },
});


const settingsToggle = document.getElementById('settings-toggle');
const settingsMenu = document.getElementById('settings-menu');
const showDestsInput = document.getElementById('setting-show-dests');
const showLastMoveInput = document.getElementById('setting-show-last-move');
const showStripsInput = document.getElementById('setting-show-strips');
const metaPanelEl = document.getElementById('meta-panel');
const metaPanel = createMetaPanel({
  elements: { panel: metaPanelEl },
  getMetadata: () => tree.root?.metadata || {},
});

createDropdown({
  button: settingsToggle,
  menu: settingsMenu,
  onOpen: () => {
    settingsToggle.setAttribute('aria-pressed', 'true');
    settingsToggle.title = 'Hide settings';
  },
  onClose: () => {
    settingsToggle.setAttribute('aria-pressed', 'false');
    settingsToggle.title = 'Settings';
  },
});

// Collapsible, accordion-style groups inside the settings menu.
// No group is expanded by default; expanding one collapses the others.
const settingsGroups = Array.from(document.querySelectorAll('.settings-group'));
function setSettingsGroupExpanded(group, expanded) {
  const header = group.querySelector('.settings-group-toggle');
  const body = group.querySelector('.settings-group-body');
  if (!header || !body) return;
  header.setAttribute('aria-expanded', String(expanded));
  body.hidden = !expanded;
  group.classList.toggle('is-expanded', expanded);
}
settingsGroups.forEach((group) => {
  const header = group.querySelector('.settings-group-toggle');
  if (!header) return;
  header.addEventListener('click', () => {
    const wasExpanded = header.getAttribute('aria-expanded') === 'true';
    settingsGroups.forEach((g) => setSettingsGroupExpanded(g, false));
    if (!wasExpanded) setSettingsGroupExpanded(group, true);
  });
});

if (showDestsInput) {
  showDestsInput.checked = showDests;
  showDestsInput.closest('.settings-item')?.setAttribute('aria-checked', String(showDests));
}

if (showStripsInput) {
  showStripsInput.checked = showStrips;
  showStripsInput.closest('.settings-item')?.setAttribute('aria-checked', String(showStrips));
  showStripsInput.addEventListener('change', () => {
    showStripsInput.closest('.settings-item')?.setAttribute('aria-checked', String(showStripsInput.checked));
    showStrips = showStripsInput.checked;
    setBool(`${KEY_PREFIX}showStrips`, showStrips);
    refresh();
  });
}

if (showLastMoveInput) {
  showLastMoveInput.checked = showLastMove;
  showLastMoveInput.closest('.settings-item')?.setAttribute('aria-checked', String(showLastMove));
}

const aboutToggle = document.getElementById('settings-about-toggle');
const aboutMore = document.querySelector('.settings-legal-more');
if (aboutToggle && aboutMore) {
  aboutToggle.addEventListener('click', (e) => {
    e.preventDefault();
    const expanded = !aboutMore.hidden;
    aboutMore.hidden = expanded;
    aboutToggle.textContent = expanded ? 'Show full notice' : 'Show less';
  });
}

if (showDestsInput) {
  showDestsInput.addEventListener('change', () => {
    showDestsInput.closest('.settings-item')?.setAttribute('aria-checked', String(showDestsInput.checked));
    showDests = showDestsInput.checked;
    setBool(`${KEY_PREFIX}showDests`, showDests);
    refresh();
  });
}

if (showLastMoveInput) {
  showLastMoveInput.addEventListener('change', () => {
    showLastMoveInput.closest('.settings-item')?.setAttribute('aria-checked', String(showLastMoveInput.checked));
    showLastMove = showLastMoveInput.checked;
    setBool(`${KEY_PREFIX}showLastMove`, showLastMove);
    refresh();
  });
}


document.addEventListener('click', (event) => {
  // A target removed by a rebuild (glyph pick) is not an outside click.
  if (!event.target.isConnected) return;
  // The Annotate button opens the menu from its own click handler, which runs before this listener.
  if (moveMenu.isOpen() && !moveContextMenu.contains(event.target) && !annotateBtn?.contains(event.target)) {
    moveMenu.close();
  }
});

timer.render();

initSidebarSplit();

function loadState() {
  const saved = statePersistence.load();
  if (!saved) return false;

  tree.setRoot(saved.root);
  currentNodeId = saved.currentNodeId;
  resetMoveSelection();
  currentFen = currentNode().fen;
  game = positionFromFen(currentFen);
  if (!game) return false;
  flipped = saved.flipped;
  return true;
}

if (!loadState()) {
  currentFen = START_FEN;
  game = positionFromFen(START_FEN);
  tree.reset(START_FEN);
  currentNodeId = tree.root.id;
}

// Pending saves are written when the page is hidden or closed, so a debounced save is not lost.
window.addEventListener('pagehide', () => statePersistence.flush());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') statePersistence.flush();
});
initMovesSettings(moveLayout, (value) => {
  moveLayout = value;
  moveListView.render();
});
openGameLink();
refresh();
