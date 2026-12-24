import { describe, expect, it } from 'vitest';
import { createStatePersistence, parseState, serializeState, STATE_KEY } from '../src/persistence.js';
import { MoveTree } from '../src/tree.js';
import { START_FEN } from '../src/rules.js';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';

function movesRoot() {
  return {
    id: 'root',
    fen: START_FEN,
    metadata: {},
    children: [
      {
        id: 'node-1',
        fen: AFTER_E4,
        san: 'e4',
        color: 'w',
        children: [],
        mainChildId: null,
      },
    ],
    mainChildId: 'node-1',
  };
}

// Storage stub with the same getJSON/setJSON shape as storage.js.
function fakeSession(initial = null) {
  const data = new Map();
  if (initial !== null) data.set(STATE_KEY, initial);
  return {
    data,
    writes: [],
    getJSON: (key, fallback) => (data.has(key) ? data.get(key) : fallback),
    setJSON(key, value) {
      this.writes.push(value);
      data.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
}

// Timer stub: callbacks run only when the test calls advance().
function fakeTimers() {
  let nextId = 1;
  const pending = new Map();
  return {
    setTimeout(fn, ms) {
      const id = nextId++;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      pending.delete(id);
    },
    advance() {
      for (const [id, { fn }] of [...pending]) {
        pending.delete(id);
        fn();
      }
    },
    get count() {
      return pending.size;
    },
  };
}

describe('persistence', () => {
  it('uses the existing sessionStorage key', () => {
    expect(STATE_KEY).toBe('64-quarks.state');
  });

  it('loads legacy unversioned saves', () => {
    const parsed = parseState({ moveTree: movesRoot(), currentNodeId: 'node-1', flipped: true });
    expect(parsed).not.toBeNull();
    expect(parsed.root.id).toBe('root');
    expect(parsed.root.metadata).toEqual({});
    expect(parsed.currentNodeId).toBe('node-1');
    expect(parsed.flipped).toBe(true);
  });

  it('loads the oldest timeline format and moves the cursor', () => {
    const parsed = parseState({
      timeline: [{ fen: START_FEN }, { fen: AFTER_E4, san: 'e4', color: 'w', from: 'e2', to: 'e4' }],
      cursor: 1,
    });
    expect(parsed.root.fen).toBe(START_FEN);
    expect(parsed.root.children[0].san).toBe('e4');
    expect(parsed.currentNodeId).toBe('node-1');
  });

  it('round-trips a v1 save', () => {
    const tree = new MoveTree(START_FEN);
    tree.root = movesRoot();
    const saved = serializeState({ tree, currentNodeId: 'node-1', flipped: true });
    expect(saved.v).toBe(1);

    const parsed = parseState(JSON.parse(JSON.stringify(saved)));
    expect(parsed).toEqual({ root: movesRoot(), currentNodeId: 'node-1', flipped: true });
  });

  it('falls back to the root when the saved cursor is unknown', () => {
    const parsed = parseState({ v: 1, moveTree: movesRoot(), currentNodeId: 'gone', flipped: false });
    expect(parsed.currentNodeId).toBe('root');
  });

  it('rejects an unknown higher version', () => {
    expect(parseState({ v: 2, moveTree: movesRoot(), currentNodeId: 'root', flipped: false })).toBeNull();
  });

  it('rejects corrupt input', () => {
    const duplicate = movesRoot();
    duplicate.children[0].id = 'root';
    const badFen = movesRoot();
    badFen.fen = 'not a fen';
    const missingSan = movesRoot();
    delete missingSan.children[0].san;
    const noChildren = movesRoot();
    delete noChildren.children;

    expect(parseState(null)).toBeNull();
    expect(parseState('state')).toBeNull();
    expect(parseState({})).toBeNull();
    expect(parseState({ v: 1 })).toBeNull();
    expect(parseState({ moveTree: duplicate, currentNodeId: 'root' })).toBeNull();
    expect(parseState({ moveTree: badFen, currentNodeId: 'root' })).toBeNull();
    expect(parseState({ moveTree: missingSan, currentNodeId: 'root' })).toBeNull();
    expect(parseState({ moveTree: noChildren, currentNodeId: 'root' })).toBeNull();
    expect(parseState({ timeline: [], cursor: 0 })).toBeNull();
  });

  it('saves are debounced and flush writes immediately', () => {
    const storage = fakeSession();
    const timers = fakeTimers();
    const persistence = createStatePersistence({ storage, debounceMs: 200, timers });
    const tree = new MoveTree(START_FEN);

    persistence.save({ tree, currentNodeId: 'root', flipped: false });
    persistence.save({ tree, currentNodeId: 'root', flipped: true });
    expect(storage.writes).toHaveLength(0);
    expect(timers.count).toBe(1);

    persistence.flush();
    expect(storage.writes).toHaveLength(1);
    expect(storage.writes[0]).toMatchObject({ v: 1, flipped: true });
    expect(timers.count).toBe(0);

    persistence.flush();
    expect(storage.writes).toHaveLength(1);
  });

  it('writes after the debounce delay without a flush', () => {
    const storage = fakeSession();
    const timers = fakeTimers();
    const persistence = createStatePersistence({ storage, debounceMs: 200, timers });
    persistence.save({ tree: new MoveTree(START_FEN), currentNodeId: 'root', flipped: false });
    timers.advance();
    expect(storage.writes).toHaveLength(1);
  });

  it('load reads back what was flushed', () => {
    const storage = fakeSession();
    const timers = fakeTimers();
    const persistence = createStatePersistence({ storage, timers });
    const tree = new MoveTree(START_FEN);
    tree.root = movesRoot();
    persistence.save({ tree, currentNodeId: 'node-1', flipped: false });
    persistence.flush();
    expect(persistence.load()).toEqual({ root: movesRoot(), currentNodeId: 'node-1', flipped: false });
  });

  it('load returns null when nothing is stored or the stored value is unknown', () => {
    expect(createStatePersistence({ storage: fakeSession() }).load()).toBeNull();
    const future = fakeSession({ v: 9, moveTree: movesRoot() });
    expect(createStatePersistence({ storage: future }).load()).toBeNull();
  });

  it('loads a legacy save through the factory', () => {
    const storage = fakeSession({ moveTree: movesRoot(), currentNodeId: 'root', flipped: false });
    expect(createStatePersistence({ storage }).load().currentNodeId).toBe('root');
  });
});
