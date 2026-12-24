// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createMoveContextMenu, draftChanged, draftFromEntry, moveMenuActions } from '../src/context-menu.js';
import { MOVE_GLYPHS, MoveTree, POSITION_GLYPHS } from '../src/tree.js';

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

// 1.e4 e5 with a variation 1...c5 (level 1) that has its own variation 2.Nf3 / 2.Nc3 (level 2).
function buildTree() {
  const tree = new MoveTree(START);
  const e4 = tree.addChild(tree.root, moveFields('e4'));
  const e5 = tree.addChild(e4, moveFields('e5', { color: 'b' }));
  const c5 = tree.addChild(e4, moveFields('c5', { color: 'b' }));
  const d4 = tree.addChild(c5, moveFields('d4', { moveNumber: 2 }));
  const nc3 = tree.addChild(c5, moveFields('Nc3', { moveNumber: 2 }));
  tree.reindex();
  return { tree, e4, e5, c5, d4, nc3 };
}

const openEvent = () => new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });

describe('draftChanged', () => {
  it('is false for an untouched draft', () => {
    const entry = { moveGlyph: 1, positionGlyph: null, comment: 'Nice' };
    expect(draftChanged(entry, draftFromEntry(entry))).toBe(false);
  });

  it('is true after editing the comment, a glyph, or the position glyph', () => {
    const entry = { moveGlyph: null, positionGlyph: null, comment: '' };
    const draft = draftFromEntry(entry);
    draft.comment = 'Edited';
    expect(draftChanged(entry, draft)).toBe(true);

    const glyphDraft = draftFromEntry(entry);
    glyphDraft.moveGlyph = MOVE_GLYPHS[0].id;
    expect(draftChanged(entry, glyphDraft)).toBe(true);

    const positionDraft = draftFromEntry(entry);
    positionDraft.positionGlyph = POSITION_GLYPHS[0].id;
    expect(draftChanged(entry, positionDraft)).toBe(true);
  });

  it('ignores surrounding whitespace in the comment', () => {
    const entry = { comment: 'Note' };
    expect(draftChanged(entry, { ...draftFromEntry(entry), comment: '  Note \n' })).toBe(false);
  });
});

describe('moveMenuActions', () => {
  it('offers no promote action for a main-line move', () => {
    const { tree, e4, e5 } = buildTree();
    const kinds = moveMenuActions(tree, e4).map((action) => action.kind);
    expect(kinds).toEqual(['delete']);
    expect(moveMenuActions(tree, e5).map((action) => action.kind)).toEqual(['delete']);
  });

  it('offers make main line for a level-1 variation, without promote', () => {
    const { tree, c5 } = buildTree();
    const kinds = moveMenuActions(tree, c5).map((action) => action.kind);
    expect(kinds).toEqual(['main-line', 'delete']);
  });

  it('adds promote for a variation inside a variation', () => {
    const { tree, nc3 } = buildTree();
    const actions = moveMenuActions(tree, nc3);
    expect(actions.map((action) => action.kind)).toEqual(['main-line', 'promote', 'delete']);
    // The head of a variation inside a variation is its own first move.
    expect(actions[0].target.id).toBe(nc3.id);
    expect(actions[1].target.id).toBe(nc3.id);
  });
});

describe('createMoveContextMenu', () => {
  function setup() {
    const root = document.createElement('div');
    root.hidden = true;
    document.body.appendChild(root);
    const { tree, e4, d4 } = buildTree();
    const callbacks = { onChange: vi.fn(), onDelete: vi.fn() };
    const menu = createMoveContextMenu({ root, tree, getPanel: () => null, ...callbacks });
    return { root, tree, e4, d4, menu, ...callbacks };
  }

  it('renders one glyph button per move and position glyph', () => {
    const { root, menu, e4 } = setup();
    menu.open(openEvent(), e4);
    expect(menu.isOpen()).toBe(true);
    expect(root.querySelectorAll('[data-glyph-id]').length).toBe(MOVE_GLYPHS.length + POSITION_GLYPHS.length);
    menu.close();
    expect(menu.isOpen()).toBe(false);
    expect(root.childElementCount).toBe(0);
  });

  it('calls onDelete with the entry from the delete action', () => {
    const { root, menu, e4, onDelete } = setup();
    menu.open(openEvent(), e4);
    root.querySelector('.move-menu-actions-right button').click();
    expect(onDelete).toHaveBeenCalledWith(e4);
    expect(menu.isOpen()).toBe(false);
  });

  it('writes the draft to the move only on OK', () => {
    const { root, menu, e4, onChange } = setup();
    menu.open(openEvent(), e4);
    const textarea = root.querySelector('textarea');
    textarea.value = 'Strong';
    textarea.dispatchEvent(new Event('input'));
    expect(e4.comment).toBe('');
    root.querySelector('.move-menu-ok').click();
    expect(e4.comment).toBe('Strong');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(menu.isOpen()).toBe(false);
  });
});
