// Move tree model: the game as a tree of positions. Pure data operations only; no DOM,
// no board, no rendering. The UI in main.js calls these and refreshes afterwards.

export const MOVE_GLYPHS = [
  { id: 1, symbol: '!', name: 'Good move' },
  { id: 2, symbol: '?', name: 'Mistake' },
  { id: 3, symbol: '!!', name: 'Brilliant move' },
  { id: 4, symbol: '??', name: 'Blunder' },
  { id: 5, symbol: '!?', name: 'Interesting move' },
  { id: 6, symbol: '?!', name: 'Dubious move' },
  { id: 7, symbol: '□', name: 'Only move' },
  { id: 22, symbol: '⨀', name: 'Zugzwang' },
];

export const POSITION_GLYPHS = [
  { id: 10, symbol: '=', name: 'Equal position' },
  { id: 13, symbol: '∞', name: 'Unclear position' },
  { id: 14, symbol: '⩲', name: 'White is slightly better' },
  { id: 15, symbol: '⩱', name: 'Black is slightly better' },
  { id: 16, symbol: '±', name: 'White is better' },
  { id: 17, symbol: '∓', name: 'Black is better' },
  { id: 18, symbol: '+−', name: 'White is winning' },
  { id: 19, symbol: '−+', name: 'Black is winning' },
];

export const MOVE_GLYPH_BY_ID = new Map(MOVE_GLYPHS.map((glyph) => [glyph.id, glyph]));
export const POSITION_GLYPH_BY_ID = new Map(POSITION_GLYPHS.map((glyph) => [glyph.id, glyph]));

export function createRoot(fen, metadata = {}) {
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

export function isValidEngineEval(engineEval) {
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

export class MoveTree {
  constructor(fen, metadata = {}) {
    this.root = createRoot(fen, metadata);
    this.nodeById = new Map();
    this.parentById = new Map();
    this.nextNodeId = 1;
    this.reindex();
  }

  // Starts a new tree from a position, discarding all moves.
  reset(fen, metadata = {}) {
    this.root = createRoot(fen, metadata);
    this.nextNodeId = 1;
    this.reindex();
  }

  // Replaces the tree with an existing root node (e.g. one loaded from saved state).
  setRoot(root) {
    this.root = root;
    this.nextNodeId = 1;
    this.reindex();
  }

  // Rebuilds the id lookups, normalises annotation fields and keeps mainChildId valid.
  reindex() {
    this.nodeById = new Map();
    this.parentById = new Map();
    const visit = (node, parent = null) => {
      normalizeAnnotations(node);
      this.nodeById.set(node.id, node);
      if (parent) this.parentById.set(node.id, parent.id);
      if (!Array.isArray(node.children)) node.children = [];
      if (node.children.length && !node.children.some((child) => child.id === node.mainChildId)) {
        node.mainChildId = node.children[0].id;
      }
      if (!node.children.length) node.mainChildId = null;
      node.children.forEach((child) => visit(child, node));
    };
    visit(this.root);
    while (this.nodeById.has(`node-${this.nextNodeId}`)) this.nextNodeId += 1;
  }

  // Next unused node id. Skips ids already in the tree, which can happen after a
  // reload when earlier nodes were deleted and left gaps in the numbering.
  newNodeId() {
    let id;
    do {
      id = `node-${this.nextNodeId}`;
      this.nextNodeId += 1;
    } while (this.nodeById.has(id));
    return id;
  }

  getNode(id) {
    return this.nodeById.get(id);
  }

  hasNode(id) {
    return this.nodeById.has(id);
  }

  // All nodes in depth-first order, root first.
  nodes() {
    return Array.from(this.nodeById.values());
  }

  parentOf(node) {
    return this.nodeById.get(this.parentById.get(node.id)) || null;
  }

  mainChildOf(node) {
    return node.children.find((child) => child.id === node.mainChildId) || null;
  }

  orderedChildren(node) {
    const main = this.mainChildOf(node);
    if (!main) return [...node.children];
    return [main, ...node.children.filter((child) => child.id !== main.id)];
  }

  // True when node is a side variation: its parent's main continuation is another move.
  isSideVariation(node) {
    const parent = this.parentOf(node);
    return Boolean(parent && parent.mainChildId !== node.id);
  }

  // Number of side-variation moves from node back to the root: 0 on the main line, 1 for a variation
  // of the main line, 2 for a variation inside a variation, and so on.
  variationLevel(node) {
    let level = 0;
    for (let current = node; this.parentOf(current); current = this.parentOf(current)) {
      if (this.isSideVariation(current)) level += 1;
    }
    return level;
  }

  // First move of the innermost variation containing node (node itself if it starts one), or null on the main line.
  variationHead(node) {
    for (let current = node; this.parentOf(current); current = this.parentOf(current)) {
      if (this.isSideVariation(current)) return current;
    }
    return null;
  }

  // True when entry is root itself or lies below it.
  isInSubtree(root, entry) {
    let current = entry;
    while (current) {
      if (current.id === root.id) return true;
      current = this.parentOf(current);
    }
    return false;
  }

  countSubtree(entry) {
    return 1 + entry.children.reduce((count, child) => count + this.countSubtree(child), 0);
  }

  // Appends a new move under parent. fields holds the move data (fen, san, ...); the
  // id, children and mainChildId are assigned here. The first child becomes the main
  // continuation. Call reindex() afterwards so lookups see the new node.
  addChild(parent, fields) {
    const entry = { id: this.newNodeId(), ...fields, children: [], mainChildId: null };
    parent.children.push(entry);
    if (!parent.mainChildId) parent.mainChildId = entry.id;
    return entry;
  }

  // Moves the variation up one level: it becomes the main continuation of its parent.
  // Returns true if anything changed.
  promoteVariation(entry) {
    const parent = this.parentOf(entry);
    if (!parent || parent.mainChildId === entry.id) return false;
    parent.mainChildId = entry.id;
    return true;
  }

  // Makes the whole path from the game root to entry the main line: each ancestor step becomes
  // the main continuation of its parent. Every step swaps siblings, so all positions stay legal.
  makeMainLine(entry) {
    for (let node = entry; this.parentOf(node); node = this.parentOf(node)) {
      this.parentOf(node).mainChildId = node.id;
    }
  }

  // Removes entry and everything below it. Returns false for the root, which cannot be removed.
  deleteSubtree(entry) {
    const parent = this.parentOf(entry);
    if (!parent) return false;
    parent.children = parent.children.filter((child) => child.id !== entry.id);
    if (parent.mainChildId === entry.id) {
      parent.mainChildId = parent.children[0]?.id || null;
    }
    this.reindex();
    return true;
  }

  // Toggles a move glyph on a move (not the root). Returns true if anything changed.
  toggleMoveGlyph(entry, glyphId) {
    if (!entry.san || !MOVE_GLYPH_BY_ID.has(glyphId)) return false;
    entry.moveGlyph = entry.moveGlyph === glyphId ? null : glyphId;
    return true;
  }

  // Toggles a position glyph on a move (not the root). Returns true if anything changed.
  togglePositionGlyph(entry, glyphId) {
    if (!entry.san || !POSITION_GLYPH_BY_ID.has(glyphId)) return false;
    entry.positionGlyph = entry.positionGlyph === glyphId ? null : glyphId;
    return true;
  }

  hasAnnotations() {
    let found = false;
    const walk = (node) => {
      if (found) return;
      if (node.moveGlyph !== null || node.positionGlyph !== null || node.engineEval !== null || node.comment || node.shapes) {
        found = true;
        return;
      }
      node.children.forEach(walk);
    };
    walk(this.root);
    return found;
  }

  // Removes every move glyph, position glyph, engine-eval marker, comment and drawn shape.
  clearAnnotations() {
    const walk = (node) => {
      node.moveGlyph = null;
      node.positionGlyph = null;
      node.engineEval = null;
      node.comment = '';
      delete node.shapes;
      node.children.forEach(walk);
    };
    walk(this.root);
  }
}

// The position part of a FEN (board, side, castling, en passant), without the move counters.
export function positionKey(fen) {
  return String(fen).split(/\s+/).slice(0, 4).join(' ');
}

// The shallowest node whose position matches `fen` (move counters ignored), searching
// breadth-first with the main line first at each step. Null when no node matches.
export function findNodeByFen(root, fen) {
  const key = positionKey(fen);
  const queue = [root];
  for (let i = 0; i < queue.length; i += 1) {
    const node = queue[i];
    if (positionKey(node.fen) === key) return node;
    const main = node.children.find((child) => child.id === node.mainChildId);
    if (main) queue.push(main);
    for (const child of node.children) if (child !== main) queue.push(child);
  }
  return null;
}
