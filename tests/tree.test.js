import { describe, expect, it } from 'vitest';
import { MoveTree, createRoot } from '../src/tree.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function moveFields(san, overrides = {}) {
  return {
    fen: `fen-after-${san}`,
    san,
    from: 'e2',
    to: 'e4',
    promotion: null,
    moveNumber: 1,
    color: 'w',
    moveGlyph: null,
    positionGlyph: null,
    engineEval: null,
    comment: '',
    ...overrides,
  };
}

describe('createRoot', () => {
  it('builds a root with the same node shape as moves', () => {
    const root = createRoot(START, { Event: 'Test' });
    expect(root).toEqual({
      id: 'root',
      fen: START,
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
      metadata: { Event: 'Test' },
      children: [],
      mainChildId: null,
    });
  });
});

describe('MoveTree', () => {
  it('starts with a root indexed by id', () => {
    const tree = new MoveTree(START);
    expect(tree.root.id).toBe('root');
    expect(tree.getNode('root')).toBe(tree.root);
    expect(tree.hasNode('root')).toBe(true);
    expect(tree.hasNode('node-1')).toBe(false);
  });

  it('makes the first child the main line and keeps variations after it', () => {
    const tree = new MoveTree(START);
    const e4 = tree.addChild(tree.root, moveFields('e4'));
    tree.reindex();
    const d4 = tree.addChild(tree.root, moveFields('d4'));
    tree.reindex();

    expect(e4.id).toBe('node-1');
    expect(d4.id).toBe('node-2');
    expect(tree.root.mainChildId).toBe(e4.id);
    expect(tree.mainChildOf(tree.root)).toBe(e4);
    expect(tree.orderedChildren(tree.root).map((node) => node.san)).toEqual(['e4', 'd4']);
  });

  it('orders children with the main line first even when it is not the first child', () => {
    const tree = new MoveTree(START);
    const e4 = tree.addChild(tree.root, moveFields('e4'));
    const d4 = tree.addChild(tree.root, moveFields('d4'));
    tree.root.mainChildId = d4.id;
    tree.reindex();

    expect(tree.orderedChildren(tree.root)).toEqual([d4, e4]);
    expect(tree.mainChildOf(tree.root)).toBe(d4);
  });

  it('returns null for mainChildOf on a leaf', () => {
    const tree = new MoveTree(START);
    const e4 = tree.addChild(tree.root, moveFields('e4'));
    tree.reindex();
    expect(tree.mainChildOf(e4)).toBeNull();
    expect(tree.orderedChildren(e4)).toEqual([]);
  });

  it('promoteVariation makes a side variation the main continuation', () => {
    const tree = new MoveTree(START);
    const e4 = tree.addChild(tree.root, moveFields('e4'));
    const d4 = tree.addChild(tree.root, moveFields('d4'));
    tree.reindex();

    expect(tree.promoteVariation(d4)).toBe(true);
    expect(tree.root.mainChildId).toBe(d4.id);
    expect(tree.promoteVariation(d4)).toBe(false);
    expect(tree.promoteVariation(tree.root)).toBe(false);
    expect(tree.mainChildOf(tree.root)).toBe(d4);
    expect(e4.id).not.toBe(tree.root.mainChildId);
  });

  it('makeMainLine turns every ancestor step into the main continuation', () => {
    const tree = new MoveTree(START);
    const a = tree.addChild(tree.root, moveFields('e4'));
    const b = tree.addChild(tree.root, moveFields('d4'));
    const c = tree.addChild(b, moveFields('d5'));
    const d = tree.addChild(b, moveFields('Nf6'));
    tree.reindex();

    tree.makeMainLine(d);
    expect(tree.root.mainChildId).toBe(b.id);
    expect(b.mainChildId).toBe(d.id);
    expect(tree.mainChildOf(b)).toBe(d);
    expect(tree.orderedChildren(b)).toEqual([d, c]);
    expect(tree.orderedChildren(tree.root)).toEqual([b, a]);
  });

  it('countSubtree counts the node and all its descendants', () => {
    const tree = new MoveTree(START);
    const a = tree.addChild(tree.root, moveFields('e4'));
    const b = tree.addChild(a, moveFields('e5'));
    tree.addChild(b, moveFields('Nf3'));
    tree.addChild(a, moveFields('c5'));
    tree.reindex();

    expect(tree.countSubtree(a)).toBe(4);
    expect(tree.countSubtree(b)).toBe(2);
    expect(tree.countSubtree(tree.root)).toBe(5);
  });

  it('deleteSubtree removes the subtree and fixes the main child', () => {
    const tree = new MoveTree(START);
    const a = tree.addChild(tree.root, moveFields('e4'));
    const b = tree.addChild(tree.root, moveFields('d4'));
    tree.addChild(a, moveFields('e5'));
    tree.reindex();

    expect(tree.countSubtree(a)).toBe(2);
    expect(tree.deleteSubtree(a)).toBe(true);
    expect(tree.root.children).toEqual([b]);
    expect(tree.root.mainChildId).toBe(b.id);
    expect(tree.hasNode(a.id)).toBe(false);
    expect(tree.hasNode('node-3')).toBe(false);
  });

  it('deleteSubtree clears mainChildId when the last child is removed and refuses the root', () => {
    const tree = new MoveTree(START);
    const a = tree.addChild(tree.root, moveFields('e4'));
    tree.reindex();

    expect(tree.deleteSubtree(tree.root)).toBe(false);
    expect(tree.deleteSubtree(a)).toBe(true);
    expect(tree.root.children).toEqual([]);
    expect(tree.root.mainChildId).toBeNull();
  });

  it('reindex finds nodes by id and gives parents for nested moves', () => {
    const tree = new MoveTree(START);
    const a = tree.addChild(tree.root, moveFields('e4'));
    const b = tree.addChild(a, moveFields('e5'));
    tree.reindex();

    expect(tree.getNode(b.id)).toBe(b);
    expect(tree.parentOf(b)).toBe(a);
    expect(tree.parentOf(a)).toBe(tree.root);
    expect(tree.parentOf(tree.root)).toBeNull();
    expect(tree.nodes().map((node) => node.id)).toEqual(['root', a.id, b.id]);
  });

  it('isInSubtree is true for the node itself and its descendants only', () => {
    const tree = new MoveTree(START);
    const a = tree.addChild(tree.root, moveFields('e4'));
    const b = tree.addChild(a, moveFields('e5'));
    const c = tree.addChild(tree.root, moveFields('d4'));
    tree.reindex();

    expect(tree.isInSubtree(a, b)).toBe(true);
    expect(tree.isInSubtree(a, a)).toBe(true);
    expect(tree.isInSubtree(a, c)).toBe(false);
  });

  it('newNodeId is unique after reindex, including when ids have gaps', () => {
    const tree = new MoveTree(START);
    tree.setRoot({
      ...createRoot(START),
      children: [
        { ...moveFields('e4'), id: 'node-1', children: [], mainChildId: null },
        { ...moveFields('d4'), id: 'node-3', children: [], mainChildId: null },
      ],
      mainChildId: 'node-1',
    });

    const ids = [tree.newNodeId(), tree.newNodeId(), tree.newNodeId()];
    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain('node-1');
    expect(ids).not.toContain('node-3');
  });

  it('reset starts a fresh tree with the counter restarted', () => {
    const tree = new MoveTree(START);
    tree.addChild(tree.root, moveFields('e4'));
    tree.reindex();
    tree.reset(START);

    expect(tree.root.children).toEqual([]);
    expect(tree.nodes()).toHaveLength(1);
    expect(tree.newNodeId()).toBe('node-1');
  });

  it('hasAnnotations and clearAnnotations work across the whole tree', () => {
    const tree = new MoveTree(START);
    const a = tree.addChild(tree.root, moveFields('e4'));
    const b = tree.addChild(a, moveFields('e5'));
    tree.reindex();
    expect(tree.hasAnnotations()).toBe(false);

    expect(tree.toggleMoveGlyph(b, 1)).toBe(true);
    expect(tree.toggleMoveGlyph(b, 1)).toBe(true);
    expect(b.moveGlyph).toBeNull();
    expect(tree.toggleMoveGlyph(tree.root, 1)).toBe(false);
    expect(tree.togglePositionGlyph(a, 10)).toBe(true);
    expect(tree.hasAnnotations()).toBe(true);

    tree.clearAnnotations();
    expect(a.positionGlyph).toBeNull();
    expect(tree.hasAnnotations()).toBe(false);
  });
});

describe('MoveTree variation helpers', () => {
  // e4 with main continuation e5 and a side variation c5; c5 has a continuation of its own (Nc6).
  function buildVariationTree() {
    const tree = new MoveTree(START);
    const e4 = tree.addChild(tree.root, moveFields('e4'));
    const e5 = tree.addChild(e4, moveFields('e5', { color: 'b' }));
    const c5 = tree.addChild(e4, moveFields('c5', { color: 'b' }));
    const nc6 = tree.addChild(c5, moveFields('Nc6', { moveNumber: 2 }));
    tree.reindex();
    return { tree, e4, e5, c5, nc6 };
  }

  it('isSideVariation is false for the root and main continuations, true for other children', () => {
    const { tree, e4, e5, c5 } = buildVariationTree();
    expect(tree.isSideVariation(tree.root)).toBe(false);
    expect(tree.isSideVariation(e4)).toBe(false);
    expect(tree.isSideVariation(e5)).toBe(false);
    expect(tree.isSideVariation(c5)).toBe(true);
  });

  it('variationLevel counts side variations on the way back to the root', () => {
    const { tree, e4, e5, c5, nc6 } = buildVariationTree();
    expect(tree.variationLevel(tree.root)).toBe(0);
    expect(tree.variationLevel(e5)).toBe(0);
    expect(tree.variationLevel(c5)).toBe(1);
    expect(tree.variationLevel(nc6)).toBe(1);
    expect(tree.variationLevel(e4)).toBe(0);
  });

  it('variationHead returns the first move of the innermost variation, or null on the main line', () => {
    const { tree, e5, c5, nc6 } = buildVariationTree();
    expect(tree.variationHead(e5)).toBeNull();
    expect(tree.variationHead(c5)).toBe(c5);
    expect(tree.variationHead(nc6)).toBe(c5);
  });

  it('counts nested variations as level 2', () => {
    const tree = new MoveTree(START);
    const e4 = tree.addChild(tree.root, moveFields('e4'));
    tree.addChild(e4, moveFields('e5', { color: 'b' }));
    const c5 = tree.addChild(e4, moveFields('c5', { color: 'b' }));
    const d5 = tree.addChild(c5, moveFields('d5', { moveNumber: 2 }));
    tree.addChild(c5, moveFields('Nc6', { moveNumber: 2 }));
    tree.reindex();
    expect(tree.variationLevel(d5)).toBe(1);
    const nc6 = tree.getNode(c5.children[1].id);
    expect(tree.isSideVariation(nc6)).toBe(true);
    expect(tree.variationLevel(nc6)).toBe(2);
    // Nc6 starts its own variation inside c5, so it is its own head.
    expect(tree.variationHead(nc6)).toBe(nc6);
  });
});

describe('findNodeByFen', () => {
  // Plain nodes with the fields the lookup reads.
  const node = (id, fen, children = [], mainChildId = children[0]?.id ?? null) => ({ id, fen, children, mainChildId });

  it('finds the shallowest node whose position matches, ignoring move counters', async () => {
    const { findNodeByFen } = await import('../src/tree.js');
    const deep = node('d', 'x w - - 0 3');
    const main = node('m', 'b w - - 0 2', [deep]);
    const side = node('s', 'b w - - 1 1');
    const root = node('r', 'a w - - 0 1', [main, side]);
    expect(findNodeByFen(root, 'b w - - 5 9')?.id).toBe('m');
    expect(findNodeByFen(root, 'x w - - 0 1')?.id).toBe('d');
    expect(findNodeByFen(root, 'zzz w - - 0 1')).toBeNull();
  });
});
