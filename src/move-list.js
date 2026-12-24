// Move list panel: move rows in the columns, mixed or inline layout, comment rows,
// the variation chooser above the list, and the scroll and cell-width behaviour that goes with them.
// Reads app state through the getters passed to createMoveList; it never touches main.js globals.
import { formatEngineEval } from './pgn.js';
import { MOVE_GLYPH_BY_ID, POSITION_GLYPH_BY_ID } from './tree.js';

// Move number shown before a move: "12." for White, "12..." for Black.
export function moveNumberText(node) {
  return `${node.moveNumber}${node.color === 'w' ? '.' : '...'}`;
}

// elements: { moveList, moveSelector } (either may be null)
// getCurrentNodeId / getSelectedChildId / getMoveLayout: read app state.
// setSelectedChildId: updates the variation chooser's selection.
// onGoto(id): select a move. onContextMenu(event, entry): open the move menu.
export function createMoveList({
  elements,
  tree,
  getCurrentNodeId,
  getSelectedChildId,
  setSelectedChildId,
  getMoveLayout,
  onGoto,
  onContextMenu,
}) {
  const { moveList, moveSelector } = elements;
  let lastScrolledNodeId = null;

  const currentNode = () => tree.getNode(getCurrentNodeId()) || tree.root;

  // Comment text shown under (columns) or after (inline) its move. Clicking it
  // selects the move; right-click opens the same menu as the move.
  function createCommentButton(entry, inline = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = inline ? 'move-comment move-comment-inline' : 'move-comment';
    button.textContent = entry.comment;
    button.title = 'Comment: click to select the move, right-click to edit';
    button.addEventListener('click', () => onGoto(entry.id));
    button.addEventListener('contextmenu', (event) => onContextMenu(event, entry));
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
    button.className = `move-ply${entry.id === getCurrentNodeId() ? ' active' : ''}`;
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
    button.addEventListener('click', () => onGoto(entry.id));
    button.addEventListener('contextmenu', (event) => onContextMenu(event, entry));
    return button;
  }

  // Sizes the move cells to the widest move, without letting a row overflow the list.
  function updateCellWidth() {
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

  // Renders the whole move list for the current tree and layout.
  function render() {
    if (!moveList) return;
    const moveLayout = getMoveLayout();

    if (!tree.root.children.length) {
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
        line.number.textContent = moveNumberText(node);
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

        node = tree.mainChildOf(node);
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

      for (let node = startNode; node; node = tree.mainChildOf(node)) {
        if (needNumber || node.color === 'w') {
          const number = document.createElement('span');
          number.className = 'move-number';
          number.textContent = moveNumberText(node);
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
    const rootVariations = tree.root.children.filter(
      (child) => child.id !== tree.root.mainChildId,
    );
    const main = tree.mainChildOf(tree.root);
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
    updateCellWidth();
  }

  // Variation chooser: the candidate moves from the current position, main line first.
  function renderSelector() {
    if (!moveSelector) return;

    const node = currentNode();
    const candidates = tree.orderedChildren(node);
    if (candidates.length <= 1) {
      moveSelector.hidden = true;
      moveSelector.replaceChildren();
      return;
    }

    const selectedChildId = getSelectedChildId();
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
        button.addEventListener('click', () => onGoto(child.id));
        return button;
      }),
    );

    const selected = moveSelector.querySelector('.move-choice.selected');
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // Moves the variation chooser's selection by direction (-1 up, 1 down), wrapping around.
  function cycleSelection(direction) {
    const candidates = tree.orderedChildren(currentNode());
    if (candidates.length <= 1) return;

    const selectedChildId = getSelectedChildId();
    const index = candidates.findIndex((child) => child.id === selectedChildId);
    const start = index < 0 ? 0 : index;
    setSelectedChildId(candidates[(start + direction + candidates.length) % candidates.length].id);
    renderSelector();
  }

  // Scrolls the active move into view, once per change of the current move.
  function ensureActiveVisible() {
    const currentNodeId = getCurrentNodeId();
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

  // Forgets the last scrolled move, so the next ensureActiveVisible() scrolls even for the same move.
  function resetScroll() {
    lastScrolledNodeId = null;
  }

  // Re-measures the cells when the list's width changes.
  let resizeObserver = null;
  if (moveList && typeof ResizeObserver !== 'undefined') {
    let lastWidth = moveList.clientWidth;
    resizeObserver = new ResizeObserver((entries) => {
      const width = entries[0].contentRect.width;
      if (width === lastWidth) return;
      lastWidth = width;
      updateCellWidth();
    });
    resizeObserver.observe(moveList);
  }

  function destroy() {
    resizeObserver?.disconnect();
    resizeObserver = null;
  }

  return { render, renderSelector, cycleSelection, ensureActiveVisible, resetScroll, destroy };
}
