// Saves and restores the game state (move tree, current node, board orientation) in sessionStorage.
// serializeState and parseState are pure; createStatePersistence adds a debounced writer.
//
// Saved shape, version 1: { v: 1, moveTree, currentNodeId, flipped }.
// Version 0 (no `v` field) is what earlier builds wrote. It has the same moveTree shape, and an
// even older timeline shape is migrated too. Unknown versions are rejected so the app starts fresh.

import { isValidFen } from './rules.js';
import { createRoot } from './tree.js';
import { KEY_PREFIX, sessionGetJSON, sessionSetJSON } from './storage.js';

export const STATE_KEY = `${KEY_PREFIX}state`;
export const STATE_VERSION = 1;
const DEFAULT_DEBOUNCE_MS = 200;

// Builds the object stored for the current version.
export function serializeState({ tree, currentNodeId, flipped }) {
  return {
    v: STATE_VERSION,
    moveTree: tree.root,
    currentNodeId,
    flipped: Boolean(flipped),
  };
}

// Validates a move tree. Returns the set of node ids when valid, otherwise null.
// Rules: every node has a string id that is unique in the tree, a valid FEN and a children array;
// non-root nodes also need san and color. The id Set is shared through the recursion, so each
// node is visited once.
function validateMoveTree(root) {
  const ids = new Set();
  const isValidNode = (node, isRoot) => {
    if (!node || typeof node.id !== 'string' || ids.has(node.id) || !isValidFen(node.fen)) return false;
    if (!isRoot && (typeof node.san !== 'string' || !['w', 'b'].includes(node.color))) return false;
    if (!Array.isArray(node.children)) return false;
    ids.add(node.id);
    return node.children.every((child) => isValidNode(child, false));
  };
  return isValidNode(root, true) ? ids : null;
}

function parseMoveTree(saved) {
  const ids = validateMoveTree(saved.moveTree);
  if (!ids) return null;
  const root = saved.moveTree;
  if (!root.metadata || typeof root.metadata !== 'object') root.metadata = {};
  const currentNodeId = ids.has(saved.currentNodeId) ? saved.currentNodeId : root.id;
  return { root, currentNodeId };
}

// Oldest format: a list of positions with a cursor index into it. Rebuilt as a linear move tree.
function migrateTimeline(saved) {
  const timeline = saved.timeline;
  if (!Array.isArray(timeline) || timeline.length === 0) return null;
  if (!timeline.every((entry) => entry && isValidFen(entry.fen))) return null;

  const root = createRoot(timeline[0].fen);
  const path = [root];
  let parent = root;
  timeline.slice(1).forEach((entry, index) => {
    const child = {
      ...entry,
      id: `node-${index + 1}`,
      promotion: entry.promotion || null,
      children: [],
      mainChildId: null,
    };
    parent.children.push(child);
    parent.mainChildId = child.id;
    parent = child;
    path.push(child);
  });
  const cursor = Number.isInteger(saved.cursor) ? saved.cursor : path.length - 1;
  return { root, currentNodeId: path[Math.max(0, Math.min(cursor, path.length - 1))].id };
}

// Turns a stored value into { root, currentNodeId, flipped }, or null when it cannot be used.
export function parseState(saved) {
  if (!saved || typeof saved !== 'object') return null;
  const version = saved.v === undefined ? 0 : saved.v;
  if (version !== 0 && version !== STATE_VERSION) return null;

  const parsed = version === STATE_VERSION || saved.moveTree ? parseMoveTree(saved) : migrateTimeline(saved);
  if (!parsed) return null;
  return { ...parsed, flipped: Boolean(saved.flipped) };
}

// Builds a persistence handle over a session-like storage ({ getJSON, setJSON }).
// save() records the latest state and writes it after debounceMs. flush() writes a pending state now.
// timers is injectable so tests do not depend on real timers.
export function createStatePersistence({
  storage = { getJSON: sessionGetJSON, setJSON: sessionSetJSON },
  debounceMs = DEFAULT_DEBOUNCE_MS,
  key = STATE_KEY,
  timers = globalThis,
} = {}) {
  let pending = null;
  let timer = null;

  function cancelTimer() {
    if (timer === null) return;
    timers.clearTimeout(timer);
    timer = null;
  }

  function flush() {
    cancelTimer();
    if (!pending) return;
    const state = pending;
    pending = null;
    try {
      storage.setJSON(key, serializeState(state));
    } catch {
      /* ignore storage errors */
    }
  }

  function save(state) {
    pending = state;
    cancelTimer();
    timer = timers.setTimeout(() => {
      timer = null;
      flush();
    }, debounceMs);
  }

  function load() {
    return parseState(storage.getJSON(key, null));
  }

  return { save, flush, load };
}
