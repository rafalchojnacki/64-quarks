// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { createMoveList, moveNumberText } from '../src/move-list.js';
import { MoveTree } from '../src/tree.js';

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

// Main line 1. e4 e5 2. Nf3, with a side variation 1...c5 next to 1...e5.
function buildTree() {
  const tree = new MoveTree(START);
  const e4 = tree.addChild(tree.root, moveFields('e4'));
  const e5 = tree.addChild(e4, moveFields('e5', { color: 'b', from: 'e7', to: 'e5' }));
  tree.addChild(e5, moveFields('Nf3', { moveNumber: 2, from: 'g1', to: 'f3' }));
  const c5 = tree.addChild(e4, moveFields('c5', { color: 'b', from: 'c7', to: 'c5' }));
  tree.reindex();
  return { tree, e4, e5, c5 };
}

describe('moveNumberText', () => {
  it('marks White moves with a dot and Black moves with an ellipsis', () => {
    expect(moveNumberText({ moveNumber: 12, color: 'w' })).toBe('12.');
    expect(moveNumberText({ moveNumber: 12, color: 'b' })).toBe('12...');
  });
});

describe('createMoveList', () => {
  let moveList;
  let moveSelector;

  beforeEach(() => {
    // jsdom does not implement scrollIntoView, which the variation chooser calls.
    Element.prototype.scrollIntoView ??= () => {};
    document.body.innerHTML = `
      <div class="movies-panel-body">
        <div id="move-list"></div>
      </div>
      <div id="move-selector" hidden></div>`;
    moveList = document.getElementById('move-list');
    moveSelector = document.getElementById('move-selector');
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  function create(tree, currentNodeId = tree.root.id, options = {}) {
    let selected = null;
    const view = createMoveList({
      elements: { moveList, moveSelector },
      tree,
      getCurrentNodeId: () => currentNodeId,
      getSelectedChildId: () => selected,
      setSelectedChildId: (id) => {
        selected = id;
      },
      getMoveLayout: () => options.layout ?? 'mixed',
      onGoto: options.onGoto ?? (() => {}),
      onContextMenu: options.onContextMenu ?? (() => {}),
    });
    return { view, getSelected: () => selected };
  }

  it('renders one button per move with the SAN text', () => {
    const { tree } = buildTree();
    const { view } = create(tree);
    view.render();

    const buttons = [...moveList.querySelectorAll('button.move-ply')];
    expect(buttons).toHaveLength(4);
    expect(buttons.map((button) => button.querySelector('.move-san').textContent).sort())
      .toEqual(['Nf3', 'c5', 'e4', 'e5']);
    view.destroy();
  });

  it('marks the current move as active and numbers the main line', () => {
    const { tree, e5 } = buildTree();
    const { view } = create(tree, e5.id);
    view.render();

    const active = moveList.querySelector('.move-ply.active .move-san');
    expect(active.textContent).toBe('e5');
    expect(moveList.querySelector('.move-number').textContent).toBe('1.');
    view.destroy();
  });

  it('renders a side variation as its own block in the mixed layout', () => {
    const { tree, e4, c5, e5 } = buildTree();
    const { view } = create(tree);
    view.render();

    const group = moveList.querySelector('.variation-group');
    expect(group).not.toBeNull();
    expect(group.querySelector('.move-inline .move-san').textContent).toBe('c5');

    expect(tree.isSideVariation(c5)).toBe(true);
    expect(tree.isSideVariation(e5)).toBe(false);
    expect(tree.variationLevel(c5)).toBe(1);
    expect(tree.variationLevel(e4)).toBe(0);
    expect(tree.variationHead(c5)).toBe(c5);
    view.destroy();
  });

  it('wraps a side variation in parentheses in the inline layout', () => {
    const { tree } = buildTree();
    const { view } = create(tree, tree.root.id, { layout: 'inline' });
    view.render();

    const parens = [...moveList.querySelectorAll('.move-paren')].map((node) => node.textContent);
    expect(parens).toEqual(['(', ')']);
    view.destroy();
  });

  it('shows the empty placeholder when there are no moves', () => {
    const tree = new MoveTree(START);
    const { view } = create(tree);
    view.render();

    expect(moveList.querySelector('.move-list-empty').textContent).toBe('No moves yet');
    expect(moveList.querySelectorAll('button.move-ply')).toHaveLength(0);
    view.destroy();
  });

  it('runs ensureActiveVisible and renderSelector on an empty tree without error', () => {
    const tree = new MoveTree(START);
    const { view } = create(tree);

    expect(() => {
      view.render();
      view.renderSelector();
      view.ensureActiveVisible();
      view.resetScroll();
      view.cycleSelection(1);
      view.destroy();
      view.destroy();
    }).not.toThrow();
    expect(moveSelector.hidden).toBe(true);
  });

  it('cycles the variation chooser through the candidates of the current move', () => {
    const { tree, e4, c5 } = buildTree();
    const { view, getSelected } = create(tree, e4.id);
    view.render();
    view.renderSelector();

    expect(moveSelector.hidden).toBe(false);
    const choices = () => [...moveSelector.querySelectorAll('.move-choice')].map((b) => b.textContent);
    expect(choices()).toEqual(['e5', 'c5']);

    view.cycleSelection(1);
    expect(getSelected()).toBe(c5.id);
    expect(moveSelector.querySelector('.move-choice.selected').textContent).toBe('c5');
    view.cycleSelection(1);
    expect(moveSelector.querySelector('.move-choice.selected').textContent).toBe('e5');
    view.destroy();
  });

  it('calls onGoto when a move button is clicked', () => {
    const { tree, e4 } = buildTree();
    const onGoto = vi.fn();
    const { view } = create(tree, tree.root.id, { onGoto });
    view.render();

    const firstMove = moveList.querySelector('button.move-ply');
    firstMove.click();
    expect(onGoto).toHaveBeenCalledWith(e4.id);
    view.destroy();
  });
});
