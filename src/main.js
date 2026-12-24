import { parsePgn } from 'chessops/pgn';
import { Chessground } from '@lichess-org/chessground';
import {
  fenOf,
  isCheck as positionInCheck,
  isGameOver as isGameOverPosition,
  legalMoves,
  piecesOf,
  playLegal,
  playSan,
  playUci,
  positionFromFen,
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
import { evalPanel } from './eval/panel.js';
import { initSidebarSplit } from './sidebar-split.js';
import { initMovesSettings, loadMoveLayout } from './move-layout.js';

import { fetchLichessAccount, fetchLichessGames, LichessError } from './eval/lichess.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const MOVE_GLYPHS = [
  { id: 1, symbol: '!', name: 'Good move' },
  { id: 2, symbol: '?', name: 'Mistake' },
  { id: 3, symbol: '!!', name: 'Brilliant move' },
  { id: 4, symbol: '??', name: 'Blunder' },
  { id: 5, symbol: '!?', name: 'Interesting move' },
  { id: 6, symbol: '?!', name: 'Dubious move' },
  { id: 7, symbol: '□', name: 'Only move' },
  { id: 22, symbol: '⨀', name: 'Zugzwang' },
];

const POSITION_GLYPHS = [
  { id: 10, symbol: '=', name: 'Equal position' },
  { id: 13, symbol: '∞', name: 'Unclear position' },
  { id: 14, symbol: '⩲', name: 'White is slightly better' },
  { id: 15, symbol: '⩱', name: 'Black is slightly better' },
  { id: 16, symbol: '±', name: 'White is better' },
  { id: 17, symbol: '∓', name: 'Black is better' },
  { id: 18, symbol: '+−', name: 'White is winning' },
  { id: 19, symbol: '−+', name: 'Black is winning' },
];

const MOVE_GLYPH_BY_ID = new Map(MOVE_GLYPHS.map((glyph) => [glyph.id, glyph]));
const POSITION_GLYPH_BY_ID = new Map(POSITION_GLYPHS.map((glyph) => [glyph.id, glyph]));
const MOVE_GLYPH_IDS = MOVE_GLYPHS.map((glyph) => glyph.id);
const POSITION_GLYPH_IDS = POSITION_GLYPHS.map((glyph) => glyph.id);

const importBtn = document.getElementById('import-btn');
const flipBtn = document.getElementById('flip-btn');
const moreBtn = document.getElementById('more-btn');
const moreMenu = document.getElementById('more-menu');
const clearMovesBtn = document.getElementById('more-clear-moves');
const annotateBtn = document.getElementById('annotate-btn');
const clearAnnotationsBtn = document.getElementById('clear-annotations-btn');
const importDialog = document.getElementById('import-dialog');
const importInput = document.getElementById('import-input');
const importError = document.getElementById('import-error');
const importWarning = document.getElementById('import-warning');
const importClose = document.getElementById('import-close');
const importConfirm = document.getElementById('import-confirm');
const gamesBtn = document.getElementById('games-btn');
const gamesDialog = document.getElementById('games-dialog');
const gamesClose = document.getElementById('games-close');
const gamesWarning = document.getElementById('games-warning');
const gamesStatus = document.getElementById('games-status');
const gamesMore = document.getElementById('games-more');
const gamesList = document.getElementById('games-list');
const boardEditorBtn = document.getElementById('more-board-editor');
const boardEditorDialog = document.getElementById('board-editor-dialog');
const boardEditorClose = document.getElementById('board-editor-close');
const boardEditorBoardEl = document.getElementById('board-editor-board');
const boardEditorPalette = document.getElementById('board-editor-palette');
const boardEditorEraseBtn = document.getElementById('board-editor-erase');
const boardEditorSideInputs = [...document.querySelectorAll('input[name="board-editor-side"]')];
const boardEditorCastleBoxes = [...document.querySelectorAll('#board-editor-dialog [data-castle]')];
const boardEditorFenInput = document.getElementById('board-editor-fen');
const boardEditorEpBtn = document.getElementById('board-editor-ep-btn');
const boardEditorEpLabel = document.getElementById('board-editor-ep-label');
const boardEditorEpList = document.getElementById('board-editor-ep-list');
const boardEditorEpItems = [...boardEditorEpList.querySelectorAll('.eval-dd-item')];
// The en passant file chosen in the dropdown, or '-' for None.
let boardEditorEp = '-';
const boardEditorWarning = document.getElementById('board-editor-warning');
const boardEditorError = document.getElementById('board-editor-error');
const boardEditorStartBtn = document.getElementById('board-editor-start');
const boardEditorClearBtn = document.getElementById('board-editor-clear');
const boardEditorAnalyzeBtn = document.getElementById('board-editor-analyze');
let lichessGameCount = 10;
const boardEl = document.getElementById('board');
const moveIndicator = document.getElementById('move-indicator');
const coordsFilesTop = document.getElementById('coords-files-top');
const coordsRanksLeft = document.getElementById('coords-ranks-left');
const coordsRanksRight = document.getElementById('coords-ranks-right');
const coordsFilesBottom = document.getElementById('coords-files-bottom');
const navFirst = document.getElementById('nav-first');
const navPrev = document.getElementById('nav-prev');
const navNext = document.getElementById('nav-next');
const navLast = document.getElementById('nav-last');
const moveList = document.getElementById('move-list');
const moveSelector = document.getElementById('move-selector');
const moveContextMenu = document.getElementById('move-context-menu');
const deleteDialog = document.getElementById('delete-dialog');
const deleteDialogTitle = document.getElementById('delete-dialog-title');
const deleteDialogMessage = document.getElementById('delete-dialog-message');
const deleteCancel = document.getElementById('delete-cancel');
const deleteConfirm = document.getElementById('delete-confirm');

const promotionOverlay = document.getElementById('promotion');
const promotionMenu = document.getElementById('promotion-menu');

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
const PROMOTION_PIECES = ['q', 'r', 'b', 'n'];
const PROMOTION_NAMES = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };

let currentFen = START_FEN;
let flipped = false;
let game = null;
let moveTree = createRoot(START_FEN);
let currentNodeId = moveTree.id;
let lastScrolledNodeId = null;
let selectionParentId = null;
let selectionMainChildId = null;
let selectedChildId = null;
let nodeById = new Map();
let parentById = new Map();
let nextNodeId = 1;
let pendingPromotion = null;
let pendingConfirm = null;
let importOverrideConfirmed = false;// How the move list shows moves: 'inline', 'columns' or 'mixed'.
let moveLayout = loadMoveLayout();
let pendingImportChord = false;
let pendingImportChordTimeout = null;
let showDests = localStorage.getItem('64-quarks.showDests') !== 'false';
let showLastMove = localStorage.getItem('64-quarks.showLastMove') !== 'false';
let showStrips = localStorage.getItem('64-quarks.showStrips') !== 'false';
let currentPieces = localStorage.getItem('64-quarks.pieces') || 'staunty';
const STATE_KEY = '64-quarks.state';

const turnColor = (fen) => (fen.trim().split(/\s+/)[1] === 'w' ? 'white' : 'black');
const orientation = () => (flipped ? 'black' : 'white');

function createRoot(fen, metadata = {}) {
  return {
    id: 'root',
    fen,
    san: null,
    from: null,
    to: null,
    promotion: null,
    moveNumber: null,
    color: null,
    moveGlyph: null,
    positionGlyph: null,
    engineEval: null,
    comment: '',
    // Imported PGN tags (Event, White, Result, ...). FEN and SetUp are not
    // stored here because they are derived from the root position.
    metadata,
    children: [],
    mainChildId: null,
  };
}

const DERIVED_TAGS = new Set(['FEN', 'SetUp']);

function metadataFromHeaders(headers) {
  const metadata = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!DERIVED_TAGS.has(key) && typeof value === 'string') metadata[key] = value;
  }
  return metadata;
}

// Reads the tag pairs written in a PGN, honouring \" and \\ escapes in values.
// Only explicit tags are returned; chessops would also fill in default headers.
function parsePgnTags(pgn) {
  const tagLine = /^[ \t]*\[(\w+)[ \t]+"((?:[^"\\\n]|\\.)*)"[ \t]*\][ \t]*$/gm;
  const tags = {};
  for (const match of pgn.matchAll(tagLine)) {
    tags[match[1]] = match[2].replace(/\\(.)/g, '$1');
  }
  return tags;
}

function formatTagValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// Returns the PGN tag lines for the tree: the metadata, plus SetUp/FEN when the
// tree does not start from the standard position. Also returns the termination
// marker, taken from the Result tag when it is a valid result.
function pgnHeaderLines(root) {
  const lines = [];
  if (root.fen !== START_FEN) {
    lines.push('[SetUp "1"]', `[FEN "${root.fen}"]`);
  }
  for (const [key, value] of Object.entries(root.metadata || {})) {
    if (DERIVED_TAGS.has(key)) continue;
    lines.push(`[${key} "${formatTagValue(value)}"]`);
  }
  const result = root.metadata?.Result;
  const termination = ['1-0', '0-1', '1/2-1/2', '*'].includes(result) ? result : '*';
  return { lines, termination };
}

function assemblePgn(lines, movetext, termination) {
  const body = `${movetext} ${termination}`.trim();
  return lines.length ? `${lines.join('\n')}\n\n${body}` : body;
}

function isValidEngineEval(engineEval) {
  if (!engineEval || (engineEval.type !== 'cp' && engineEval.type !== 'mate')) return false;
  if (typeof engineEval.value !== 'number' || !Number.isFinite(engineEval.value)) return false;
  return engineEval.type !== 'mate' || Number.isInteger(engineEval.value);
}

function normalizeAnnotations(node) {
  if (!MOVE_GLYPH_BY_ID.has(node.moveGlyph)) node.moveGlyph = null;
  if (!POSITION_GLYPH_BY_ID.has(node.positionGlyph)) node.positionGlyph = null;
  if (!isValidEngineEval(node.engineEval)) node.engineEval = null;
  if (typeof node.comment !== 'string') node.comment = '';
}

function reindexTree() {
  nodeById = new Map();
  parentById = new Map();
  const visit = (node, parent = null) => {
    normalizeAnnotations(node);
    nodeById.set(node.id, node);
    if (parent) parentById.set(node.id, parent.id);
    if (!Array.isArray(node.children)) node.children = [];
    if (node.children.length && !node.children.some((child) => child.id === node.mainChildId)) {
      node.mainChildId = node.children[0].id;
    }
    if (!node.children.length) node.mainChildId = null;
    node.children.forEach((child) => visit(child, node));
  };
  visit(moveTree);
  while (nodeById.has(`node-${nextNodeId}`)) nextNodeId += 1;
}

function currentNode() {
  return nodeById.get(currentNodeId) || moveTree;
}

function parentOf(node) {
  return nodeById.get(parentById.get(node.id)) || null;
}

function mainChildOf(node) {
  return node.children.find((child) => child.id === node.mainChildId) || null;
}

function orderedChildren(node) {
  const main = mainChildOf(node);
  if (!main) return [...node.children];
  return [main, ...node.children.filter((child) => child.id !== main.id)];
}

function resetMoveSelection() {
  selectionParentId = null;
  selectionMainChildId = null;
  selectedChildId = null;
}

function syncMoveSelection() {
  const node = currentNode();
  const main = mainChildOf(node);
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

function newNodeId() {
  const id = `node-${nextNodeId}`;
  nextNodeId += 1;
  return id;
}

// Chessground's default colors, with slimmer lines (its default lineWidth is 10).
const SHAPE_BRUSHES = {
  green: { key: 'g', color: '#15781B', opacity: 1, lineWidth: 7 },
  red: { key: 'r', color: '#882020', opacity: 1, lineWidth: 7 },
  blue: { key: 'b', color: '#003088', opacity: 1, lineWidth: 7 },
  yellow: { key: 'y', color: '#e68f00', opacity: 1, lineWidth: 7 },
  // Engine lines. Best line is black, the rest grey.
  black: { key: 'bk', color: '#000000', opacity: 1, lineWidth: 7 },
  grey: { key: 'gy', color: '#5f6570', opacity: 1, lineWidth: 7 },
};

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

function span(text) {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

function formatEngineEval(engineEval) {
  if (!isValidEngineEval(engineEval)) return '';
  if (engineEval.type === 'mate') {
    return `#${engineEval.value}`;
  }
  return `${engineEval.value > 0 ? '+' : ''}${engineEval.value.toFixed(2)}`;
}

function parseEngineEval(comment) {
  if (!comment) return null;
  const match = /\[%eval\s+([^\]]+)\]/i.exec(comment);
  if (!match) return null;
  const raw = match[1].trim();
  if (raw.startsWith('#')) {
    const mate = Number(raw.slice(1));
    return Number.isInteger(mate) ? { type: 'mate', value: mate } : null;
  }
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? { type: 'cp', value } : null;
}

// Remaining time from a PGN [%clk h:mm:ss] or [%clk m:ss] comment, in seconds.
function parseClock(comment) {
  if (!comment) return null;
  const match = /\[%clk\s+(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\]/i.exec(comment);
  if (!match) return null;
  const [, hours = '0', minutes, seconds] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

// Free text of a PGN comment, with [%...] commands (eval, clock, ...) removed.
function parseCommentText(comment) {
  if (!comment) return '';
  return comment.replace(/\[%[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
}

// PGN clock tag value for a number of seconds, e.g. 185.5 -> "0:03:05.5".
function formatClockTag(seconds) {
  const tenths = Math.max(0, Math.round(seconds * 10));
  const hours = Math.floor(tenths / 36000);
  const minutes = Math.floor((tenths % 36000) / 600);
  const secs = ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
  return `${hours}:${String(minutes).padStart(2, '0')}:${secs}`;
}

// Clock shown in the player strips: "4:32" or "9.4" under ten seconds.
function formatClockDisplay(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '';
  const total = Math.max(0, seconds);
  if (total < 10) return total.toFixed(1);
  const whole = Math.floor(total);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

function renderCoords(orientation) {
  const horizontal = orientation === 'white' ? FILES : [...FILES].reverse();
  const vertical = orientation === 'white' ? RANKS : [...RANKS].reverse();
  coordsFilesTop.replaceChildren(...horizontal.map(span));
  coordsFilesBottom.replaceChildren(...horizontal.map(span));
  coordsRanksLeft.replaceChildren(...vertical.map(span));
  coordsRanksRight.replaceChildren(...vertical.map(span));
}

function setTurn(turn) {
  moveIndicator.classList.toggle('turn-white', turn === 'w');
  moveIndicator.classList.toggle('turn-black', turn === 'b');
}

function isValidFen(fen) {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4 || parts.length > 6) return false;

  const ranks = parts[0].split('/');
  if (ranks.length !== 8) return false;

  for (const rank of ranks) {
    let count = 0;
    for (const ch of rank) {
      if (/[1-8]/.test(ch)) count += Number(ch);
      else if (/[prnbqkPRNBQK]/.test(ch)) count += 1;
      else return false;
    }
    if (count !== 8) return false;
  }

  if (!/^[wb]$/.test(parts[1])) return false;
  if (!/^(KQ?k?q?|Q?k?q?|k?q?|-)$/.test(parts[2])) return false;
  if (!/^(-|[a-h][36])$/.test(parts[3])) return false;

  if (parts.length > 4 && !/^\d+$/.test(parts[4])) return false;
  if (parts.length > 5 && !/^\d+$/.test(parts[5])) return false;

  return true;
}

function isCheck(fen) {
  const field = fen.trim().split(/\s+/)[3] || '';
  return /[kK]/.test(field);
}

function makeGame(fen) {
  return positionFromFen(fen);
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
  try {
    sessionStorage.setItem(
      STATE_KEY,
      JSON.stringify({ moveTree, currentNodeId, flipped }),
    );
  } catch {
    /* ignore storage errors */
  }
}

// Called by the board whenever the user draws or clears shapes. They are stored on the current node.
function onShapesChange(shapes) {
  const node = currentNode();
  if (!node) return;
  if (shapes.length) node.shapes = shapes.map((shape) => ({ ...shape }));
  else delete node.shapes;
  saveState();
}

// Engine lines are drawn as grey arrows, with the same brush as drawn arrows.
// No per-shape width: a custom width would rename the arrowhead marker and lose its styling.
function engineArrowShapes(lines) {
  return lines.slice(0, 6).flatMap((line, index) => {
    const uci = line.pv[0];
    if (!uci) return [];
    return [
      {
        orig: uci.slice(0, 2),
        dest: uci.slice(2, 4),
        brush: index === 0 ? 'black' : 'grey',
      },
    ];
  });
}

// Each arrow's shaft fades in from a lighter tint at its tail to its brush color at the head.
// Chessground draws arrows as flat-colored lines, so one gradient per arrow is kept in sync
// with the line's own x1,y1 (tail) and x2,y2 (head) coordinates.
// Maps each brush color to its name. The name picks the theme.css colors for light and dark pages.
const ARROW_BRUSH_NAMES = {
  '#15781B': 'green',
  '#882020': 'red',
  '#003088': 'blue',
  '#e68f00': 'yellow',
  '#000000': 'black',
  '#5f6570': 'grey',
};
const arrowTailDefs = document.getElementById('arrow-tail-defs');
const SVG_NS = 'http://www.w3.org/2000/svg';

function paintArrowTails() {
  const lines = [...boardEl.querySelectorAll('.cg-shapes line')];
  lines.forEach((line, index) => {
    // Remember the brush color, since the stroke attribute is replaced below.
    const base = line.dataset.base ?? line.getAttribute('stroke');
    if (!base) return;
    line.dataset.base = base;

    const id = `arrow-tail-${index}`;
    let gradient = arrowTailDefs.querySelector(`#${id}`);
    if (!gradient) {
      gradient = document.createElementNS(SVG_NS, 'linearGradient');
      gradient.id = id;
      gradient.setAttribute('gradientUnits', 'userSpaceOnUse');
      for (const offset of ['0', '1']) {
        const stop = document.createElementNS(SVG_NS, 'stop');
        stop.setAttribute('offset', offset);
        stop.setAttribute('stop-opacity', '1');
        gradient.appendChild(stop);
      }
      arrowTailDefs.appendChild(gradient);
    }
    gradient.setAttribute('x1', line.getAttribute('x1'));
    gradient.setAttribute('y1', line.getAttribute('y1'));
    gradient.setAttribute('x2', line.getAttribute('x2'));
    gradient.setAttribute('y2', line.getAttribute('y2'));
    const [tailStop, headStop] = gradient.querySelectorAll('stop');
    // Colors come from theme.css (per page theme), selected by the brush name.
    const name = ARROW_BRUSH_NAMES[base] ?? 'grey';
    tailStop.setAttribute('class', `arrow-tail arrow-${name}`);
    headStop.setAttribute('class', `arrow-head arrow-${name}`);
    line.setAttribute('stroke', `url(#${id})`);
    line.setAttribute('opacity', '1');
  });
  while (arrowTailDefs.children.length > lines.length) arrowTailDefs.lastElementChild.remove();
}

// Chessground redraws its shapes on its own (while dragging, on moves, on setShapes),
// so the tails are repainted whenever arrow lines change.
const arrowObserver = new MutationObserver(() => {
  arrowObserver.disconnect();
  paintArrowTails();
  observeArrows();
});
function observeArrows() {
  arrowObserver.observe(boardEl, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['x1', 'y1', 'x2', 'y2', 'stroke', 'opacity'],
  });
}
observeArrows();

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const CAPTURE_ORDER = ['q', 'r', 'b', 'n', 'p'];
const playerStrips = {
  top: { el: document.getElementById('strip-top') },
  bottom: { el: document.getElementById('strip-bottom') },
};
const mainEl = document.querySelector('main');

// Per side, the piece types it has more of on the board than its opponent, as
// { type: count }. Counted from the position, so promotions, en passant and
// captures on any path are reflected without special cases. Keys are colours.
function surplusOf(fen) {
  const pos = positionFromFen(fen);
  const totals = { w: {}, b: {} };
  for (const { color, type } of pos ? piecesOf(pos) : []) {
    totals[color][type] = (totals[color][type] || 0) + 1;
  }
  const surplus = { w: {}, b: {} };
  for (const type of CAPTURE_ORDER) {
    const diff = (totals.w[type] || 0) - (totals.b[type] || 0);
    if (diff > 0) surplus.w[type] = diff;
    else if (diff < 0) surplus.b[type] = -diff;
  }
  return surplus;
}

const materialOf = (counts) =>
  Object.entries(counts).reduce((sum, [type, count]) => sum + PIECE_VALUES[type] * count, 0);

// Remaining time of `side`: the clock recorded after its most recent move on the path.
function clockOnPath(node, side) {
  for (let current = node; current; current = parentOf(current)) {
    if (current.color === side && typeof current.clock === 'number') return current.clock;
  }
  return null;
}

function renderPlayerStrip(strip, side, node, surplus, turn) {
  const opponent = side === 'w' ? 'b' : 'w';
  const items = [];
  for (const type of CAPTURE_ORDER) {
    for (let i = 0; i < (surplus[side][type] || 0); i += 1) {
      const icon = document.createElement('span');
      icon.className = 'strip-piece';
      icon.style.backgroundImage = `var(--piece-${side}${type.toUpperCase()})`;
      items.push(icon);
    }
  }
  const diff = materialOf(surplus[side]) - materialOf(surplus[opponent]);
  if (diff > 0) {
    const badge = document.createElement('span');
    badge.className = 'strip-diff';
    badge.textContent = `+${diff}`;
    items.push(badge);
  }
  strip.el.querySelector('.strip-captures').replaceChildren(...items);

  const clockEl = strip.el.querySelector('.strip-clock');
  const clock = clockOnPath(node, side);
  clockEl.textContent = formatClockDisplay(clock);
  clockEl.hidden = clock === null;
  strip.el.classList.toggle('is-active', turn === side);
}

function renderPlayerStrips(turn, ori) {
  mainEl?.classList.toggle('strips-off', !showStrips);
  if (!showStrips) return;
  const node = currentNode();
  const surplus = surplusOf(node.fen);
  const bottomSide = ori === 'white' ? 'w' : 'b';
  const topSide = bottomSide === 'w' ? 'b' : 'w';
  renderPlayerStrip(playerStrips.top, topSide, node, surplus, turn);
  renderPlayerStrip(playerStrips.bottom, bottomSide, node, surplus, turn);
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
    check: game ? positionInCheck(game) : isCheck(currentFen),
    lastMove: showLastMove && entry && entry.from ? [entry.from, entry.to] : undefined,
    movable: {
      free: false,
      color: turn,
      dests: legalDests(),
      showDests,
    },
  });
  renderCoords(ori);
  renderPlayerStrips(turn === 'white' ? 'w' : 'b', ori);
  setTurn(turn === 'white' ? 'w' : 'b');
  navFirst.disabled = entry.id === moveTree.id;
  navPrev.disabled = entry.id === moveTree.id;
  navNext.disabled = !entry.children.length;
  navLast.disabled = !mainChildOf(entry);
  if (clearMovesBtn) clearMovesBtn.disabled = moveTree.children.length === 0 && currentFen === START_FEN;
  if (annotateBtn) annotateBtn.disabled = currentNode() === moveTree;
  if (clearAnnotationsBtn) clearAnnotationsBtn.disabled = !hasAnnotations();
  renderMoveList();
  renderMoveSelector();
  ensureActiveMoveVisible();
  const ancestorFens = [];
  let ancestor = currentNode();
  while (ancestor) {
    ancestorFens.unshift(ancestor.fen);
    ancestor = parentOf(ancestor);
  }
  evalPanel.setFen(currentFen, ancestorFens, moveTree?.metadata?.TimeControl ?? null);
  renderMetaPanel();
  if (shareDialog && !shareDialog.hidden) updateShareDialog();
  saveState();
}

function ensureActiveMoveVisible() {
  if (!moveList || lastScrolledNodeId === currentNodeId) return;

  const container = moveList.closest('.movies-panel-body');
  if (!container || !container.clientHeight) return;
  lastScrolledNodeId = currentNodeId;

  const active = moveList.querySelector('.move-ply.active');
  if (!active) {
    container.scrollTop = 0;
    container.scrollLeft = 0;
    return;
  }

  const line = active.closest('.move-line') || active;
  const lineRect = line.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  const margin = 8;
  const top = containerRect.top + margin;
  const bottom = containerRect.bottom - margin;
  const left = containerRect.left + margin;
  const right = containerRect.right - margin;

  // Rows of the main move list. Variations shown inline have no row of their own,
  // so the second-line rule only applies to the row layout.
  const rows = [...moveList.querySelectorAll('.move-line')];
  const index = rows.indexOf(line);
  const maxScroll = container.scrollHeight - container.clientHeight;
  const atBottom = container.scrollTop >= maxScroll - 1;

  if (index >= 1 && !atBottom) {
    // Put the active line on the third visible row. The first row (the first
    // two moves) is left to the normal visibility rule below.
    const step = rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top;
    const padTop = parseFloat(getComputedStyle(container).paddingTop) || 0;
    const thirdRowTop = containerRect.top + padTop + 2 * step;
    const next = container.scrollTop + (lineRect.top - thirdRowTop);
    container.scrollTop = Math.min(Math.max(next, 0), maxScroll);
  } else if (lineRect.top < top) {
    container.scrollTop -= top - lineRect.top;
  } else if (lineRect.bottom > bottom) {
    container.scrollTop += lineRect.bottom - bottom;
  }

  if (lineRect.left < left) {
    container.scrollLeft -= left - lineRect.left;
  } else if (lineRect.right > right) {
    container.scrollLeft += lineRect.right - right;
  }
}

// Comment text shown under (columns) or after (inline) its move. Clicking it
// selects the move; right-click opens the same menu as the move.
function createCommentButton(entry, inline = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = inline ? 'move-comment move-comment-inline' : 'move-comment';
  button.textContent = entry.comment;
  button.title = 'Comment: click to select the move, right-click to edit';
  button.addEventListener('click', () => goto(entry.id));
  button.addEventListener('contextmenu', (event) => openMoveContextMenu(event, entry));
  return button;
}

function createCommentRow(entry) {
  const row = document.createElement('div');
  row.className = 'move-comment-row';
  row.appendChild(createCommentButton(entry));
  return row;
}

function createMoveButton(entry) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `move-ply${entry.id === currentNodeId ? ' active' : ''}`;
  if (MOVE_GLYPH_BY_ID.has(entry.moveGlyph)) {
    button.dataset.moveGlyph = String(entry.moveGlyph);
  }

  const san = document.createElement('span');
  san.className = 'move-san';
  san.textContent = entry.san;
  button.appendChild(san);

  const moveGlyph = MOVE_GLYPH_BY_ID.get(entry.moveGlyph);
  if (moveGlyph) {
    const glyph = document.createElement('span');
    glyph.className = 'move-glyph';
    glyph.textContent = moveGlyph.symbol;
    glyph.title = moveGlyph.name;
    button.appendChild(glyph);
  }

  const positionGlyph = POSITION_GLYPH_BY_ID.get(entry.positionGlyph);
  if (positionGlyph) {
    const glyph = document.createElement('span');
    glyph.className = 'position-glyph';
    glyph.textContent = positionGlyph.symbol;
    glyph.title = positionGlyph.name;
    button.appendChild(glyph);
  }

  const engineEval = formatEngineEval(entry.engineEval);
  if (engineEval) {
    const evaluation = document.createElement('span');
    evaluation.className = 'move-eval';
    evaluation.textContent = engineEval;
    button.appendChild(evaluation);
  }

  const annotations = [
    moveGlyph?.name,
    positionGlyph?.name,
    engineEval ? `engine evaluation ${engineEval}` : null,
  ].filter(Boolean);
  button.setAttribute(
    'aria-label',
    `Move ${entry.moveNumber}${entry.color === 'w' ? ', White' : ', Black'}: ${entry.san}${annotations.length ? `, ${annotations.join(', ')}` : ''}`,
  );
  button.addEventListener('click', () => goto(entry.id));
  button.addEventListener('contextmenu', (event) => openMoveContextMenu(event, entry));
  return button;
}

function updateMoveCellWidth() {
  if (!moveList) return;

  const lines = [...moveList.querySelectorAll('.move-line')];
  if (!lines.length || !moveList.clientWidth) {
    moveList.style.removeProperty('--move-cell-width');
    return;
  }

  const listRect = moveList.getBoundingClientRect();
  const listWidth = moveList.clientWidth;
  const firstLine = lines[0];
  const numberWidth = firstLine.querySelector('.move-number')?.getBoundingClientRect().width || 0;
  const gap = parseFloat(getComputedStyle(firstLine).columnGap) || 0;

  moveList.style.setProperty('--move-cell-width', 'max-content');

  let widest = 0;
  let minAvailable = listWidth;
  for (const line of lines) {
    const indent = Math.max(0, line.getBoundingClientRect().left - listRect.left);
    minAvailable = Math.min(minAvailable, listWidth - indent - numberWidth - gap * 2);
    for (const cell of line.querySelectorAll('.move-cell')) {
      widest = Math.max(widest, cell.getBoundingClientRect().width);
    }
  }

  const maxCellWidth = Math.max(0, Math.floor(minAvailable / 2));
  moveList.style.setProperty(
    '--move-cell-width',
    `min(max(var(--move-cell-min-width), ${Math.ceil(widest)}px), ${maxCellWidth}px)`,
  );
}

function renderMoveList() {
  if (!moveList) return;

  if (!moveTree.children.length) {
    const empty = document.createElement('div');
    empty.className = 'move-list-empty';
    empty.textContent = 'No moves yet';
    moveList.replaceChildren(empty);
    moveList.style.removeProperty('--move-cell-width');
    return;
  }

  const createLine = () => {
    const line = document.createElement('div');
    line.className = 'move-line';
    const number = document.createElement('span');
    number.className = 'move-number';
    const white = document.createElement('span');
    white.className = 'move-cell';
    const black = document.createElement('span');
    black.className = 'move-cell';
    line.append(number, white, black);
    return { el: line, number, white, black, started: false };
  };

  const createVariationGroup = () => {
    const group = document.createElement('div');
    group.className = 'variation-group';
    return group;
  };

  const appendMove = (line, node) => {
    if (!line.started) {
      line.number.textContent = `${node.moveNumber}${node.color === 'w' ? '.' : '...'}`;
      line.started = true;
    }
    const cell = node.color === 'w' ? line.white : line.black;
    cell.replaceChildren(createMoveButton(node));
  };

  const renderSequence = (startNode, initialVariations = []) => {
    const fragment = document.createDocumentFragment();
    // A round is a white move and the black move after it. A comment ends the
    // row it follows, so a black move after a white comment starts a new row.
    // A black move with its own comment also starts a new row, so the commented
    // move is on a line of its own.
    let row = null;
    let roundOpen = false;
    let afterRow = [...initialVariations];
    let carried = [];

    // Each move row starts a band. The row's comment and variations join that band,
    // so a move and everything attached to it share one stripe.
    let band = null;
    const emit = (el, startsBand = false) => {
      if (startsBand || !band) {
        band = document.createElement('div');
        band.className = 'move-band';
        fragment.appendChild(band);
      }
      band.appendChild(el);
    };
    const bandTarget = { appendChild: (el) => emit(el) };

    const appendVariationGroups = (variations) => {
      variations.forEach((variation) => {
        appendVariation(bandTarget, variation);
      });
    };

    const closeRow = () => {
      if (!row) return;
      emit(row.el, true);
      row = null;
    };

    const flushRound = () => {
      closeRow();
      if (!roundOpen) return;
      roundOpen = false;
      appendVariationGroups(afterRow);
      afterRow = carried;
      carried = [];
    };

    let node = startNode;
    while (node) {
      if (node.color === 'w' || !roundOpen) {
        flushRound();
        row = createLine();
        roundOpen = true;
      } else if (!row || node.comment) {
        // Here the open row holds the white move, so closing it leaves that move alone.
        closeRow();
        row = createLine();
      }

      appendMove(row, node);
      const sideVariations = node.children.filter(
        (child) => child.id !== node.mainChildId,
      );
      if (node.color === 'w') {
        afterRow.push(...sideVariations);
      } else {
        carried.push(...sideVariations);
      }

      if (node.comment) {
        closeRow();
        emit(createCommentRow(node));
      }

      node = mainChildOf(node);
      if (!node || node.color === 'w') flushRound();
    }
    flushRound();
    appendVariationGroups(afterRow);
    return fragment;
  };

  const parenthesis = (text) => {
    const span = document.createElement('span');
    span.className = 'move-paren';
    span.textContent = text;
    return span;
  };

  // Inline layout: the whole line is one run of wrapping text. A variation is
  // written in parentheses right after the move it replaces, and the line
  // continues after it. `alternatives` are the variations that replace startNode.
  const flowInline = (wrap, startNode, alternatives) => {
    let needNumber = true;
    let alts = alternatives;

    const appendAlternatives = (variations) => {
      variations.forEach((variation) => {
        wrap.appendChild(parenthesis('('));
        flowInline(wrap, variation, []);
        wrap.appendChild(parenthesis(')'));
      });
      needNumber = true;
    };

    for (let node = startNode; node; node = mainChildOf(node)) {
      if (needNumber || node.color === 'w') {
        const number = document.createElement('span');
        number.className = 'move-number';
        number.textContent = `${node.moveNumber}${node.color === 'w' ? '.' : '...'}`;
        wrap.appendChild(number);
      }
      needNumber = false;
      wrap.appendChild(createMoveButton(node));
      if (node.comment) {
        wrap.appendChild(createCommentButton(node, true));
        needNumber = true;
      }

      if (alts.length) appendAlternatives(alts);
      alts = node.children.filter((child) => child.id !== node.mainChildId);
    }
    if (alts.length) appendAlternatives(alts);
  };

  const renderInlineSequence = (startNode, alternatives = []) => {
    const wrap = document.createElement('div');
    wrap.className = 'move-inline';
    flowInline(wrap, startNode, alternatives);
    return wrap;
  };

  // Adds one top-level variation to target. Columns: an indented block of
  // columns. Mixed: an indented block of text. Inline (only when the game has
  // no main line): a parenthesised line of text.
  const appendVariation = (target, variation) => {
    if (moveLayout === 'columns' || moveLayout === 'mixed') {
      const group = createVariationGroup();
      group.appendChild(moveLayout === 'columns' ? renderSequence(variation) : renderInlineSequence(variation));
      target.appendChild(group);
      return;
    }
    const wrap = renderInlineSequence(variation);
    wrap.prepend(parenthesis('('));
    wrap.append(parenthesis(')'));
    target.appendChild(wrap);
  };

  const moves = document.createDocumentFragment();
  const rootVariations = moveTree.children.filter(
    (child) => child.id !== moveTree.mainChildId,
  );
  const main = mainChildOf(moveTree);
  if (main) {
    moves.appendChild(
      moveLayout === 'inline'
        ? renderInlineSequence(main, rootVariations)
        : renderSequence(main, rootVariations),
    );
  } else {
    rootVariations.forEach((variation) => {
      appendVariation(moves, variation);
    });
  }

  moveList.replaceChildren(moves);
  updateMoveCellWidth();
}

function renderMoveSelector() {
  if (!moveSelector) return;

  const node = currentNode();
  const candidates = orderedChildren(node);
  if (candidates.length <= 1) {
    moveSelector.hidden = true;
    moveSelector.replaceChildren();
    return;
  }

  moveSelector.hidden = false;
  moveSelector.replaceChildren(
    ...candidates.map((child) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `move-choice${child.id === selectedChildId ? ' selected' : ''}`;
      button.textContent = child.san;
      button.title = child.id === node.mainChildId
        ? `Main line: ${child.san}`
        : `Variation: ${child.san}`;
      button.setAttribute('aria-pressed', String(child.id === selectedChildId));
      button.addEventListener('click', () => goto(child.id));
      return button;
    }),
  );

  const selected = moveSelector.querySelector('.move-choice.selected');
  selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function goto(id) {
  const entry = nodeById.get(id);
  if (!entry) return;
  currentNodeId = id;
  currentFen = entry.fen;
  game = makeGame(currentFen);
  refresh();
}

function cycleMoveSelection(direction) {
  const candidates = orderedChildren(currentNode());
  if (candidates.length <= 1) return;

  const index = candidates.findIndex((child) => child.id === selectedChildId);
  const start = index < 0 ? 0 : index;
  selectedChildId = candidates[(start + direction + candidates.length) % candidates.length].id;
  renderMoveSelector();
}

function gotoSelectedChild() {
  const candidates = orderedChildren(currentNode());
  if (!candidates.length) return;
  const target = candidates.find((child) => child.id === selectedChildId) || candidates[0];
  goto(target.id);
}

navFirst.addEventListener('click', () => goto(moveTree.id));
navPrev.addEventListener('click', () => {
  const parent = parentOf(currentNode());
  if (parent) goto(parent.id);
});
navNext.addEventListener('click', () => {
  gotoSelectedChild();
});
navLast.addEventListener('click', () => {
  let last = currentNode();
  while (mainChildOf(last)) last = mainChildOf(last);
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
  const entry = {
    id: newNodeId(),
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
    children: [],
    mainChildId: null,
  };
  parent.children.push(entry);
  if (!parent.mainChildId) parent.mainChildId = entry.id;
  reindexTree();
  currentNodeId = entry.id;
  currentFen = fenOf(game);
  refresh();
}

// Plays a UCI line from the current position. Moves already in the move list are
// reused; the last move of the line becomes the current one.
function playUciLine(ucis) {
  for (const uci of ucis) {
    game = makeGame(currentFen);
    const move = game ? playUci(game, uci) : null;
    if (!move) break;
    commitMove(move, move.moveNumber, move.color);
  }
}

evalPanel.onPickLine = playUciLine;
evalPanel.onLinesChange = (lines) => ground.setAutoShapes(engineArrowShapes(lines));

function isSideVariation(entry) {
  const parent = parentOf(entry);
  return Boolean(parent && parent.mainChildId !== entry.id);
}

// Number of side-variation moves from entry back to the root: 0 on the main line, 1 for a variation
// of the main line, 2 for a variation inside a variation, and so on.
function variationLevel(entry) {
  let level = 0;
  for (let node = entry; parentOf(node); node = parentOf(node)) {
    if (isSideVariation(node)) level += 1;
  }
  return level;
}

// First move of the innermost variation containing entry (entry itself if it starts one), or null on the main line.
function variationHead(entry) {
  for (let node = entry; parentOf(node); node = parentOf(node)) {
    if (isSideVariation(node)) return node;
  }
  return null;
}

function toggleMoveGlyph(entry, glyphId) {
  if (!entry.san || !MOVE_GLYPH_BY_ID.has(glyphId)) return;
  entry.moveGlyph = entry.moveGlyph === glyphId ? null : glyphId;
  refresh();
}

function togglePositionGlyph(entry, glyphId) {
  if (!entry.san || !POSITION_GLYPH_BY_ID.has(glyphId)) return;
  entry.positionGlyph = entry.positionGlyph === glyphId ? null : glyphId;
  refresh();
}

function closeMoveContextMenu() {
  if (moveContextMenu) {
    moveContextMenu.hidden = true;
    moveContextMenu.replaceChildren();
  }
}

function addContextAction(label, action, disabled = false, className = '', parent = moveContextMenu) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('role', 'menuitem');
  if (className) button.className = className;
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener('click', () => {
    closeMoveContextMenu();
    action();
  });
  parent.appendChild(button);
}

const MENU_ICON_MAIN_LINE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14"/><path d="M12 20V9"/><path d="m7 13 5-5 5 5"/></svg>';
const MENU_ICON_PROMOTE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>';
const MENU_ICON_DELETE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';

// Icon button for the move menu's top actions. Clicking closes the menu, then runs action.
function addMenuActionButton(parent, label, iconMarkup, action, gated) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('role', 'menuitem');
  button.className = 'move-context-action-button';
  const icon = document.createElement('span');
  icon.className = 'move-action-icon';
  icon.innerHTML = iconMarkup;
  button.append(icon, document.createTextNode(label));
  button.addEventListener('click', () => {
    closeMoveContextMenu();
    action();
  });
  parent.appendChild(button);
  gated.push(button);
}

// Top section of the move menu: Make main line on the left, Delete from here on the right.
function addMoveActionsSection(entry, gated) {
  const section = document.createElement('div');
  section.className = 'move-menu-actions';
  const left = document.createElement('div');
  left.className = 'move-menu-actions-left';
  const right = document.createElement('div');
  right.className = 'move-menu-actions-right';

  // Any move in a variation acts on the whole variation, through its first move (the head).
  // Make main line: the path from the root to the variation becomes the main line.
  // Level 2+ (variation inside a variation) also gets Promote variation:
  // Promote variation swaps the head with its sibling that is the main continuation, both after the same move.
  const head = variationHead(entry);
  if (head) {
    addMenuActionButton(left, 'Make main line', MENU_ICON_MAIN_LINE, () => makeMainLine(head), gated);
  }
  if (head && variationLevel(head) >= 2) {
    addMenuActionButton(left, 'Promote variation', MENU_ICON_PROMOTE, () => promoteVariation(head), gated);
  }
  addMenuActionButton(right, 'Delete from here', MENU_ICON_DELETE, () => deleteMove(entry), gated);

  section.append(left, right);
  moveContextMenu.appendChild(section);
  addContextDivider();
}

function addContextDivider() {
  const divider = document.createElement('div');
  divider.className = 'context-menu-divider';
  divider.setAttribute('role', 'separator');
  moveContextMenu.appendChild(divider);
}

// Comment editor shown in the move context menu. Ctrl/Cmd+Enter saves; Escape
// closes the menu without saving (handled by the global key handler).
// Annotations edited in the move menu. Nothing is written to the move until OK.
function draftFromEntry(entry) {
  return {
    moveGlyph: entry.moveGlyph ?? null,
    positionGlyph: entry.positionGlyph ?? null,
    comment: entry.comment || '',
  };
}

function draftChanged(entry, draft) {
  return (
    draft.moveGlyph !== (entry.moveGlyph ?? null) ||
    draft.positionGlyph !== (entry.positionGlyph ?? null) ||
    draft.comment.trim() !== (entry.comment || '')
  );
}

// Comment textarea of the move menu. Typing updates the draft; Ctrl/Cmd+Enter applies.
function addCommentEditor(draft, onInput, onApply) {
  const section = document.createElement('div');
  section.className = 'context-menu-section move-comment-editor';

  const textarea = document.createElement('textarea');
  textarea.rows = 3;
  textarea.placeholder = 'Add a comment';
  textarea.setAttribute('aria-label', 'Comment');
  textarea.value = draft.comment;
  textarea.addEventListener('input', () => {
    draft.comment = textarea.value;
    onInput();
  });
  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onApply();
    }
  });

  section.appendChild(textarea);
  moveContextMenu.appendChild(section);
  return textarea;
}

// Glyph grid. onSelect updates the draft; the returned sync() re-applies the
// active state from getCurrentId().
function addGlyphSection(label, glyphs, getCurrentId, onSelect, shortcutPrefix, parent = moveContextMenu) {
  const section = document.createElement('div');
  section.className = 'context-menu-section';

  const grid = document.createElement('div');
  grid.className = 'context-menu-glyphs';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', label);

  const buttons = glyphs.map((glyph, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.glyphId = String(glyph.id);
    button.textContent = glyph.symbol;
    button.title = `${glyph.name} (${glyph.symbol}) — ${shortcutPrefix}${index + 1}`;
    button.setAttribute('aria-label', `${glyph.name} (${glyph.symbol}), shortcut ${shortcutPrefix}${index + 1}`);
    button.addEventListener('click', () => {
      onSelect(glyph.id);
      sync();
    });
    grid.appendChild(button);
    return { id: glyph.id, button };
  });

  const sync = () => {
    const current = getCurrentId();
    for (const { id, button } of buttons) {
      button.setAttribute('aria-pressed', String(id === current));
      button.classList.toggle('active', id === current);
    }
  };
  sync();

  section.appendChild(grid);
  parent.appendChild(section);
  return sync;
}

// Moves the variation up one level: it becomes the main continuation of its parent move.
function promoteVariation(entry) {
  const parent = parentOf(entry);
  if (!parent || parent.mainChildId === entry.id) return;
  parent.mainChildId = entry.id;
  refresh();
}

// Makes the whole path from the game root to entry the main line: each ancestor step becomes
// the main continuation of its parent. Every step swaps siblings, so all positions stay legal.
function makeMainLine(entry) {
  for (let node = entry; parentOf(node); node = parentOf(node)) {
    parentOf(node).mainChildId = node.id;
  }
  refresh();
}

function isInSubtree(root, entry) {
  let current = entry;
  while (current) {
    if (current.id === root.id) return true;
    current = parentOf(current);
  }
  return false;
}

function countSubtree(entry) {
  return 1 + entry.children.reduce((count, child) => count + countSubtree(child), 0);
}

function closeDeleteDialog() {
  pendingConfirm = null;
  deleteDialog.hidden = true;
}

// Shows the shared confirm dialog; onConfirm runs only if the user confirms.
function openConfirmDialog({ title, message, label, onConfirm }) {
  pendingConfirm = onConfirm;
  deleteDialogTitle.textContent = title;
  deleteDialogMessage.textContent = message;
  deleteConfirm.textContent = label;
  deleteDialog.hidden = false;
  deleteConfirm.focus();
}

function performDelete(entry) {
  const parent = parentOf(entry);
  if (!parent) return;
  const activeWasDeleted = isInSubtree(entry, currentNode());
  parent.children = parent.children.filter((child) => child.id !== entry.id);
  if (parent.mainChildId === entry.id) {
    parent.mainChildId = parent.children[0]?.id || null;
  }
  reindexTree();
  if (activeWasDeleted) {
    currentNodeId = parent.id;
    currentFen = parent.fen;
    game = makeGame(currentFen);
  }
  refresh();
}

function deleteMove(entry) {
  const count = countSubtree(entry);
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

function hasAnnotations() {
  let found = false;
  const walk = (node) => {
    if (found) return;
    if (node.moveGlyph !== null || node.positionGlyph !== null || node.engineEval !== null || node.comment || node.shapes) {
      found = true;
      return;
    }
    node.children.forEach(walk);
  };
  walk(moveTree);
  return found;
}

// Removes every move glyph, position glyph, engine-eval marker, comment and drawn shape from the game.
function clearAnnotations() {
  const walk = (node) => {
    node.moveGlyph = null;
    node.positionGlyph = null;
    node.engineEval = null;
    node.comment = '';
    delete node.shapes;
    node.children.forEach(walk);
  };
  walk(moveTree);
  refresh();
}

// Clears the board and all moves, returning to the starting position.
function resetGame() {
  currentFen = START_FEN;
  game = makeGame(START_FEN);
  moveTree = createRoot(START_FEN);
  currentNodeId = moveTree.id;
  lastScrolledNodeId = null;
  nextNodeId = 1;
  reindexTree();
  resetMoveSelection();
  evalPanel.startEvaluationSession();
  evalPanel.setExplorerLichessSpeed('all', { run: false });
  refresh();
}

// Builds the move context menu for entry. `draft` is the comment text in the
// editor, so rebuilding the menu (after a glyph pick) keeps unsaved edits.
function buildMoveContextMenu(entry) {
  moveContextMenu.replaceChildren();
  const draft = draftFromEntry(entry);

  // Footer buttons exist before the sections that call them.
  const footer = document.createElement('div');
  footer.className = 'move-menu-footer';
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'move-menu-cancel';
  cancelButton.textContent = 'Cancel';
  const okButton = document.createElement('button');
  okButton.type = 'button';
  okButton.className = 'move-menu-ok';
  okButton.textContent = 'OK';

  // Actions that would drop unsaved draft edits are disabled while the draft differs from the move.
  const editGated = [];
  const updateOk = () => {
    const changed = draftChanged(entry, draft);
    okButton.disabled = !changed;
    for (const button of editGated) button.disabled = changed;
  };
  const apply = () => {
    if (!draftChanged(entry, draft)) return;
    entry.moveGlyph = draft.moveGlyph;
    entry.positionGlyph = draft.positionGlyph;
    entry.comment = draft.comment.trim();
    closeMoveContextMenu();
    refresh();
  };
  cancelButton.addEventListener('click', closeMoveContextMenu);
  okButton.addEventListener('click', apply);

  addMoveActionsSection(entry, editGated);

  const pair = document.createElement('div');
  pair.className = 'move-context-pair';
  moveContextMenu.appendChild(pair);
  addGlyphSection(
    'Move',
    MOVE_GLYPHS,
    () => draft.moveGlyph,
    (glyphId) => {
      draft.moveGlyph = draft.moveGlyph === glyphId ? null : glyphId;
      updateOk();
    },
    '',
    pair,
  );
  addGlyphSection(
    'Position',
    POSITION_GLYPHS,
    () => draft.positionGlyph,
    (glyphId) => {
      draft.positionGlyph = draft.positionGlyph === glyphId ? null : glyphId;
      updateOk();
    },
    'Shift+',
    pair,
  );

  const textarea = addCommentEditor(draft, updateOk, apply);

  footer.append(cancelButton, okButton);
  moveContextMenu.appendChild(footer);
  updateOk();
  return textarea;
}

function openMoveContextMenu(event, entry) {
  event.preventDefault();
  if (!moveContextMenu) return;
  const commentInput = buildMoveContextMenu(entry);

  // Fill most of the moves panel's width, aligned to its left edge.
  const panel = moveList?.closest('.movies-section');
  const panelRect = panel?.getBoundingClientRect();
  if (panelRect) {
    moveContextMenu.style.width = `${Math.max(216, panelRect.width - 56)}px`;
    moveContextMenu.style.left = `${panelRect.left + 8}px`;
  }
  moveContextMenu.hidden = false;
  const { height } = moveContextMenu.getBoundingClientRect();
  if (!panelRect) {
    moveContextMenu.style.left = `${Math.min(event.clientX, window.innerWidth - moveContextMenu.getBoundingClientRect().width - 8)}px`;
  }
  // Keep the menu above the navigation footer: its bottom edge stops at the footer's top.
  const footer = moveList?.closest('.movies-section')?.querySelector('.movies-panel-footer');
  const bottomLimit = (footer ? footer.getBoundingClientRect().top : window.innerHeight) - 8;
  const top = Math.min(event.clientY, bottomLimit - height);
  moveContextMenu.style.top = `${Math.max(8, top)}px`;
  commentInput.focus();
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
      img.src = `/piece/${currentPieces}/${color}${piece.toUpperCase()}.svg`;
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
  const parsed = makeGame(trimmed);
  if (!parsed) return false;
  const color = trimmed.split(/\s+/)[1];
  currentFen = trimmed;
  game = parsed;
  flipped = color === 'b';
  moveTree = createRoot(trimmed);
  currentNodeId = moveTree.id;
  lastScrolledNodeId = null;
  nextNodeId = 1;
  reindexTree();
  resetMoveSelection();
  evalPanel.startEvaluationSession();
  refresh();
  return true;
}

// Glyph ids for the NAGs of a move: the first move assessment ($1-$6) and the
// first position assessment ($10-$19) that the app knows. Other NAGs are dropped.
function glyphsFromNags(nags = []) {
  return {
    moveGlyph: nags.find((nag) => MOVE_GLYPH_BY_ID.has(nag)) ?? null,
    positionGlyph: nags.find((nag) => POSITION_GLYPH_BY_ID.has(nag)) ?? null,
  };
}

// Copies the move tree of a parsed PGN node under `parent`. The first child of
// each node is its main continuation; the others are variations. Every move is
// replayed from its parent's FEN, so each branch gets its own positions.
function importPgnChildren(source, parent) {
  source.children.forEach((child, index) => {
    const { san, comments = [], startingComments = [], nags = [] } = child.data;
    const position = positionFromFen(parent.fen);
    if (!position) throw new Error('Invalid position');
    const move = playSan(position, san);
    if (!move) throw new Error(`Illegal move ${san}`);
    const text = [...startingComments, ...comments].join(' ');
    const entry = {
      id: newNodeId(),
      fen: fenOf(position),
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
      moveNumber: move.moveNumber,
      color: move.color,
      ...glyphsFromNags(nags),
      engineEval: parseEngineEval(text),
      clock: parseClock(text),
      comment: parseCommentText(text),
      children: [],
      mainChildId: null,
    };
    parent.children.push(entry);
    if (index === 0) parent.mainChildId = entry.id;
    importPgnChildren(child, entry);
  });
}

function importPgn(pgn, playerColor = null) {
  try {
    const tags = parsePgnTags(pgn);
    const [parsed] = parsePgn(pgn);
    if (!parsed) return false;
    if (!parsed.moves.children.length && !Object.keys(tags).length) return false;
    const rootFen = tags.FEN || START_FEN;
    if (!isValidFen(rootFen)) return false;
    if (!positionFromFen(rootFen)) return false;

    const tree = createRoot(rootFen, metadataFromHeaders(tags));
    const previousNextNodeId = nextNodeId;
    nextNodeId = 1;
    try {
      importPgnChildren(parsed.moves, tree);
    } catch (error) {
      nextNodeId = previousNextNodeId;
      throw error;
    }

    // The mainline ends at the last node reached by following main children.
    let parent = tree;
    while (parent.mainChildId) {
      parent = parent.children.find((child) => child.id === parent.mainChildId);
    }

    moveTree = tree;
    currentNodeId = parent.id;
    lastScrolledNodeId = null;
    currentFen = parent.fen;
    game = positionFromFen(parent.fen);
    if (playerColor) {
      flipped = playerColor === 'black';
    } else {
      flipped = rootFen.split(/\s+/)[1] === 'b';
    }
    reindexTree();
    resetMoveSelection();
    evalPanel.startEvaluationSession();
    refresh();
    return true;
  } catch {
    return false;
  }
}

function closeImportDialog() {
  importDialog.hidden = true;
  importError.hidden = true;
  importBtn.setAttribute('aria-expanded', 'false');
}

function openImportDialog() {
  importInput.value = '';
  importError.hidden = true;
  const willOverride = moveTree.children.length > 0 || currentFen !== START_FEN;
  importWarning.hidden = !willOverride;
  importDialog.hidden = false;
  importBtn.setAttribute('aria-expanded', 'true');
  importInput.focus();
}

function closeGamesDialog() {
  gamesDialog.hidden = true;
  gamesBtn.setAttribute('aria-expanded', 'false');
}

function openGamesDialog() {
  const willOverride = moveTree.children.length > 0 || currentFen !== START_FEN;
  gamesWarning.hidden = !willOverride;
  gamesDialog.hidden = false;
  gamesBtn.setAttribute('aria-expanded', 'true');
  loadLichessGames();
  gamesClose.focus();
}

// Board editor: a modal Chessground board where the user places pieces, then
// analyzes the result as a new analysis (replacing the current one, like Import).
const BOARD_EDITOR_PIECE_TYPES = ['k', 'q', 'r', 'b', 'n', 'p'];
const BOARD_EDITOR_PIECE_NAMES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const BOARD_EDITOR_ROLES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const BOARD_EDITOR_EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';
// Where each castling right's king and rook must stand for the right to be usable.
const CASTLE_KING_SQUARE = { K: 'e1', Q: 'e1', k: 'e8', q: 'e8' };
const CASTLE_ROOK_SQUARE = { K: 'h1', Q: 'a1', k: 'h8', q: 'a8' };

let boardEditorGround = null;
// null (drag pieces), 'erase', or a palette code such as 'wk' or 'bp'.
let boardEditorTool = null;

// Map of square name to FEN piece letter, read from a FEN placement field.
function placementSquares(placement) {
  const squares = new Map();
  placement.split('/').forEach((rankText, rankIndex) => {
    let file = 0;
    for (const ch of rankText) {
      if (/\d/.test(ch)) {
        file += Number(ch);
      } else {
        squares.set(`${FILES[file]}${8 - rankIndex}`, ch);
        file += 1;
      }
    }
  });
  return squares;
}

// Whether en passant on `file` is possible: the side to move has a pawn beside the
// opponent's pawn, which stands on the file in front of the target square. White to
// move: black pawn on d5 (rank 5, origin d7 empty, target d6 empty) and a white pawn
// on c5 or e5. Black to move: the mirror image on ranks 4, 3 and 2.
function epAvailable(file, squares, side) {
  const white = side === 'w';
  const targetRank = white ? '6' : '3';
  const pawnRank = white ? '5' : '4';
  const originRank = white ? '7' : '2';
  const opponentPawn = white ? 'p' : 'P';
  const ownPawn = white ? 'P' : 'p';
  if (squares.get(`${file}${pawnRank}`) !== opponentPawn) return false;
  if (squares.has(`${file}${targetRank}`) || squares.has(`${file}${originRank}`)) return false;
  const files = 'abcdefgh';
  const index = files.indexOf(file);
  return [index - 1, index + 1].some((neighbour) => {
    const neighbourFile = files[neighbour];
    return neighbourFile !== undefined && squares.get(`${neighbourFile}${pawnRank}`) === ownPawn;
  });
}

// Reads the editor's board, side to move, castling and en passant into a full
// FEN. Castling boxes whose king or rook is not on its home square are disabled
// and ignored. An en passant file that is no longer possible is reset to None.
function boardEditorState() {
  const placement = boardEditorGround.getFen();
  const squares = placementSquares(placement);
  const side = boardEditorSideInputs.find((input) => input.checked)?.value ?? 'w';
  let castling = '';
  for (const box of boardEditorCastleBoxes) {
    const flag = box.dataset.castle;
    const white = flag === flag.toUpperCase();
    const available =
      squares.get(CASTLE_KING_SQUARE[flag]) === (white ? 'K' : 'k') &&
      squares.get(CASTLE_ROOK_SQUARE[flag]) === (white ? 'R' : 'r');
    box.disabled = !available;
    if (available && box.checked) castling += flag;
  }
  let ep = '-';
  for (const item of boardEditorEpItems) {
    if (item.dataset.value === '-') continue;
    // Only the files where a capture is possible are listed.
    item.hidden = !epAvailable(item.dataset.value, squares, side);
  }
  if (boardEditorEp !== '-' && !epAvailable(boardEditorEp, squares, side)) {
    setBoardEditorEp('-');
  }
  if (boardEditorEp !== '-') {
    ep = `${boardEditorEp}${side === 'w' ? '6' : '3'}`;
  }
  return { squares, fen: `${placement} ${side} ${castling || '-'} ${ep} 0 1` };
}

function boardEditorProblem({ squares, fen }) {
  const count = (letter) => [...squares.values()].filter((value) => value === letter).length;
  if (count('K') !== 1 || count('k') !== 1) return 'Each side needs exactly one king.';
  for (const [square, letter] of squares) {
    if ((letter === 'P' || letter === 'p') && (square[1] === '1' || square[1] === '8')) {
      return 'Pawns cannot stand on the first or last rank.';
    }
  }
  if (!positionFromFen(fen)) return 'This position is illegal, for example because the side not to move is in check.';
  return null;
}

function syncBoardEditor() {
  if (!boardEditorGround) return;
  const problem = boardEditorProblem(boardEditorState());
  boardEditorError.textContent = problem ?? '';
  boardEditorAnalyzeBtn.disabled = Boolean(problem);
  // Keep the FEN field in step with the board, but never overwrite text being typed.
  if (document.activeElement !== boardEditorFenInput) {
    boardEditorFenInput.value = boardEditorState().fen;
    boardEditorFenInput.removeAttribute('aria-invalid');
  }
  // Chessground caches the board's on-screen position for click mapping. Showing
  // or hiding the message can move the board, so drop that cache after each sync.
  boardEditorGround.state.dom.bounds.clear();
}

function setBoardEditorEp(value) {
  boardEditorEp = value;
  boardEditorEpLabel.textContent = boardEditorEpItems.find((item) => item.dataset.value === value)?.textContent ?? 'None';
  for (const item of boardEditorEpItems) {
    const selected = item.dataset.value === value;
    item.classList.toggle('selected', selected);
    item.setAttribute('aria-selected', String(selected));
  }
}

function closeBoardEditorEp() {
  boardEditorEpList.hidden = true;
  boardEditorEpBtn.setAttribute('aria-expanded', 'false');
}

function setBoardEditorTool(tool) {
  boardEditorTool = tool;
  for (const btn of boardEditorPalette.querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.tool === tool));
  }
  // While a tool is active, a press places or erases instead of dragging.
  boardEditorGround.set({
    movable: { free: !tool },
    draggable: { enabled: !tool, deleteOnDropOff: true },
  });
}

function buildBoardEditorPalette() {
  const buttons = [];
  for (const color of ['w', 'b']) {
    for (const type of BOARD_EDITOR_PIECE_TYPES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.tool = `${color}${type}`;
      const label = `${color === 'w' ? 'White' : 'Black'} ${BOARD_EDITOR_PIECE_NAMES[type]}`;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', 'false');
      const img = document.createElement('img');
      img.src = `/piece/${currentPieces}/${color}${type.toUpperCase()}.svg`;
      img.alt = '';
      btn.appendChild(img);
      buttons.push(btn);
    }
  }
  // The erase button lives in the palette too, so it is kept as the last cell.
  boardEditorPalette.replaceChildren(...buttons, boardEditorEraseBtn);
}

function onBoardEditorSquare(key) {
  if (!boardEditorTool) return;
  if (boardEditorTool === 'erase') {
    boardEditorGround.setPieces(new Map([[key, undefined]]));
  } else {
    const color = boardEditorTool[0] === 'w' ? 'white' : 'black';
    const role = BOARD_EDITOR_ROLES[boardEditorTool[1]];
    boardEditorGround.setPieces(new Map([[key, { color, role }]]));
  }
  syncBoardEditor();
}

function createBoardEditorGround() {
  boardEditorGround = Chessground(boardEditorBoardEl, {
    fen: START_FEN,
    orientation: 'white',
    coordinates: false,
    viewOnly: false,
    selectable: { enabled: false },
    movable: { free: true, color: 'both', events: { after: syncBoardEditor } },
    draggable: { enabled: true, showGhost: true, deleteOnDropOff: true },
    premovable: { enabled: false },
    drawable: { enabled: false },
    events: { select: onBoardEditorSquare, change: syncBoardEditor },
  });
}

function setBoardEditorPosition(fen) {
  const [placement, side = 'w', castling = '-', ep = '-'] = fen.trim().split(/\s+/);
  boardEditorGround.set({ fen: placement });
  for (const input of boardEditorSideInputs) input.checked = input.value === side;
  for (const box of boardEditorCastleBoxes) box.checked = castling.includes(box.dataset.castle);
  setBoardEditorEp(ep === '-' ? '-' : ep[0]);
  syncBoardEditor();
}

function openBoardEditor() {
  if (!boardEditorGround) createBoardEditorGround();
  closeBoardEditorEp();
  buildBoardEditorPalette();
  setBoardEditorPosition(currentFen);
  setBoardEditorTool(null);
  const willOverride = moveTree.children.length > 0 || currentFen !== START_FEN;
  boardEditorWarning.hidden = !willOverride;
  boardEditorDialog.hidden = false;
  boardEditorClose.focus();
}

function closeBoardEditor() {
  boardEditorDialog.hidden = true;
}

function analyzeBoardEditorPosition() {
  const { fen } = boardEditorState();
  if (!importFen(fen)) {
    boardEditorError.textContent = 'Could not analyze this position.';
    return;
  }
  closeBoardEditor();
}

function importText() {
  const text = importInput.value.trim();
  if (importFen(text) || importPgn(text)) {
    closeImportDialog();
  } else {
    importError.hidden = false;
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function lichessGameResult(game) {
  if (game.winner === 'white') return '1-0';
  if (game.winner === 'black') return '0-1';
  return '1/2-1/2';
}

function lichessGameDate(game) {
  const date = new Date(game.createdAt || Date.now());
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

function lichessTimeControl(game) {
  const clock = game.clock;
  if (!clock || typeof clock.initial !== 'number') return null;
  const inc = typeof clock.increment === 'number' ? clock.increment : 0;
  return `${clock.initial}+${inc}`;
}

function lichessGameToPgn(game) {
  const white = game.players?.white?.user?.name || 'White';
  const black = game.players?.black?.user?.name || 'Black';
  const whiteElo = game.players?.white?.rating;
  const blackElo = game.players?.black?.rating;
  const result = lichessGameResult(game);
  const date = lichessGameDate(game);
  const tc = lichessTimeControl(game);
  const event = game.arenaTour?.name || `${game.rated ? 'Rated' : 'Casual'} ${game.speed || ''} game`.trim();
  const lines = [
    `[Event "${event}"]`,
    `[Site "https://lichess.org/${game.id}"]`,
    `[Date "${date}"]`,
    `[Round "-"]`,
    `[White "${String(white).replace(/"/g, '\\"')}"]`,
    `[Black "${String(black).replace(/"/g, '\\"')}"]`,
    `[Result "${result}"]`,
  ];
  if (whiteElo) lines.push(`[WhiteElo "${whiteElo}"]`);
  if (blackElo) lines.push(`[BlackElo "${blackElo}"]`);
  if (tc) lines.push(`[TimeControl "${tc}"]`);
  if (game.opening?.eco) lines.push(`[ECO "${game.opening.eco}"]`);
  if (game.opening?.name) lines.push(`[Opening "${String(game.opening.name).replace(/"/g, '\\"')}"]`);
  lines.push('');
  const sans = String(game.moves || '').split(' ').filter(Boolean);
  const clocks = Array.isArray(game.clocks) ? game.clocks : [];
  // Lichess reports the clock after each ply in centiseconds.
  const movetext = sans
    .map((san, index) => (typeof clocks[index] === 'number' ? `${san} { [%clk ${formatClockTag(clocks[index] / 100)}] }` : san))
    .join(' ');
  lines.push(movetext);
  lines.push(result);
  return lines.join('\n');
}

const LICHESS_OLDER_SECTION_TITLE = 'Earlier';

function lichessGameSectionTitle(game) {
  const now = new Date();
  const created = new Date(game.createdAt || Date.now());
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  if (sameDay(created, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(created, yesterday)) return 'Yesterday';
  return LICHESS_OLDER_SECTION_TITLE;
}

function lichessFinalFen(game) {
  const pos = positionFromFen(START_FEN);
  for (const san of String(game.moves || '').split(/\s+/)) {
    if (san && !playSan(pos, san)) return START_FEN;
  }
  return fenOf(pos);
}

function lichessOwnerColor(game, username) {
  const whiteId = game.players?.white?.user?.id || game.players?.white?.user?.name;
  const blackId = game.players?.black?.user?.id || game.players?.black?.user?.name;
  if (username && whiteId && String(username).toLowerCase() === String(whiteId).toLowerCase()) return 'white';
  if (username && blackId && String(username).toLowerCase() === String(blackId).toLowerCase()) return 'black';
  return 'white';
}

async function loadLichessGames(count = lichessGameCount, append = false) {
  if (!append) {
    lichessGameCount = count;
    gamesList.innerHTML = '';
    gamesMore.hidden = true;
    gamesStatus.textContent = 'Loading latest games…';
    gamesStatus.hidden = false;
  } else {
    gamesStatus.hidden = true;
  }
  const settings = evalPanel.settings || {};
  let token = settings.token || '';
  let username = settings.lichessUsername || '';
  try {
    if (!token) {
      gamesStatus.textContent = 'Connect a Lichess token in Settings to load your latest games.';
      return;
    }
    if (!username) {
      username = await fetchLichessAccount(token);
      if (evalPanel.updateSettings) evalPanel.updateSettings({ lichessUsername: username });
    }
    const games = await fetchLichessGames(username, token, count);
    if (!append) gamesStatus.hidden = true;
    if (!games.length) {
      if (!append) {
        gamesStatus.hidden = false;
        gamesStatus.textContent = 'No games found.';
      }
      return;
    }
    const already = append ? gamesList.querySelectorAll('.import-lichess-game').length : 0;
    const newGames = games.slice(already);
    if (append) lichessGameCount = games.length;
    for (const game of newGames) {
      const box = document.createElement('div');
      box.role = 'button';
      box.tabIndex = 0;
      box.className = 'import-lichess-game';
      const white = game.players?.white?.user?.name || 'White';
      const black = game.players?.black?.user?.name || 'Black';
      const whiteElo = game.players?.white?.rating ? `<span class="meta-elo">${game.players.white.rating}</span>` : '';
      const blackElo = game.players?.black?.rating ? `<span class="meta-elo">${game.players.black.rating}</span>` : '';
      const whiteDiff = typeof game.players?.white?.ratingDiff === 'number' ? `<span class="import-rating-diff ${game.players.white.ratingDiff >= 0 ? 'import-rating-diff--up' : 'import-rating-diff--down'}">${game.players.white.ratingDiff >= 0 ? '+' : ''}${game.players.white.ratingDiff}</span>` : '';
      const blackDiff = typeof game.players?.black?.ratingDiff === 'number' ? `<span class="import-rating-diff ${game.players.black.ratingDiff >= 0 ? 'import-rating-diff--up' : 'import-rating-diff--down'}">${game.players.black.ratingDiff >= 0 ? '+' : ''}${game.players.black.ratingDiff}</span>` : '';
      const tc = lichessTimeControl(game);
      const miniboardId = `lichess-miniboard-${game.id}`;
      const ownerColor = lichessOwnerColor(game, username);
      const resultClass = game.winner === ownerColor ? 'import-result--win' : (game.winner && game.winner !== ownerColor ? 'import-result--loss' : 'import-result--draw');
      box.innerHTML = `
        <div class="import-lichess-miniboard" id="${miniboardId}"></div>
        <div class="import-lichess-game-info import-lichess-game-info--two-col">
          <div class="import-lichess-game-col">
            <div class="meta-players">
              <div class="meta-line meta-line-player"><span class="meta-side meta-side-white" aria-hidden="true"></span><span>${escapeHtml(white)}</span>${whiteElo}${whiteDiff}</div>
              <div class="meta-line meta-line-player"><span class="meta-side meta-side-black" aria-hidden="true"></span><span>${escapeHtml(black)}</span>${blackElo}${blackDiff}</div>
            </div>
            <div class="meta-line meta-result ${resultClass}">${lichessGameResult(game)}</div>
          </div>
          <div class="import-lichess-game-col">
            ${tc ? `<div class="meta-line meta-time">Time control: ${formatTimeControl(tc) || tc}</div>` : ''}
            <div class="meta-line meta-date">${lichessGameDate(game)}</div>
            <div class="meta-line meta-event">${escapeHtml(game.arenaTour?.name || `${game.rated ? 'Rated' : 'Casual'} ${game.speed || ''} game`.trim())}</div>
          </div>
        </div>
      `;
      box.addEventListener('click', () => {
        const pgn = lichessGameToPgn(game);
        const ok = importPgn(pgn, ownerColor);
        if (ok) {
          closeGamesDialog();
        } else {
          gamesStatus.hidden = false;
          gamesStatus.textContent = 'Could not import this game.';
        }
      });
      const sectionTitle = lichessGameSectionTitle(game);
      let section = [...gamesList.querySelectorAll('.import-lichess-section')].find((node) => node.dataset.title === sectionTitle);
      if (!section) {
        section = document.createElement('div');
        section.className = 'import-lichess-section';
        section.dataset.title = sectionTitle;
        section.innerHTML = `<div class="import-lichess-section-title">${escapeHtml(sectionTitle)}</div><div class="import-lichess-section-games"></div>`;
        gamesList.appendChild(section);
      }
      section.querySelector('.import-lichess-section-games').appendChild(box);

      const boardEl = box.querySelector(`#${miniboardId}`);
      if (boardEl) {
        const finalFen = lichessFinalFen(game);
        try {
          const cg = Chessground(boardEl, {
            fen: finalFen,
            orientation: lichessOwnerColor(game, username),
            viewOnly: true,
            coordinates: false,
            movable: { free: false },
          });
          cg.set({ fen: lichessFinalFen(game) });
        } catch (e) {
          // ignore board init errors
        }
      }
    }
    gamesMore.hidden = false;
  } catch (error) {
    gamesStatus.hidden = false;
    gamesStatus.textContent = error instanceof LichessError ? error.message : 'Could not load games.';
  }
}



promotionOverlay.addEventListener('click', (event) => {
  if (event.target === promotionOverlay) cancelPromotion();
});

importClose.addEventListener('click', closeImportDialog);
importConfirm.addEventListener('click', importText);
gamesBtn.addEventListener('click', openGamesDialog);
gamesClose.addEventListener('click', closeGamesDialog);
gamesDialog.addEventListener('click', (event) => {
  if (event.target === gamesDialog) closeGamesDialog();
});
gamesMore.addEventListener('click', async () => {
  const originalText = gamesMore.textContent;
  gamesMore.textContent = 'Loading...';
  gamesMore.disabled = true;
  try {
    await loadLichessGames(lichessGameCount + 10, true);
  } finally {
    gamesMore.textContent = originalText || 'Load more';
    gamesMore.disabled = false;
  }
});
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

// No close-on-backdrop-click here: a piece dragged off the board can release
// over the backdrop, and the click would then close the editor.
boardEditorBtn.addEventListener('click', () => {
  closeMoreMenu();
  openBoardEditor();
});
boardEditorClose.addEventListener('click', closeBoardEditor);
boardEditorPalette.addEventListener('click', (event) => {
  const btn = event.target.closest('button');
  if (!btn) return;
  setBoardEditorTool(boardEditorTool === btn.dataset.tool ? null : btn.dataset.tool);
});
boardEditorSideInputs.forEach((input) => input.addEventListener('change', syncBoardEditor));
boardEditorCastleBoxes.forEach((box) => box.addEventListener('change', syncBoardEditor));
// Typing a valid FEN moves the editor to that position; an invalid one is only flagged.
boardEditorFenInput.addEventListener('input', () => {
  const fen = boardEditorFenInput.value.trim();
  if (!isValidFen(fen) || !positionFromFen(fen)) {
    boardEditorFenInput.setAttribute('aria-invalid', 'true');
    return;
  }
  boardEditorFenInput.removeAttribute('aria-invalid');
  setBoardEditorPosition(fen);
});
boardEditorFenInput.addEventListener('blur', syncBoardEditor);
boardEditorEpBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  const open = boardEditorEpList.hidden;
  boardEditorEpList.hidden = !open;
  boardEditorEpBtn.setAttribute('aria-expanded', String(open));
});
boardEditorEpItems.forEach((item) => {
  item.addEventListener('click', () => {
    closeBoardEditorEp();
    setBoardEditorEp(item.dataset.value);
    syncBoardEditor();
  });
});
document.addEventListener('click', (event) => {
  if (!boardEditorEpList.hidden && !boardEditorEpBtn.parentElement.contains(event.target)) closeBoardEditorEp();
});
boardEditorStartBtn.addEventListener('click', () => setBoardEditorPosition(START_FEN));
boardEditorClearBtn.addEventListener('click', () => setBoardEditorPosition(BOARD_EDITOR_EMPTY_FEN));
boardEditorAnalyzeBtn.addEventListener('click', analyzeBoardEditorPosition);

function closeMoreMenu() {
  moreMenu.hidden = true;
  moreBtn.setAttribute('aria-expanded', 'false');
}

function flipBoard() {
  flipped = !flipped;
  refresh();
}

flipBtn.addEventListener('click', flipBoard);

moreBtn.addEventListener('click', () => {
  const open = moreMenu.hidden;
  moreMenu.hidden = !open;
  moreBtn.setAttribute('aria-expanded', String(open));
});

document.addEventListener('click', (event) => {
  if (!moreMenu.hidden && !moreBtn.contains(event.target) && !moreMenu.contains(event.target)) {
    closeMoreMenu();
  }
});

// Clearing discards every move, so it always asks first. The menu item is disabled
// when there are no moves, so the confirm dialog is only reachable with moves present.
if (clearMovesBtn) {
  clearMovesBtn.addEventListener('click', () => {
    closeMoreMenu();
    if (moveTree.children.length === 0 && currentFen === START_FEN) return;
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

function isEditableTarget(target) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

function digitIndexFromEvent(event) {
  const match = /^(?:Digit|Numpad)([1-8])$/.exec(event.code || '');
  return match ? Number(match[1]) - 1 : null;
}

function applyMoveGlyphShortcut(index) {
  const entry = currentNode();
  const glyphId = MOVE_GLYPH_IDS[index];
  if (!entry.san || glyphId === undefined) return;
  toggleMoveGlyph(entry, glyphId);
  closeMoveContextMenu();
}

function applyPositionGlyphShortcut(index) {
  const entry = currentNode();
  const glyphId = POSITION_GLYPH_IDS[index];
  if (!entry.san || glyphId === undefined) return;
  togglePositionGlyph(entry, glyphId);
  closeMoveContextMenu();
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !boardEditorDialog.hidden) {
    closeBoardEditor();
    return;
  }
  if (event.key === 'Escape' && !importDialog.hidden) {
    closeImportDialog();
    return;
  }
  if (event.key === 'Escape' && !gamesDialog.hidden) {
    closeGamesDialog();
    return;
  }
  if (event.key === 'Escape' && shareDialog && !shareDialog.hidden) {
    closeShareDialog();
    return;
  }
  if (event.key === 'Escape' && !deleteDialog.hidden) {
    closeDeleteDialog();
    return;
  }
  if (event.key === 'Escape' && moveContextMenu && !moveContextMenu.hidden) {
    closeMoveContextMenu();
    return;
  }
  if (event.key === 'Escape' && pendingPromotion) {
    cancelPromotion();
    return;
  }
  if (event.key === 'Escape' && settingsMenu && !settingsMenu.hidden) {
    closeSettings();
    return;
  }
  if (event.key === 'Escape' && moreMenu && !moreMenu.hidden) {
    closeMoreMenu();
    return;
  }
  if (isEditableTarget(event.target)) return;
  if (pendingPromotion) return;

  if (event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey && event.key.toLowerCase() === 'g') {
    event.preventDefault();
    if (pendingTimerChord) {
      pendingTimerChord = false;
      if (pendingTimerChordTimeout) {
        clearTimeout(pendingTimerChordTimeout);
        pendingTimerChordTimeout = null;
      }
    }
    pendingImportChord = true;
    if (pendingImportChordTimeout) {
      clearTimeout(pendingImportChordTimeout);
    }
    pendingImportChordTimeout = setTimeout(() => {
      pendingImportChord = false;
      pendingImportChordTimeout = null;
    }, 800);
    return;
  }

  if (event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey && event.key.toLowerCase() === 't') {
    event.preventDefault();
    if (pendingImportChord) {
      pendingImportChord = false;
      if (pendingImportChordTimeout) {
        clearTimeout(pendingImportChordTimeout);
        pendingImportChordTimeout = null;
      }
    }
    pendingTimerChord = true;
    if (pendingTimerChordTimeout) {
      clearTimeout(pendingTimerChordTimeout);
    }
    pendingTimerChordTimeout = setTimeout(() => {
      pendingTimerChord = false;
      pendingTimerChordTimeout = null;
    }, 800);
    return;
  }

  if (pendingTimerChord && !event.ctrlKey && !event.altKey && !event.metaKey) {
    const k = event.key.toLowerCase();
    if (k === 'r') {
      event.preventDefault();
      pendingTimerChord = false;
      if (pendingTimerChordTimeout) {
        clearTimeout(pendingTimerChordTimeout);
        pendingTimerChordTimeout = null;
      }
      restartTimer();
      return;
    }
    if (k === 'c') {
      event.preventDefault();
      pendingTimerChord = false;
      if (pendingTimerChordTimeout) {
        clearTimeout(pendingTimerChordTimeout);
        pendingTimerChordTimeout = null;
      }
      resetTimer();
      return;
    }
    if (k === 's') {
      event.preventDefault();
      pendingTimerChord = false;
      if (pendingTimerChordTimeout) {
        clearTimeout(pendingTimerChordTimeout);
        pendingTimerChordTimeout = null;
      }
      if (!timerRunning) {
        startTimer();
      }
      return;
    }
    if (k === 'p') {
      event.preventDefault();
      pendingTimerChord = false;
      if (pendingTimerChordTimeout) {
        clearTimeout(pendingTimerChordTimeout);
        pendingTimerChordTimeout = null;
      }
      pauseTimer();
      return;
    }
    if (k === 't') {
      event.preventDefault();
      pendingTimerChord = false;
      if (pendingTimerChordTimeout) {
        clearTimeout(pendingTimerChordTimeout);
        pendingTimerChordTimeout = null;
      }
      toggleTimerPanel();
      return;
    }
    pendingTimerChord = false;
    if (pendingTimerChordTimeout) {
      clearTimeout(pendingTimerChordTimeout);
      pendingTimerChordTimeout = null;
    }
  }

  if (pendingImportChord && !event.ctrlKey && !event.altKey && !event.metaKey) {
    if (event.key.toLowerCase() === 'i') {
      event.preventDefault();
      pendingImportChord = false;
      if (pendingImportChordTimeout) {
        clearTimeout(pendingImportChordTimeout);
        pendingImportChordTimeout = null;
      }
      openImportDialog();
      return;
    }
    pendingImportChord = false;
    if (pendingImportChordTimeout) {
      clearTimeout(pendingImportChordTimeout);
      pendingImportChordTimeout = null;
    }
  }

  if (event.key.toLowerCase() === 'e' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
    if (!event.repeat) evalPanel.toggleEnabled();
    return;
  }
  if (event.key.toLowerCase() === 'f') {
    flipBoard();
    return;
  }
  const digitIndex = digitIndexFromEvent(event);
  if (digitIndex !== null && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    if (!event.repeat) {
      if (event.shiftKey) applyPositionGlyphShortcut(digitIndex);
      else applyMoveGlyphShortcut(digitIndex);
    }
    return;
  }
  if (!event.ctrlKey && !event.metaKey && !event.altKey) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const parent = parentOf(currentNode());
      if (parent) goto(parent.id);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      gotoSelectedChild();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      cycleMoveSelection(-1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      cycleMoveSelection(1);
    }
  }
});

function formatEvalComment(engineEval) {
  if (!isValidEngineEval(engineEval)) return '';
  if (engineEval.type === 'mate') return `{ [%eval #${engineEval.value}] }`;
  return `{ [%eval ${engineEval.value.toFixed(2)}] }`;
}

function formatClockComment(clock) {
  if (typeof clock !== 'number' || !Number.isFinite(clock)) return '';
  return `{ [%clk ${formatClockTag(clock)}] }`;
}

// PGN brace comment for the text of a move. Braces cannot appear inside one, so
// a closing brace in the text is written as a parenthesis.
function formatCommentText(text) {
  const clean = String(text).replace(/\}/g, ')').replace(/\s+/g, ' ').trim();
  return clean ? `{ ${clean} }` : '';
}

function formatMoveToken(node, forceNumber, includeAnnotations = true) {
  const parts = [];
  if (node.color === 'w') parts.push(`${node.moveNumber}. ${node.san}`);
  else parts.push(forceNumber ? `${node.moveNumber}... ${node.san}` : node.san);
  if (includeAnnotations) {
    if (MOVE_GLYPH_BY_ID.has(node.moveGlyph)) parts.push(`$${node.moveGlyph}`);
    if (POSITION_GLYPH_BY_ID.has(node.positionGlyph)) parts.push(`$${node.positionGlyph}`);
    const commentText = formatCommentText(node.comment || '');
    if (commentText) parts.push(commentText);
    const evalComment = formatEvalComment(node.engineEval);
    if (evalComment) parts.push(evalComment);
    const clockComment = formatClockComment(node.clock);
    if (clockComment) parts.push(clockComment);
  }
  return parts.join(' ');
}

// Formats the line that starts at `first` (a child of `parent`) and continues
// along main children. PGN places a variation after the move it replaces, so
// the other children of a main-line move are emitted right after that move.
// Variation roots are not main children, so their siblings are not emitted
// again inside the variation (that would recurse forever).
function formatLine(first, parent, forceNumber = true, firstIsMain = true, mainOf = mainChildOf, includeVariations = true, includeAnnotations = true) {
  const tokens = [];
  let node = first;
  let owner = parent;
  let isMain = firstIsMain;
  let force = forceNumber;
  while (node) {
    tokens.push(formatMoveToken(node, force, includeAnnotations));
    const alternatives = includeVariations && isMain ? owner.children.filter((child) => child.id !== node.id) : [];
    for (const alternative of alternatives) {
      tokens.push(`(${formatLine(alternative, owner, true, false, mainOf, includeVariations, includeAnnotations).join(' ')})`);
    }
    force = alternatives.length > 0;
    owner = node;
    node = mainOf(node);
    isMain = true;
  }
  return tokens;
}

function buildPgn(options = {}) {
  const includeVariations = options.includeVariations !== false;
  const includeAnnotations = options.includeAnnotations !== false;
  const { lines, termination } = pgnHeaderLines(moveTree);
  const main = mainChildOf(moveTree);
  const movetext = main ? formatLine(main, moveTree, true, true, mainChildOf, includeVariations, includeAnnotations).join(' ') : '';
  return assemblePgn(lines, movetext, termination);
}

// Same menu as right-clicking a move, for the current move. The root position has no move to annotate.
if (annotateBtn) {
  annotateBtn.addEventListener('click', (event) => {
    const entry = currentNode();
    if (entry === moveTree) return;
    openMoveContextMenu(event, entry);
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
  if (sharePgnInput) sharePgnInput.value = buildPgn(sharePgnOptions());
}

function openShareDialog() {
  if (!shareDialog) return;
  if (sharePgnVariations) sharePgnVariations.checked = true;
  if (sharePgnAnnotations) sharePgnAnnotations.checked = true;
  updateShareDialog();
  shareDialog.hidden = false;
  shareBtn?.setAttribute('aria-expanded', 'true');
}

function closeShareDialog() {
  if (!shareDialog) return;
  shareDialog.hidden = true;
  shareBtn?.setAttribute('aria-expanded', 'false');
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
    const pgn = buildPgn(sharePgnOptions());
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
    const pgn = buildPgn(sharePgnOptions());
    if (sharePgnInput) sharePgnInput.value = pgn;
    downloadText('game.pgn', pgn, 'application/x-chess-pgn');
  });
}

const timerToggle = document.getElementById('timer-toggle');
const timerPanel = document.getElementById('timer-panel');
const timerDisplay = document.getElementById('timer-display');
const timerStartPause = document.getElementById('timer-startpause');
const timerReset = document.getElementById('timer-reset');
const timerRestart = document.getElementById('timer-restart');

let timerSeconds = 0;
let timerRunning = false;
let timerId = null;
let pendingTimerChord = false;
let pendingTimerChordTimeout = null;

const formatTime = (total) => {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

function renderTimer() {
  if (timerDisplay) {
    timerDisplay.textContent = formatTime(timerSeconds);
  }
  if (timerToggle) {
    timerToggle.classList.toggle('running', timerRunning);
  }
  if (timerStartPause) {
    timerStartPause.innerHTML = timerRunning
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" fill="currentColor"/><rect x="14" y="5" width="4" height="14" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon fill="currentColor" points="5 3 19 12 5 21 5 3" /></svg>';
    timerStartPause.setAttribute('aria-label', timerRunning ? 'Pause' : 'Start');
    timerStartPause.title = timerRunning ? 'Pause (Alt+T, P)' : 'Start (Alt+T, S)';
  }
  if (timerRestart) {
    timerRestart.disabled = !timerRunning;
  }
}

function stopTimer() {
  if (timerId) {
    clearInterval(timerId);
  }
  timerId = null;
  timerRunning = false;
}

function resetTimer() {
  stopTimer();
  timerSeconds = 0;
  renderTimer();
}

function restartTimer() {
  if (!timerRunning) return;
  timerSeconds = 0;
  if (timerId) {
    clearInterval(timerId);
  }
  timerId = setInterval(() => {
    timerSeconds += 1;
    renderTimer();
  }, 1000);
  renderTimer();
}

function toggleTimer() {
  if (timerRunning) {
    pauseTimer();
  } else {
    startTimer();
  }
}

function startTimer() {
  if (timerRunning) return;
  timerRunning = true;
  if (timerId) {
    clearInterval(timerId);
  }
  timerId = setInterval(() => {
    timerSeconds += 1;
    renderTimer();
  }, 1000);
  renderTimer();
}

function pauseTimer() {
  if (!timerRunning) return;
  stopTimer();
  renderTimer();
}

function toggleTimerPanel() {
  if (!timerPanel || !timerToggle) return;
  const willShow = timerPanel.hidden;
  timerPanel.hidden = !willShow;
  timerToggle.setAttribute('aria-pressed', String(willShow));
  timerToggle.title = willShow ? 'Hide timer' : 'Show timer';
  if (!willShow && !timerRunning) resetTimer();
}

if (timerStartPause) {
  timerStartPause.addEventListener('click', toggleTimer);
}

if (timerReset) {
  timerReset.addEventListener('click', resetTimer);
}

if (timerRestart) {
  timerRestart.addEventListener('click', restartTimer);
}

if (timerToggle) {
  timerToggle.addEventListener('click', toggleTimerPanel);
}

const settingsToggle = document.getElementById('settings-toggle');
const settingsMenu = document.getElementById('settings-menu');
const showDestsInput = document.getElementById('setting-show-dests');
const showLastMoveInput = document.getElementById('setting-show-last-move');
const showStripsInput = document.getElementById('setting-show-strips');
const metaPanelEl = document.getElementById('meta-panel');
const themeButtons = document.querySelectorAll('[data-theme-value]');

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('64-quarks.theme', theme);
  themeButtons.forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.themeValue === theme));
  });
}

let savedTheme = localStorage.getItem('64-quarks.theme') || 'walnut';
if (savedTheme === 'blue' || savedTheme === 'modern') savedTheme = 'navy';
if (savedTheme === 'classic' || savedTheme === 'brown' || savedTheme === 'wood') savedTheme = 'walnut';
if (savedTheme === 'gray' || savedTheme === 'mono') savedTheme = 'graphite';
if (savedTheme === 'light') savedTheme = 'birch';
if (savedTheme !== 'walnut' && savedTheme !== 'navy' && savedTheme !== 'graphite' && savedTheme !== 'birch' && savedTheme !== 'paper') savedTheme = 'walnut';
applyTheme(savedTheme);

themeButtons.forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.themeValue));
});

const pieceButtons = document.querySelectorAll('[data-piece-value]');
const PIECE_ABBREVS = ['wP', 'wN', 'wB', 'wR', 'wQ', 'wK', 'bP', 'bN', 'bB', 'bR', 'bQ', 'bK'];
const VALID_PIECES = ['staunty', 'maestro', 'cburnett'];

function applyPieces(set) {
  if (!VALID_PIECES.includes(set)) set = 'staunty';
  currentPieces = set;
  document.documentElement.dataset.pieces = set;
  for (const abbrev of PIECE_ABBREVS) {
    document.documentElement.style.setProperty(`--piece-${abbrev}`, `url('/piece/${set}/${abbrev}.svg')`);
  }
  localStorage.setItem('64-quarks.pieces', set);
  pieceButtons.forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.pieceValue === set));
  });
}

applyPieces(currentPieces);

pieceButtons.forEach((btn) => {
  btn.addEventListener('click', () => applyPieces(btn.dataset.pieceValue));
});

function closeSettings() {
  settingsMenu.hidden = true;
  settingsToggle.setAttribute('aria-expanded', 'false');
  settingsToggle.setAttribute('aria-pressed', 'false');
  settingsToggle.title = 'Settings';
}

settingsToggle.addEventListener('click', () => {
  if (settingsMenu.hidden) {
    settingsMenu.hidden = false;
    settingsToggle.setAttribute('aria-expanded', 'true');
    settingsToggle.setAttribute('aria-pressed', 'true');
    settingsToggle.title = 'Hide settings';
  } else {
    closeSettings();
  }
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
    localStorage.setItem('64-quarks.showStrips', String(showStrips));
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A PGN tag value is usable unless it is empty or a placeholder ("?", "*", "-").
function metaValue(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && !/^[?*-]+$/.test(text) ? text : null;
}

// PGN date (YYYY.MM.DD, with ?? for unknown parts) to a readable form, e.g. "1 Oct 2026".
function formatMetaDate(value) {
  const match = /^(\d{4}|\?{4})\.(\d{2}|\?{2})\.(\d{2}|\?{2})$/.exec(value || '');
  if (!match) return metaValue(value);
  const [, year, month, day] = match;
  const hasYear = /^\d{4}$/.test(year);
  const hasMonth = /^\d{2}$/.test(month) && Number(month) >= 1 && Number(month) <= 12;
  const hasDay = /^\d{2}$/.test(day) && Number(day) >= 1;
  if (hasYear && hasMonth && hasDay) return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
  if (hasYear && hasMonth) return `${MONTHS[Number(month) - 1]} ${year}`;
  if (hasYear) return year;
  return null;
}

// Rating in brackets, or null when the tag is missing or not a number.
function metaElo(value) {
  const text = metaValue(value);
  return text && /^\d+$/.test(text) ? `(${text})` : null;
}

// PGN TimeControl ("300+3") to a readable form ("5+3"). Whole minutes are shown
// in minutes, other base times in seconds ("90s+1"). Values that do not match the
// clock format are shown as they are, e.g. "1/86400".
function formatTimeControl(value) {
  const text = metaValue(value);
  if (!text) return null;
  const match = /^(\d+)(?:\+(\d+))?$/.exec(text);
  if (!match) return text;
  const [, base, increment] = match;
  const seconds = Number(base);
  const baseText = seconds > 0 && seconds % 60 === 0 ? `${seconds / 60}` : `${seconds}s`;
  return increment === undefined ? baseText : `${baseText}+${increment}`;
}

// Fills the left side panel (game information) from the root metadata. Fields without a
// value are hidden. The panel is hidden when the right side panel is off or when there
// is nothing to show.
function renderMetaPanel() {
  if (!metaPanelEl) return;
  const meta = moveTree?.metadata || {};
  const white = metaValue(meta.White);
  const black = metaValue(meta.Black);
  const fields = {
    'meta-white-name': white,
    'meta-white-elo': metaElo(meta.WhiteElo),
    'meta-black-name': black,
    'meta-black-elo': metaElo(meta.BlackElo),
    'meta-result': metaValue(meta.Result),
    'meta-date': formatMetaDate(meta.Date),
    'meta-time': formatTimeControl(meta.TimeControl) ? `Time control: ${formatTimeControl(meta.TimeControl)}` : null,
    'meta-event': metaValue(meta.Event),
    'meta-round': metaValue(meta.Round) ? `Round ${metaValue(meta.Round)}` : null,
  };
  for (const [id, text] of Object.entries(fields)) {
    const node = document.getElementById(id);
    node.textContent = text ?? '';
    node.hidden = !text;
  }
  // A player row is shown only when the player's name is known.
  document.getElementById('meta-white').hidden = !white;
  document.getElementById('meta-black').hidden = !black;
  const hasData = Object.values(fields).some(Boolean);
  metaPanelEl.hidden = !hasData;
}


if (showDestsInput) {
  showDestsInput.addEventListener('change', () => {
    showDestsInput.closest('.settings-item')?.setAttribute('aria-checked', String(showDestsInput.checked));
    showDests = showDestsInput.checked;
    localStorage.setItem('64-quarks.showDests', String(showDests));
    refresh();
  });
}

if (showLastMoveInput) {
  showLastMoveInput.addEventListener('change', () => {
    showLastMoveInput.closest('.settings-item')?.setAttribute('aria-checked', String(showLastMoveInput.checked));
    showLastMove = showLastMoveInput.checked;
    localStorage.setItem('64-quarks.showLastMove', String(showLastMove));
    refresh();
  });
}


document.addEventListener('click', (event) => {
  // A target removed by a rebuild (glyph pick) is not an outside click.
  if (!event.target.isConnected) return;
  // The Annotate button opens the menu from its own click handler, which runs before this listener.
  if (!moveContextMenu.hidden && !moveContextMenu.contains(event.target) && !annotateBtn?.contains(event.target)) {
    closeMoveContextMenu();
  }
  if (
    !settingsMenu.hidden &&
    !settingsToggle.contains(event.target) &&
    !settingsMenu.contains(event.target)
  ) {
    closeSettings();
  }
});

renderTimer();

initSidebarSplit();

function loadState() {
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem(STATE_KEY));
  } catch {
    return false;
  }
  if (!saved) return false;

  if (saved.moveTree) {
    const ids = new Set();
    const isValidNode = (node, isRoot = false) => {
      if (!node || typeof node.id !== 'string' || ids.has(node.id) || !isValidFen(node.fen)) return false;
      if (!isRoot && (typeof node.san !== 'string' || !['w', 'b'].includes(node.color))) return false;
      if (!Array.isArray(node.children)) return false;
      ids.add(node.id);
      return node.children.every((child) => isValidNode(child));
    };
    if (!isValidNode(saved.moveTree, true)) return false;
    moveTree = saved.moveTree;
    if (!moveTree.metadata || typeof moveTree.metadata !== 'object') moveTree.metadata = {};
    nextNodeId = 1;
    reindexTree();
    currentNodeId = nodeById.has(saved.currentNodeId) ? saved.currentNodeId : moveTree.id;
  } else {
    if (!Array.isArray(saved.timeline) || saved.timeline.length === 0) return false;
    if (!saved.timeline.every((entry) => entry && isValidFen(entry.fen))) return false;
    moveTree = createRoot(saved.timeline[0].fen);
    let parent = moveTree;
    nextNodeId = 1;
    saved.timeline.slice(1).forEach((entry) => {
      const child = {
        ...entry,
        id: newNodeId(),
        promotion: entry.promotion || null,
        children: [],
        mainChildId: null,
      };
      parent.children.push(child);
      parent.mainChildId = child.id;
      parent = child;
    });
    reindexTree();
    const legacyCursor = Number.isInteger(saved.cursor) ? saved.cursor : saved.timeline.length - 1;
    const legacyPath = [moveTree, ...Array.from(nodeById.values()).filter((node) => node.id !== moveTree.id)];
    currentNodeId = legacyPath[Math.max(0, Math.min(legacyCursor, legacyPath.length - 1))].id;
  }

  resetMoveSelection();
  currentFen = currentNode().fen;
  game = makeGame(currentFen);
  if (!game) return false;
  flipped = Boolean(saved.flipped);
  return true;
}

if (!loadState()) {
  currentFen = START_FEN;
  game = makeGame(START_FEN);
  moveTree = createRoot(START_FEN);
  currentNodeId = moveTree.id;
  nextNodeId = 1;
  reindexTree();
}
initMovesSettings(moveLayout, (value) => {
  moveLayout = value;
  renderMoveList();
});
refresh();

if (moveList) {
  let lastMoveListWidth = moveList.clientWidth;
  const moveListResizeObserver = new ResizeObserver((entries) => {
    const width = entries[0].contentRect.width;
    if (width === lastMoveListWidth) return;
    lastMoveListWidth = width;
    updateMoveCellWidth();
  });
  moveListResizeObserver.observe(moveList);
}
