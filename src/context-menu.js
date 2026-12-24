// Move context menu: the popover opened from a move (right-click on a move or its comment,
// or the Annotate button). Glyph and comment edits go to a draft that is written to the move
// only on OK; the move actions (make main line, promote, delete) run immediately.
// Reads app state through the tree and the callbacks passed to createMoveContextMenu;
// it never touches main.js globals.
import { MOVE_GLYPHS, POSITION_GLYPHS } from './tree.js';

const MENU_ICON_MAIN_LINE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14"/><path d="M12 20V9"/><path d="m7 13 5-5 5 5"/></svg>';
const MENU_ICON_PROMOTE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>';
const MENU_ICON_DELETE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';

// Annotations edited in the move menu. Nothing is written to the move until OK.
export function draftFromEntry(entry) {
  return {
    moveGlyph: entry.moveGlyph ?? null,
    positionGlyph: entry.positionGlyph ?? null,
    comment: entry.comment || '',
  };
}

export function draftChanged(entry, draft) {
  return (
    draft.moveGlyph !== (entry.moveGlyph ?? null) ||
    draft.positionGlyph !== (entry.positionGlyph ?? null) ||
    draft.comment.trim() !== (entry.comment || '')
  );
}

// Model of the move actions for entry, rendered by the menu. Any move in a variation acts on
// the whole variation, through its first move (the head).
// - main-line: the path from the root to the variation becomes the main line.
// - promote: only for level 2+ (a variation inside a variation): swaps the head with its
//   sibling that is the main continuation, both after the same move.
// - delete: removes entry and everything after it.
// Each action has a slot ('left' or 'right') in the top section of the menu.
export function moveMenuActions(tree, entry) {
  const head = tree.variationHead(entry);
  const actions = [];
  if (head) {
    actions.push({ kind: 'main-line', label: 'Make main line', icon: MENU_ICON_MAIN_LINE, slot: 'left', target: head });
  }
  if (head && tree.variationLevel(head) >= 2) {
    actions.push({ kind: 'promote', label: 'Promote variation', icon: MENU_ICON_PROMOTE, slot: 'left', target: head });
  }
  actions.push({ kind: 'delete', label: 'Delete from here', icon: MENU_ICON_DELETE, slot: 'right', target: entry });
  return actions;
}

// root: the menu element (hidden when closed). tree: MoveTree.
// getPanel(): the moves panel the menu fills the width of (may return null).
// onChange(): called after a move change or an OK. onDelete(entry): runs the delete flow in main.js.
// Returns { open(event, entry), close(), isOpen() }. Escape and outside-click dismissal are
// wired by the caller, which checks isOpen() and root.
export function createMoveContextMenu({ root, tree, getPanel, onChange, onDelete }) {
  const isOpen = () => Boolean(root && !root.hidden);

  function close() {
    if (!root) return;
    root.hidden = true;
    root.replaceChildren();
  }

  function addMenuActionButton(parent, action, gated) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.className = 'move-context-action-button';
    const icon = document.createElement('span');
    icon.className = 'move-action-icon';
    icon.innerHTML = action.icon;
    button.append(icon, document.createTextNode(action.label));
    button.addEventListener('click', () => {
      close();
      runAction(action);
    });
    parent.appendChild(button);
    gated.push(button);
  }

  function runAction(action) {
    if (action.kind === 'main-line') {
      tree.makeMainLine(action.target);
      onChange();
    } else if (action.kind === 'promote') {
      if (tree.promoteVariation(action.target)) onChange();
    } else {
      onDelete(action.target);
    }
  }

  // Top section of the menu: Make main line and Promote on the left, Delete from here on the right.
  function addMoveActionsSection(entry, gated) {
    const section = document.createElement('div');
    section.className = 'move-menu-actions';
    const left = document.createElement('div');
    left.className = 'move-menu-actions-left';
    const right = document.createElement('div');
    right.className = 'move-menu-actions-right';

    for (const action of moveMenuActions(tree, entry)) {
      addMenuActionButton(action.slot === 'left' ? left : right, action, gated);
    }

    section.append(left, right);
    root.appendChild(section);
    addContextDivider();
  }

  function addContextDivider() {
    const divider = document.createElement('div');
    divider.className = 'context-menu-divider';
    divider.setAttribute('role', 'separator');
    root.appendChild(divider);
  }

  // Comment textarea of the menu. Typing updates the draft; Ctrl/Cmd+Enter applies.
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
    root.appendChild(section);
    return textarea;
  }

  // Glyph grid. onSelect updates the draft; sync() re-applies the active state from getCurrentId().
  function addGlyphSection(label, glyphs, getCurrentId, onSelect, shortcutPrefix, parent = root) {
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
  }

  // Builds the menu for entry with a fresh draft of its annotations.
  function buildMoveContextMenu(entry) {
    root.replaceChildren();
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
      close();
      onChange();
    };
    cancelButton.addEventListener('click', close);
    okButton.addEventListener('click', apply);

    addMoveActionsSection(entry, editGated);

    const pair = document.createElement('div');
    pair.className = 'move-context-pair';
    root.appendChild(pair);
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
    root.appendChild(footer);
    updateOk();
    return textarea;
  }

  function open(event, entry) {
    event.preventDefault();
    if (!root) return;
    const commentInput = buildMoveContextMenu(entry);

    // Fill most of the moves panel's width, aligned to its left edge.
    const panel = getPanel?.() ?? null;
    const panelRect = panel?.getBoundingClientRect();
    if (panelRect) {
      root.style.width = `${Math.max(216, panelRect.width - 56)}px`;
      root.style.left = `${panelRect.left + 8}px`;
    }
    root.hidden = false;
    const { height } = root.getBoundingClientRect();
    if (!panelRect) {
      root.style.left = `${Math.min(event.clientX, window.innerWidth - root.getBoundingClientRect().width - 8)}px`;
    }
    // Keep the menu above the navigation footer: its bottom edge stops at the footer's top.
    const footer = panel?.querySelector('.movies-panel-footer');
    const bottomLimit = (footer ? footer.getBoundingClientRect().top : window.innerHeight) - 8;
    const top = Math.min(event.clientY, bottomLimit - height);
    root.style.top = `${Math.max(8, top)}px`;
    commentInput.focus();
  }

  return { open, close, isOpen };
}
